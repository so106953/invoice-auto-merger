const test=require("node:test");
const assert=require("node:assert/strict");
require("../public/city-skyline.js");
const E=require("../public/engine.js");
const W=require("../public/workspace.js");
function doc(name,body) {
  return {name,invoice:E.analyzeInvoiceMeta(body,name,"","上海")};
}
const sort=rows=>W.sort(rows,null,"上海");
test("补开票按行程单实际时间，水单按入住日，油票最后",()=>{
  const taxi=doc("打车","打⻋发票 开票⽇期：2026年12⽉09⽇ 价税合计：68.00");
  const ride=doc("行程单","滴滴出⾏⾏程单 上⻋时间：2026-12-03 14:15 下⻋地点：上海全季酒店 实付⾦额：68.00");
  const hotel=doc("酒店","上海全季酒店 住宿服务 开票日期：2026-12-08 房费合计300.00");
  const stay=doc("水单","上海全季酒店 ⽔单 ⼊住⽇期：2026年12⽉03⽇ 离店⽇期：2026年12⽉04⽇ 房费合计300.00");
  const train=doc("高铁","铁路电⼦客票 出发站：上海虹桥 到达站：北京南 乘⻋⽇期：2026年12⽉04⽇ 发⻋时间：12:00");
  const fuel=doc("油票","开票日期：2026-12-01");
  const rows=sort([train,stay,taxi,fuel,hotel,ride]);
  assert.deepEqual(rows.map(f=>f.name),["打车","行程单","酒店","水单","高铁","油票"]);
  assert.equal(taxi.invoice.traj_date,"2026-12-03");
  assert.equal(taxi.invoice.traj_time,"14:15");
  assert.equal(taxi.invoice.date,"2026-12-09");
  assert.equal(hotel.invoice.traj_date,"2026-12-03");
  assert.equal(stay.invoice.checkout_date,"2026-12-04");
  assert.equal(train.invoice.traj_place,"上海 → 北京");
  assert.match(train.invoice.traj_reason,/离开目的地/);
  assert.equal(E.computeSummary(rows).reimbursable_amount,368);
});
test("同日无时刻按目的地推断方向，明确时刻优先",()=>{
  const back=doc("A","铁路电子客票 上海虹桥→北京南 乘车日期：2026-12-05");
  const out=doc("Z","铁路电子客票 北京南→上海虹桥 乘车日期：2026-12-05");
  assert.equal(sort([back,out])[0],out);
  assert.equal(W.sort([back,out],null,"北京")[0],back);
  back.invoice.travel_time="07:20";
  out.invoice.travel_time="18:20";
  assert.equal(sort([out,back])[0],back);
});
test("同额酒店用城市区分，城市冲突时不强行配对",()=>{
  const other=doc("杭州酒店","杭州酒店 房费合计：200.00 开票日期：2026-12-05");
  const local=doc("上海酒店","上海酒店 房费合计：200.00 开票日期：2026-12-05");
  const stay=doc("上海水单","入住日期：2026-12-03 房费合计：200.00");
  sort([other,stay,local]);
  assert.equal(local.invoice.traj_date,"2026-12-03");
  assert.match(other.invoice.route_review,/目的地/);
  sort([other,stay]);
  assert.match(stay.invoice.route_review,/主票/);
});
test("同分不配对，订单号消歧，保留手动日期",()=>{
  const a=doc("甲","打车 开票日期：2026-12-05 价税合计：68.00");
  const b=doc("乙","打车 开票日期：2026-12-05 价税合计：68.00");
  const c=doc("行程单","滴滴出行行程单 2026-12-02 16:00 2026-12-02 08:20 实付金额：68.00");
  sort([a,b,c]);
  assert.match(c.invoice.route_review,/主票/);
  a.invoice.order_ref=c.invoice.order_ref="ABC1234";
  sort([a,b,c]);
  assert.equal(a.invoice.traj_time,"08:20");
  a.invoice.date_manual=true;
  a.invoice.date="2026-12-04";
  sort([a,b,c]);
  assert.equal(c.invoice.traj_date,"2026-12-04");
});
test("铁路票无日期标签时区分乘车时间和补开发票时间",()=>{
  const ticket=doc("铁路电子客票","铁路电子客票 北京南→上海虹桥 2026-12-03 8:10 开票时间：2026-12-09 11:00");
  sort([ticket]);
  assert.equal(ticket.invoice.traj_date,"2026-12-03");
  assert.equal(ticket.invoice.traj_time,"08:10");
  assert.equal(ticket.invoice.issue_date,"2026-12-09");
  assert.equal(ticket.invoice.traj_place,"北京 → 上海");
});

