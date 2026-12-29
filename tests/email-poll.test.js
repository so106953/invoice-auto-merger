const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const src=fs.readFileSync(require("node:path").join(__dirname,"../public/app.js"),"utf8");
function parts(start,end) {
  const i=src.indexOf(start), j=src.indexOf(end,i+start.length);
  assert.ok(i>=0&&j>i);
  return src.slice(i,j);
}
const pollSource=parts("  function setupAutoEmailPoller()","  $(\"btn-test-email\")");
const normalizeSource=parts("  function normalizeEmailCfg(raw)","  function getEnabledEmailAccounts()");
function fixture(raw={poll_min:5,accounts:[{host:"imap.test",username:"synthetic@example.invalid",password:"test"}]}) {
  let time=1000000, scans=0, timer=null, canceled=0;
  const box={DEFAULT_POLL_MIN:1,POLL_POLICY_VERSION:1,Date:{now:()=>time},
    document:{visibilityState:"visible",body:{classList:{contains:()=>false}}},navigator:{onLine:true},
    activeTrip:{status:"active"},dialog:{open:false},autoPollTimer:null,lastAutoSyncTs:0,
    forceAutoSyncPending:false,isSyncingEmail:false,initialized:true,
    setInterval:(cb,ms)=>{assert.equal(ms,1000);timer=cb;return 1},
    clearInterval:()=>{timer=null;canceled++},
    busy:()=>!box.initialized||box.isSyncingEmail,
    getEnabledEmailAccounts:()=>box.cachedEmailCfg.accounts.filter(a=>a.enabled!==false&&a.host&&a.username&&a.password),
    syncEmail:async()=>{scans++;box.lastAutoSyncTs=time;box.forceAutoSyncPending=false;box.isSyncingEmail=true},
  };
  vm.createContext(box);vm.runInContext(normalizeSource+pollSource,box);
  box.cachedEmailCfg=box.normalizeEmailCfg(raw);
  return {box,get scans(){return scans},get canceled(){return canceled},finish(){box.isSyncingEmail=false},tick(ms){time+=ms;timer?.()}};
}
test("旧版5分钟配置迁移至1分钟，账号不变；用户后续自行选择频率/关闭仍保留",()=>{
 const f=fixture();
 assert.equal(f.box.cachedEmailCfg.poll_min,1);
 assert.equal(f.box.cachedEmailCfg.accounts[0].username,"synthetic@example.invalid");
 assert.equal(f.box.cachedEmailCfg.accounts[0].password,"test");
 assert.equal(f.box.normalizeEmailCfg({poll_min:0}).poll_min,0);
 assert.equal(f.box.normalizeEmailCfg({poll_min:3,poll_policy_version:1}).poll_min,3);
 assert.equal(f.box.normalizeEmailCfg(null).poll_min,1);
});
test("打开即同步，随后60秒一次，无提前扫描或重复定时器",()=>{
 const f=fixture();f.box.setupAutoEmailPoller();assert.equal(f.scans,1);f.finish();
 f.tick(59000);assert.equal(f.scans,1);f.tick(1000);assert.equal(f.scans,2);
 f.box.setupAutoEmailPoller();assert.equal(f.canceled,1);assert.equal(f.scans,2);
});
test("长同步期间不重入，完成后补扫；快速反复打开不重复",()=>{
 const f=fixture();f.box.setupAutoEmailPoller();f.tick(61000);f.box.maybeAutoSyncEmail(true);assert.equal(f.scans,1);
 f.finish();f.tick(1000);assert.equal(f.scans,2);f.finish();
 f.box.maybeAutoSyncEmail(true);assert.equal(f.scans,2);
});
test("后台和离线不发送请求，回前台和联网后立即补刷",()=>{
 const f=fixture();f.box.setupAutoEmailPoller();f.finish();
 f.box.document.visibilityState="hidden";f.tick(90000);assert.equal(f.scans,1);
 f.box.document.visibilityState="visible";f.box.maybeAutoSyncEmail(true);assert.equal(f.scans,2);f.finish();
 f.tick(10000);f.box.navigator.onLine=false;f.tick(60000);assert.equal(f.scans,2);
 f.box.navigator.onLine=true;f.box.maybeAutoSyncEmail(true);assert.equal(f.scans,3);
});
test("短暂进入后台后返回，不必等满1分钟；忙碌恢复或弹窗关闭后补扫",()=>{
 const f=fixture();f.box.setupAutoEmailPoller();f.finish();f.tick(10000);
 f.box.dialog.open=true;f.box.maybeAutoSyncEmail(true);assert.equal(f.scans,1);
 f.box.dialog.open=false;f.tick(1000);assert.equal(f.scans,2);
});
test("未设置账号、无活动行程、初始化期间及关闭自动刷新不扫描",()=>{
 const f=fixture();f.box.initialized=false;f.box.setupAutoEmailPoller();assert.equal(f.scans,0);
 f.box.initialized=true;f.box.activeTrip.status="scheduled";f.tick(1000);assert.equal(f.scans,0);
 f.box.activeTrip.status="active";f.box.cachedEmailCfg.accounts=[];f.tick(1000);assert.equal(f.scans,0);
 const d=fixture({poll_min:0,accounts:[{host:"x",username:"x",password:"x"}]});
 d.box.setupAutoEmailPoller();d.box.maybeAutoSyncEmail(true);assert.equal(d.scans,0);
});
test("首次扫描在恢复本地数据之后启动；前台监听与 PWA 版本一致",()=>{
 assert.match(src,/init\(\)\.then\(\(\)=>\{[\s\S]*?initializing=false;\s*setupAutoEmailPoller\(\)/);
 assert.match(src,/visibilitychange[\s\S]*?maybeAutoSyncEmail\(true\)/);
 const html=fs.readFileSync(require("node:path").join(__dirname,"../public/index.html"),"utf8");
 const sw=fs.readFileSync(require("node:path").join(__dirname,"../public/sw.js"),"utf8");
 assert.match(html,/value="1" selected/);assert.match(html,/app\.js\?v=55/);assert.match(sw,/invoice-webapp-v55/);
});
