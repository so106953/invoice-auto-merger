const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const E=require("../public/engine");
const src=fs.readFileSync(require("node:path").join(__dirname,"../public/app.js"),"utf8");
function chunk(a,b){return src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1))}
test("识别常见HEIC容器，不将AVIF或MP4当作HEIC",()=>{
  const bytes=(brand,compat)=>{const b=Buffer.alloc(24);b.writeUInt32BE(24);b.write("ftyp",4);b.write(brand,8);b.write(compat,16);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};
  assert.equal(E.detectFileMagic(bytes("heic","mif1")),"heic");
  assert.equal(E.detectFileMagic(bytes("mif1","heic")),"heic");
  assert.equal(E.detectFileMagic(bytes("avif","mif1")),"unknown");
  assert.equal(E.detectFileMagic(bytes("mp42","isom")),"unknown");
});
test("忙碌时手动文件进入队列，停止忙碌后按顺序上传，不丢选中的文件",async()=>{
 const saved=[],notices=[];let timer;
 const ctx={pendingManualImports:[{list:["first"],tripId:"t"},{list:["second"],tripId:"t"}],activeTrip:{id:"t"},importQueueTimer:null,importing:false,locked:true,
 busy:()=>ctx.locked||ctx.importing,toast:m=>notices.push(m),scheduleScanRecovery:()=>{},importFiles:async files=>saved.push(...files),clearTimeout:()=>{},setTimeout:cb=>{timer=cb;return 1}};
 vm.createContext(ctx);vm.runInContext(chunk("  async function drainManualImports()","  async function importFiles(list)"),ctx);
 await ctx.drainManualImports();assert.equal(ctx.pendingManualImports.length,2);assert.deepEqual(saved,[]);
 ctx.locked=false;await timer();await new Promise(r=>setImmediate(r));
 assert.deepEqual(saved,["first","second"]);assert.equal(ctx.importing,false);
 ctx.pendingManualImports.push({list:["wrong"],tripId:"previous"});await ctx.drainManualImports();
 assert.deepEqual(saved,["first","second"]);assert.match(notices.at(-1),/行程已变更/);
});
test("一个损坏文件不阻止后续有效PDF；失败提示明确",async()=>{
 const seen=[],messages=[];
 const ctx={E:{cleanMaybeEncodedName:n=>n,detectFileMagic:b=>b.kind},toast:m=>messages.push(m),addPdfBuffers:async entries=>{seen.push(...entries);return{added:entries.length,updated:0}}};
 vm.createContext(ctx);vm.runInContext(chunk("  async function importFiles(list)","  $(\"btn-resort\")"),ctx);
 await ctx.importFiles([{name:"坏文件.pdf",arrayBuffer:async()=>{throw Error("读取失败")}},{name:"水单.pdf",arrayBuffer:async()=>({kind:"pdf"})}]);
 assert.equal(seen.length,1);assert.equal(seen[0].name,"水单.pdf");assert.match(messages.at(-1),/已保存 1 份；1 个文件未导入/);
});
test("保存原件不等待OCR，原件保存后再后台识别；待识别文件不因分类筛选隐藏",()=>{
 const add=chunk("  async function addPdfBuffers","  async function loadAllTripBuffers");
 assert.match(add,/extractPdfTextInBrowser\(item.buffer, \{ allowOcr: false, filename:item.name \}\)/);
 assert.match(add,/await saveBlobData[\s\S]*?await persistState[\s\S]*?scheduleScanRecovery/);
 assert.match(add,/原件已保存，(?:正在)?等待图片文字识别/);
 assert.match(add,/source==="manual"[^\n]*invoice-search[^\n]*isInvoiceListCollapsed=false/);
});