test("购方名称、地址和文件名不能作为住宿城市",()=>{
  const hotel=doc("dzfp_苏州某公司_20261225.pdf","酒店发票 购买方名称：苏州某公司 购买方地址：苏州市工业园区 开票日期：2026-12-25 房费合计：1316.00");
  W.sort([hotel],null,"浙江");
  assert.equal(hotel.invoice.city,"");
  assert.equal(hotel.invoice.traj_place,"");
  assert.match(hotel.invoice.route_review,/住宿城市待确认/);
  const stay=doc("结账单","酒店水单 酒店地址：浙江省杭州市西湖区 入住日期：2026-12-21 离店日期：2026-12-25 房费合计：1316.00");
  W.sort([stay,hotel],null,"浙江");
  assert.equal(hotel.invoice.traj_place,"杭州");
  assert.equal(hotel.invoice.traj_date,"2026-12-21");
  assert.equal(hotel.invoice.route_review,undefined);
  W.sort([stay,hotel],null,"江苏省");
  assert.match(hotel.invoice.route_review,/杭州.*江苏/);
});
test("销方注册地只作线索，水单城市优先",()=>{
  const hotel=doc("酒店发票","住宿服务 销售方名称：苏州某公司 开票日期：2026-12-25 房费合计：300.00");
  const stay=doc("水单","入住日期：2026-12-21 住宿城市：宁波市 房费合计：300.00");
  W.sort([hotel],null,"浙江");
  assert.match(hotel.invoice.route_review,/待确认/);
  W.sort([hotel,stay],null,"浙江省");
  assert.equal(hotel.invoice.traj_place,"宁波");
  assert.equal(hotel.invoice.route_review,undefined);
});
test("旧版猜出的城市失效，保留手工日期",()=>{
  const hotel=doc("酒店","酒店发票 开票日期：2026-12-25");
  Object.assign(hotel.invoice,{city:"苏州",route_version:38,date_manual:true,date:"2026-12-21"});
  W.sort([hotel],null,"浙江");
  assert.equal(hotel.invoice.traj_date,"2026-12-21");
  assert.equal(hotel.invoice.traj_place,"");
  assert.match(hotel.invoice.route_review,/待确认/);
});

test("绍兴销方与浙江行程相符，注明来源，水单仍按入住日随主票",()=>{
  const hotel=doc("dzfp_苏州某公司.pdf","酒店发票 购买方名称：苏州某公司 销售方名称：绍兴某酒店有限公司 开票日期：2026-12-25 房费合计：1316.00");
  const stay=doc("结账单","酒店水单 入住日期：2026-12-21 离店日期：2026-12-25 房费合计：1316.00");
  const go=doc("通行费","高速通行费 入口站：江苏 出口站：浙江 通行时间：2026-12-21 09:37");
  const back=doc("高速通行费行程单","高速通行费行程单 入口站：浙江 出口站：交易时间：2026-12-25 17:43");
  assert.equal(back.invoice.arrival,"");
  back.invoice.arrival="交易";
  for(const dest of ["浙江","绍兴市","浙江省绍兴市",""]){
    const rows=W.sort([back,stay,go,hotel],null,dest);
    assert.deepEqual(rows,[go,hotel,stay,back]);
    assert.equal(hotel.invoice.traj_place,"绍兴（据销方推断）");
    assert.equal(stay.invoice.traj_place,hotel.invoice.traj_place);
    assert.equal(hotel.invoice.route_review,undefined);
    assert.equal(hotel.invoice.traj_date,"2026-12-21");
    assert.equal(back.invoice.traj_place,"浙江");
    assert.equal(back.invoice.traj_time,"17:43");
  }
  W.sort([hotel,stay],null,"杭州");
  assert.match(hotel.invoice.route_review,/待确认/);
  stay.invoice.city="宁波";
  W.sort([hotel,stay],null,"浙江");
  assert.equal(hotel.invoice.traj_place,"宁波");
});

test("水单标题品牌在前、商圈中英混排时直接提取城市，优先于销方",()=>{
  const hotel=doc("酒店发票","住宿服务 销售方名称：苏州某公司 开票日期：2026-11-05 房费合计：300.00");
  const stay=doc("结账单","全 季 绍 兴 某区 A广场酒店 结账单 入住日期：2026-11-01 离店日期：2026-11-05 房费合计：300.00");
  W.sort([hotel,stay],null,"绍兴");
  assert.equal(stay.invoice.city_source,"水单酒店名称");
  assert.equal(stay.invoice.city,"绍兴");
  assert.equal(hotel.invoice.traj_place,"绍兴");
  assert.equal(hotel.invoice.route_review,undefined);
  assert.equal(hotel.invoice.traj_date,"2026-11-01");
  assert.equal(doc("水单","结账单 入住日期：2026-11-01 购买方名称：全季苏州某酒店").invoice.city,"");
});
