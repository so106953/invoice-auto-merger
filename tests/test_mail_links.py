import base64
import hashlib
import importlib.util
import io
import json
import pathlib
import time
import unittest
import zipfile
from email.message import EmailMessage
from unittest.mock import patch

SPEC=importlib.util.spec_from_file_location("scan_email",pathlib.Path(__file__).resolve().parents[1]/"api/scan-email.py")
S=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(S)
URL="https://i.kunlunjyk.com/p/vgibu26000000000000000001.zip"
PDF=b"%PDF-1.4\n"+b"synthetic invoice test data only\n"*8+b"%%EOF\n"

def message(html=False, url=URL):
    msg=EmailMessage()
    msg["Subject"]="您收到一张新的电子发票"
    msg["From"]="95504@petrochina.com.cn"
    msg["Date"]="Mon, 28 Dec 2026 08:50:07 +0800"
    text="发票号码：【26000000000000000001】\n开票日期：【2026-12-28 08:50:07】\n开票金额：【213.05】\n"
    msg.set_content(text+url.replace("/p/","/p/\n"))
    if html:
        msg.add_alternative(f"<p>{text}</p><a href='{url}'>下载发票</a>",subtype="html")
    return msg

def archive():
    f=io.BytesIO()
    with zipfile.ZipFile(f,"w") as z:
        z.writestr("test.pdf",PDF)
        z.writestr("test.xml","<invoice>测试数据</invoice>")
    return f.getvalue()

def state():
    return dict(seen=set(),found=0,attempts=0,downloaded=0,failed=0,deferred=0,deadline=time.monotonic()+20)

