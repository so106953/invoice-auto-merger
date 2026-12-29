const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const E=require("../public/engine");
const sample="某酒店 结账单\n入住日期 2026-11-03\n离店日期”2026-11-07\n付款合计 480.00\n2026-11-03 房费 120.00\n2026-11-04 B# 120.00\n2026-11-05 房费 120.00\n2026-11-06 房费 120.00\n消费合计 印章遮挡";
function scan(text) {
 const rows=E.normalizeReceiptOcr(text);
 return E.analyzeInvoiceMeta(rows,"某酒店结账单.pdf","","杭州",rows,rows);
}
test("图片水单红章遮挡总额：整段逐晚消费与付款合计一致才恢复",()=>{
 const v=scan(sample);
 assert.equal(v.category,"hotel_folio");assert.equal(v.checkin_date,"2026-11-03");assert.equal(v.checkout_date,"2026-11-07");
 assert.equal(v.amount,480);assert.match(v.amount_source,/逐晚房费核对/);assert.equal(v.amount_warning,"");
 const h={name:"主票.pdf",invoice:E.analyzeInvoiceMeta("酒店发票 开票日期：2026-11-07 房费合计：480.00","主票.pdf","","杭州")};
 const f={name:"水单.pdf",invoice:v};
 assert.deepEqual(E.sortInvoicesByItinerary([f,h],"杭州"),[h,f]);assert.equal(E.computeSummary([f,h]).reimbursable_amount,480);
});
test("付款合计不能直接作为消费金额，缺少一晚或总数冲突时不猜测",()=>{
 assert.equal(scan(sample.replace("2026-11-04 B# 120.00\n","")).amount,null);
 assert.equal(scan(sample.replace("付款合计 480.00","付款合计 600.00")).amount,null);
 assert.equal(scan(sample.replace("2026-11-04 B# 120.00","2026-11-04 押金 120.00")).amount,null);
 assert.equal(scan("酒店结账单 入住日期 2026-11-03 离店日期 2026-11-07 付款合计 480.00").amount,null);
});
test("OCR左右栏必须依据坐标合成可读取的同一行",()=>{
 const line=(text,x,y)=>({text,bbox:{x0:x,x1:x+50,y0:y,y1:y+20}});
 const layout=E.ocrLayoutRows({data:{lines:[line("入住日期",10,20),line("离店日期",10,50),line("付款合计",10,100),line("2026-11-03",180,21),line("2026-11-07",180,49),line("480.00",500,101)]}});
 assert.match(layout,/入住日期 2026-11-03\n离店日期 2026-11-07\n付款合计 480.00/);
});
test("OCR资源固定同域、按需缓存，首次邮箱轮询先于旧扫描件修复",()=>{
 const base=path.join(__dirname,"../public"),engine=fs.readFileSync(path.join(base,"engine.js"),"utf8");
 const app=fs.readFileSync(path.join(base,"app.js"),"utf8"),sw=fs.readFileSync(path.join(base,"sw.js"),"utf8");
 for(const file of ["tesseract.min.js","worker.min.js","tesseract-core-lstm.wasm.js","tesseract-core-simd-lstm.wasm.js","chi_sim.traineddata.gz","eng.traineddata.gz"]) assert.ok(fs.statSync(path.join(base,"vendor/ocr-v5",file)).size>10000);
 assert.match(engine,/const OCR_BASE="\/vendor\/ocr-v5\/"/);
 assert.match(engine,/workerPath:base\+"worker.min.js",corePath:base,langPath:base/);
 assert.doesNotMatch(engine,/loadScriptOnce\("https:\/\/cdn.jsdelivr.net\/npm\/tesseract/);
 assert.match(app,/initializing=false;\s*setupAutoEmailPoller\(\);\s*scheduleScanRecovery\(\)/);
 assert.match(sw,/\/vendor\/ocr-v5\//);
});

test("红章覆盖合计：局部OCR至少一条明确小数与独立付款一致，另一遍数字重复确认",()=>{
 assert.equal(E.confirmCroppedFolioTotal(12345,["123.45","12345","12345"]),12345);
 assert.equal(E.confirmCroppedFolioTotal(12345,["12345","12345","12345"]),null);
 assert.equal(E.confirmCroppedFolioTotal(12345,["123.45","12345","120.45"]),null);
 assert.equal(E.confirmCroppedFolioTotal(12345,["123.45","12145","12945"]),null);
 assert.equal(E.confirmCroppedFolioTotal(12345,["120.45","12045","12045"]),null);
});
test("打开排序模板时继续OCR，识别完成刷新排序预览，不将未识别扫描件称为正式发票",()=>{
 const app=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
 const schedule=app.slice(app.indexOf("  function scheduleScanRecovery()"),app.indexOf("  async function addPdfBuffers"));
 assert.doesNotMatch(schedule,/dialog.open/);
 assert.match(app,/if\(dialog.open && draft\) previewOrder\(\)/);
 assert.match(app,/扫描件识别中/);
});

test("Decimal-space evidence: unique enlarged gap before cents, same amount-column width, and repeated digits required",()=>{
 const projection=(ranges,w=267)=>{const c=Array(w).fill(0);for(const [a,b] of ranges)for(let x=a;x<b;x++)c[x]=24;return c;};
 const decimal=projection([[31,60],[69,101],[110,141],[176,204],[215,247]]);
 const integer=projection([[31,60],[69,101],[110,141],[150,179],[188,220]]);
 const otherGap=projection([[31,60],[95,127],[136,167],[176,204],[215,247]]);
 assert.equal(E.hasFolioDecimalSpace(decimal,58,5,219),true);
 assert.equal(E.hasFolioDecimalSpace(integer,58,5,219),false);
 assert.equal(E.hasFolioDecimalSpace(otherGap,58,5,219),false);
 assert.equal(E.hasFolioDecimalSpace(decimal,58,4,219),false);
 assert.equal(E.hasFolioDecimalSpace(decimal,58,5,140),false);
 assert.equal(E.confirmSpacedFolioTotal(12345,["12345","12345","12345"],2),12345);
 assert.equal(E.confirmSpacedFolioTotal(12345,["12345","12345","12345"],1),null);
 assert.equal(E.confirmSpacedFolioTotal(12345,["12345","12345","12345","123.46"],3),null);
 assert.equal(E.confirmSpacedFolioTotal(12345,["12345","12345","12346"],3),null);
});

test("Unverified folio payment displayed independently and not treated as reimbursable consumption",()=>{
 const inv=scan("某酒店结账单\n入住日期 2026-11-03\n离店日期 2026-11-04\n付款合计 123.45\n消费合计 印章遮挡");
 assert.equal(inv.amount,null);assert.equal(inv.folio_payment,123.45);
 const conflict=scan("某酒店结账单\n付款合计 123.45\n付款合计 500.00\n消费合计 印章遮挡");
 assert.equal(conflict.folio_payment,null);assert.equal(conflict.amount,null);
});
