#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Vercel Python Serverless Function: POST /api/scan-email
无状态云端 IMAP 发票扫描接口：
- 支持直接提取 .pdf 附件及可信开票平台正文中的 PDF/ZIP 下载链接
- 支持自动递归解压 .zip 压缩包（兼容 Windows GBK 中文文件名纠偏、忽略 __MACOSX 垃圾文件、防 zip 炸弹）
- 提取全部有效原版 PDF 返回前端自动识别与按轨迹归档
"""

import base64
import email
import hashlib
import html
import http.client
import hmac
import os
import secrets
import ipaddress
import imaplib
import io
import json
import quopri
import re
import socket
import ssl
import time
import zipfile
from datetime import date, datetime, timedelta
from email.header import decode_header
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler
from html.parser import HTMLParser
from urllib.parse import urlsplit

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

# 正文含链接的发票不等于附件。仅自动下载逐个审核的开票平台，
# 不跟随任意邮件中的外链、跳转、登录页或跟踪链接。
TRUSTED_LINK_HOST = "i.kunlunjyk.com"
_LINK_PATH = re.compile(r"/p/[A-Za-z0-9_-]{1,200}\.(?:zip|pdf)", re.I)
_TEXT_LINK = re.compile(
    r"https://i\.kunlunjyk\.com/p/[ \t\r\n]*([A-Za-z0-9_-]{1,200}\.(?:zip|pdf))(?![A-Za-z0-9_./?&#%=-])", re.I
)
MAX_LINK_BYTES = 20 * 1024 * 1024
MAX_LINK_SECONDS = 20
MAX_LINKS_PER_SCAN = 16


class _AnchorParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.links.extend(value for name, value in attrs if name == "href" and value)


def _validated_invoice_link(url):
    try:
        parsed = urlsplit(html.unescape(url).strip())
        if (parsed.scheme.lower() != "https" or parsed.netloc.lower() != TRUSTED_LINK_HOST
                or parsed.query or parsed.fragment or not _LINK_PATH.fullmatch(parsed.path)):
            return None
        return "https://" + TRUSTED_LINK_HOST + parsed.path
    except (ValueError, TypeError):
        return None


def _extract_invoice_links(msg, subject, sender, mail_body):
    if not any(k in (subject + " " + sender + " " + mail_body).lower() for k in INVOICE_KWS):
        return []
    candidates = []
    for part in msg.walk():
        if part.get_content_type() not in ("text/plain", "text/html") or part.get_filename():
            continue
        if "attachment" in str(part.get("Content-Disposition") or "").lower():
            continue
        payload = part.get_payload(decode=True)
        if not payload:
            continue
        try:
            text = payload[:512 * 1024].decode(part.get_content_charset() or "utf-8", errors="replace")
        except LookupError:
            text = _decode_bytes_text(payload[:512 * 1024])
        if part.get_content_type() == "text/html":
            parser = _AnchorParser()
            try:
                parser.feed(text)
                candidates.extend(parser.links)
            except Exception:
                pass
            text = re.sub(r"<[^>]+>", " ", text)
        text = html.unescape(text)
        candidates.extend("https://" + TRUSTED_LINK_HOST + "/p/" + m.group(1) for m in _TEXT_LINK.finditer(text))
    found = []
    for link in candidates:
        validated = _validated_invoice_link(link)
        if validated and validated not in found:
            found.append(validated)
    return found


class _PinnedHTTPSConnection(http.client.HTTPSConnection):
    """固定经过校验的公网 IP，TLS 仍验证原始域名，防止 DNS 重绑定。"""
    def __init__(self, host, ip, timeout):
        super().__init__(host, 443, timeout=timeout, context=ssl.create_default_context())
        self._ip = ip

    def connect(self):
        sock = socket.create_connection((self._ip, 443), self.timeout)
        try:
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except Exception:
            sock.close()
            raise


def _download_invoice_link(url, deadline):
    url = _validated_invoice_link(url)
    if not url:
        raise ValueError("untrusted invoice link")
    host = TRUSTED_LINK_HOST
    # 中国石油的 /p/<name>.zip 是预览页：302 到 /?file=<name>.zip，
    # 预览页再从同一官方域名 /zip/<name>.zip 下载原包。
    # 直接使用已校验的文件名构造已知数据端点，不执行网页脚本、不信任任意重定向。
    path = urlsplit(url).path
    if path.lower().endswith(".zip"):
        path = "/zip/" + path.rsplit("/", 1)[-1]
    ips = list(dict.fromkeys(x[4][0] for x in socket.getaddrinfo(host, 443, socket.AF_INET, socket.SOCK_STREAM)))
    if not ips or any(not ipaddress.ip_address(ip).is_global for ip in ips):
        raise ValueError("non-public invoice host")
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError("link time budget exhausted")
    conn = _PinnedHTTPSConnection(host, ips[0], min(6, remaining))
    try:
        conn.request("GET", path, headers={"Accept": "application/pdf, application/zip, application/octet-stream", "Accept-Encoding": "identity"})
        response = conn.getresponse()
        # 不跟随重定向；不读取 HTML 登录页，不发送邮箱授权码或其他凭据。
        if response.status != 200:
            raise ValueError("invoice download failed")
        length = response.getheader("Content-Length")
        if length and int(length) > MAX_LINK_BYTES:
            raise ValueError("invoice download too large")
        data = bytearray()
        while len(data) <= MAX_LINK_BYTES:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("link time budget exhausted")
            if conn.sock:
                conn.sock.settimeout(min(6, remaining))
            chunk = response.read(min(65536, MAX_LINK_BYTES + 1 - len(data)))
            if not chunk:
                break
            data.extend(chunk)
            if len(data) > MAX_LINK_BYTES:
                raise ValueError("invoice download too large")
        result = bytes(data)
        if _detect_magic(result) not in ("zip", "pdf"):
            raise ValueError("invoice link did not return PDF or ZIP")
        return result
    finally:
        conn.close()


RELAY_HOST = "invoice-relay-mac.zhuchuck1069.workers.dev"


def _download_via_mac_relay(url, deadline, key):
    # The destination is fixed. Only a validated ZIP filename crosses the private relay;
    # no email body, account, authorization code or arbitrary forwarding URL is sent.
    url = _validated_invoice_link(url)
    if not url or not url.lower().endswith(".zip") or not re.fullmatch(r"[0-9a-f]{64}", key or ""):
        raise ValueError("invalid relay request")
    name = urlsplit(url).path.rsplit("/", 1)[-1]
    ts = str(int(time.time()))
    nonce = secrets.token_hex(16)
    sig = hmac.new(key.encode(), (ts + "\n" + nonce + "\n" + name).encode(), hashlib.sha256).hexdigest()
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError("link time budget exhausted")
    conn = http.client.HTTPSConnection(RELAY_HOST, 443, timeout=min(14, remaining), context=ssl.create_default_context())
    try:
        body = json.dumps({"name": name}, separators=(",", ":"))
        conn.request("POST", "/fetch", body=body, headers={"Content-Type": "application/json", "User-Agent": "InvoiceAssistant/1.0", "Accept-Encoding": "identity", "X-Invoice-Ts": ts, "X-Invoice-Nonce": nonce, "X-Invoice-Signature": sig})
        res = conn.getresponse()
        if res.status != 200:
            raise OSError("relay unavailable")
        length = int(res.getheader("Content-Length") or "0")
        if not 0 < length <= MAX_LINK_BYTES:
            raise ValueError("invalid relay size")
        data = bytearray()
        while len(data) < length:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError("relay time budget exhausted")
            if conn.sock:
                conn.sock.settimeout(min(8, remaining))
            chunk = res.read(min(65536, length - len(data)))
            if not chunk:
                break
            data.extend(chunk)
        result = bytes(data)
        if len(result) != length or _detect_magic(result) != "zip":
            raise ValueError("invalid relay ZIP")
        return result
    finally:
        conn.close()


def _queue_client_link(url, msg, subject, sender, mail_body, state, reason):
    # Only return the caller's own allowlisted invoice URL, in the authenticated IMAP scan response.
    # Never print the URL or send mailbox credentials to the invoice provider.
    candidates = state.setdefault("client_links", [])
    if len(candidates) >= MAX_LINKS_PER_SCAN or not _validated_invoice_link(url):
        return
    source = " 来源：中国石油加油发票" if re.search(r"@petrochina\.com(?:\.cn)?(?:[>\s]|$)", sender, re.I) else ""
    candidates.append({"url": url, "subject": subject[:300], "mail_body": (mail_body + source)[:1400],
                       "mail_date": _normalize_mail_date(str(msg.get("Date") or "")), "reason": reason})


def _iter_invoice_payloads(msg, subject, sender, mail_body, only_kw, link_state):
    for part in msg.walk():
        if part.get_content_maintype() == "multipart":
            continue
        raw_fn = part.get_filename()
        disp = str(part.get("Content-Disposition") or "").lower()
        ctype = (part.get_content_type() or "").lower()
        if not raw_fn and "attachment" not in disp and not ctype.startswith("application/"):
            continue
        fn = _safe_basename(_decode_hdr(raw_fn or "attachment"))
        if only_kw and not any(k in f"{subject} {fn} {sender} {mail_body[:400]}".lower() for k in INVOICE_KWS):
            continue
        payload = part.get_payload(decode=True)
        if payload and len(payload) >= 50:
            yield fn, payload, False
    for url in _extract_invoice_links(msg, subject, sender, mail_body):
        if url in link_state["seen"]:
            continue
        link_state["seen"].add(url)
        link_state["found"] += 1
        if link_state["deadline"] is None:
            link_state["deadline"] = time.monotonic() + MAX_LINK_SECONDS
        if link_state["attempts"] >= MAX_LINKS_PER_SCAN or time.monotonic() >= link_state["deadline"]:
            link_state["deferred"] += 1
            _queue_client_link(url, msg, subject, sender, mail_body, link_state, "deferred")
            continue
        link_state["attempts"] += 1
        try:
            payload = None
            relay_key = os.environ.get("INVOICE_RELAY_KEY", "")
            if relay_key and url.lower().endswith(".zip"):
                try:
                    payload = _download_via_mac_relay(url, link_state["deadline"], relay_key)
                    link_state["relayed"] = link_state.get("relayed", 0) + 1
                except Exception:
                    link_state["relay_failed"] = link_state.get("relay_failed", 0) + 1
            if payload is None:
                payload = _download_invoice_link(url, link_state["deadline"])
        except Exception as exc:
            # 只统计故障类型；不记录邮件、文件名、链接、凭据或异常文本。
            reason = "network" if isinstance(exc, (OSError, TimeoutError)) else "response"
            failures = link_state.setdefault("failures", {})
            failures[reason] = failures.get(reason, 0) + 1
            link_state["failed"] += 1
            _queue_client_link(url, msg, subject, sender, mail_body, link_state, "failed")
            continue
        link_state["downloaded"] += 1
        yield _safe_basename(urlsplit(url).path), payload, True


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
            for info in zf.infolist()[:2000]:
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
                        budget["bytes"] += len(raw_meta)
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
        self.send_header("Cache-Control", "no-store, private")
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
            deleted_hashes = {x.lower() for x in (body.get("deleted_hashes") or []) if isinstance(x,str) and re.fullmatch(r"[a-fA-F0-9]{64}",x)}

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
            skipped_deleted = 0
            unpacked_zips = 0
            response_b64_bytes = 0
            has_more = False
            budget = {"bytes": 0}
            link_state = {"seen": set(), "found": 0, "attempts": 0, "downloaded": 0, "failed": 0, "deferred": 0, "deadline": None}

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

                    for fn, payload, from_link in _iter_invoice_payloads(msg, subject, sender, mail_body, only_kw, link_state):
                        if has_more:
                            break

                        linked_source = " 来源：中国石油加油发票" if from_link and re.search(r"@petrochina\.com(?:\.cn)?(?:[>\s]|$)", sender, re.I) else ""
                        # 直接按文件头魔数识别（即使文件名畸形/无后缀如票根网问号附件也能 100% 识别！）
                        kind = _detect_magic(payload)
                        if kind == "zip":
                            zip_label = fn if fn.lower().endswith(".zip") else f"{fn}.zip"
                            extracted = extract_pdfs_from_zip_bytes(payload, zip_label, 0, budget)
                            if extracted:
                                unpacked_zips += 1
                            elif from_link:
                                link_state["failed"] += 1
                                failures = link_state.setdefault("failures", {})
                                failures["no_pdf"] = failures.get("no_pdf", 0) + 1
                            for item in extracted:
                                h = hashlib.sha256(item["data"]).hexdigest()
                                if h in seen_hashes:
                                    continue
                                seen_hashes.add(h)
                                if h in deleted_hashes:
                                    skipped_deleted += 1
                                    continue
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
                                        "mail_body": (mail_body + linked_source + (" 正文链接单票" if from_link and len(extracted) == 1 else "")) if from_link else mail_body,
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
                            if h in deleted_hashes:
                                skipped_deleted += 1
                                continue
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
                                    "mail_body": mail_body + linked_source + (" 正文链接单票" if from_link else ""),
                                    "mail_date": mail_date,
                                    "from_archive": "",
                                    "base64": b64_str,
                                }
                            )
            conn.logout()
            # 仅记录匿名计数，便于确认真实同步是否提取并下载了链接。
            print("invoice_link_scan " + json.dumps({k: link_state[k] for k in ("found", "downloaded", "failed", "deferred")}) + " failures=" + json.dumps(link_state.get("failures", {})) + " relay=" + json.dumps({"downloaded": link_state.get("relayed", 0), "failed": link_state.get("relay_failed", 0)}), flush=True)
            self._json(
                {
                    "ok": True,
                    "files": files,
                    "count": len(files),
                    "skipped_known": skipped_known,
                    "skipped_deleted": skipped_deleted,
                    "unpacked_zips": unpacked_zips,
                    "has_more": has_more,
                    "links_found": link_state["found"],
                    "links_downloaded": link_state["downloaded"],
                    "links_failed": link_state["failed"],
                    "links_deferred": link_state["deferred"],
                    "link_failures": link_state.get("failures", {}),
                    "links_relayed": link_state.get("relayed", 0),
                    "client_links": link_state.get("client_links", []),
                }
            )
        except Exception as exc:
            self._json({"ok": False, "error": f"扫描邮箱失败：{exc}"}, 500)