class MailLinkTest(unittest.TestCase):
    def test_plain_html_dedup_and_zip(self):
        msg=message(True)
        body=S._extract_mail_body_text(msg)
        self.assertEqual(S._extract_invoice_links(msg,str(msg["Subject"]),str(msg["From"]),body),[URL])
        st=state()
        with patch.object(S,"_download_invoice_link",return_value=archive()) as dl:
            found=list(S._iter_invoice_payloads(msg,str(msg["Subject"]),str(msg["From"]),body,True,st))
        self.assertEqual(len(found),1)
        self.assertTrue(found[0][2]);self.assertEqual(st["downloaded"],1)
        dl.assert_called_once()
        items=S.extract_pdfs_from_zip_bytes(found[0][1], found[0][0])
        self.assertEqual(items[0]["data"],PDF)
        self.assertEqual(hashlib.sha256(items[0]["data"]).digest(),hashlib.sha256(PDF).digest())

    def test_untrusted_links_and_private_address(self):
        for bad in ["http://i.kunlunjyk.com/p/a.zip","https://i.kunlunjyk.com.evil.test/p/a.zip","https://i.kunlunjyk.com@evil.test/p/a.zip","https://127.0.0.1/p/a.zip","https://i.kunlunjyk.com:444/p/a.zip","https://i.kunlunjyk.com/p/a.zip?x=other","https://i.kunlunjyk.com/p/a.zip/extra","https://i.kunlunjyk.com/other/a.zip"]:
            self.assertIsNone(S._validated_invoice_link(bad),bad)
            msg=message(url=bad)
            self.assertEqual(S._extract_invoice_links(msg,str(msg["Subject"]),str(msg["From"]),S._extract_mail_body_text(msg)),[],bad)
        with patch.object(S.socket,"getaddrinfo",return_value=[(None,None,None,None,("127.0.0.1",443))]):
            with self.assertRaises(ValueError):S._download_invoice_link(URL,time.monotonic()+10)

    def test_provider_download_uses_actual_zip_endpoint(self):
        data=archive()
        class Response:
            status=200
            def __init__(self):self.body=io.BytesIO(data)
            def getheader(self,key):return str(len(data)) if key=="Content-Length" else None
            def read(self,n):return self.body.read(n)
        fake_conn=unittest.mock.MagicMock()
        fake_conn.sock=None
        fake_conn.getresponse.return_value=Response()
        with patch.object(S.socket,"getaddrinfo",return_value=[(None,None,None,None,("93.184.216.34",443))]),patch.object(S,"_PinnedHTTPSConnection",return_value=fake_conn):
            self.assertEqual(S._download_invoice_link(URL,time.monotonic()+10),data)
        self.assertEqual(fake_conn.request.call_args.args[:2],("GET","/zip/vgibu26000000000000000001.zip"))
        fake_conn.close.assert_called_once()

    def test_direct_pdf_and_untrusted_redirect_remain_restricted(self):
        fake_conn=unittest.mock.MagicMock()
        fake_conn.sock=None
        fake_conn.getresponse.return_value.status=302
        with patch.object(S.socket,"getaddrinfo",return_value=[(None,None,None,None,("93.184.216.34",443))]),patch.object(S,"_PinnedHTTPSConnection",return_value=fake_conn):
            with self.assertRaises(ValueError):S._download_invoice_link("https://i.kunlunjyk.com/p/example.pdf",time.monotonic()+10)
        self.assertEqual(fake_conn.request.call_args.args[:2],("GET","/p/example.pdf"))
        self.assertEqual(fake_conn.request.call_count,1)

    def test_relay_signed_request_and_original_zip(self):
        data=archive();key="a"*64
        class Response:
            status=200
            def __init__(self):self.body=io.BytesIO(data)
            def getheader(self,key):return str(len(data)) if key=="Content-Length" else None
            def read(self,n):return self.body.read(n)
        fake=unittest.mock.MagicMock();fake.sock=None;fake.getresponse.return_value=Response()
        with patch.object(S.http.client,"HTTPSConnection",return_value=fake):
            self.assertEqual(S._download_via_mac_relay(URL,time.monotonic()+10,key),data)
        args=fake.request.call_args;self.assertEqual(args.args[:2],("POST","/fetch"));self.assertEqual(json.loads(args.kwargs["body"]),{"name":"vgibu26000000000000000001.zip"})
        headers=args.kwargs["headers"];self.assertNotIn(key,str(headers));self.assertEqual(len(headers["X-Invoice-Signature"]),64)
        fake.close.assert_called_once()

    def test_relay_first_then_cloud_and_client_fallback(self):
        msg=message();body=S._extract_mail_body_text(msg)
        with patch.dict(S.os.environ,{"INVOICE_RELAY_KEY":"a"*64}),patch.object(S,"_download_via_mac_relay",return_value=archive()),patch.object(S,"_download_invoice_link") as cloud:
            st=state();values=list(S._iter_invoice_payloads(msg,str(msg["Subject"]),str(msg["From"]),body,True,st));self.assertEqual(len(values),1);self.assertEqual(st["relayed"],1);cloud.assert_not_called()
        with patch.dict(S.os.environ,{"INVOICE_RELAY_KEY":"a"*64}),patch.object(S,"_download_via_mac_relay",side_effect=OSError),patch.object(S,"_download_invoice_link",side_effect=OSError):
            st=state();self.assertFalse(list(S._iter_invoice_payloads(msg,str(msg["Subject"]),str(msg["From"]),body,True,st)));self.assertEqual(st["relay_failed"],1);self.assertEqual(st["client_links"][0]["url"],URL)

    def test_failure_and_attachment_retained(self):
        msg=message()
        msg.add_attachment(PDF,maintype="application",subtype="pdf",filename="old.pdf")
        st=state()
        with patch.object(S,"_download_invoice_link",side_effect=TimeoutError):
            values=list(S._iter_invoice_payloads(msg,str(msg["Subject"]),str(msg["From"]),S._extract_mail_body_text(msg),True,st))
        self.assertEqual([(x[0],x[2]) for x in values],[("old.pdf",False)])
        self.assertEqual(st["failed"],1)
        self.assertEqual(st["found"],1)
        self.assertEqual(st["client_links"][0]["url"],URL)
        self.assertEqual(st["client_links"][0]["reason"],"failed")
        self.assertIn("中国石油",st["client_links"][0]["mail_body"])

    def test_full_handler_mock_imap_preserves_real_pdf_bytes(self):
        msg=message(True)
        class FakeIMAP:
            def __init__(self,*a,**kw):pass
            def login(self,*a):pass
            def select(self,*a,**kw):return "OK", []
            def search(self,*a,**kw):return "OK",[b"1"]
            def fetch(self,*a,**kw):return "OK",[(b"RFC822",msg.as_bytes())]
            def logout(self):pass
        obj=S.handler.__new__(S.handler)
        body=json.dumps(dict(imap_host="synthetic.example",username="synthetic",password="synthetic",since_date="2026-12-28")).encode()
        obj.headers={"Content-Length":str(len(body))};obj.rfile=io.BytesIO(body)
        result=[]
        obj._json=lambda payload,status=200:result.append((status,payload))
        with patch.object(S.imaplib,"IMAP4_SSL",FakeIMAP),patch.object(S,"_download_invoice_link",return_value=archive()):
            obj.do_POST()
        code,r=result[0]
        self.assertEqual(code,200)
        self.assertEqual(r["count"],1)
        self.assertEqual(r["unpacked_zips"],1)
        self.assertEqual(r["links_downloaded"],1)
        self.assertEqual(base64.b64decode(r["files"][0]["base64"]),PDF)
        self.assertIn("正文链接单票",r["files"][0]["mail_body"])
        self.assertIn("中国石油",r["files"][0]["mail_body"])

    def test_deleted_original_is_not_reimported_but_same_filename_new_bytes_are(self):
        msg=message(True)
        replacement=b"%PDF-1.4\n"+b"synthetic replacement stamp"*4+b"\n%%EOF\n"
        msg.add_attachment(replacement,maintype="application",subtype="pdf",filename="test.pdf")
        class FakeIMAP:
            def __init__(self,*a,**kw):pass
            def login(self,*a):pass
            def select(self,*a,**kw):return "OK", []
            def search(self,*a,**kw):return "OK",[b"1"]
            def fetch(self,*a,**kw):return "OK",[(b"RFC822",msg.as_bytes())]
            def logout(self):pass
        obj=S.handler.__new__(S.handler)
        body=json.dumps(dict(imap_host="synthetic.example",username="synthetic",password="synthetic",since_date="2026-12-28",deleted_hashes=[hashlib.sha256(PDF).hexdigest()])).encode()
        obj.headers={"Content-Length":str(len(body))};obj.rfile=io.BytesIO(body)
        result=[];obj._json=lambda payload,status=200:result.append((status,payload))
        with patch.object(S.imaplib,"IMAP4_SSL",FakeIMAP),patch.object(S,"_download_invoice_link",return_value=archive()),patch.dict(S.os.environ,{"INVOICE_RELAY_KEY":""}):obj.do_POST()
        code,r=result[0];self.assertEqual(code,200);self.assertEqual(r["count"],1);self.assertEqual(r["skipped_deleted"],1)
        self.assertEqual(base64.b64decode(r["files"][0]["base64"]),replacement)

if __name__=="__main__":unittest.main()
