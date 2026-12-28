const test = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../public/engine");

test("识别行程与无效输入", () => {
  const today = new Date(2026, 11, 19);
  const trip = engine.parseTripCommand("明天去深圳出差3天", today);
  assert.equal(trip.destination, "深圳");
  assert.equal(trip.start_date, "2026-12-20");
  assert.equal(trip.end_date, "2026-12-22");
  assert.equal(engine.parseTripCommand("123", today).action, "unknown");
  assert.equal(engine.parseTripCommand("上海", today).destination, "上海");
});

test("区分缺失金额和零元，辅助凭证不重复报销", () => {
  const files = [["taxi", 12.35], ["taxi", 0], ["taxi", null],
    ["taxi_itinerary", 12.35], ["hotel_invoice", 110], ["hotel_folio", 110]]
    .map(([category, amount]) => ({ invoice: { category, amount } }));
  const result = engine.computeSummary(files);
  assert.equal(result.reimbursable_amount, 122.35);
  assert.equal(result.by_category.taxi.missing, 1);
});

test("一份损坏文件不能产出不完整的合集", async t => {
  global.PDFLib = { PDFDocument: {
    create: async () => ({ copyPages: async () => [{}], addPage() {} }),
    load: async valid => {
      if (!valid) throw new Error("损坏");
      return { getPageIndices: () => [0], getPage: () => ({getSize: () => ({width: 500, height: 700})}) };
    }
  }};
  t.after(() => { delete global.PDFLib; });
  await assert.rejects(engine.mergeInvoicesLossless([
    { name: "正常.pdf", buffer: true }, { name: "损坏.pdf", buffer: false }
  ]), /损坏.pdf/);
});

test("邮件直连仅允许已知开票域名与下载路径", () => {
  assert.deepEqual(engine.trustedInvoiceDownload('https://i.kunlunjyk.com/p/sample.zip'), {name:'sample.zip',url:'https://i.kunlunjyk.com/zip/sample.zip'});
  for (const url of ['http://i.kunlunjyk.com/p/a.zip','https://i.kunlunjyk.com.evil.test/p/a.zip','https://i.kunlunjyk.com@evil.test/p/a.zip','https://i.kunlunjyk.com/p/a.zip?x=y','https://i.kunlunjyk.com/p/../a.zip','https://i.kunlunjyk.com:444/p/a.zip']) assert.throws(()=>engine.trustedInvoiceDownload(url));
});

test("云端失败后本机解压原PDF，保留单票邮件信息且不传凭据", async t => {
  global.JSZip=require('../public/vendor/jszip.min.js');t.after(()=>delete global.JSZip);
  const data=Buffer.from('%PDF-1.4\nSynthetic test PDF bytes unchanged\n%%EOF\n');
  const zip=new global.JSZip();zip.file('test.pdf',data);zip.file('test.xml','<invoice>synthetic</invoice>');
  const bytes=await zip.generateAsync({type:'uint8array'});
  const got=await engine.downloadInvoiceInBrowser({url:'https://i.kunlunjyk.com/p/sample.zip',mail_body:'来源：中国石油加油发票',subject:'发票',mail_date:'2026-12-28'},async (url,opts)=>{
    assert.equal(url,'https://i.kunlunjyk.com/zip/sample.zip');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.referrerPolicy,'no-referrer');
    return new Response(bytes,{status:200});
  });
  assert.equal(got.entries.length,1);assert.deepEqual(Buffer.from(got.entries[0].buffer),data);assert.match(got.entries[0].mail_body,/正文链接单票/);
  await assert.rejects(engine.downloadInvoiceInBrowser({url:'https://i.kunlunjyk.com/p/sample.zip'},async()=>new Response('not an invoice',{status:200})),/没有可用/);
  await assert.rejects(engine.downloadInvoiceInBrowser({url:'https://i.kunlunjyk.com/p/sample.zip'},async()=>new Response(bytes,{headers:{'content-length':String(21*1024*1024)}})),/太大/);
});
