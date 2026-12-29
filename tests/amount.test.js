const test=require("node:test");
const assert=require("node:assert/strict");
const E=require("../public/engine.js");
const W=require("../public/workspace.js");
const id="26000000000000000001";
const hotel="电子发票 发票号码："+id+" 住宿服务 开票日期：2026-12-29 销售方名称：绍兴某酒店有限公司";
const name="dzfp_"+id+".pdf";
const meta=(body,filename=name,ctx="",layout="")=>E.analyzeInvoiceMeta(body,filename,ctx,"绍兴",body,layout);
test("酒店价税合计优先，不取后置税额，水单跟随主票并回到入住日",()=>{
  const full=hotel+" 价税合计（大写）贰佰捌拾玖元伍角贰分（小写）¥289.52 合计 ¥273.13 ¥16.39 税额：16.39";
  const inv=meta(full);
  assert.equal(inv.amount,289.52);
  assert.match(inv.amount_source,/价税合计/);
  const primary={name,invoice:inv};
  const folio={name:"结账单.pdf",invoice:meta("绍兴某酒店 结账单 入住日期：2026-12-28 离店日期：2026-12-29 房费合计：289.52 押金：500.00 余额：0.00","结账单.pdf")};
  const toll={name:"过路费.pdf",invoice:meta("高速通行费 通行时间：2026-12-28 08:57 价税合计：104.00","过路费.pdf")};
  assert.equal(folio.invoice.amount,289.52);
  assert.deepEqual(W.sort([folio,primary,toll],null,"绍兴"),[toll,primary,folio]);
  assert.equal(primary.invoice.traj_date,"2026-12-28");
  assert.match(folio.invoice.pair_reason,/金额/);
  assert.equal(E.computeSummary([primary,folio,toll]).reimbursable_amount,393.52);
});
test("PDF绘制顺序错接税额时，以坐标行识别小写总额",()=>{
  const raw=hotel+" 税额 小写 ¥16.39 ¥289.52";
  const item=(str,x,y,width)=>({str,transform:[10,0,0,10,x,y],height:10,width});
  const layout=E.amountRows([item("小写",300,50,20),item("¥16.39",490,70,36),item("¥289.52",340,50,42),item("税额",440,70,20)]);
  assert.equal(meta(raw,name,"",layout).amount,289.52);
});
test("大写金额可独立恢复，大小写冲突不猜测",()=>{
  assert.equal(meta(hotel+" 价税合计(大写)贰佰捌拾玖元伍角贰分 税额：16.39").amount,289.52);
  let v=meta(hotel+" 价税合计(大写)贰佰捌拾玖元伍角贰分 (小写)¥288.52");
  assert.equal(v.amount,null); assert.match(v.amount_warning,/不同/);
  assert.equal(meta(hotel+" 价税合计(大写)壹仟零捌元零伍分").amount,1008.05);
});
test("缺少总额不能把税额和不含税合计当总金额；明确两项才可计算",()=>{
  let v=meta(hotel+" 项目 单价 金额 税率 税额 ¥16.39");
  assert.equal(v.amount,null); assert.match(v.amount_warning,/税额/);
  assert.equal(meta(hotel+" 不含税合计：273.13 税额合计：16.39").amount,289.52);
  assert.equal(meta(hotel+" 不含税合计：273.13 税额").amount,null);
  assert.equal(meta(hotel+" 价税合计：¥-289.52").amount,null);
});
test("水单金额与付款余额区别，陌生邮件金额不污染单票",()=>{
  assert.equal(meta("结账单 住宿消费 入住日期：2026-12-28 押金¥500.00 退还¥210.48 余额¥0.00","结账单.pdf").amount,null);
  assert.equal(meta(hotel+" 价税合计：289.52",name,"其他发票价税合计：16.39").amount,289.52);
  assert.equal(meta("通行费","苏A00000+20261228+104.00元.pdf").amount,104);
});
test("旧版错误非空金额也能修复；保留手动确认和修正前记录",()=>{
  const fresh=meta(hotel+" 价税合计：289.52");
  const old={amount:16.39};
  E.refreshAmountEvidence(old,fresh);
  assert.equal(old.amount,289.52); assert.equal(old.previous_amount,16.39); assert.equal(old.amount_version,E.AMOUNT_VERSION);
  old.amount=290;old.amount_manual=true;
  E.refreshAmountEvidence(old,fresh);assert.equal(old.amount,290);
  const ambiguous={amount:16.39};E.refreshAmountEvidence(ambiguous,meta(hotel+" 税额：16.39"));
  assert.equal(ambiguous.amount,null);assert.equal(ambiguous.previous_amount,16.39);
});
test("正式发票被命名为明细时不误判水单；真正的结账单仍为辅助凭证",()=>{
  assert.equal(meta(hotel+" 住宿明细 价税合计：289.52","房费明细.pdf").category,"hotel_invoice");
  assert.equal(meta("酒店结账单 关联发票号码："+id+" 入住日期：2026-12-28 房费合计：289.52","结账单.pdf").category,"hotel_folio");
});
test("金额无法确认，不自动按金额配对，也不计入报销总额",()=>{
  const primary={name,invoice:meta(hotel+" 税额：16.39")};
  const folio={name:"结账单",invoice:meta("酒店结账单 入住日期：2026-12-28 离店日期：2026-12-29 房费合计：289.52","结账单.pdf")};
  E.sortInvoicesByItinerary([folio,primary],"绍兴");
  assert.match(folio.invoice.route_review,/总金额待核对/);
  assert.equal(E.computeSummary([primary,folio]).reimbursable_amount,0);
  assert.match(E.validateInvoicesBeforeMerge([primary,folio]).issues.join(" "),/税额/);
});
test("同一行不含税及税额合计可用于交叉核对，冲突不填报",()=>{
  const row="合计 ¥273.13 ¥16.39";
  assert.equal(meta(hotel+" 税率 税额",name,"",row).amount,289.52);
  assert.equal(meta(hotel+" 价税合计289.50 税额",name,"",row+"\n小写 ¥289.50").amount,null);
  assert.equal(meta(hotel+" 单价 ¥16.39").amount,null);
});
test("住宿票面分类优先于邮件中其他发票线索",()=>{
 assert.equal(meta(hotel+" 价税合计：289.52",name,"本邮件另有中国石油加油费及通行费").category,"hotel_invoice");
 assert.equal(meta("结账单 入住日期：2026-12-28 离店日期：2026-12-29 房费合计：289.52","结账单.pdf","中国石油加油费").category,"hotel_folio");
});

