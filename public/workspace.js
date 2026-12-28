// 排序、报销单与备份共用的数据规则。始终以行程上的规则快照为准。
(function (root) {
  const E = root.InvoiceEngine || require("./engine.js");
  const keys = Object.keys(E.CATEGORY_META);
  const categories = ["train","taxi","taxi_itinerary","toll","toll_itinerary","hotel_invoice","hotel_folio","other","fuel"];
  const builtins = [
    { name:"轨迹排序", mode:"route", order:categories },
    { name:"交通优先", mode:"category", order:categories },
    { name:"住宿优先", mode:"category", order:["hotel_invoice","hotel_folio", ...categories.filter(k=>!k.startsWith("hotel"))] },
    { name:"按日期排列", mode:"day", order:categories },
    { name:"金额从高到低", mode:"amount", order:categories }
  ];

  function sort(files, rule, destination) {
    if (!rule || rule.mode === "route") return E.sortInvoicesByItinerary(files, destination);
    const rank = k => rule.order.indexOf(k || "other");
    return [...files].sort((a,b) => {
      const x = a.invoice || {}, y = b.invoice || {};
      const day = (x.date || "9999").localeCompare(y.date || "9999");
      const time = (x.time || "99").localeCompare(y.time || "99");
      const cat = rank(x.category) - rank(y.category);
      const amount = (y.amount ?? -1) - (x.amount ?? -1);
      if (rule.mode === "day") return day || cat || time;
      if (rule.mode === "amount") return amount || day || time;
      return cat || (rule.mode === "categoryAmount" ? amount : 0) || day || time;
    });
  }

  function fromList(files) {
    const sequence = files.map(f=>f.invoice?.category).filter(k=>keys.includes(k));
    return {name:"",mode:"category",order:[...new Set([...sequence,...categories])]};
  }

  function number(text, name) {
    return E.readNumber(text,name).number;
  }

  const columns = {index:"序号",date:"日期",category:"费用类别",number:"发票号码",amount:"报销金额",name:"文件名",note:"备注"};
  const defaultForm = { title:"差旅费报销单",company:"",person:"",dept:"",columns:Object.keys(columns) };
  function report(trip, form) {
    const rows = [[form.title],[form.company,"部门",form.dept,"报销人",form.person],
      ["目的地",trip.destination,"出发日期",trip.start_date],form.columns.map(k=>columns[k])];
    trip.files.forEach((f,i)=>{
      const v=f.invoice || {};
      const aux=["hotel_folio","taxi_itinerary","toll_itinerary"].includes(v.category);
      const data={index:i+1,date:v.date,category:E.CATEGORY_META[v.category]?.label,
        number:v.number ? "\t"+v.number : "", amount:aux ? "" : v.amount?.toFixed(2),
        name:f.name,note:aux ? "辅助凭证，不计入合计" : v.amount == null ? "待补金额" : ""};
      rows.push(form.columns.map(k=>data[k]));
    });
    rows.push(["报销合计",E.computeSummary(trip.files).reimbursable_amount.toFixed(2)]);
    const cell = v => {
      let s=String(v ?? "");
      if (/^\s*[=+@-]/.test(s)) s="'"+s;
      return '"' + s.replace(/"/g,'""') + '"';
    };
    return "\uFEFF"+rows.map(r=>r.map(cell).join(",")).join("\r\n");
  }

  function validRule(r) {
    return r && typeof r.name==="string" && ["route","day","category","categoryAmount","amount"].includes(r.mode)
      && Array.isArray(r.order) && r.order.length===keys.length && keys.every(k=>r.order.includes(k));
  }

  // 邮箱授权码只在使用时解密到内存，密钥不可导出，备份不含邮箱配置。
  async function saveEmail(config) {
    let key=await E.dbGet("mail_key");
    if (!key) key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=new TextEncoder().encode(JSON.stringify(config));
    const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,bytes);
    await E.dbSetMany({mail_key:key,email_cfg:{iv,cipher}});
  }
  async function loadEmail() {
    const stored=await E.dbGet("email_cfg");
    if (!stored) return null;
    if (!stored.cipher) {
      await saveEmail(stored);
      return stored;
    }
    const key=await E.dbGet("mail_key");
    const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv:stored.iv},key,stored.cipher);
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  // A manually removed original is suppressed by exact SHA-256 only, never by filename/category.
  const normalizeDeletedHashes = values => [...new Set((Array.isArray(values) ? values : []).filter(v=>typeof v==="string" && /^[a-f0-9]{64}$/i.test(v)).map(v=>v.toLowerCase()))];
  function isDeletedEmail(source, hash, deleted) {
    return source==="email" && typeof hash==="string" && deleted.has(hash.toLowerCase());
  }
  function mergeDeletedHashes(current, incoming) {
    return normalizeDeletedHashes([...normalizeDeletedHashes(current),...normalizeDeletedHashes(incoming)]);
  }
  const legacyFields=["active_trip","parked","archived_trips","archived_hashes","archived_filenames","templates","report_form"];
  const fields=[...legacyFields,"deleted_invoice_hashes"];
  function references(data) {
    const refs=new Set();
    const trips=[...data.parked];
    if (data.active_trip) trips.push(data.active_trip);
    const check = (v) => { if (!v) throw new Error("备份格式不正确或数据不完整"); };
    check(Array.isArray(data.archived_hashes) && Array.isArray(data.archived_filenames)
      && Array.isArray(data.parked) && Array.isArray(data.archived_trips) && Array.isArray(data.templates));
    const ids=new Set();
    for (const t of [...trips,...data.archived_trips]) {
      check(typeof t.id==="string" && !ids.has(t.id) && typeof t.destination==="string" && typeof t.start_date==="string");
      ids.add(t.id);
    }
    for (const t of trips) {
      check(!t.buffer && Array.isArray(t.files) && (!t.rule || validRule(t.rule)));
      for (const f of t.files) {
        check(!f.buffer && typeof f.id==="string" && !refs.has(f.blob_key)
          && (!f.invoice?.date || typeof f.invoice.date==="string") && (!f.invoice?.time || typeof f.invoice.time==="string"));
        check(typeof f.name==="string" && Object.hasOwn(E.CATEGORY_META,f.invoice?.category)
          && (f.invoice.amount==null || Number.isFinite(f.invoice.amount)) && typeof f.blob_key==="string");
        refs.add(f.blob_key);
      }
    }
    for (const a of data.archived_trips) {
      check(!a.pdf_bytes && (!a.end_date || typeof a.end_date==="string") && (!a.numbers || Array.isArray(a.numbers)));
      check(Number.isFinite(a.reimbursable_amount) && Number.isInteger(a.file_count) && Number.isInteger(a.total_pages));
      if (a.file_count) { check(typeof a.pdf_blob_key==="string" && !!a.pdf_blob_key); refs.add(a.pdf_blob_key); }
    }
    check(data.report_form.columns.length && data.templates.every(validRule) && data.report_form.columns.every(k=>Object.hasOwn(columns,k)));
    for (const k of refs) check(/^(inv|arch)_[\w.-]+$/.test(k));
    return [...refs];
  }

  async function backup() {
    const zip=new JSZip();
    const data={};
    for (const key of fields) data[key]=await E.dbGet(key,key==="active_trip"?null:key==="report_form"?defaultForm:[]);
    const refs=references(data);
    const hashes=[];
    for (const [i,key] of refs.entries()) {
      const bytes=await E.blobGet(key);
      if (!bytes) throw new Error("有原件缺失，未生成备份");
      hashes.push(await E.sha256Hex(bytes));
      zip.file(i+".pdf",bytes);
    }
    zip.file("manifest.json",JSON.stringify({version:1,data,hashes}));
    return zip.generateAsync({type:"blob"});
  }

  async function restore(file) {
    const zip=await JSZip.loadAsync(file,{checkCRC32:true});
    const {version,data,hashes}=JSON.parse(await zip.file("manifest.json").async("string"));
    if (version!==1 || !legacyFields.every(k=>Object.hasOwn(data,k))) throw new Error("不支持此备份版本");
    // Older backups have no deletion history. Restore the invoice list but do not forget prior exclusions.
    data.deleted_invoice_hashes=mergeDeletedHashes(await E.dbGet("deleted_invoice_hashes",[]),data.deleted_invoice_hashes);
    const refs=references(data), blobs=new Map();
    for (const [i,key] of refs.entries()) {
      const bytes=await zip.file(i+".pdf").async("arraybuffer");
      if (await E.sha256Hex(bytes)!==hashes[i]) throw new Error("文件校验失败");
      blobs.set(key,bytes);
    }
    if (!confirm(`恢复 ${data.parked.length+Number(!!data.active_trip)} 个未封存行程、${data.archived_trips.length} 条归档和 ${data.templates.length} 个模板？将覆盖本机行程、归档和模板，保留邮箱。请先备份现有数据。`)) return false;
    const db=await E.openDB();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(["kv","blobs"],"readwrite");
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error || new Error("恢复已中止"));
      try {
        const bin=tx.objectStore("blobs");
        bin.clear();
        for (const [key,bytes] of blobs) bin.put(bytes,key);
        for (const key of fields) tx.objectStore("kv").put(data[key],key);
      } catch(e) { tx.abort(); reject(e); }
    });
    return true;
  }
  const api={builtins,sort,fromList,number,columns,defaultForm,report,validRule,saveEmail,loadEmail,backup,restore,normalizeDeletedHashes,isDeletedEmail,mergeDeletedHashes};
  if(typeof module!=="undefined") module.exports=api;
  else root.InvoiceWorkspace=api;
})(globalThis);
