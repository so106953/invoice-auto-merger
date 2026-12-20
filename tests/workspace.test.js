const test=require("node:test");
const assert=require("node:assert/strict");
const W=require("../public/workspace.js");
const E=require("../public/engine.js");
function files() {
  return [["fuel","2026-12-01",250],["hotel_invoice","2026-12-03",300],["taxi","2026-12-02",80],["hotel_folio","2026-12-03",300]]
    .map(([category,date,amount],i)=>({id:i,name:i+".pdf",invoice:{date,category,amount}}));
}
const ids=rows=>rows.map(f=>f.id);
test("未选择模板时按轨迹，水单跟酒店，油票最后",()=>{
  assert.deepEqual(ids(W.sort(files())),[2,1,3,0]);
  assert.deepEqual(ids(W.sort(files(),W.builtins[0])),[2,1,3,0]);
});
test("应用模板不污染默认规则或其他行程",()=>{
  const rows=files();
  assert.deepEqual(ids(W.sort(rows,W.builtins[2])),[1,3,2,0]);
  assert.deepEqual(ids(rows),[0,1,2,3]);
  assert.deepEqual(ids(W.sort(rows)),[2,1,3,0]);
  assert.deepEqual(ids(W.sort(rows,W.builtins[3])),[0,2,1,3]);
  assert.deepEqual(ids(W.sort(rows,W.builtins[4])),[1,3,0,2]);
});
test("从手排清单提取类别，保留未出现的类别，模板覆盖全部票种",()=>{
  const rule=W.fromList([files()[2],files()[0],files()[2]]);
  assert.deepEqual(rule.order.slice(0,2),["taxi","fuel"]);
  assert.ok(W.validRule(rule));
  assert.equal(rule.order.length,Object.keys(E.CATEGORY_META).length);
  assert.ok(!W.validRule({...rule,order:rule.order.slice(1)}));
});
test("长票号、传统发票代码与票号均作为文本处理",()=>{
  assert.equal(W.number("发票号码：00123456789012345678"),"00123456789012345678");
  assert.equal(W.number("发 票 代 码:123456789012 发票号码:12345678"),"123456789012-12345678");
  assert.equal(W.number("","dzfp_00123456789012345678_a.pdf"),"00123456789012345678");
  assert.equal(W.number("联系电话12345678"),"");
});
test("公司报销单采用实际清单次序，辅助凭证不计入金额",()=>{
  const trip={files:W.sort(files(),W.builtins[2]),destination:"上海"};
  const csv=W.report(trip,{...W.defaultForm,company:"公司",columns:["name","amount"]});
  assert.ok(csv.includes('"报销合计","630.00"'));
  assert.ok(csv.includes('"1.pdf","300.00"\r\n"3.pdf",""'));
  assert.ok(!csv.includes("发票号码"));
});
