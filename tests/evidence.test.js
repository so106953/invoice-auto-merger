const test=require('node:test');
const assert=require('node:assert/strict');
const E=require('../public/engine.js');
const doc=(text,name="票.pdf")=>({name,invoice:E.analyzeInvoiceMeta(text,name,"","绍兴")});
const sort=files=>E.sortInvoicesByItinerary(files,"绍兴");
const first="00123456789012345678", second="00987654321098765432";
const bill=(id,extra="")=>doc("酒店发票 发票号码："+id+" 开票日期：2026-10-05 房费合计：380.00 "+extra);
const folio=(extra="")=>doc("入住日期：2026-10-02 离店日期：2026-10-05 房费合计：380.00 "+extra,"水单.pdf");

test("票号以文本保留前导零，检查冲突、多个号码及非票号",()=>{
  assert.equal(E.readNumber("发 票 号 码：００１２３４５６７８\n９０１２３４５６７８","").number,first);
  assert.match(E.readNumber("发票号码："+first,"dzfp_"+second+".pdf").number_warning,/不同/);
  assert.equal(E.readNumber("发票号："+first+" 发票号码："+second,"").number,"");
  assert.equal(E.readNumber("确认码：12345678 电话：12345678 订单号："+first,"").number,"");
  assert.equal(E.readNumber("发票代码：0012345678 发票号：00112233","").number,"0012345678-00112233");
});
test("双栏名称、购销地址、税号与住宿地址分开",()=>{
  const v=bill(first,"购 名称：甲公司 销 名称：乙公司 买售方方信 统一社会信用代码/纳税人识别号：123456789012345678 信 统一社会信用代码/纳税人识别号：987654321098765432 购买方地址：苏州市某路12号；电话：12345678 销售方地址：浙江省绍兴市某街8号；电话：98765432 酒店地址：绍兴市某路2号").invoice;
  assert.deepEqual([v.buyer_name,v.seller_name,v.buyer_address,v.seller_address,v.hotel_address,v.buyer_tax,v.seller_tax],
    ["甲公司","乙公司","苏州市某路12号","浙江省绍兴市某街8号","绍兴市某路2号","123456789012345678","987654321098765432"]);
});
test("同日同额优先关联发票号码，附件不重复计票",()=>{
  const a=bill(first),b=bill(second),c=folio("关联发票号码："+second);
  sort([a,b,c]);
  assert.equal(c.invoice.number,"");
  assert.equal(c.invoice.reference_number,second);
  assert.equal(b.invoice.traj_date,"2026-10-02");
  assert.equal(a.invoice.traj_date,"");
  assert.equal(a.invoice.date,"2026-10-05");
  assert.match(a.invoice.route_review,/入住日期待核对/);
  assert.match(b.invoice.pair_reason,/发票号/);
  assert.equal(E.computeSummary([a,b,c]).reimbursable_amount,760);
  sort([a,c]); assert.match(c.invoice.route_review,/关联票号/);
});
test("同日同额用地址消歧，订单、税号及金额冲突禁止自动配对",()=>{
  const a=bill(first,"销售方地址：绍兴市某路1号"),b=bill(second,"销售方地址：绍兴市某路2号"),c=folio("酒店地址：绍兴市某路2号");
  sort([a,b,c]); assert.match(b.invoice.pair_reason,/地址/);
  for(const [key,x,y] of [["order_ref","AAA111","BBB111"],["seller_tax","111","222"],["amount",380,390]]){
    const main=bill(first),aux=folio("发票号码："+first);
    main.invoice[key]=x;aux.invoice[key]=y;
    sort([main,aux]);assert.match(aux.invoice.route_review,/主票/);
  }
});
test("同一主票多个候选水单不强配",()=>{
  const a=bill(first),b=folio(),c=folio();
  sort([a,b,c]);assert.match(b.invoice.route_review,/多份/); assert.match(c.invoice.route_review,/多份/);
});

test("住宿地址省名前缀可省略，门牌号冲突不能自动合并",()=>{
  const a=bill(first,"住宿地址：浙江省绍兴市某街11号");
  const b=folio("酒店地址：绍兴市某街11号");
  sort([a,b]); assert.match(b.invoice.pair_reason,/地址/);
  const c=folio("酒店地址：绍兴市某街12号");
  sort([a,c]); assert.match(c.invoice.route_review,/住宿地址不同/);
});
test("票面与文件名冲突不能凭金额自动归组",()=>{
  const a=doc("酒店发票 发票号码："+first+" 开票日期：2026-10-05 房费合计：380.00","dzfp_"+second+".pdf");
  const b=folio();
  sort([a,b]); assert.match(b.invoice.route_review,/票号需核对/);
  a.invoice.number_manual=true;
  sort([a,b]); assert.match(b.invoice.pair_reason,/金额/);
});

test("中石油正文链接单票字段兜底，原件优先",()=>{
  const mail="来源：中国石油加油发票 正文链接单票 发票号码：【26000000000000000001】 开票日期：【2026-12-28 08:50:07】 开票金额：【213.05】";
  const v=E.analyzeInvoiceMeta("","test.pdf",mail,"苏州");
  assert.equal(v.category,"fuel");
  assert.equal(v.number,"26000000000000000001");
  assert.match(v.number_source,/邮件正文/);
  assert.equal(v.date,"2026-12-28");
  assert.equal(v.amount,213.05);
  const actual=E.analyzeInvoiceMeta("发票号码：26000000000000000002 开票日期：2026-12-29 价税合计：214.50","test.pdf",mail,"苏州");
  assert.equal(actual.number,"26000000000000000002");assert.match(actual.number_warning,/不同/);
  assert.equal(actual.date,"2026-12-29");assert.equal(actual.amount,214.5);
});
