const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const E=require("../public/engine");
const invoice=(amount)=>"电子发票（普通发票）\n发票号码 12345678901234567890\n开票日期 2026-12-30\n购买方 测试单位\n销售方 示例酒店\n住宿服务\n价税合计（小写） "+amount;
const folio="酒店结账单\n入住日期 2026-12-29\n离店日期 2026-12-30\n消费合计 456.78\n付款合计 456.78";
test("正常文字版直接识别，非空但破损的文字层也进入OCR",()=>{
 assert.equal(E.needsImageOcr(invoice("456.78"),invoice("456.78"),"dzfp_test.pdf"),false);
 assert.equal(E.needsImageOcr("ABCDEFGHIJK12345678901234567890","", "dzfp_test.pdf"),true);
 assert.equal(E.needsImageOcr("酒店结账单\n付款合计 456.78","","扫描酒店.pdf"),true);
 assert.equal(E.needsImageOcr(folio,folio,"扫描酒店.pdf"),false);
});
test("保留最完整票面候选，不以付款或其他发票冒充消费",()=>{
 const incomplete={text:"酒店结账单\n付款合计 456.78",layout:""};
 const full={text:folio,layout:folio};
 const found=E.selectPageRead([incomplete,full],"酒店.pdf");
 assert.equal(found.evidence.amount,456.78);assert.equal(found.evidence.complete,true);
 assert.equal(E.selectPageRead([incomplete],"酒店.pdf").evidence.amount,null);
 assert.equal(E.selectPageRead([{text:"     " }],"酒店.pdf").error,"OCR未识别到文字");
});
test("独立复识别出现不同总额时标记冲突",()=>{
 const a=invoice("456.78"),b=invoice("456.79");
 assert.equal(E.selectPageRead([{text:a,layout:a},{text:b,layout:b}],"dzfp_test.pdf").amountConflict,true);
 assert.equal(E.selectPageRead([{text:a,layout:a},{text:a,layout:a}],"dzfp_test.pdf").amountConflict,false);
});
test("中文 CMap 和 PDF 标准字体均随相同网站发布",()=>{
 const p=path.join(__dirname,"../public");
 const src=fs.readFileSync(path.join(p,"engine.js"),"utf8");
 assert.match(src,/\/vendor\/pdfjs-data\/cmaps\//);
 assert.match(src,/\/vendor\/pdfjs-data\/standard_fonts\//);
 assert.ok(fs.existsSync(path.join(p,"vendor/pdfjs-data/cmaps/UniGB-UCS2-H.bcmap")));
 assert.ok(fs.existsSync(path.join(p,"vendor/pdfjs-data/standard_fonts/FoxitFixed.pfb")));
 assert.doesNotMatch(src,/cdn\.jsdelivr\.net\/npm\/pdfjs-dist/);
});
test("识别失败后有限自动重试，更新时只重识别旧失败件",()=>{
 const vm=require("node:vm"),src=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
 const box={E,Date};vm.createContext(box);
 vm.runInContext(src.slice(src.indexOf("  const attemptedScans=new Map();"),src.indexOf("  async function recoverOneScan")),box);
 const f={id:"new",invoice:{scan_only:true,ocr_version:60,ocr_error:"OCR模型初始化超时",amount:null}};
 assert.equal(box.needsScanRecovery(f),true);
 assert.equal(box.scanRetryDelay(f),0);
 box.recordScanAttempt(f.id);assert.ok(box.scanRetryDelay(f)>0);
 box.recordScanAttempt(f.id);assert.ok(box.scanRetryDelay(f)>0);
 box.recordScanAttempt(f.id);assert.equal(box.scanRetryDelay(f),Infinity);
 assert.equal(box.needsScanRecovery({invoice:{scan_only:true,ocr_version:60,amount:null,category:"hotel_folio",ocr_error:""}}),true);
 assert.equal(box.needsScanRecovery({invoice:{scan_only:true,ocr_version:60,amount:319,category:"hotel_folio",checkin_date:"",checkout_date:"2026-12-30",ocr_error:""}}),true);
 assert.equal(box.needsScanRecovery({invoice:{scan_only:true,ocr_version:60,amount:319,category:"hotel_folio",checkin_date:"2026-12-29",checkout_date:"2026-12-30",ocr_error:""}}),false);
 assert.equal(box.needsScanRecovery({invoice:{scan_only:true,ocr_version:58,amount:456.78,category:"hotel_folio",checkin_date:"2026-12-29",checkout_date:"2026-12-30"}}),false);
 assert.equal(box.needsScanRecovery({invoice:{scan_only:true,ocr_version:58,amount:null,category:"hotel_folio"}}),true);
});
test("实际水单常见到店、抵店、入店时间字段识别为入住，不以文件日期代替",()=>{
 for(const label of ["到店时间","抵店时间","入店时间","入住时间"]){
   const body="酒店结账单\n"+label+":2026-12-29 18:49\n离店时间:2026-12-30 14:00\n消费合计 319.00";
   const meta=E.analyzeInvoiceMeta(body,"扫描账单.pdf","","",body,body);
   assert.equal(meta.checkin_date,"2026-12-29");
   assert.equal(meta.checkout_date,"2026-12-30");
   assert.equal(meta.amount,319);
 }
});
test("定位红章干扰的消费合计金额，只采纳同一行右侧唯一明确小数",()=>{
 const word=(text,x,y,w=90)=>({text,bbox:{x0:x,x1:x+w,y0:y,y1:y+35}});
 const words=[word("消",40,500,35),word("费合计",75,500,110),word("红章干扰",300,500),word("319.00",790,501),word("付款合计",40,400),word("500.00",790,400)];
 assert.equal(E.folioLabelAmountCell({words},1000,1600).amount,31900);
 assert.equal(E.folioLabelAmountCell({words:[...words,word("99.00",650,501)]},1000,1600),null);
 assert.equal(E.folioLabelAmountCell({words:words.filter(w=>w.text!=="319.00")},1000,1600),null);
});
test("关键字段不完整的同版本扫描件保留重试资格；完整候选优先于文字更多的残缺候选",()=>{
 const wrong="酒店结账单\n付款合计 456.78\n"+"电子发票 酒店 房费 销售方 购买方 开票日期 发票号码 订单号 税额 通行费".repeat(4);
 const complete=E.selectPageRead([{text:wrong,layout:wrong},{text:folio,layout:folio}],"酒店扫描.pdf");
 assert.equal(complete.evidence.complete,true);assert.equal(complete.evidence.amount,456.78);
 const vm=require("node:vm"),src=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
 const box={E,Date};vm.createContext(box);
 vm.runInContext(src.slice(src.indexOf("  const attemptedScans=new Map();"),src.indexOf("  async function recoverOneScan")),box);
 const f={id:"partial",invoice:{scan_only:true,ocr_version:E.OCR_VERSION,category:"hotel_folio",amount:null,ocr_error:""}};
 assert.ok(box.needsScanRecovery(f));
 f.invoice.amount=456.78;assert.ok(box.needsScanRecovery(f));
 f.invoice.checkin_date="2026-12-29";f.invoice.checkout_date="2026-12-30";assert.equal(box.needsScanRecovery(f),false);
});
test("后台画布使用 print intent，避免 WebKit 离屏渲染依赖 animation frame；局部复识别不修改原件",()=>{
 const src=fs.readFileSync(path.join(__dirname,"../public/engine.js"),"utf8");
 const ocr=src.slice(src.indexOf("  async function verifyFolioCell"),src.indexOf("  // 根据 PDF 文字坐标"));
 assert.equal([...ocr.matchAll(/page\.render\(/g)].length,[...ocr.matchAll(/page\.render\(\{intent:"print"/g)].length);
 assert.match(ocr,/async function readFolioStrips/);
 assert.match(src,/data: copy/);
});
test("用户核对的入住和离店日期不被后续复识别改写",()=>{
 const vm=require("node:vm"),src=fs.readFileSync(path.join(__dirname,"../public/app.js"),"utf8");
 const box={E,isAttachment:()=>true};vm.createContext(box);
 vm.runInContext(src.slice(src.indexOf("  function refreshEvidence"),src.indexOf("  function canUpdateCategory")),box);
 const inv={category:"hotel_folio",stay_dates_manual:true,date_manual:true,checkin_date:"2026-12-29",checkout_date:"2026-12-30",date:"2026-12-30",amount_manual:true,amount:456.78};
 const fresh={category:"hotel_folio",checkin_date:"2026-12-28",checkout_date:"2026-12-29",date:"2026-12-29",amount:433.78,scan_only:true,ocr_version:E.OCR_VERSION};
 box.refreshEvidence(inv,fresh,true);
 assert.equal(inv.checkin_date,"2026-12-29");assert.equal(inv.checkout_date,"2026-12-30");assert.equal(inv.date,"2026-12-30");assert.equal(inv.amount,456.78);
});
test("WebKit 日期字段分隔符误读为分号时仍读取明确的到店和离店日期",()=>{
 const body="酒店结账单\n到店时间;2026-12-29 18, 49\n离店时间；2026-12-30 14: 00\n打印时间;2026-12-30 08:46:02\n消费合计 456.78";
 const normalized=E.normalizeReceiptOcr(body);
 const a=E.analyzeInvoiceMeta(normalized,"酒店扫描.pdf","","",normalized,normalized);
 assert.equal(a.checkin_date,"2026-12-29");assert.equal(a.checkout_date,"2026-12-30");
 assert.equal(a.amount,456.78);
 assert.equal(E.inspectPageEvidence(normalized,normalized,"酒店扫描.pdf").complete,true);
 const plain=E.analyzeInvoiceMeta(body,"酒店扫描.pdf","","",body,body);
 assert.equal(plain.checkin_date,"2026-12-29");assert.equal(plain.checkout_date,"2026-12-30");
});