const tollTitle="江苏省车辆通行费电子票据行程单";
const tollFile="江苏高速通行费电子票据行程单.pdf";
const tripHeader="序号 入口站 入口时间 出口站 出口时间 交易金额（元）";
const tripRow=(seq,n)=>seq+" 浙江某站 2026-10-03 17:15:12 江苏某站 2026-10-03 19:12:17 "+n;
test("高速行程单累计金额含括号单位，按坐标重建并核对交易金额，不重复报销",()=>{
 const layout=[tollTitle,"车牌号码 苏A00000 累计金额（元） 123.45 行程数量 1","发票代码 123456789012 发票号码 12345678 购方名称 某公司",tripHeader,tripRow(1,"123.45")].join("\n");
 const row=(str,x,y,width)=>({str,transform:[10,0,0,10,x,y],height:10,width});
 const summary=E.amountRows([row("行程数量",450,100,40),row("1",500,100,5),row("123.45",350,100,36),row("累计金额（元）",240,100,90),row("车牌号码",20,100,60),row("苏A00000",90,100,48)]);
 assert.match(summary,/累计金额（元） 123\.45 行程数量 1/);
 const v=meta(tollTitle+" 发票号码 12345678 累计金额（元）123.45行程数量1",tollFile,"",layout);
 assert.equal(v.category,"toll_itinerary");
 assert.equal(v.amount,123.45);
 assert.match(v.amount_source,/完整交易明细核对/);
 assert.equal(v.amount_warning,"");
 const main={name:"通行费.pdf",invoice:meta("高速公路通行费 开票日期：2026-10-03 价税合计：123.45","通行费.pdf")};
 assert.equal(E.computeSummary([main,{name:tollFile,invoice:v}]).reimbursable_amount,123.45);
});
test("多趟累计金额需与完整交易明细一致，缺行、冲突和负数不可猜测",()=>{
 const mk=(aggregate,rows,count=2)=>[tollTitle,aggregate+" 行程数量 "+count,tripHeader,...rows].join("\n");
 const row=[tripRow(1,"75.25"),tripRow(2,"48.20")];
 const both=mk("累计金额(元) 123.45",row);
 assert.equal(meta(both,tollFile,"",both).amount,123.45);
 const conflict=mk("累计金额（元） 123.44",row);
 assert.equal(meta(conflict,tollFile,"",conflict).amount,null);
 const full=mk("",row);
 assert.equal(meta(full,tollFile,"",full).amount,123.45);
 const partial=mk("",[row[0]]);
 assert.equal(meta(partial,tollFile,"",partial).amount,null);
 const minus=mk("累计金额(元) -123.45",row);
 assert.equal(meta(minus,tollFile,"",minus).amount,null);
 assert.equal(meta(tollTitle+" 累计金额(元)123.45",tollFile).amount,123.45);
});
test("V55仅重新核对旧高速行程单金额，保留V54酒店OCR已确认结果与手动金额",()=>{
 assert.equal(E.amountNeedsRefresh({category:"hotel_folio",amount_version:54,amount:480,amount_warning:"印章遮挡"}),false);
 assert.equal(E.amountNeedsRefresh({category:"toll_itinerary",amount_version:54,amount:null}),true);
 assert.equal(E.amountNeedsRefresh({category:"toll_itinerary",amount_version:54,amount:100,amount_manual:true}),false);
 assert.equal(E.amountNeedsRefresh({category:"toll_itinerary",amount_version:55,amount:123.45}),false);
 assert.equal(E.amountNeedsRefresh({category:"hotel_folio"}),true);
});
