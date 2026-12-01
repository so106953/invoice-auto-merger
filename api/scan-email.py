#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Vercel Python Serverless Function: POST /api/scan-email
无状态云端 IMAP 发票扫描接口：
- 支持直接提取 .pdf 附件
- 支持自动递归解压 .zip 压缩包（兼容 Windows GBK 中文文件名纠偏、忽略 __MACOSX 垃圾文件、防 zip 炸弹）
- 提取全部有效原版 PDF 返回前端自动识别与按轨迹归档
"""

import base64
import email
import hashlib
import imaplib
import io
import json
import quopri
import re
import zipfile
from datetime import date, datetime, timedelta
from email.header import decode_header
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler

INVOICE_KWS = [
    "发票", "电子发票", "票据", "客票", "行程单", "水单", "账单", "结账", "收据", "报销",
    "通行费", "高速", "etc", "高铁", "铁路", "12306", "滴滴", "高德", "打车", "出行", "曹操", "享道", "首汽",
    "酒店", "住宿", "全季", "华住", "亚朵", "携程", "美团", "飞猪", "同程",
    "加油", "石化", "石油", "中石化", "中石油", "成品油", "票根", "人工收费", "txffp", "dzfp", "打包",
    "invoice", "receipt", "folio",
]

MAX_ZIP_DEPTH = 3
MAX_EXTRACTED_BYTES = 45 * 1024 * 1024  # 单次最多解压 45MB，防止异常大包超时
MAX_RESPONSE_B64_BYTES = 3_600_000  # 控制 JSON 响应体在 Vercel 4.5MB 安全线以内


def _decode_hdr(raw):
    if not raw:
        return ""
    text = str(raw).replace("\r", "").replace("\n", "")
    # 兼容票根网等平台发出的未闭合/畸形 =?utf-8?Q?... 文件名
    if text.strip().startswith("=?") and not text.strip().endswith("?="):
        m = re.match(r"^=\?([^?]+)\?([QqBb])\?(.+)$", text.strip())
        if m:
            cs, enc_type, body = m.group(1), m.group(2).upper(), m.group(3)
            try:
                if enc_type == "Q":
                    raw_b = quopri.decodestring(body.replace("_", " ").encode("latin1"))
                else:
                    raw_b = base64.b64decode(body + "===")
                return raw_b.decode(cs, errors="replace").strip()
            except Exception:
                pass
    out = []
    for chunk, cs in decode_header(text):
        if isinstance(chunk, bytes):
            for enc in (cs, "utf-8", "gb18030", "gbk", "latin1"):
                if not enc:
                    continue
                try:
                    out.append(chunk.decode(enc, errors="replace"))
                    break
                except Exception:
                    continue
        else:
            out.append(str(chunk))
    return "".join(out).strip()


def _extract_mail_body_text(msg) -> str:
    """提取邮件纯文本/HTML正文前 1200 字，作为图片型/轮廓字体发票的日期、金额与类型兜底依据。"""
    chunks = []
    for part in msg.walk():
        ctype = (part.get_content_type() or "").lower()
        disp = str(part.get("Content-Disposition") or "").lower()
        if "attachment" in disp:
            continue
        if ctype in ("text/plain", "text/html"):
            payload = part.get_payload(decode=True)
            if not payload:
                continue
            cs = part.get_content_charset() or "utf-8"
            text = ""
            for enc in (cs, "utf-8", "gb18030", "gbk", "latin1"):
                try:
                    text = payload.decode(enc, errors="replace")
                    break
                except Exception:
                    continue
            if ctype == "text/html":
                text = re.sub(r"<style[\s\S]*?</style>|<script[\s\S]*?</script>", " ", text, flags=re.I)
                text = re.sub(r"<[^>]+>", " ", text)
            text = re.sub(r"\s+", " ", text).strip()
            if text:
                chunks.append(text)
    return " ".join(chunks)[:1200]
def _detect_magic(payload: bytes) -> str:
    """按文件头魔数识别真实类型（不依赖文件名后缀，专治票根网等畸形问号附件）。"""
    if not payload or len(payload) < 8:
        return "unknown"
    head = payload[:16]
    if head.startswith(b"PK\x03\x04") or head.startswith(b"PK\x05\x06"):
        return "zip"
    if head.lstrip()[:5].startswith(b"%PDF-"):
        return "pdf"
    return "unknown"


def _fix_zip_filename(info: zipfile.ZipInfo) -> str:
    """修复 Windows 打包的 ZIP 中常见的 GBK/CP437 中文文件名乱码。"""
    name = info.filename
    if info.flag_bits & 0x800:
        # 已标记 UTF-8
        return name
    try:
        raw = name.encode("cp437")
        for enc in ("utf-8", "gb18030", "gbk"):
            try:
                return raw.decode(enc)
            except Exception:
                continue
    except Exception:
        pass
    return name


def _safe_basename(name: str) -> str:
    base = name.replace("\\", "/").split("/")[-1]
    cleaned = re.sub(r'[\\/:*?"<>|\r\n]+', "_", base).strip(" .")
    return cleaned or "invoice.pdf"


def _normalize_mail_date(raw_date: str) -> str:
    if not raw_date:
        return ""
    try:
        dt = parsedate_to_datetime(raw_date)
        return dt.strftime("%Y-%m-%d %H:%M")
    except Exception:
        return str(raw_date).strip()


def _decode_bytes_text(raw: bytes) -> str:
    for enc in ("utf-8", "gb18030", "gbk", "latin1"):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("utf-8", errors="replace")


def _extract_xml_hint(raw: bytes) -> str:
    text = _decode_bytes_text(raw[:32768])
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:2000]


def _format_zip_datetime(dt_tuple) -> str:
    try:
        y, mo, d, hh, mm, _ = dt_tuple
        if 2000 <= y <= 2099 and 1 <= mo <= 12 and 1 <= d <= 31:
            return f"{y:04d}-{mo:02d}-{d:02d} {hh:02d}:{mm:02d}"
    except Exception:
        pass
    return ""


def extract_pdfs_from_zip_bytes(zip_bytes: bytes, archive_name: str, depth: int = 0, budget=None):
    """递归从 ZIP 字节流中提取所有有效 PDF 原件，按同名/同目录精准匹配 XML/TXT 元数据，避免多票串味。"""
    if budget is None:
        budget = {"bytes": 0}
    if depth > MAX_ZIP_DEPTH:
        return []
    results = []
    meta_by_stem = {}
    meta_by_dir = {}
    all_meta_hints = []
    pending_pdfs = []
    try:
        with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                fixed_name = _fix_zip_filename(info)
                norm = fixed_name.replace("\\", "/")
                parts = norm.split("/")
                base = parts[-1]
                parent_dir = "/".join(parts[:-1])
                if "__MACOSX" in norm or base.startswith(".") or base.startswith("._"):
                    continue
                lower = base.lower()
                if info.file_size > 25 * 1024 * 1024:
                    continue
                if budget["bytes"] + info.file_size > MAX_EXTRACTED_BYTES:
                    continue

                # 同包内 XML/TXT/JSON 文件通常包含完整的数电发票/票根明文信息
                if lower.endswith((".xml", ".txt", ".json")) and info.file_size <= 2 * 1024 * 1024:
                    try:
                        raw_meta = zf.read(info)
                        hint = _extract_xml_hint(raw_meta)
                        if hint:
                            entry_hint = f"{base} {hint}"
                            stem = re.sub(r"\.[^.]+$", "", lower)
                            meta_by_stem.setdefault(stem, []).append(entry_hint)
                            meta_by_dir.setdefault(parent_dir, []).append(entry_hint)
                            all_meta_hints.append(entry_hint)
                    except Exception:
                        pass
                    continue

                # 跳过明显非发票的办公文档或无关小图；若压缩包内含明确命名的发票/水单/行程单图片则保留
                if lower.endswith((".gif", ".ofd", ".xlsx", ".xls", ".doc", ".docx")):
                    continue
                is_img_ext = lower.endswith((".jpg", ".jpeg", ".png"))
                if is_img_ext and not any(k in lower for k in ("发票", "水单", "结账", "账单", "行程", "票据", "收据", "dzfp")):
                    continue

                try:
                    data = zf.read(info)
                except Exception:
                    continue
                budget["bytes"] += len(data)
                magic = _detect_magic(data)
                if magic == "zip" or lower.endswith(".zip"):
                    results.extend(extract_pdfs_from_zip_bytes(data, base, depth + 1, budget))
                elif magic == "pdf" or (is_img_ext and len(data) > 5000):
                    pdf_base = _safe_basename(base)
                    if magic == "pdf" and not pdf_base.lower().endswith(".pdf"):
                        pdf_base += ".pdf"
                    pending_pdfs.append(
                        {
                            "name": pdf_base,
                            "stem": re.sub(r"\.[^.]+$", "", lower),
                            "parent_dir": parent_dir,
                            "from_archive": archive_name,
                            "zip_inner_path": norm,
                            "zip_entry_date": _format_zip_datetime(info.date_time),
                            "data": data,
                        }
                    )
    except Exception:
        pass

    joined_all = " ".join(all_meta_hints)[:3000]
    for p in pending_pdfs:
        stem_hits = meta_by_stem.get(p["stem"])
        dir_hits = meta_by_dir.get(p["parent_dir"])
        if stem_hits:
            p["zip_meta_text"] = " ".join(stem_hits)[:3000]
        elif dir_hits and len([x for x in pending_pdfs if x["parent_dir"] == p["parent_dir"]]) == 1:
            p["zip_meta_text"] = " ".join(dir_hits)[:3000]
        elif len(pending_pdfs) == 1:
            p["zip_meta_text"] = joined_all
        else:
            p["zip_meta_text"] = ""
        p.pop("stem", None)
        p.pop("parent_dir", None)
        results.append(p)
    return results


class handler(BaseHTTPRequestHandler):
    def _json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
            host = (body.get("imap_host") or "").strip()
            user = (body.get("username") or "").strip()
            pwd = (body.get("password") or "").strip()
            since_str = (body.get("since_date") or "").strip()
            only_kw = bool(body.get("only_invoice_keywords", True))
            test_only = bool(body.get("test_only", False))
            known_hashes = set(str(x) for x in (body.get("known_hashes") or []) if x)

            if not host or not user or not pwd:
                self._json({"ok": False, "error": "请先填写完整的邮箱地址、IMAP 服务器与授权码"}, 400)
                return

            try:
                base_d = datetime.strptime(since_str, "%Y-%m-%d").date()
            except Exception:
                base_d = date.today()
            imap_since = (base_d - timedelta(days=1)).strftime("%d-%b-%Y")

            conn = imaplib.IMAP4_SSL(host, 993, timeout=20)
            conn.login(user, pwd)
            if "163.com" in host or "126.com" in host:
                try:
                    imaplib.Commands["ID"] = ("AUTH",)
                    conn._simple_command("ID", '("name" "InvoiceWebApp" "version" "1.2")')
                except Exception:
                    pass

            st, _ = conn.select("INBOX", readonly=True)
            if st != "OK":
                conn.logout()
                self._json({"ok": False, "error": "无法打开收件箱 INBOX"}, 400)
                return

            if test_only:
                conn.logout()
                self._json({"ok": True, "message": "邮箱连接成功！账号与授权码有效，收件箱可读"})
                return

            st, data = conn.search(None, "SINCE", imap_since)
            files = []
            seen_hashes = set()
            skipped_known = 0
            unpacked_zips = 0
            response_b64_bytes = 0
            has_more = False
            budget = {"bytes": 0}

            if st == "OK" and data and data[0]:
                msg_ids = data[0].split()[-60:]
                for mid in msg_ids:
                    if has_more:
                        break
                    st2, msg_data = conn.fetch(mid, "(RFC822)")
                    if st2 != "OK" or not msg_data or not isinstance(msg_data[0], tuple):
                        continue
                    msg = email.message_from_bytes(msg_data[0][1])
                    subject = _decode_hdr(msg.get("Subject"))
                    sender = _decode_hdr(msg.get("From"))
                    mail_body = _extract_mail_body_text(msg)
                    mail_date = _normalize_mail_date(str(msg.get("Date") or ""))

                    for part in msg.walk():
                        if has_more:
                            break
                        if part.get_content_maintype() == "multipart":
                            continue
                        raw_fn = part.get_filename()
                        disp = str(part.get("Content-Disposition") or "").lower()
                        ctype = (part.get_content_type() or "").lower()
                        if not raw_fn and "attachment" not in disp and not ctype.startswith("application/"):
                            continue
                        fn = _safe_basename(_decode_hdr(raw_fn or "attachment"))
                        if only_kw:
                            hay = f"{subject} {fn} {sender} {mail_body[:400]}".lower()
                            if not any(k in hay for k in INVOICE_KWS):
                                continue
                        payload = part.get_payload(decode=True)
                        if not payload or len(payload) < 50:
                            continue

                        # 直接按文件头魔数识别（即使文件名畸形/无后缀如票根网问号附件也能 100% 识别！）
                        kind = _detect_magic(payload)
                        if kind == "zip":
                            zip_label = fn if fn.lower().endswith(".zip") else f"{fn}.zip"
                            extracted = extract_pdfs_from_zip_bytes(payload, zip_label, 0, budget)
                            if extracted:
                                unpacked_zips += 1
                            for item in extracted:
                                h = hashlib.sha256(item["data"]).hexdigest()
                                if h in seen_hashes:
                                    continue
                                seen_hashes.add(h)
                                if h in known_hashes:
                                    skipped_known += 1
                                    continue
                                b64_str = base64.b64encode(item["data"]).decode("ascii")
                                if response_b64_bytes + len(b64_str) > MAX_RESPONSE_B64_BYTES and files:
                                    has_more = True
                                    break
                                response_b64_bytes += len(b64_str)
                                files.append(
                                    {
                                        "name": item["name"],
                                        "subject": subject,
                                        "mail_body": mail_body,
                                        "mail_date": mail_date,
                                        "from_archive": item["from_archive"],
                                        "zip_inner_path": item.get("zip_inner_path", ""),
                                        "zip_entry_date": item.get("zip_entry_date", ""),
                                        "zip_meta_text": item.get("zip_meta_text", ""),
                                        "base64": b64_str,
                                    }
                                )
                        elif kind == "pdf":
                            pdf_name = fn if fn.lower().endswith(".pdf") else f"{fn}.pdf"
                            h = hashlib.sha256(payload).hexdigest()
                            if h in seen_hashes:
                                continue
                            seen_hashes.add(h)
                            if h in known_hashes:
                                skipped_known += 1
                                continue
                            b64_str = base64.b64encode(payload).decode("ascii")
                            if response_b64_bytes + len(b64_str) > MAX_RESPONSE_B64_BYTES and files:
                                has_more = True
                                break
                            response_b64_bytes += len(b64_str)
                            files.append(
                                {
                                    "name": pdf_name,
                                    "subject": subject,
                                    "mail_body": mail_body,
                                    "mail_date": mail_date,
                                    "from_archive": "",
                                    "base64": b64_str,
                                }
                            )
            conn.logout()
            self._json(
                {
                    "ok": True,
                    "files": files,
                    "count": len(files),
                    "skipped_known": skipped_known,
                    "unpacked_zips": unpacked_zips,
                    "has_more": has_more,
                }
            )
        except Exception as exc:
            self._json({"ok": False, "error": f"扫描邮箱失败：{exc}"}, 500)
