(() => {
  const E = window.InvoiceEngine;
  const $ = (id) => document.getElementById(id);

  let swRegistration = null;
  let reloadingForUpdate = false;

  // 配置 pdf.js worker 与 PWA 自动更新检测（解决主屏幕 App 收不到更新的问题）
  window.addEventListener("load", async () => {
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "/vendor/pdf.worker.min.js?v=60";
    }
    if ("serviceWorker" in navigator) {
      const hadController=Boolean(navigator.serviceWorker.controller);
      try {
        swRegistration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
        swRegistration.update().catch(() => {});
        // 首次安装服务工作线程不刷新，防止弱网时重复加载。已有行程操作中也不打断。
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (reloadingForUpdate || busy() || !hadController) return;
          reloadingForUpdate = true;
          window.location.reload();
        });
      } catch (_) {}
    }
  });

  // 每次从后台切回前台时：1. 检查 Web App 新版本；2. 立即补刷（短时间内已扫描或正在扫描则不重复）
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (swRegistration) swRegistration.update().catch(() => {});
      maybeAutoSyncEmail(true);
    }
  });
  // Safari/PWA 恢复了历史页面或网络后也补刷。
  window.addEventListener("pageshow", (e) => { if (e.persisted) maybeAutoSyncEmail(true); });
  window.addEventListener("online", () => maybeAutoSyncEmail(true));

  const CAT_OPTS = Object.entries(E.CATEGORY_META).map(([k, v]) => ({
    value: k,
    label: v.label,
  }));

  let activeTrip = null;
  let archivedTrips = [];
  let cachedEmailCfg = null;
  let autoPollTimer = null;
  let lastAutoSyncTs = 0;
  let forceAutoSyncPending = false;
  const DEFAULT_POLL_MIN = 1;
  const POLL_POLICY_VERSION = 1;
  let isSyncingEmail = false;
  let previewDownloadPayload = null;
  let currentPreviewBlobUrl = null;
  let latestMerged = null; // { bytes, name, totalPages, sizeText }
  const blobCache = new Map(); // blob_key -> ArrayBuffer / Uint8Array
  let archivedHashes = new Set(); // 已封存历史行程的全部发票 SHA-256，防止新行程重复扫入旧邮件
  let deletedInvoiceHashes = new Set(); // 本机已主动删除原件，跨行程、刷新和重新打开均保留
  let archivedFileNames = new Set(); // 兼容 v26 前已封存行程（从历史 CSV 还原文件名防重复扫入）

  function rebuildArchivedIndex() {
    for (const a of archivedTrips || []) {
      if (Array.isArray(a.file_hashes)) {
        a.file_hashes.forEach((h) => { if (h) archivedHashes.add(h); });
      }
      if (Array.isArray(a.file_names)) {
        a.file_names.forEach((n) => { if (n) archivedFileNames.add(n); });
      } else if (a.csv_text) {
        // 兼容旧封存记录：从报销明细 CSV 第 7 列提取文件名
        const lines = String(a.csv_text).split(/\r?\n/).slice(1);
        for (const ln of lines) {
          const cols = ln.match(/"((?:""|[^"])*)"/g);
          if (cols && cols.length >= 7) {
            const fn = cols[6].slice(1, -1).replace(/""/g, '"').trim();
            if (fn) archivedFileNames.add(fn);
          }
        }
      }
    }
  }

  function localTodayStr() {
    return E.formatLocalDateYMD(new Date());
  }

  function invalidateMerged() {
    if (!latestMerged) return;
    latestMerged = null;
    renderMergedReadyCard();
  }

  async function withBusyButton(btn, busyText, fn) {
    if (!btn) return fn();
    if (btn.disabled) return;
    const orig = btn.innerHTML;
    btn.disabled = true;
    if (busyText) btn.textContent = busyText;
    try {
      return await fn();
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  }

  async function saveBlobData(key, data) {
    if (!key || !data) return;
    blobCache.set(key, data);
    await E.blobSet(key, data);
  }

  async function loadBlobData(key) {
    if (!key) return null;
    if (blobCache.has(key)) return blobCache.get(key);
    const data = await E.blobGet(key);
    if (data) blobCache.set(key, data);
    return data;
  }

  async function getFileBuffer(rec) {
    if (!rec) return null;
    if (rec.buffer) return rec.buffer;
    const key = rec.blob_key || (rec.sha256 ? `inv_${rec.sha256}` : "");
    return loadBlobData(key);
  }

  async function getArchivePdfBytes(arch) {
    if (!arch) return null;
    if (arch.pdf_bytes) return arch.pdf_bytes;
    const key = arch.pdf_blob_key || "";
    return loadBlobData(key);
  }

  function formatBytes(n) {
    if (!n) return "0 B";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  async function sharePdfFile(bytes, filename) {
    try {
      const file = new File([bytes], filename, { type: "application/pdf" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: filename, files: [file] });
        return true;
      }
    } catch (err) {
      if (err && err.name === "AbortError") return true;
    }
    downloadBlob(bytes, filename, "application/pdf");
    return false;
  }

  function renderMergedReadyCard() {
    const box = $("merged-ready-card");
    if (!box) return;
    if (!latestMerged || !activeTrip) {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");
    box.innerHTML = `
      <div class="merged-ready-title">原版无损合并已完成：${esc(latestMerged.name)}</div>
      <div class="merged-ready-sub">共 ${latestMerged.totalPages} 页 · 原版体积 ${esc(latestMerged.sizeText)} · 零压缩零重绘</div>
      <div class="merged-ready-actions">
        <button id="btn-dl-merged-file" class="btn btn-primary btn-sm">下载合并后文件</button>
        <button id="btn-open-merged-raw" class="btn btn-secondary btn-sm">打开原文件预览</button>
        <button id="btn-share-merged-file" class="btn btn-secondary btn-sm">分享/存文件</button>
        <button id="btn-dl-merged-csv" class="btn btn-secondary btn-sm">导出明细 CSV</button>
      </div>
    `;
    $("btn-dl-merged-file").addEventListener("click", () => {
      downloadBlob(latestMerged.bytes, latestMerged.name, "application/pdf");
      toast("已开始下载原版合并 PDF");
    });
    $("btn-open-merged-raw").addEventListener("click", () => {
      openPdfPreview(latestMerged.bytes, latestMerged.name, latestMerged.name);
    });
    $("btn-share-merged-file").addEventListener("click", () => {
      sharePdfFile(latestMerged.bytes, latestMerged.name);
    });
    $("btn-dl-merged-csv").addEventListener("click", () => {
      const csvText = E.buildReimbursementCsv(activeTrip.files || []);
      const csvName = `${activeTrip.start_date}_${activeTrip.destination}出差_报销明细.csv`;
      downloadBlob(csvText, csvName, "text/csv;charset=utf-8");
      toast("已导出报销明细 CSV");
    });
  }

  function updateNotifyStatusUI() {
    const el = $("notify-status-text");
    const btn = $("btn-enable-notify");
    if (!el || !btn) return;
    if (!("Notification" in window)) {
      el.textContent = "当前浏览器不支持系统通知（iPhone 请先点击「添加到主屏幕」后从桌面打开再开启）。";
      return;
    }
    if (Notification.permission === "granted") {
      btn.textContent = "系统通知已开启";
      el.textContent = "已授权系统通知：有新邮件发票归档或行程封存时会自动弹窗提醒。";
    } else if (Notification.permission === "denied") {
      btn.textContent = "🔕 通知已被拦截";
      el.textContent = "请在手机系统设置中允许本应用发送通知。";
    } else {
      btn.textContent = "开启系统通知";
      el.textContent = "尚未开启系统通知，点击上方按钮即可授权。";
    }
  }

  async function sendAppNotification(title, body) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      if (swRegistration && swRegistration.showNotification) {
        await swRegistration.showNotification(title, {
          body,
          icon: "/icon-192.png",
          badge: "/icon-192.png",
          tag: "invoice-merger-notify",
        });
      } else {
        new Notification(title, { body, icon: "/icon-192.png" });
      }
    } catch (_) {}
  }

  // 预览原版 PDF（仅预览渲染，100% 不改动原版 PDF 二进制；支持双指手势放大缩小 + 双击缩放 + 系统直开原文件）
  async function openPdfPreview(bufferOrBytes, title, downloadName = "") {
    if (currentPreviewBlobUrl) {
      URL.revokeObjectURL(currentPreviewBlobUrl);
      currentPreviewBlobUrl = null;
    }
    const rawBytes = bufferOrBytes instanceof Uint8Array ? bufferOrBytes : new Uint8Array(bufferOrBytes);
    const blob = new Blob([rawBytes], { type: "application/pdf" });
    currentPreviewBlobUrl = URL.createObjectURL(blob);

    const modal = $("preview-modal");
    const pagesBox = $("preview-pages");
    const dlBtn = $("btn-preview-download");
    $("preview-title").textContent = title || "原版 PDF 预览";
    $("preview-sub").textContent = `原版 PDF 文件 · ${formatBytes(blob.size)}（支持双指手势缩放，原文件无损）`;

    if (downloadName) {
      previewDownloadPayload = { bytes: bufferOrBytes, name: downloadName };
      dlBtn.classList.remove("hidden");
    } else {
      previewDownloadPayload = null;
      dlBtn.classList.add("hidden");
    }

    pagesBox.style.padding = "0";
    pagesBox.innerHTML = `
      <div style="width:100%;padding:8px 12px;background:#153d32;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;position:sticky;top:0;z-index:5;">
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" id="pv-zoom-out" class="btn btn-sm btn-secondary" style="padding:4px 10px;">－</button>
          <button type="button" id="pv-zoom-reset" class="btn btn-sm btn-secondary" style="padding:4px 9px;min-width:54px;">100%</button>
          <button type="button" id="pv-zoom-in" class="btn btn-sm btn-secondary" style="padding:4px 10px;">＋</button>
        </div>
        <a href="${currentPreviewBlobUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-primary" style="text-decoration:none;">系统打开原文件</a>
      </div>
      <div id="pv-viewport" style="width:100%;flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 10px 36px;touch-action:pan-x pan-y;">
        <div id="pv-stage" style="width:100%;max-width:680px;margin:0 auto;display:flex;flex-direction:column;gap:14px;transform-origin:top left;">
          <div class="empty-inline" style="color:#cbd5e1;">正在加载高清预览（原文件零改动）...</div>
        </div>
      </div>
    `;
    modal.classList.remove("hidden");

    const stage = $("pv-stage");
    const zoomResetBtn = $("pv-zoom-reset");
    let zoomScale = 1;
    const applyZoom = (next) => {
      zoomScale = Math.min(3.5, Math.max(0.7, Math.round(next * 100) / 100));
      stage.style.width = `${Math.round(zoomScale * 100)}%`;
      if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round(zoomScale * 100)}%`;
    };

    $("pv-zoom-out").addEventListener("click", () => applyZoom(zoomScale - 0.25));
    $("pv-zoom-in").addEventListener("click", () => applyZoom(zoomScale + 0.25));
    zoomResetBtn.addEventListener("click", () => applyZoom(1));

    // 双指捏合手势缩放 + 双击快速放大/还原
    const vpEl = $("pv-viewport");
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let lastTapTs = 0;
    vpEl.addEventListener("touchstart", (e) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDist = Math.hypot(dx, dy);
        pinchStartScale = zoomScale;
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lastTapTs < 280) {
          applyZoom(zoomScale > 1.2 ? 1 : 2);
          lastTapTs = 0;
        } else {
          lastTapTs = now;
        }
      }
    }, { passive: true });
    vpEl.addEventListener("touchmove", (e) => {
      if (e.touches.length === 2 && pinchStartDist > 10) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        applyZoom(pinchStartScale * (dist / pinchStartDist));
      }
    }, { passive: false });
    vpEl.addEventListener("touchend", () => { pinchStartDist = 0; });

    // 使用 pdf.js 逐页高清渲染（不裁剪边缘，完整展示全部页面；若不可用则回退原生 iframe）
    if (window.pdfjsLib) {
      try {
        if (window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            "/vendor/pdf.worker.min.js?v=60";
        }
        const pdf = await window.pdfjsLib.getDocument({
          data: rawBytes.slice(0),
          cMapUrl: new URL("/vendor/pdfjs-data/cmaps/",location.href).href,
          cMapPacked: true,
          standardFontDataUrl: new URL("/vendor/pdfjs-data/standard_fonts/",location.href).href,
        }).promise;
        $("preview-sub").textContent = `原版 PDF · 共 ${pdf.numPages} 页 · ${formatBytes(blob.size)}（双指可放大缩小，原文件无损）`;
        stage.innerHTML = "";
        const dpr = Math.min(window.devicePixelRatio || 2, 2.5);
        for (let p = 1; p <= pdf.numPages; p++) {
          const page = await pdf.getPage(p);
          const baseVp = page.getViewport({ scale: 1 });
          const renderScale = Math.min(2.4, (720 / Math.max(300, baseVp.width)) * dpr);
          const vp = page.getViewport({ scale: renderScale });
          const wrap = document.createElement("div");
          wrap.className = "preview-page-wrap";
          const label = document.createElement("div");
          label.className = "preview-page-label";
          label.textContent = `第 ${p} / ${pdf.numPages} 页`;
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(vp.width);
          canvas.height = Math.round(vp.height);
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          wrap.appendChild(label);
          wrap.appendChild(canvas);
          stage.appendChild(wrap);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
        }
        return;
      } catch (_) {}
    }
    stage.innerHTML = `<iframe class="native-pdf-frame" style="min-height:78vh;" src="${currentPreviewBlobUrl}#view=FitH" title="原版PDF预览"></iframe>`;
  }

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), /未导入|导入失败|已接收文件/.test(msg)?8000:2800);
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function downloadBlob(bytes, filename, mime) {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const W = window.InvoiceWorkspace;
  let parked = [], templates = [], reportForm = W.defaultForm;
  let managing = false, initializing = true, undo = null;
  const busy = (ignoreUploadQueue=false) => initializing || managing || importing || archiving || isSyncingEmail || (!ignoreUploadQueue && pendingManualImports.length>0) ||
    ["btn-resort","btn-merge-export","btn-preview-merged"].some(id => $(id).disabled);

  function sortCurrent() {
    if (activeTrip.rule || activeTrip.manual_order_locked) {
      // 仍计算行程跨度，但不改变手动或模板顺序。
      E.sortInvoicesByItinerary(activeTrip.files,activeTrip.destination);
    }
    if (!activeTrip.manual_order_locked) activeTrip.files = W.sort(activeTrip.files, activeTrip.rule, activeTrip.destination);
  }
  function rememberOrder() {
    undo = { ids: activeTrip.files.map(f => f.id), rule: activeTrip.rule, manual: activeTrip.manual_order_locked };
  }
  $("undo-sort").onclick = async () => {
    if (!undo || busy()) return;
    const map = new Map(activeTrip.files.map(f=>[f.id,f]));
    activeTrip.files = undo.ids.map(id=>map.get(id)).filter(Boolean);
    activeTrip.rule = undo.rule;
    activeTrip.manual_order_locked = undo.manual;
    if (!activeTrip.manual_order_locked && !activeTrip.rule) E.sortInvoicesByItinerary(activeTrip.files,activeTrip.destination);
    undo = null;
    invalidateMerged();
    await persistState();
    renderTrip();
  };

  function renderSwitcher() {
    const all = [activeTrip,...parked].filter(Boolean);
    $("switcher").classList.toggle("hidden", !all.length);
    $("new-trip").hidden = !activeTrip;
    $("trip-select").replaceChildren();
    if (!activeTrip) $("trip-select").add(new Option("返回已有行程…",""));
    for (const trip of all) $("trip-select").add(new Option(
      trip.destination + " · " + trip.start_date + " · " + trip.files.length + " 张", trip.id));
  }
  async function switchTrip(id) {
    if (busy() || document.body.classList.contains("is-reordering")) {
      renderSwitcher();
      return toast("请等待当前操作完成");
    }
    const before = activeTrip, others = parked;
    managing = true;
    try {
      const all = [activeTrip,...parked].filter(Boolean);
      activeTrip = all.find(t=>t.id===id) || null;
      parked = all.filter(t=>t!==activeTrip);
      if (activeTrip) sortCurrent();
      await persistState();
      undo = null;
      invalidateMerged();
      $("invoice-search").value = "";
      isInvoiceListCollapsed = false;
      renderTrip();
      window.scrollTo(0,0);
      if (!activeTrip) $("cmd-input").focus();
    } catch {
      activeTrip = before;
      parked = others;
      renderSwitcher();
      toast("切换失败，请检查可用存储空间");
    } finally { managing = false; }
  }
  $("new-trip").onclick = () => switchTrip("");
  $("trip-select").onchange = e => switchTrip(e.target.value);

  // 对比当前行程、其他未结行程和历史归档。仅提示，不自动删除同号文件。
  const isAttachment=v=>["hotel_folio","toll_itinerary","taxi_itinerary"].includes(v?.category);
  function duplicateHints() {
    const seen = new Map(), hints = new Map();
    for (const a of archivedTrips) for (const n of a.numbers || []) seen.set(n, a.destination+"归档");
    for (const t of parked) for (const f of t.files) if (!isAttachment(f.invoice) && f.invoice?.number) seen.set(f.invoice.number,t.destination+"行程");
    for (const [i,f] of activeTrip.files.entries()) {
      const n = f.invoice?.number;
      if (!n || isAttachment(f.invoice)) continue;
      if (seen.has(n)) hints.set(f.id,"与"+seen.get(n)+"票号相同，请核对");
      else seen.set(n,"第 "+(i+1)+" 张");
    }
    return hints;
  }

  const dialog = $("sort-dialog");
  let draft, choices;
  document.querySelectorAll("dialog .close").forEach(b=>b.onclick=()=>b.closest("dialog").close());
  function evidencePanel(inv) {
    const rows=[
      ["票号来源",inv.number_manual?"手动核对":inv.number_source],
      ["关联发票号",inv.reference_number],["文件名票号",inv.file_number!==inv.number && inv.file_number],
      ["开票日期",inv.issue_date],["购买方",inv.buyer_name],["购方税号",inv.buyer_tax],
      ["购方地址",inv.buyer_address],["销售方",inv.seller_name],["销方税号",inv.seller_tax],
      ["销方地址",inv.seller_address],["酒店名称",inv.hotel_name],["住宿地址",inv.hotel_address],
      ["城市来源",inv.city_source],["入住日期",inv.checkin_date],["离店日期",inv.checkout_date],
      ["订单号",inv.order_ref],["确认码",inv.confirmation],["配对依据",inv.pair_reason],["金额来源",inv.amount_source],["OCR说明",inv.ocr_error],["修正前金额",Number.isFinite(inv.previous_amount)?"¥"+inv.previous_amount.toFixed(2):""]
    ].filter(([,value])=>value);
    const warning=(inv.category_warning && !inv.category_manual?'<div class="date-note">'+esc(inv.category_warning)+'</div>':"")+(inv.number_warning && !inv.number_manual?'<div class="date-note">'+esc(inv.number_warning)+'</div>':"")+
      (inv.amount_warning && !inv.amount_manual?'<div class="date-note">'+esc(inv.amount_warning)+'</div>':"");
    if(!rows.length) return warning;
    return warning+'<details class="evidence"><summary>识别详情与配对依据</summary><dl>'+
      rows.map(([label,value])=>'<dt>'+label+'</dt><dd>'+esc(value)+'</dd>').join("")+'</dl></details>';
  }
  function routeCaption(inv) {
    const description=[inv.traj_date,inv.traj_time,inv.traj_place,inv.traj_reason].filter(Boolean).join(" · ");
    return description ? `<small class="route-caption">${esc(description)}</small>` : "";
  }

  function folioReviewControl(f) {
    const inv=f.invoice||{};
    if(inv.category!=="hotel_folio"||!inv.ocr_version||(!needsScanRecovery(f)&&inv.amount!=null))return "";
    const pay=Number.isFinite(inv.folio_payment)?`<small>票面付款合计 ¥${inv.folio_payment.toFixed(2)}（不是已确认消费额）</small>`:"";
    return `<div class="folio-review" data-file-id="${esc(f.id)}">${pay}<div class="folio-review-actions"><button type="button" class="btn btn-secondary folio-review-retry">重新识别水单</button><button type="button" class="btn btn-secondary folio-review-original">核对原件</button><input class="folio-review-amount" aria-label="核对后填写消费合计" placeholder="消费合计" type="number" min="0" max="999999.99" step="0.01" inputmode="decimal" value="${Number.isFinite(inv.amount)?inv.amount.toFixed(2):""}"><label>入住日期<input aria-label="入住日期" class="folio-review-checkin" type="date" value="${esc(inv.checkin_date||"")}"></label><label>离店日期<input aria-label="离店日期" class="folio-review-checkout" type="date" value="${esc(inv.checkout_date||"")}"></label><button type="button" class="btn btn-secondary folio-review-save">保存核对结果</button></div></div>`;
  }
  function previewOrder() {
    const preview = W.sort(activeTrip.files.map(f=>({...f,invoice:{...f.invoice}})), draft, activeTrip.destination);
    $("order-preview").innerHTML = preview.map(f=>
      `<li>${esc(f.name)}${draft.mode==="route"?routeCaption(f.invoice)+(f.invoice.pair_reason?'<small>配对依据 · '+esc(f.invoice.pair_reason)+'</small>':""):""}<small>${esc(f.invoice.issue_date ? "开票 "+f.invoice.issue_date : f.invoice.date || "日期待补")} · ${esc(f.invoice.scan_only && !f.invoice.ocr_version && !f.invoice.category_manual ? "扫描件识别中" : E.CATEGORY_META[f.invoice.category]?.label || "其他")} · ${f.invoice.amount==null?"待补金额":"¥"+f.invoice.amount.toFixed(2)}</small>${f.invoice.category_warning && !f.invoice.category_manual ? `<small class="date-note">${esc(f.invoice.category_warning)}</small>` : ""}${f.invoice.amount_warning && !f.invoice.amount_manual ? `<small class="date-note">${esc(f.invoice.amount_warning)}</small>` : ""}${f.invoice.scan_only && !f.invoice.ocr_version ? `<small class="date-note">原件已保存，正在识别图片文字</small>` : ""}${draft.mode==="route" && f.invoice.route_review ? `<small class="date-note">${esc(f.invoice.route_review)}</small>` : ""}${folioReviewControl(f)}</li>`
    ).join("") || "导入发票后可在这里预览。";
    for(const control of $("order-preview").querySelectorAll(".folio-review")){
      const f=activeTrip.files.find(file=>String(file.id)===control.dataset.fileId);
      if(!f)continue;
      control.querySelector(".folio-review-original").onclick=async()=>{
        const buf=await getFileBuffer(f);
        if(!buf)return toast("原件暂不可用");
        dialog.close();openPdfPreview(buf,f.name,f.name);
      };
      control.querySelector(".folio-review-retry").onclick=async()=>{
        if(busy()||scanRecovering)return toast("正在识别，请稍候");
        attemptedScans.delete(f.id);recordScanAttempt(f.id);
        await recoverOneScan(f);scheduleScanRecovery();
      };
      control.querySelector(".folio-review-save").onclick=async()=>{
        if(busy())return toast("当前保存完成后再确认");
        const raw=control.querySelector(".folio-review-amount").value.trim();
        if(raw && !/^\d{1,6}(?:\.\d{1,2})?$/.test(raw))return toast("请核对原件后填写消费合计金额");
        const checkin=control.querySelector(".folio-review-checkin").value;
        const checkout=control.querySelector(".folio-review-checkout").value;
        if((checkin||checkout)&&(!checkin||!checkout||checkout<checkin))return toast("请核对并填写正确的入住、离店日期");
        if(!raw&&!checkin)return toast("请核对原件后填写消费金额或住宿日期");
        const inv=f.invoice,old={...inv};
        if(!activeTrip.files.includes(f))return;
        const value=Math.round(Number(raw)*100)/100;
        managing=true;
        try{
          if(raw)Object.assign(inv,{amount:value,amount_manual:true,amount_source:"手动核对原件消费合计",amount_warning:"",amount_version:E.AMOUNT_VERSION});
          if(checkin&&checkout)Object.assign(inv,{checkin_date:checkin,checkout_date:checkout,stay_dates_manual:true,date:checkout,date_manual:true,date_source:"手动核对水单离店日期"});
          sortCurrent();invalidateMerged();await persistState();renderTrip();if(dialog.open&&draft)previewOrder();toast("水单核对结果已保存");
        }catch(_){Object.assign(inv,old);toast("保存失败，请重试");}
        finally{managing=false;}
      };
    }
  }

  function drawRanks() {
    const box = $("order-list");
    box.hidden = draft.mode === "amount";
    box.replaceChildren();
    function move(from,to) {
      if (from===to || to<0 || to>=draft.order.length) return;
      draft.order.splice(to,0,...draft.order.splice(from,1));
      drawRanks();
      previewOrder();
    }
    draft.order.forEach((key,i)=>{
      const row=document.createElement("div");
      const label=E.CATEGORY_META[key].label;
      row.innerHTML=`<span class="grip">⠿</span><b>${i+1}　${esc(label)}</b>
        <button aria-label="上移${label}" ${i===0?"disabled":""}>↑</button>
        <button aria-label="下移${label}" ${i===draft.order.length-1?"disabled":""}>↓</button>`;
      const [up,down]=row.querySelectorAll("button");
      up.onclick=()=>move(i,i-1);
      down.onclick=()=>move(i,i+1);
      const grip=row.firstElementChild;
      grip.onpointerdown=e=>{
        grip.setPointerCapture(e.pointerId);
        row.classList.add("moving");
        let to=i;
        grip.onpointermove=event=>{
          const targets=[...box.children];
          const y=event.clientY;
          to=targets.findIndex(node=>y<node.getBoundingClientRect().bottom);
          if (to<0) to=targets.length-1;
          targets.forEach((node,k)=>node.classList.toggle("target",k===to));
          const sheet=box.closest(".sheet"), bounds=sheet.getBoundingClientRect();
          if(y<bounds.top+40) sheet.scrollTop-=12;
          if(y>bounds.bottom-40) sheet.scrollTop+=12;
        };
        grip.onpointerup=()=>{ move(i,to); drawRanks(); };
        grip.onpointercancel=drawRanks;
      };
      box.append(row);
    });
  }
  function editRule(rule, custom) {
    draft={...rule,order:[...rule.order]};
    $("rule-editor").hidden=!custom;
    $("remove-rule").hidden=!templates.some(r=>r.id===draft.id);
    $("copy-rule").hidden=custom && !draft.id;
    $("rule-tip").textContent=draft.mode==="route"
      ? "严格按实际出行、入住日期和往返方向排列；开票日不冒充出行日，无法确认归入待核对区。附单紧跟主票，油票置底。"
      : custom ? "拖动左侧手柄或点箭头调整类别。保存后可复用，应用仅影响当前行程。" : "按模板排列全部票据。可复制模板后调整顺序。";
    $("rule-name").setCustomValidity("");
    $("learn-rule").hidden=custom || !activeTrip.files.length;
    $("rule-name").value=draft.name;
    $("rule-mode").value=draft.mode;
    $("btn-resort").hidden=custom;
    if (custom) drawRanks();
    previewOrder();
    dialog.querySelector(".sheet").scrollTop=0;
  }
  function openRules(selected=activeTrip.rule) {
    choices=[...W.builtins,...templates];
    let index=choices.findIndex(r=>selected?.id ? r.id===selected.id : r.name===selected?.name);
    if (selected && !selected.id && !W.builtins.some(r=>r===selected || (r.name===selected.name && r.mode===selected.mode && r.order.join()===selected.order.join()))) {
      index=choices.push(selected)-1;
    }
    if(index<0 && selected?.id) index=choices.push(selected)-1;
    const select=$("rule-select");
    select.replaceChildren(...choices.map((r,i)=>new Option(r.name+(i===0?" · 默认":""),i)),new Option("＋ 新建自定义模板","new"));
    select.selectedIndex=Math.max(index,0);
    editRule(choices[select.selectedIndex],select.selectedIndex>=W.builtins.length);
    if(!dialog.open) dialog.showModal();
  }
  $("route-overview").onclick=()=>openRules(null);
  $("open-sort").onclick=$("current-sort").onclick=()=>openRules();
  $("copy-rule").onclick=()=>{
    $("rule-select").value="new";
    editRule({...draft,id:null,name:"",mode:draft.mode==="route"?"category":draft.mode},true);
    $("rule-name").focus();
  };
  $("learn-rule").onclick=()=>{
    $("rule-select").value="new";
    editRule(W.fromList(activeTrip.files),true);
    $("rule-tip").textContent="已按类别首次出现的先后排列，未出现的类别放在末尾。同类票据按日期排序。";
    $("rule-name").focus();
  };
  $("rule-select").onchange=e=>{
    if(e.target.value==="new") return $("copy-rule").onclick();
    const i=e.target.selectedIndex;
    editRule(choices[i],i>=W.builtins.length);
  };
  $("rule-mode").onchange=e=>{draft.mode=e.target.value;drawRanks();previewOrder();};
  $("rule-name").oninput=e=>{draft.name=e.target.value.trim();e.target.setCustomValidity("");};
  $("save-rule").onclick=async()=>{
    if (!draft.name || [...W.builtins,...templates].some(r=>r.name===draft.name && (!draft.id || r.id!==draft.id))) {
      $("rule-name").setCustomValidity("请填写未使用的模板名称");
      return $("rule-name").reportValidity();
    }
    const saved={...draft,id:draft.id || crypto.randomUUID()};
    const next=[...templates.filter(r=>r.id!==saved.id),saved];
    await E.dbSet("templates",next);
    templates=next;
    openRules(saved);
    $("rule-tip").textContent="模板已保存。点下方按钮应用到当前行程。";
  };
  $("remove-rule").onclick=async()=>{
    if(!confirm("删除此模板？已应用的行程会保留现有顺序。")) return;
    const next=templates.filter(r=>r.id!==draft.id);
    await E.dbSet("templates",next);
    templates=next;
    openRules(null);
  };
  $("apply-rule").onclick=async()=>{
    if (busy()) return alert("请等待当前操作完成");
    rememberOrder();
    activeTrip.rule=draft.mode==="route"?null:{...draft,name:draft.name||"自定义排序",order:[...draft.order]};
    activeTrip.manual_order_locked=false;
    sortCurrent();
    invalidateMerged();
    $("invoice-search").value="";
    isInvoiceListCollapsed=false;
    await persistState();
    dialog.close();
    renderTrip();
    toast("已应用"+(activeTrip.rule?.name||"轨迹排序"));
  };

  $("report").onclick=()=>{
    for(const k of ["company","dept","person"]) $(k).value=reportForm[k];
    $("form-name").value=reportForm.title;
    $("columns").innerHTML=Object.entries(W.columns).map(([k,label])=>
      `<label><input type="checkbox" value="${k}" ${reportForm.columns.includes(k)?"checked":""}>${label}</label>`).join("");
    $("form-dialog").showModal();
  };
  function readForm() {
    return {title:$("form-name").value.trim() || W.defaultForm.title,company:$("company").value,
      person:$("person").value,dept:$("dept").value,columns:[...document.querySelectorAll("#columns :checked")].map(el=>el.value)};
  }
  $("save-form").onclick=async()=>{
    const form=readForm();
    if(!form.columns.length) return alert("请至少选择一列");
    await E.dbSet("report_form",form);
    reportForm=form;
    $("form-dialog").close();
    toast("已保存报销单模板");
  };
  $("download-form").onclick=()=>{
    const form=readForm();
    if(!form.columns.length || !activeTrip.files.length) return alert("请先添加票据并选择明细列");
    downloadBlob(W.report(activeTrip,form),activeTrip.destination+"报销单.csv","text/csv;charset=utf-8");
  };

  function statistics() {
    const date=a=>resolveArchiveDateRange(a).end || "";
    const year=$("year"), month=$("month");
    const years=[...new Set(archivedTrips.map(a=>date(a).slice(0,4)))].sort().reverse();
    const prev=year.value;
    year.replaceChildren(new Option("全部年份",""),...years.map(y=>new Option(y+" 年",y)));
    if(years.includes(prev)) year.value=prev;
    month.disabled=!year.value;
    if(!year.value) month.value="";
    const list=archivedTrips.filter(a=>date(a).startsWith(year.value+(month.value?"-"+month.value:"")));
    const sum=list.reduce((s,a)=>s+Math.round(a.reimbursable_amount*100),0)/100;
    $("statistics").innerHTML=`<span>已归档报销金额<strong>¥${sum.toFixed(2)}</strong></span><span>${list.length} 次行程<br>${list.reduce((s,a)=>s+a.file_count,0)} 张票据</span>`;
    return list;
  }
  $("month").add(new Option("全年",""));
  for(let i=1;i<=12;i++) $("month").add(new Option(i+" 月",String(i).padStart(2,"0")));
  $("month").onchange=$("year").onchange=renderArchive;

  async function transfer(file) {
    if(busy()) return toast("请等待当前操作完成");
    managing=true;
    const shell=document.querySelector(".webapp-shell");
    shell.inert=true;
    try {
      toast(file?"正在校验备份…":"正在打包…");
      if(file) {
        if(await W.restore(file)) return location.reload();
        toast("已取消恢复");
      } else {
        downloadBlob(await W.backup(),"发票助手-"+localTodayStr()+".zip","application/zip");
        toast("已生成备份，请妥善保存");
      }
    } catch(e) {toast("操作失败："+e.message);}
    finally {shell.inert=false;managing=false;}
  }
  $("backup").onclick=()=>transfer();
  $("restore").onclick=()=>$("restore-file").click();
  $("restore-file").onchange=e=>{
    const file=e.target.files[0];
    e.target.value="";
    if(file) transfer(file);
  };

  async function persistState(extra = {}) {
    // 持久化前剥离内联大体积二进制（均已单独存入 blobs 表），确保改日期/分类/金额毫秒级保存
    let lightTrip = null;
    if (activeTrip) {
      lightTrip = {
        ...activeTrip,
        files: (activeTrip.files || []).map((f) => {
          const { buffer, ...rest } = f;
          return rest;
        }),
      };
    }
    const lightArchives = (archivedTrips || []).map((a) => {
      const { pdf_bytes, ...rest } = a;
      return rest;
    });
    await E.dbSetMany({ active_trip: lightTrip, parked, archived_trips: lightArchives, deleted_invoice_hashes: [...deletedInvoiceHashes], ...extra });
  }

  // 底部 Tab 切换
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      window.scrollTo(0, 0);
      $("toast").classList.add("hidden");
      if (btn.dataset.view !== "email") closeEmailEditor();
      btn.classList.add("active");
      $(`view-${btn.dataset.view}`).classList.add("active");
      if (btn.dataset.view === "archive") renderArchive();
      if (btn.dataset.view === "trip" && activeTrip) {
        $("invoice-search").value = "";
        isInvoiceListCollapsed = true;
        renderTrip();
      }
    });
  });

  let isInvoiceListCollapsed = false;
  let categoryOrigin = null;


  function formatMdZh(ymd) {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || "";
    const [, m, d] = ymd.split("-");
    return `${parseInt(m, 10)}月${parseInt(d, 10)}日`;
  }

  function tripDates(inv) {
    const dates=[inv.route_version===E.ROUTE_VERSION?inv.traj_date:inv.traj_date||inv.date];
    if (!inv.date_manual) dates.push(inv.checkout_date,inv.travel_end);
    return dates.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d));
  }

  function computeTripDateRange(trip) {
    const dates = [];
    if (trip.start_date) dates.push(trip.start_date);
    if (trip.end_date) dates.push(trip.end_date);
    for (const f of trip.files || []) {
      const inv = f.invoice || {};
      if (inv.category === "fuel") continue;
      dates.push(...tripDates(inv));
    }
    dates.sort();
    if (!dates.length) return { label: "待定日期", short: "待定日期" };
    const first = dates[0];
    const last = dates[dates.length - 1];
    if (first === last) {
      return { label: `出差日期：${formatMdZh(first)}`, short: formatMdZh(first) };
    }
    return {
      label: `出差日期：${formatMdZh(first)} — ${formatMdZh(last)}`,
      short: `${formatMdZh(first)} — ${formatMdZh(last)}`,
    };
  }

  const weatherBadge = $("trip-weather-badge");
  const weatherCanvas = $("weather-fx");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let weatherState = {};
  let ticketVisible = false;

  function animateWeather() {
    const kind = ticketVisible && !document.hidden && !motion.matches && !weatherState.stale
      ? weatherState.data?.kind : "";
    weatherCanvas.closest(".ticket").dataset.weather = weatherState.stale ? "" : weatherState.data?.kind || "";
    window.CitySkyline?.startWeatherCanvas(weatherCanvas, kind);
  }

  function showWeather() {
    const { data, loading, stale } = weatherState;
    weatherBadge.disabled = !!loading;
    if (!data) {
      weatherBadge.textContent = loading ? "正在获取目的地天气…" : "天气暂不可用 · 点此重试 ↻";
    } else {
      const time = new Date(data.timestamp).toLocaleTimeString("zh-CN", {hour:"2-digit", minute:"2-digit"});
      const range = data.tMin != null && data.tMax != null ? ` · ${data.tMin}° 至 ${data.tMax}°` : "";
      const status = loading ? "刷新中…" : stale ? `上次获取 ${time} · 重试` : "当前天气";
      weatherBadge.innerHTML = `${data.svg}
        <span><strong>${data.temp}°C ${esc(data.text)}</strong> ${range}</span>
        <small>${status} ↻</small>`;
    }
    animateWeather();
  }

  async function updateCityBackdrop(destination, force = false) {
    if (destination !== weatherState.city) {
      weatherState = { city: destination };
      weatherBadge.textContent = "";
      animateWeather();
    }
    const state = weatherState;
    if (!destination || state.loading || document.hidden || (!force && Date.now() < state.next)) return;
    state.loading = true;
    showWeather();
    const result = await window.CitySkyline?.fetchCityWeather(destination, force);
    // 旧行程的慢响应不得覆盖新目的地。
    if (state !== weatherState) return;
    state.loading = false;
    state.stale = !result;
    if (result) state.data = result;
    state.next = result ? result.timestamp + 600000 : Date.now() + 60000;
    showWeather();
  }

  weatherBadge.onclick = () => {
    const w = weatherState.data;
    if (w && !weatherState.stale) {
      toast([w.city, w.feels != null && `体感 ${w.feels}°C`, w.humidity != null && `湿度 ${w.humidity}%`,
        w.wind != null && `风速 ${w.wind} km/h`, "Open-Meteo"].filter(Boolean).join(" · "));
    }
    updateCityBackdrop(weatherState.city, true);
  };

  function refreshVisibleWeather() {
    if (ticketVisible && !document.hidden) updateCityBackdrop(activeTrip?.destination || "");
  }
  new IntersectionObserver(([entry]) => {
    ticketVisible = entry.isIntersecting;
    animateWeather();
    refreshVisibleWeather();
  }).observe(weatherCanvas.closest(".ticket"));
  motion.addEventListener("change", animateWeather);
  document.addEventListener("visibilitychange", () => {
    animateWeather();
    refreshVisibleWeather();
  });
  window.addEventListener("online", () => {
    if (weatherState.stale) weatherState.next = 0;
    refreshVisibleWeather();
  });
  setInterval(refreshVisibleWeather, 30000);

  const foldBtnEl = $("btn-toggle-fold");
  if (foldBtnEl) {
    foldBtnEl.addEventListener("click", () => {
      isInvoiceListCollapsed = !isInvoiceListCollapsed;
      renderTrip();
    });
  }

  function renderTrip() {
    renderSwitcher();
    updateCityBackdrop(activeTrip ? activeTrip.destination : "");
    const chip = $("trip-status-chip");
    if (!activeTrip) {
      $("invoice-search").value = "";
      isInvoiceListCollapsed = true;
      chip.className = "status-chip idle";
      chip.textContent = "待命";
      $("no-trip-card").classList.remove("hidden");
      $("active-trip-panel").classList.add("hidden");
      return;
    }

    const todayStr = localTodayStr();
    if (activeTrip.status === "scheduled" && todayStr >= activeTrip.start_date) {
      activeTrip.status = "active";
    }

    chip.className = `status-chip ${activeTrip.status}`;
    chip.textContent = activeTrip.status === "active" ? `出差中·${activeTrip.destination}` : `已预约·${activeTrip.destination}`;

    $("no-trip-card").classList.add("hidden");
    $("active-trip-panel").classList.remove("hidden");
    $("hero-title").textContent = `${activeTrip.destination}出差`;

    const rangeInfo = computeTripDateRange(activeTrip);
    const rangeEl = $("hero-date-range");
    if (rangeEl) rangeEl.textContent = rangeInfo.label;

    const enabledEmails = getEnabledEmailAccounts();
    const pollMin = Number(cachedEmailCfg?.poll_min ?? DEFAULT_POLL_MIN);
    const pollTip = enabledEmails.length > 0 && pollMin > 0
      ? ` · 自动扫邮(${enabledEmails.length}个邮箱)：每${pollMin}分钟`
      : "";
    $("hero-meta").textContent = `${
      activeTrip.status === "active" ? "进行中" : "到达出发日自动激活"
    }${pollTip}${activeTrip.last_sync_time ? ` · 上次同步 ${activeTrip.last_sync_time}` : ""}`;

    const files = activeTrip.files || [];
    const route = !activeTrip.rule && !activeTrip.manual_order_locked;
    const review=files.filter(f=>f.invoice?.route_review || (f.invoice?.category_warning && !f.invoice?.category_manual));
    $("route-overview").hidden=!route || !files.length;
    $("route-overview").textContent=review.length
      ? `查看行程轨迹 · ${review.length} 张待核对 ›`
      : `查看行程轨迹 · ${files.length} 张票据 ›`;
    const hints = duplicateHints();
    $("duplicates").classList.toggle("hidden", !hints.size);
    $("duplicates").textContent = hints.size+" 张可能重复报销，请展开核对票号";
    $("current-sort").textContent = (activeTrip.manual_order_locked ? "手动顺序" : activeTrip.rule?.name || "轨迹排序") + " ▾";
    $("undo-sort").classList.toggle("hidden", !undo);
    const sum = E.computeSummary(files);
    const money = n => n.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const strip = $("summary-strip");
    strip.classList.remove("hidden");
    strip.innerHTML = `
      <div>预计报销金额<strong>¥${money(sum.reimbursable_amount)}</strong></div>
      <div>票据张数<strong>${files.length} <small>张</small></strong></div>`;

    const listEl = $("invoice-list");
    const foldBtn = $("btn-toggle-fold");
    const search = $("invoice-search");
    if (!files.length) search.value = "";
    const query = search.value.trim().toLowerCase();
    const category = Object.keys(E.CATEGORY_META).find(key => E.CATEGORY_META[key].label === query);
    const matches = files.map(f => {
      const inv = f.invoice || {};
      if (category) return (inv.category || "other") === category;
      return [f.name, inv.number, inv.reference_number, inv.buyer_name, inv.seller_name, inv.buyer_tax, inv.seller_tax, inv.buyer_address, inv.seller_address, inv.hotel_address, inv.hotel_name, inv.order_ref, inv.confirmation, inv.issue_date, inv.travel_date, inv.city, inv.origin, inv.arrival, route && inv.traj_date, route && inv.traj_place, E.CATEGORY_META[inv.category]?.label, inv.date, inv.amount?.toFixed?.(2)]
        .some(value => String(value ?? "").toLowerCase().includes(query));
    });
    listEl.replaceChildren();
    listEl.classList.toggle("filtered", !!query);
    if (!query) categoryOrigin = null;
    $("back-to-invoices").hidden = !query;
    $("back-to-invoices").textContent = isInvoiceListCollapsed && files.length > 1
      ? "← 返回分类汇总" : "← 返回全部发票";
    $("search-status").textContent = query ? `找到 ${matches.filter(Boolean).length} 张 · 合并和封存仍包含全部 ${files.length} 张` : "";
    foldBtn.classList.toggle("hidden", !!query || files.length < 2);
    foldBtn.textContent = isInvoiceListCollapsed ? "展开全部" : "按类别汇总";
    if (!files.length) {
      listEl.innerHTML = '<div class="empty-inline">上传 PDF、ZIP 或照片，也可以同步邮箱。</div>';
      return;
    }
    if (!query && files.length > 1 && isInvoiceListCollapsed) {
      for (const [key, c] of Object.entries(sum.by_category)) {
        const row = document.createElement("button");
        row.className = "category-row";
        row.dataset.category = key;
        const excluded = ["hotel_folio", "taxi_itinerary", "toll_itinerary"].includes(key);
        const total = c.missing === c.count ? "待补金额" : "¥" + money(c.amount);
        const pending = !excluded && c.missing && c.missing < c.count ? `（${c.missing} 张待补）` : "";
        row.innerHTML = `<b>${esc(c.label)}</b> ${c.count} 张${pending} <strong>${excluded ? "不计入" : total}</strong> ›`;
        row.onclick = () => {
          categoryOrigin = { key, top: row.getBoundingClientRect().top };
          search.value = c.label;
          renderTrip();
        };
        listEl.appendChild(row);
      }
      return;
    }

    let lastGroup = null;

    files.forEach((f, idx) => {
      if (!matches[idx]) return;
      const inv = f.invoice || { category: "other", date: "", time: "", amount: null };
      const gKey = route ? (inv.category==="fuel"?"__FUEL__":inv.traj_date||"__NODATE__") : inv.date||"__NODATE__";
      if (gKey !== lastGroup) {
        lastGroup = gKey;
        const d = document.createElement("div");
        d.className = "day-divider" + (gKey === "__FUEL__" ? " fuel" : "");
        d.textContent =
          gKey === "__FUEL__"
            ? "油票汇总（统一置底，按开票日期排列）"
            : gKey === "__NODATE__"
            ? "轨迹日期待核对（不按开票日或文件日期猜测）"
            : gKey;
        listEl.appendChild(d);
      }

      const card = document.createElement("div");
      card.className = "inv-item";
      card.dataset.fileIdx = String(idx);
      const opts = CAT_OPTS.map(
        (o) => `<option value="${o.value}" ${inv.category === o.value ? "selected" : ""}>${o.label}</option>`
      ).join("");
      const amtHtml = typeof inv.amount === "number" ? `<span class="amt-pill">¥${inv.amount.toFixed(2)}</span>` : "";
      const archTag = f.from_archive ? `<span style="font-size:11px;color:var(--muted);">${esc(f.from_archive)}</span>` : "";

      const numberKey=isAttachment(inv)?"reference_number":"number";
      const numberLabel=isAttachment(inv)?"关联发票号":"发票号码";
      const amtVal = typeof inv.amount === "number" && !Number.isNaN(inv.amount) ? inv.amount.toFixed(2) : "";
      card.innerHTML = `
        <div class="inv-row-top">
          <span class="drag-handle" title="长按或拖动此手柄自由调序">⋮⋮</span>
          <span class="idx-dot">${idx + 1}</span>
          <span class="date-pill">${esc(route ? inv.traj_date || "轨迹待核对" : inv.date || "未识别")}${route ? (inv.traj_time?" "+esc(inv.traj_time):"") : (inv.time?" "+esc(inv.time):"")}</span>
          <select class="cat-select">${opts}</select>
          ${amtHtml}
          ${archTag}
        </div>
        <div class="inv-name">${esc(f.name)}</div>
        ${route?routeCaption(inv):""}
        ${route && inv.date && inv.date!==inv.traj_date ? `<small class="date-note">票面日期：${esc(inv.date)}${/元数据/.test(inv.date_source||"")?"（文件创建日，仅供核对）":""}</small>`:""}
        ${route && inv.route_review ? `<div class="date-note">${esc(inv.route_review)}</div>` : ""}
        ${route && inv.date_manual ? '<button class="auto-date">恢复自动日期</button>' : ""}
        ${!route && !inv.date_manual && inv.date_source === "PDF元数据日期" ? '<div class="date-note">日期取自 PDF 文件属性，请核对开票日期</div>' : ""}
        ${hints.has(f.id) ? `<div class="date-note">${esc(hints.get(f.id))}</div>` : ""}
        ${evidencePanel(inv)}
        ${inv.scan_only && (!inv.amount_manual && inv.amount==null || inv.category_warning && !inv.category_manual || inv.ocr_error || inv.category==="hotel_folio" && (!inv.checkin_date || !inv.checkout_date)) ? '<button class="auto-date scan-recheck">重新识别此扫描件</button>' : ""}
        <details class="number-edit"><summary>${inv[numberKey] ? numberLabel+" "+esc(inv[numberKey]) : "补录"+numberLabel}</summary>
          <input type="text" aria-label="${numberLabel}" maxlength="32" value="${esc(inv[numberKey])}"></details>
        <div class="inv-row-bottom">
          <div class="edit-fields">
            <input class="date-edit" type="date" value="${esc(inv.date || "")}" aria-label="发票日期" />
            <input class="amt-edit" type="number" step="0.01" min="0" placeholder="¥ 金额" value="${esc(amtVal)}" aria-label="发票金额" />
          </div>
          <div class="order-btns">
            <button class="mini-btn prev-btn" title="预览这张发票">查看</button>
            <button class="mini-btn up-btn" title="上移">↑</button>
            <button class="mini-btn down-btn" title="下移">↓</button>
            <button class="mini-btn del del-btn" title="删除">✕</button>
          </div>
        </div>
      `;

      card.querySelector(".number-edit input").onchange=async e=>{
        const number=e.target.value.trim();
        if(number && !/^([0-9]{10,12}-)?[0-9]{8}$|^[0-9]{20}$/.test(number)) {
          e.target.value=inv[numberKey]||"";
          return toast("请输入 8 位或 20 位票号，也可填写代码-8位票号");
        }
        if (isAttachment(inv) && number.length===8) {
          e.target.value=inv[numberKey]||"";
          return toast("关联主票请填写20位票号或代码和8位票号");
        }
        inv[numberKey]=number;
        inv.number_manual=true;
        sortCurrent();
        invalidateMerged();
        await persistState();
        renderTrip();
      };
      card.querySelector(".cat-select").addEventListener("change", async (e) => {
        const meta = CAT_OPTS.find((o) => o.value === e.target.value);
        const before=inv[numberKey]||"";
        files[idx].invoice.category = e.target.value;
        inv[isAttachment(inv)?"reference_number":"number"]=before;
        inv[isAttachment(inv)?"number":"reference_number"]="";
        files[idx].invoice.category_manual = true; // 用户手动指定，重新识别时不覆盖
        inv.category_warning="";
        if(inv.amount_manual) inv.ocr_error="";
        if (meta) files[idx].invoice.category_label = meta.label;
        // 改类型后自动按轨迹重排（发票在上、水单紧跟），除非用户已手动锁定顺序
        sortCurrent();
        invalidateMerged();
        await persistState();
        renderTrip();
      });
      const scanButton=card.querySelector(".scan-recheck");
      if(scanButton) scanButton.onclick=async()=>{
        if(busy()||scanRecovering) return toast("正在识别另一张票据，请稍后重试");
        attemptedScans.delete(f.id);
        recordScanAttempt(f.id);
        await recoverOneScan(f);
        scheduleScanRecovery();
      };
      const autoDate=card.querySelector(".auto-date:not(.scan-recheck)");
      if (autoDate) autoDate.onclick=async()=>{
        inv.date=inv.original_date ?? inv.issue_date ?? inv.date;
        delete inv.date_manual;
        delete inv.original_date;
        sortCurrent();
        invalidateMerged();
        await persistState();
        renderTrip();
      };
      card.querySelector(".date-edit").addEventListener("change", async (e) => {
        if (!inv.date_manual) inv.original_date=inv.date;
        files[idx].invoice.date = e.target.value.trim();
        files[idx].invoice.date_manual = true;
        sortCurrent();
        invalidateMerged();
        await persistState();
        renderTrip();
      });
      card.querySelector(".amt-edit").addEventListener("change", async (e) => {
        const raw = e.target.value.trim();
        const num = raw === "" ? null : Math.round(parseFloat(raw) * 100) / 100;
        files[idx].invoice.amount = num != null && !Number.isNaN(num) && num >= 0 ? num : null;
        inv.amount_manual=inv.amount!==null;
        inv.amount_source=inv.amount_manual?"手动确认金额":"";
        inv.amount_warning="";
        inv.amount_version=inv.amount_manual?E.AMOUNT_VERSION:0;
        if(inv.amount_manual && inv.category_manual) inv.ocr_error="";
        sortCurrent();
        invalidateMerged();
        await persistState();
        renderTrip();
      });
      card.querySelector(".prev-btn").addEventListener("click", async () => {
        const buf = await getFileBuffer(f);
        if (buf) openPdfPreview(buf, `${inv.date || "未识别"} · ${f.name}`, f.name);
        else toast("该发票文件缓存不可用");
      });
      card.querySelector(".up-btn").addEventListener("click", async () => {
        if (idx === 0) return;
        rememberOrder();
        [files[idx - 1], files[idx]] = [files[idx], files[idx - 1]];
        activeTrip.manual_order_locked = true;
        invalidateMerged();
        await persistState();
        renderTrip();
      });
      card.querySelector(".down-btn").addEventListener("click", async () => {
        if (idx >= files.length - 1) return;
        rememberOrder();
        [files[idx + 1], files[idx]] = [files[idx], files[idx + 1]];
        activeTrip.manual_order_locked = true;
        invalidateMerged();
        await persistState();
        renderTrip();
      });
      card.querySelector(".del-btn").addEventListener("click", async () => {
        if (busy()) return toast("请等待当前票据处理完成再删除");
        if (!confirm(`确定删除「${f.name}」？以后邮箱同步将跳过这份原件，仍可手动重新导入。`)) return;
        if (busy()) return toast("请等待当前票据处理完成再删除");
        const trip=activeTrip;
        if (!trip?.files?.some(x=>x.id===f.id)) return;
        managing=true;
        const previousFiles=trip.files.slice(), previousDeleted=new Set(deletedInvoiceHashes);
        try {
          const removed=trip.files.find(x=>x.id===f.id);
          let hash=removed.sha256;
          if (!/^[a-f0-9]{64}$/i.test(hash||"")) {
            const bytes=await getFileBuffer(removed);
            if (bytes) hash=await E.sha256Hex(bytes);
          }
          if (!/^[a-f0-9]{64}$/i.test(hash||"")) throw new Error("原件指纹不可用，请先恢复原件再删除");
          deletedInvoiceHashes.add(hash.toLowerCase());
          trip.files=trip.files.filter(x=>x.id!==removed.id);
          sortCurrent();
          // Deletion and the suppression record are committed together in one transaction.
          await persistState();
          undo=null;
          invalidateMerged();
          if (removed.blob_key && !trip.files.some(x=>x.blob_key===removed.blob_key)) {
            blobCache.delete(removed.blob_key);
            E.blobDelete(removed.blob_key).catch(()=>{});
          }
          renderTrip();
          toast("已删除，邮箱同步不会再次导入此原件");
        } catch (err) {
          trip.files=previousFiles;
          deletedInvoiceHashes=previousDeleted;
          renderTrip();
          toast(err?.message?.includes("指纹") ? err.message : "删除未保存，请检查可用空间");
        } finally { managing=false; }
      });

      listEl.appendChild(card);
    });
    bindLongPressDrag(listEl);
  }

  let _dragBoundEl = null;
  function bindLongPressDrag(listEl) {
    if (_dragBoundEl === listEl) return;
    _dragBoundEl = listEl;

    let timer = null;
    let dragging = false;
    let fromIdx = -1;
    let sourceCard = null;
    let ghost = null;
    let placeholder = null;
    let startX = 0;
    let startY = 0;
    let offsetY = 0;
    let lastClientY = 0;
    let autoScrollRaf = null;

    const getPoint = (e) => (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]) || e;

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const stopAutoScroll = () => {
      if (autoScrollRaf) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
      }
    };

    const updatePlaceholderPosition = (clientY) => {
      if (!placeholder) return;
      const cards = Array.from(listEl.querySelectorAll(".inv-item")).filter((el) => el !== sourceCard);
      let inserted = false;
      for (const c of cards) {
        const rect = c.getBoundingClientRect();
        if (clientY < rect.top + rect.height / 2) {
          listEl.insertBefore(placeholder, c);
          inserted = true;
          break;
        }
      }
      if (!inserted) listEl.appendChild(placeholder);
    };

    const runAutoScroll = () => {
      if (!dragging) return;
      const vh = window.innerHeight;
      const edge = 75;
      let delta = 0;
      if (lastClientY < edge) delta = -Math.ceil(((edge - lastClientY) / edge) * 14);
      else if (lastClientY > vh - edge) delta = Math.ceil(((lastClientY - (vh - edge)) / edge) * 14);
      if (delta !== 0) {
        window.scrollBy(0, delta);
        updatePlaceholderPosition(lastClientY);
      }
      autoScrollRaf = requestAnimationFrame(runAutoScroll);
    };

    const startDrag = (card, pt) => {
      if (!activeTrip || !activeTrip.files || activeTrip.files.length < 2) return;
      dragging = true;
      fromIdx = parseInt(card.dataset.fileIdx, 10);
      sourceCard = card;
      const rect = card.getBoundingClientRect();
      offsetY = pt.clientY - rect.top;
      lastClientY = pt.clientY;

      if (navigator.vibrate) {
        try { navigator.vibrate(18); } catch (_) {}
      }
      if (window.getSelection) {
        try { window.getSelection().removeAllRanges(); } catch (_) {}
      }

      placeholder = document.createElement("div");
      placeholder.className = "drag-placeholder";
      placeholder.style.height = `${rect.height}px`;
      listEl.insertBefore(placeholder, card);

      ghost = card.cloneNode(true);
      ghost.className = "inv-item drag-ghost";
      ghost.style.width = `${rect.width}px`;
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      document.body.appendChild(ghost);

      card.style.display = "none";
      document.body.classList.add("is-reordering");
      runAutoScroll();
    };

    const onStart = (e) => {
      if (listEl.classList.contains("filtered")) return;
      if (dragging) return;
      if (e.type === "mousedown" && e.button !== 0) return;
      const target = e.target;
      if (!target || target.closest("input, select, button, option, textarea, a")) return;
      const card = target.closest(".inv-item");
      if (!card || !listEl.contains(card)) return;
      const pt = getPoint(e);
      startX = pt.clientX;
      startY = pt.clientY;
      const isHandle = Boolean(target.closest(".drag-handle"));
      if (isHandle && e.type === "touchstart") {
        // 按住 ⋮⋮ 手柄时立即阻止 iOS 默认滚动/选字，直接进入丝滑拖动
        e.preventDefault();
        clearTimer();
        startDrag(card, pt);
        return;
      }
      const delay = 220;
      clearTimer();
      timer = setTimeout(() => startDrag(card, pt), delay);
    };

    const onMove = (e) => {
      const pt = getPoint(e);
      if (!dragging) {
        if (timer && (Math.abs(pt.clientX - startX) > 8 || Math.abs(pt.clientY - startY) > 8)) {
          clearTimer();
        }
        return;
      }
      e.preventDefault();
      lastClientY = pt.clientY;
      if (ghost) ghost.style.top = `${pt.clientY - offsetY}px`;
      updatePlaceholderPosition(pt.clientY);
    };

    const onEnd = async () => {
      clearTimer();
      if (!dragging) return;
      dragging = false;
      stopAutoScroll();
      document.body.classList.remove("is-reordering");

      // 计算 placeholder 在所有有效卡片中的新索引
      let toIdx = 0;
      for (const child of Array.from(listEl.children)) {
        if (child === placeholder) break;
        if (child.classList && child.classList.contains("inv-item") && child !== sourceCard) {
          toIdx += 1;
        }
      }

      if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
      if (placeholder && placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
      if (sourceCard) sourceCard.style.display = "";
      ghost = null;
      placeholder = null;
      sourceCard = null;

      if (activeTrip && activeTrip.files && fromIdx >= 0 && fromIdx !== toIdx) {
        rememberOrder();
        const [moved] = activeTrip.files.splice(fromIdx, 1);
        activeTrip.files.splice(toIdx, 0, moved);
        activeTrip.manual_order_locked = true;
        invalidateMerged();
        await persistState();
        renderTrip();
        toast(`已将「${moved.name.slice(0, 18)}」移动至第 ${toIdx + 1} 位`);
      }
      fromIdx = -1;
    };

    listEl.addEventListener("touchstart", onStart, { passive: false });
    listEl.addEventListener("contextmenu", (e) => {
      if (e.target && !e.target.closest("input, textarea")) e.preventDefault();
    });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);

    listEl.addEventListener("mousedown", onStart);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onEnd);
  }

  function resolveArchiveDateRange(a) {
    let s = a.start_date || "";
    let e = a.end_date || "";
    if (!a.route_span && (!e || e === s)) {
      // 兼容旧版已封存记录：直接从封存的报销明细 CSV 解析全部发票的最早与最晚日期
      const csv = String(a.csv_text || "");
      const lines = csv.split(/\r?\n/).slice(1);
      const nonFuelDates = [];
      const allDates = [];
      for (const ln of lines) {
        const m = ln.match(/"\d+","(20\d{2}-\d{2}-\d{2})"/);
        if (m) {
          allDates.push(m[1]);
          if (!ln.includes("油票")) nonFuelDates.push(m[1]);
        }
      }
      const picked = (nonFuelDates.length ? nonFuelDates : allDates).sort();
      if (picked.length) {
        s = picked[0];
        e = picked[picked.length - 1];
      }
    }
    if (!e) e = s;
    const same = !s || s === e;
    const zh = same ? formatMdZh(s) : `${formatMdZh(s)} — ${formatMdZh(e)}`;
    const ymd = same ? s : `${s} 至 ${e}`;
    const fileTag = same ? s : `${s}至${e}`;
    return { start: s, end: e, zh, ymd, fileTag };
  }

  function renderArchive() {
    const box = $("archive-list");
    const filtered = statistics();
    if (!filtered.length) {
      box.innerHTML = `<div class="empty-inline">暂无封存记录（点击“结束封存”后将自动生成原版 PDF 与报销明细表归档至此）</div>`;
      return;
    }
    box.innerHTML = "";
    filtered.forEach(a => {
      const idx=archivedTrips.indexOf(a);
      const div = document.createElement("div");
      div.className = "arch-item";
      const dr = resolveArchiveDateRange(a);
      const pdfDlName = `${dr.fileTag}_${a.destination}出差_报销发票原版合集.pdf`;
      const csvDlName = `${dr.fileTag}_${a.destination}出差_报销明细.csv`;
      div.innerHTML = `
        <div style="font-weight:800;font-size:14.5px;">${esc(a.destination)}出差（已封存）</div>
        <div class="hero-date-range" style="margin-top:6px;">行程日期：${esc(dr.zh)}（${esc(dr.ymd)}）</div>
        <div style="font-size:12px;color:var(--muted);margin-top:6px;">
          封存于 ${esc(a.ended_at)} · ${a.file_count} 张发票 · ${a.total_pages} 页 · 报销总额 ¥${(a.reimbursable_amount || 0).toFixed(2)}
        </div>
        <div class="arch-actions">
          <button class="btn btn-sm btn-secondary prev-arch-btn">预览合集</button>
          <button class="btn btn-sm btn-primary dl-pdf-btn">下载原版 PDF</button>
          <button class="btn btn-sm btn-secondary dl-csv-btn">导出报销明细 CSV</button>
          ${a.report_csv ? '<button class="btn btn-sm btn-secondary report-csv">公司报销单</button>' : ""}
          <button class="btn btn-sm btn-danger-outline rm-arch-btn">删除</button>
        </div>
      `;
      if (a.report_csv) div.querySelector(".report-csv").onclick=()=>downloadBlob(a.report_csv,a.destination+"报销单.csv","text/csv;charset=utf-8");
      div.querySelector(".prev-arch-btn").addEventListener("click", async () => {
        const bytes = await getArchivePdfBytes(a);
        if (bytes) openPdfPreview(bytes, pdfDlName, pdfDlName);
        else toast("该封存记录无 PDF 文件");
      });
      div.querySelector(".dl-pdf-btn").addEventListener("click", async () => {
        const bytes = await getArchivePdfBytes(a);
        if (bytes) downloadBlob(bytes, pdfDlName, "application/pdf");
        else toast("该封存记录无 PDF 文件");
      });
      div.querySelector(".dl-csv-btn").addEventListener("click", () => {
        if (a.csv_text) downloadBlob(a.csv_text, csvDlName, "text/csv;charset=utf-8");
      });
      div.querySelector(".rm-arch-btn").addEventListener("click", async () => {
        if (!confirm("确定删除这条封存记录吗？")) return;
        const removed = archivedTrips.splice(idx, 1)[0];
        try { await persistState(); }
        catch {
          archivedTrips.splice(idx,0,removed);
          toast("未能保存，归档已保留");
          return;
        }
        if (removed && removed.pdf_blob_key) {
          blobCache.delete(removed.pdf_blob_key);
          E.blobDelete(removed.pdf_blob_key).catch(() => {});
        }
        renderArchive();
      });
      box.appendChild(div);
    });
  }

  // 执行自然语言指令
  async function handleCommand(text) {
    if (initializing || managing) return toast("正在载入行程，请稍候");
    const parsed = E.parseTripCommand(text);
    if (parsed.action === "end") {
      if (!activeTrip) return toast("当前没有进行中的行程");
      $("btn-end-trip").click();
      return;
    }
    if (parsed.action === "start") {
      if (activeTrip) {
        toast(`已有进行中的行程【${activeTrip.destination}】，请先说“行程结束”封存`);
        return;
      }
      const todayStr = localTodayStr();
      activeTrip = {
        id: `trip_${Date.now()}`,
        destination: parsed.destination,
        start_date: parsed.start_date,
        end_date: parsed.end_date,
        status: todayStr >= parsed.start_date ? "active" : "scheduled",
        manual_order_locked: false,
        route_policy_version:E.ROUTE_VERSION,
        files: [],
      };
      invalidateMerged();
      try {
        await persistState();
      } catch {
        activeTrip = null;
        toast("行程保存失败，请检查可用空间");
        return;
      }
      $("cmd-input").value = "";
      renderTrip();
      window.scrollTo(0,0);
      toast(`已开启行程：${parsed.destination}（${parsed.start_date}）`);
      return;
    }
    toast(parsed.error || "未能识别该指令");
  }

  function buildItemExtraCtx(item) {
    return [
      item.zip_meta_text || "",
      item.zip_inner_path || "",
      item.from_archive || "",
      item.subject || "",
      item.mail_body || "",
      item.zip_entry_date || "",
      item.mail_date || "",
    ]
      .filter(Boolean)
      .join(" ");
  }

  function analyzeExtractedInvoice(extracted,name,ctx) {
    const fresh=E.analyzeInvoiceMeta(extracted.text,name,ctx,activeTrip.destination,extracted.amountBody ?? extracted.text,extracted.amountLayout || "");
    fresh.scan_only=Boolean(extracted.scanOnly);
    if(extracted.ocrAmountConflict) {
      fresh.amount=null;fresh.amount_source="";
      fresh.amount_warning="多次票面识别的总金额不一致，请核对原件";
    }
    if(extracted.ocrAmountRepaired && fresh.category==="hotel_folio" && fresh.amount!=null) {
      fresh.amount_source="水单消费合计（金额列局部复识别一致）";
      fresh.amount_warning=extracted.ocrCellVerified?"":"印章遮挡，金额经局部识别复核，请核对原件";
    }
    fresh.ocr_version=(extracted.ocrUsed||extracted.ocrError)?E.OCR_VERSION:0;
    fresh.ocr_error=extracted.ocrError||"";
    return fresh;
  }

  function refreshEvidence(inv, fresh, hasReadableBody=true) {
    // Legacy manual amounts lacked a flag. Keep the previous number for audit when a verified re-read changes it.
    // Never replace a previously OCR'd image amount using PDF metadata alone on startup.
    if (hasReadableBody || fresh.amount != null) {
      // An incomplete re-read cannot erase a previously established value.
      if(fresh.amount!=null || !Number.isFinite(inv.amount) || /不同|不一致/.test(fresh.amount_warning||"")) E.refreshAmountEvidence(inv,fresh);
    }
    else if (!inv.amount_manual && E.amountNeedsRefresh(inv) && !(inv.amount_version>=52 && Number.isFinite(inv.amount) && inv.amount_source && !inv.amount_warning)) {
      if (Number.isFinite(inv.amount)) inv.previous_amount=inv.amount;
      inv.amount=null;
      inv.amount_source="";
      inv.amount_warning="旧金额尚未重新核对，请点击重新识别或手动确认原件金额";
    }
    if(hasReadableBody && fresh.category==="hotel_folio") inv.folio_payment=fresh.folio_payment;
    if(fresh.scan_only!==undefined) inv.scan_only=fresh.scan_only;
    if(fresh.ocr_version || !inv.ocr_version) inv.ocr_version=fresh.ocr_version||0;
    if(fresh.ocr_version) inv.ocr_error=fresh.ocr_error||"";

    if (!inv.number_manual) {
      if (fresh.number || fresh.reference_number || fresh.number_warning || !(inv.number||inv.reference_number)) {
        const id=fresh.number||fresh.reference_number||"";
        const aux=isAttachment(inv.category_manual?inv:fresh);
        inv.number=aux?"":id;
        inv.reference_number=aux?id:"";
        inv.number_source=fresh.number_source;
        inv.number_warning=fresh.number_warning;
      }
    }
    for(const key of ["buyer_name","seller_name","buyer_tax","seller_tax","buyer_address","seller_address","hotel_address","hotel_name","file_number","confirmation","fields_version"]) {
      if(fresh[key]) inv[key]=fresh[key];
    }
    // OCR 空白不能覆盖以前成功提取的入住日、城市或水单类型。
    if (!inv.category_manual) {
      inv.category_unread=fresh.category_unread;
      if(hasReadableBody || fresh.category_formal) {
        inv.category_formal=Boolean(fresh.category_formal || inv.category_formal);
        inv.category_warning=fresh.category_warning||"";
      } else if(fresh.category_warning && !inv.category_warning && !inv.category_formal) inv.category_warning=fresh.category_warning;
    }
    if (inv.category?.startsWith("hotel") || fresh.category?.startsWith("hotel")) {
      if(fresh.city) {
        inv.city=fresh.city;
        inv.city_source=fresh.city_source||"";
      } else if(inv.route_version===38) inv.city="";
      inv.origin=inv.arrival="";
      if(fresh.folio_hint) inv.folio_hint=fresh.folio_hint;
      delete inv.route_review;
      delete inv.traj_place;
    }
    for (const key of ["issue_date","travel_date","travel_time","travel_end","city","origin","arrival","order_ref","checkin_date","checkout_date","hotel_key","route_version"]) {
      if (inv.category?.startsWith("hotel") && !fresh.category?.startsWith("hotel") && ["city","origin","arrival"].includes(key)) continue;
      if (fresh[key] && !(inv.stay_dates_manual && ["checkin_date","checkout_date"].includes(key))) inv[key]=fresh[key];
    }
    if (!inv.date_manual && (fresh.issue_date || fresh.travel_date)) {
      inv.date=fresh.date;
      inv.date_source=fresh.date_source;
    }
    if (fresh.travel_time) inv.time=fresh.travel_time;
    if(!inv.date_manual && fresh.category==="hotel_folio" && fresh.checkout_date && !fresh.category_unread) {
      inv.date=fresh.checkout_date;inv.date_source="水单离店日期";inv.time="";
    }
  }

  function canUpdateCategory(inv,fresh) {
    if(inv.category_manual || !fresh.category || fresh.category==="other") return false;
    return !fresh.category_unread || fresh.category_formal || inv.category==="other";
  }

  const attemptedScans=new Map();
  let scanRecoveryTimer=null;
  let scanRecovering=false;
  function recordScanAttempt(id) {
    const last=attemptedScans.get(id)||{count:0};
    attemptedScans.set(id,{count:last.count+1,at:Date.now()});
  }
  function needsScanRecovery(f) {
    const inv=f.invoice||{};
    if(!inv.scan_only)return false;
    const incomplete=(!inv.amount_manual && inv.amount==null) ||
      (inv.category==="hotel_folio" && (!inv.checkin_date || !inv.checkout_date)) ||
      (!inv.category_manual && (inv.category_warning || inv.category==="other"));
    const transient=/超时|加载|网络|worker|无法运行|失败|未识别到.*文字/i.test(inv.ocr_error||"");
    if(!inv.ocr_version)return true;
    // Partial OCR with no thrown error is still incomplete; keep it eligible
    // for bounded recovery, including records imported on an older phone session.
    return incomplete || (inv.ocr_version!==E.OCR_VERSION && transient);
  }
  function scanRetryDelay(f) {
    const a=attemptedScans.get(f.id);
    if(!a)return 0;
    if(a.count>=3)return Infinity;
    return Math.max(0,45000-(Date.now()-a.at));
  }
  async function recoverOneScan(f) {
    const trip=activeTrip;
    if(!trip||!trip.files.includes(f)||scanRecovering) return false;
    scanRecovering=true;
    let committing=false;
    try {
      const buf=await getFileBuffer(f);
      if(!buf) {toast("原件缓存暂不可用，未修改数据");return false;}
      const ex=await E.extractPdfTextInBrowser(buf,{filename:f.name,scanAttempt:attemptedScans.get(f.id)?.count||1,onStatus:msg=>{if(!busy())toast(msg);}});
      // OCR 可以在用户上传下一张时运行；只在结果落库时互斥。
      while(activeTrip===trip && trip.files.includes(f) && busy()) await new Promise(r=>setTimeout(r,250));
      if(activeTrip!==trip || !trip.files.includes(f)) return false;
      managing=true;committing=true;
      const fresh=analyzeExtractedInvoice(ex,f.name,f.extra_ctx||f.from_archive||"");
      if(!ex.ocrUsed && !E.inspectPageEvidence(ex.amountBody||"",ex.amountLayout||"",f.name).complete) {
        f.invoice.ocr_version=E.OCR_VERSION;
        f.invoice.ocr_error=ex.ocrError||"未识别到有效文字";
        await persistState();renderTrip();if(dialog.open && draft) previewOrder();
        toast("OCR暂未成功，原件保留，可重试或手动确认");return false;
      }
      const inv=f.invoice;
      if(!ex.ocrUsed) {fresh.ocr_version=E.OCR_VERSION;fresh.ocr_error="";}
      refreshEvidence(inv,fresh,true);
      if(canUpdateCategory(inv,fresh)) {
        inv.category=fresh.category;inv.category_label=fresh.category_label;inv.category_icon=fresh.category_icon;
      }
      sortCurrent();invalidateMerged();await persistState();renderTrip();if(dialog.open && draft) previewOrder();
      const complete=inv.amount!=null && (inv.category!=="hotel_folio" || Boolean(inv.checkin_date&&inv.checkout_date));
      toast(complete?"扫描件重新识别完成，已按轨迹排列":"已重新读取扫描件，仍有字段待核对");
      return complete;
    } catch(_) {
      toast("扫描件识别未完成，原件及已保存数据不变");
      return false;
    } finally {if(committing) managing=false;scanRecovering=false;}
  }
  function scheduleScanRecovery() {
    clearTimeout(scanRecoveryTimer);
    const next=async()=>{
      const pending=(activeTrip?.files||[]).filter(f=>needsScanRecovery(f)&&Number.isFinite(scanRetryDelay(f)));
      if(!pending.length)return;
      if(document.visibilityState!=="visible"||busy()||scanRecovering) {
        scanRecoveryTimer=setTimeout(next,4000);return;
      }
      const f=pending.find(f=>scanRetryDelay(f)===0);
      if(!f){scanRecoveryTimer=setTimeout(next,Math.max(1000,Math.min(...pending.map(scanRetryDelay))));return;}
      recordScanAttempt(f.id);
      await recoverOneScan(f);
      scanRecoveryTimer=setTimeout(next,1000);
    };
    scanRecoveryTimer=setTimeout(next,1500);
  }
  if(typeof document!=="undefined")document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="visible")scheduleScanRecovery();
  });
  if(typeof window!=="undefined")window.addEventListener("online",()=>scheduleScanRecovery());

  async function addPdfBuffers(entries, source = "manual") {
    if (!activeTrip) {
      toast("请先输入如“今天去上海出差”开启行程");
      return { added: 0, updated: 0 };
    }
    const existingByHash = new Map((activeTrip.files || []).map((f) => [f.sha256, f]));
    let added = 0;
    let updated = 0;
    let skippedDeleted = 0;

    let idx = 0;
    const total = entries.length;
    for (const item of entries) {
      idx += 1;
      if (total >= 3) {
        toast(`正在解析发票 ${idx}/${total}：${item.name.slice(0, 24)}...`);
      }
      const hash = await E.sha256Hex(item.buffer);
      if (W.isDeletedEmail(source,hash,deletedInvoiceHashes)) { skippedDeleted++; continue; }
      // 防重铁律：邮箱自动扫描绝不把之前已封存行程里的旧发票再扫进新行程（手动上传不受限制）
      if (source === "email" && (archivedHashes.has(hash) || archivedFileNames.has(item.name))) {
        continue;
      }
      if (source==="email" && parked.some(t=>t.files.some(f=>f.sha256===hash))) continue;
      const blobKey = `inv_${activeTrip.id}_${hash}`;
      const extraCtx = buildItemExtraCtx(item);
      const existing = existingByHash.get(hash);

      if (existing) {
        // 如果已存在但缺少日期/类型/金额，且本次携带了更丰富的压缩包/邮件上下文，则自动补全识别！
        const mergedCtx = [existing.extra_ctx || "", extraCtx].filter(Boolean).join(" ").trim();
        const needsFix =
          !existing.invoice ||
          !existing.invoice.date ||
          existing.invoice.category === "other" ||
          (!existing.invoice.amount_manual && (existing.invoice.amount == null || E.amountNeedsRefresh(existing.invoice)));
        if (needsFix && mergedCtx !== (existing.extra_ctx || "").trim()) {
          existing.extra_ctx = mergedCtx;
          if (!existing.from_archive && item.from_archive) existing.from_archive = item.from_archive;
          let extracted = { text: "", pageCount: existing.pageCount || 1 };
          try {
            const buf = (await getFileBuffer(existing)) || item.buffer;
            extracted = await E.extractPdfTextInBrowser(buf,{allowOcr:false,filename:existing.name});
          } catch (_) {}
          const fresh = analyzeExtractedInvoice(extracted,existing.name,mergedCtx);
          if (existing.invoice && extracted.pageCount>0 && extracted.amountBody!==undefined) refreshEvidence(existing.invoice,fresh,Boolean(extracted.amountBody?.replace(/\s/g,"").length>=12));
          if (!existing.invoice) existing.invoice = fresh;
          else {
            if (!existing.invoice.date && fresh.date) existing.invoice.date = fresh.date;
            if (!existing.invoice.time && fresh.time) existing.invoice.time = fresh.time;
            if (!existing.invoice.category_manual && existing.invoice.category === "other" && fresh.category !== "other") {
              existing.invoice.category = fresh.category;
              existing.invoice.category_label = fresh.category_label;
              existing.invoice.category_icon = fresh.category_icon;
            }

          }
          updated += 1;
        }
        continue;
      }

      let extracted = { text: "", pageCount: 1, scanOnly:true, ocrError:"正文暂未读取，可重新识别" };
      try {
        extracted = await E.extractPdfTextInBrowser(item.buffer, { allowOcr: false, filename:item.name });
      } catch (_) {}

      await saveBlobData(blobKey, item.buffer);
      const invMeta = analyzeExtractedInvoice(extracted,item.name,extraCtx);
      if(extracted.scanOnly && !extracted.ocrUsed) {
        invMeta.ocr_version=0;
        invMeta.ocr_error="原件已保存，正在等待图片文字识别";
        if(invMeta.category==="hotel_invoice" && !invMeta.category_formal) {
          invMeta.category="other";invMeta.category_label=E.CATEGORY_META.other.label;invMeta.category_icon=E.CATEGORY_META.other.icon;
          invMeta.category_warning="住宿扫描件正在识别，暂未确认水单或发票";
        }
      }

      const rec = {
        id: `f_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: item.name,
        size: item.buffer.byteLength,
        pageCount: extracted.pageCount || 1,
        sha256: hash,
        blob_key: blobKey,
        source,
        from_archive: item.from_archive || "",
        extra_ctx: extraCtx,
        invoice: invMeta,
      };
      activeTrip.files.push(rec);
      // 每张原件单独提交，后续文件或OCR失败也不丢已成功上传的记录。
      try { await persistState(); }
      catch(err) {
        activeTrip.files=activeTrip.files.filter(f=>f!==rec);
        blobCache.delete(blobKey);
        await E.blobDelete(blobKey).catch(()=>{});
        throw err;
      }
      existingByHash.set(hash, rec);
      added += 1;
    }

    if (added > 0 || updated > 0) {
      if(source==="manual"){ $("invoice-search").value="";isInvoiceListCollapsed=false; }
      invalidateMerged();
      undo = null;
      sortCurrent();
    }
    await persistState();
    renderTrip();
    scheduleScanRecovery();
    if (added > 0 && updated > 0) {
      toast(`成功导入 ${added} 张新发票，并补全识别 ${updated} 张已有发票！`);
    } else if (added > 0) {
      toast(`成功导入 ${added} 张发票，已保留当前排序规则`);
    } else if (updated > 0) {
      toast(`已自动补全识别 ${updated} 张发票的日期与类型并重新排序！`);
    } else {
      toast("所选发票已存在（自动去重跳过）");
    }
    return { added, updated, skippedDeleted };
  }

  async function loadAllTripBuffers(files) {
    const records = [];
    for (const f of files) {
      const buf = await getFileBuffer(f);
      if (!buf) throw new Error(`缺少原件，请重新导入「${f.name}」`);
      records.push({ name: f.name, buffer: buf });
    }
    return records;
  }

  function computeInvoiceDateSpan(files, fallbackStart) {
    const collect = (includeFuel) => {
      const ds = [];
      for (const f of files || []) {
        const inv = f.invoice || {};
        if (!includeFuel && inv.category === "fuel") continue;
        ds.push(...tripDates(inv));
      }
      return ds.sort();
    };
    let ds = collect(false);
    if (!ds.length) ds = collect(true);
    const startDate = ds.length ? ds[0] : (fallbackStart || localTodayStr());
    const endDate = ds.length ? ds[ds.length - 1] : startDate;
    const same = startDate === endDate;
    return {
      startDate,
      endDate,
      fileTag: same ? startDate : `${startDate}至${endDate}`,
      displayRange: same ? startDate : `${startDate} 至 ${endDate}`,
    };
  }

  async function endAndArchiveTrip() {
    if (!activeTrip) {
      toast("当前没有进行中的行程");
      return;
    }
    const check = E.validateInvoicesBeforeMerge(activeTrip.files);
    const duplicates = duplicateHints().size;
    const issues = check.ok ? "" : check.issues.slice(0, 5).join("\n") + "\n\n";
    if (!confirm(`${duplicates ? duplicates+" 张疑似重复票据，请核对。\n" : ""}${issues}确定结束【${activeTrip.destination}出差】并封存全部 ${activeTrip.files.length} 张票据吗？`)) return;

    const files = activeTrip.files || [];
    const span = computeInvoiceDateSpan(files, activeTrip.start_date);
    let pdfBlobKey = "";
    let totalPages = 0;
    const pdfName = `${span.fileTag}_${activeTrip.destination}出差_报销发票原版合集.pdf`;
    const csvName = `${span.fileTag}_${activeTrip.destination}出差_报销明细.csv`;

    if (files.length > 0) {
      toast("正在原版无损合并并封存...");
      try {
        const records = await loadAllTripBuffers(files);
        const merged = await E.mergeInvoicesLossless(records);
        pdfBlobKey = `arch_${activeTrip.id}`;
        await saveBlobData(pdfBlobKey, merged.bytes);
        totalPages = merged.totalPages;
      } catch (err) {
        toast(`合并失败：${err.message}`);
        return;
      }
    }

    const sum = E.computeSummary(files);
    const csvText = E.buildReimbursementCsv(files);
    const oldBlobKeys = files.map((f) => f.blob_key).filter(Boolean);
    const fileHashes = files.map((f) => f.sha256).filter(Boolean);
    const fileNames = files.map((f) => f.name).filter(Boolean);
    const nextHashes = new Set([...archivedHashes, ...fileHashes]);
    const nextNames = new Set([...archivedFileNames, ...fileNames]);
    const previous = activeTrip;
    archivedTrips.unshift({
      id: activeTrip.id,
      destination: activeTrip.destination,
      start_date: span.startDate,
      end_date: span.endDate,
      date_range: span.displayRange,
      route_span: true,
      ended_at: new Date().toLocaleString("zh-CN"),
      file_count: files.length,
      total_pages: totalPages,
      reimbursable_amount: sum.reimbursable_amount,
      file_hashes: fileHashes,
      file_names: fileNames,
      pdf_name: pdfName,
      pdf_blob_key: pdfBlobKey,
      csv_name: csvName,
      csv_text: csvText,
      numbers: files.filter(f=>!isAttachment(f.invoice)).map(f=>f.invoice?.number).filter(Boolean),
      report_csv: W.report(activeTrip,reportForm),
    });
    activeTrip = null;
    try {
      await persistState({ archived_hashes: [...nextHashes], archived_filenames: [...nextNames] });
    } catch {
      activeTrip = previous;
      archivedTrips.shift();
      toast("封存失败，已保留当前行程。请检查可用空间");
      return;
    }
    undo = null;
    archivedHashes = nextHashes;
    archivedFileNames = nextNames;
    invalidateMerged();
    // 清理已封存行程的单票缓存，释放手机存储空间
    for (const k of oldBlobKeys) {
      blobCache.delete(k);
      E.blobDelete(k).catch(() => {});
    }
    renderTrip();
    renderArchive();
    sendAppNotification(
      `${archivedTrips[0].destination}出差已归档封存`,
      `共 ${files.length} 张发票（${totalPages} 页），预计报销 ¥${sum.reimbursable_amount.toFixed(2)}`
    );
    toast("行程已归档封存！可在底部【归档】随时预览或下载原版 PDF");
  }

  // 事件绑定
  $("btn-cmd-go").addEventListener("click", () => {
    const val = $("cmd-input").value.trim();
    if (!val) { $("cmd-input").focus(); return toast("请先输入目的地或选择示例"); }
    handleCommand(val);
  });
  $("cmd-input").addEventListener("keydown", (e) => {
    if (!e.isComposing && e.key === "Enter") $("btn-cmd-go").click();
  });
  document.querySelectorAll(".chip").forEach((c) => {
    c.addEventListener("click", () => {
      $("cmd-input").value = c.dataset.cmd;
      $("cmd-input").focus();
    });
  });

  $("invoice-search").addEventListener("input", renderTrip);
  $("back-to-invoices").addEventListener("click", () => {
    // 清除筛选时沿用进入前的视图，并把用户选中的分类放回原来的位置。
    const origin = categoryOrigin;
    $("invoice-search").value = "";
    renderTrip();
    const row = origin && Array.from($("invoice-list").children)
      .find(el => el.dataset.category === origin.key);
    if (row) {
      row.focus({ preventScroll: true });
      window.scrollBy(0, row.getBoundingClientRect().top - origin.top);
      return;
    }
    const header = document.querySelector(".list-header");
    header.focus({ preventScroll: true });
    header.scrollIntoView({ block: "start" });
  });
  let importing = false;
  const pendingManualImports=[];
  let importQueueTimer=null;
  let silentMailFetch=null;
  let archiving = false;
  $("btn-end-trip").addEventListener("click", async () => {
    if (busy()) {
      return toast("请等待票据处理完成再封存");
    }
    archiving = true;
    document.querySelector(".webapp-shell").inert = true;
    try {
      await withBusyButton($("btn-end-trip"), "封存中…", endAndArchiveTrip);
    } finally {
      document.querySelector(".webapp-shell").inert = false;
      archiving = false;
    }
  });

  document.querySelector(".upload-label").addEventListener("keydown", e => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      $("file-picker").click();
    }
  });
  $("file-picker").addEventListener("change", async (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = "";
    if (!list.length) return;
    if (!activeTrip && !initializing) return toast("请先开启出差行程");
    pendingManualImports.push({list,tripId:activeTrip?.id});
    if (busy(true)) {
      toast("已接收文件，当前操作结束后将自动导入，请保持页面打开");
      // 只中断尚在等待网络响应的自动邮件扫描；已经取得的票据照常保存。
      silentMailFetch?.abort();
    }
    drainManualImports();
  });

  async function drainManualImports() {
    clearTimeout(importQueueTimer);
    if (!pendingManualImports.length) return;
    if (busy(true)) {
      importQueueTimer=setTimeout(drainManualImports,250);
      return;
    }
    const {list,tripId}=pendingManualImports.shift();
    if (!activeTrip || (tripId && activeTrip.id!==tripId)) {
      toast("行程已变更，未导入文件，请在目标行程重新选择");
      return drainManualImports();
    }
    importing=true;
    try { await importFiles(list); }
    catch(err) { toast(`导入失败：${err?.message||"本地保存失败"}`); }
    finally {
      importing=false;
      scheduleScanRecovery();
      if(pendingManualImports.length) drainManualImports();
    }
  }

  async function importFiles(list) {
    toast(`正在读取 ${list.length} 个文件（支持 PDF / ZIP / JPG / PNG / HEIC）...`);
    const failures=[];
    let added=0, updated=0, valid=0;
    for (let i=0;i<list.length;i++) {
      const f=list[i], cleanName=E.cleanMaybeEncodedName(f.name)||`水单${i+1}`;
      try {
        const buf=await f.arrayBuffer();
        const kind=E.detectFileMagic(buf);
        let entries=[];
        if(kind==="zip") {
          entries=await E.extractPdfsFromZipBuffer(buf,cleanName.toLowerCase().endsWith(".zip")?cleanName:`${cleanName}.zip`,0,null,true);
        } else if(kind==="pdf") {
          entries=[{name:cleanName.toLowerCase().endsWith(".pdf")?cleanName:`${cleanName}.pdf`,buffer:buf,from_archive:""}];
        } else if(["jpg","png","heic"].includes(kind)) {
          toast(`正在将照片转为 PDF（${i+1}/${list.length}）...`);
          const pdfBuf=await E.convertImageToPdfBuffer(buf,kind);
          entries=[{name:`${cleanName.replace(/\.[^.]+$/,"")}.pdf`,buffer:pdfBuf,from_archive:""}];
        }
        if(!entries.length) throw new Error("未找到可读取的 PDF 或照片");
        valid+=entries.length;
        const result=await addPdfBuffers(entries,"manual");
        added+=result.added;updated+=result.updated;
      } catch(err) {
        failures.push(`${cleanName}：${err?.message||"读取失败"}`);
      }
    }
    if(failures.length) toast(`已保存 ${added} 份；${failures.length} 个文件未导入：${failures[0]}`);
    else if(valid) toast(added||updated?`已保存 ${added} 份原件${updated?`，补全 ${updated} 份`:""}；扫描件将在后台识别`:"所选文件已存在（自动去重）");
  }

  $("btn-resort").addEventListener("click", () =>
    withBusyButton($("btn-resort"), "排序中...", async () => {
      dialog.close();
      if (!activeTrip) return;
      rememberOrder();
      toast("正在重新识别未标注发票并按轨迹排序...");
      for (const f of activeTrip.files) {
        const needRecheck = !f.invoice || f.invoice.route_version !== E.ROUTE_VERSION || !f.invoice.category_manual || !f.invoice.date || f.invoice.amount == null || f.invoice.fields_version !== 44 || (!f.invoice.amount_manual && E.amountNeedsRefresh(f.invoice)) || (f.invoice.scan_only===undefined && f.invoice.category?.startsWith("hotel"));
        if (needRecheck) {
          const buf = await getFileBuffer(f);
          if (buf) {
            try {
              const extracted = await E.extractPdfTextInBrowser(buf, { filename:f.name,allowOcr:!scanRecovering,onStatus: (msg) => toast(msg) });
              const fresh = analyzeExtractedInvoice(extracted,f.name,f.extra_ctx || f.from_archive || "");
              if (f.invoice) refreshEvidence(f.invoice,fresh,Boolean(extracted.amountBody?.replace(/\s/g,"").length>=12));
              if (!f.invoice) f.invoice = fresh;
              else {
                if (canUpdateCategory(f.invoice,fresh)) {
                  f.invoice.category = fresh.category;
                  f.invoice.category_label = fresh.category_label;
                  f.invoice.category_icon = fresh.category_icon;
                  if (fresh.hotel_key) f.invoice.hotel_key = fresh.hotel_key;
                  if (fresh.checkin_date && !f.invoice.stay_dates_manual) f.invoice.checkin_date = fresh.checkin_date;
                  if (fresh.checkout_date && !f.invoice.stay_dates_manual) f.invoice.checkout_date = fresh.checkout_date;
                  if (!f.invoice.date_manual && !fresh.category_unread && (fresh.category === "hotel_invoice" || fresh.category === "hotel_folio") && fresh.date && !/元数据|文件名|邮件/.test(fresh.date_source||"")) {
                    f.invoice.date = fresh.date;
                  }
                }
                if (!f.invoice.date && fresh.date) f.invoice.date = fresh.date;
                if (!f.invoice.time && fresh.time) f.invoice.time = fresh.time;

              }
            } catch (_) {}
          }
        }
      }
      activeTrip.rule=null;
      activeTrip.files = E.sortInvoicesByItinerary(activeTrip.files,activeTrip.destination);
      activeTrip.manual_order_locked = false;
      activeTrip.route_policy_version=E.ROUTE_VERSION;
      $("invoice-search").value="";
      isInvoiceListCollapsed=false;
      invalidateMerged();
      await persistState();
      renderTrip();
      toast("已按行踪轨迹重排（当天交通→酒店+水单，油票置底）");
    })
  );

  $("btn-merge-export").addEventListener("click", () =>
    withBusyButton($("btn-merge-export"), "⏳ 正在无损合并...", async () => {
      if (!activeTrip || !activeTrip.files.length) {
        toast("请先添加发票再合并");
        return;
      }
      if (duplicateHints().size && !confirm("发现疑似重复票号，仍要合并全部票据吗？")) return;
      if (!activeTrip.manual_order_locked) {
        sortCurrent();
        await persistState();
        renderTrip();
      }
      // 合并前先校验开票日期、用途分类与金额是否完整
      const check = E.validateInvoicesBeforeMerge(activeTrip.files);
      if (!check.ok) {
        const preview = check.issues.slice(0, 6).join("\n");
        const more = check.issues.length > 6 ? `\n...等共 ${check.issues.length} 项提醒` : "";
        const go = confirm(`合并前校验发现以下待核对项：\n\n${preview}${more}\n\n点「确定」仍按当前顺序生成合并 PDF；点「取消」返回先修正。`);
        if (!go) return;
      } else {
        toast(`校验通过（共 ${check.total} 张，含 ${check.auxCount} 张辅助凭证），正在无损合并...`);
      }
      try {
        const records = await loadAllTripBuffers(activeTrip.files);
        const { bytes, totalPages } = await E.mergeInvoicesLossless(records);
        const span = computeInvoiceDateSpan(activeTrip.files, activeTrip.start_date);
        const name = `${span.fileTag}_${activeTrip.destination}出差_报销发票原版合集.pdf`;
        latestMerged = { bytes, name, totalPages, sizeText: formatBytes(bytes.byteLength) };
        renderMergedReadyCard();
        toast(`合并完成（共 ${totalPages} 页），请点下方【下载合并后文件】或【分享】`);
      } catch (err) {
        toast(`合并失败：${err.message}`);
      }
    })
  );

  $("btn-close-preview").addEventListener("click", () => {
    $("preview-modal").classList.add("hidden");
    $("preview-pages").innerHTML = "";
    if (currentPreviewBlobUrl) {
      const oldUrl = currentPreviewBlobUrl;
      currentPreviewBlobUrl = null;
      setTimeout(() => URL.revokeObjectURL(oldUrl), 1000);
    }
  });
  $("btn-preview-download").addEventListener("click", () => {
    if (previewDownloadPayload) {
      downloadBlob(previewDownloadPayload.bytes, previewDownloadPayload.name, "application/pdf");
    }
  });

  $("btn-preview-merged").addEventListener("click", () =>
    withBusyButton($("btn-preview-merged"), "⏳ 生成预览...", async () => {
      if (!activeTrip || !activeTrip.files.length) {
        toast("请先添加发票再预览合集");
        return;
      }
      if (latestMerged) {
        await openPdfPreview(
          latestMerged.bytes,
          `合集预览（共 ${latestMerged.totalPages} 页）· ${activeTrip.destination}出差`,
          latestMerged.name
        );
        return;
      }
      toast("正在生成原版无损合集预览...");
      try {
        const records = await loadAllTripBuffers(activeTrip.files);
        const { bytes, totalPages } = await E.mergeInvoicesLossless(records);
        const span = computeInvoiceDateSpan(activeTrip.files, activeTrip.start_date);
        const name = `${span.fileTag}_${activeTrip.destination}出差_报销发票原版合集.pdf`;
        latestMerged = { bytes, name, totalPages, sizeText: formatBytes(bytes.byteLength) };
        renderMergedReadyCard();
        await openPdfPreview(bytes, `合集预览（共 ${totalPages} 页）· ${activeTrip.destination}出差`, name);
      } catch (err) {
        toast(`预览失败：${err.message}`);
      }
    })
  );

  $("btn-enable-notify").addEventListener("click", async () => {
    if (!("Notification" in window)) {
      toast("当前环境不支持系统通知（iPhone 请先添加到主屏幕后打开再开启）");
      return;
    }
    const perm = await Notification.requestPermission();
    updateNotifyStatusUI();
    if (perm === "granted") {
      await sendAppNotification("发票助手通知已开启", "有新邮件发票归档或行程封存时，将第一时间提醒你！");
      toast("通知权限已开启！");
    } else {
      toast("未获得通知权限");
    }
  });

  $("btn-force-update").addEventListener("click", async () => {
    if (busy()) return toast("当前操作完成后再检查更新");
    toast("正在检查新版，保留本地发票与可用离线缓存...");
    try {
      if ("serviceWorker" in navigator) {
        const reg=await navigator.serviceWorker.getRegistration();
        if (reg) await Promise.race([reg.update().catch(()=>{}),new Promise(resolve=>setTimeout(resolve,2500))]);
      }
    } catch (_) {}
    window.location.href = `/?refresh=${Date.now()}`;
  });

  // 多邮箱配置、脱敏隐藏防误触与定时自动同步
  let editingEmailId = null;

  function normalizeEmailCfg(raw) {
    const stored = Number(raw?.poll_min ?? DEFAULT_POLL_MIN);
    // V51 一次性将旧版启用中的自动频率改为1分钟；保留明确关闭自动刷新。
    const poll_min = raw?.poll_policy_version === POLL_POLICY_VERSION && [0,1,3,5,10,30].includes(stored)
      ? stored : stored === 0 ? 0 : DEFAULT_POLL_MIN;
    if (!raw) return { accounts: [], poll_min, poll_policy_version: POLL_POLICY_VERSION };
    if (Array.isArray(raw.accounts)) {
      return {
        accounts: raw.accounts.map((a, i) => ({
          id: a.id || `acc_${Date.now()}_${i}`,
          host: a.host || "imap.qq.com",
          username: a.username || "",
          password: a.password || "",
          only_kw: a.only_kw !== false,
          enabled: a.enabled !== false,
        })),
        poll_min,
        poll_policy_version: POLL_POLICY_VERSION,
      };
    }
    // 兼容旧版单邮箱存储，自动平滑迁移为多邮箱数组第 1 项
    const accs = [];
    if (raw.username || raw.password) {
      accs.push({
        id: "acc_legacy_1",
        host: raw.host || "imap.qq.com",
        username: raw.username || "",
        password: raw.password || "",
        only_kw: raw.only_kw !== false,
        enabled: true,
      });
    }
    return { accounts: accs, poll_min, poll_policy_version: POLL_POLICY_VERSION };
  }

  function getEnabledEmailAccounts() {
    if (!cachedEmailCfg || !Array.isArray(cachedEmailCfg.accounts)) return [];
    return cachedEmailCfg.accounts.filter((a) => a.enabled !== false && a.host && a.username && a.password);
  }

  function maskEmailAddr(addr) {
    const s = String(addr || "").trim();
    const at = s.indexOf("@");
    if (at <= 1) return s || "未填写邮箱";
    const name = s.slice(0, at);
    const domain = s.slice(at);
    const head = name.slice(0, Math.min(3, name.length));
    return `${head}***${domain}`;
  }

  function openEmailEditor(acc = null) {
    const box = $("email-editor-box");
    editingEmailId = acc ? acc.id : null;
    $("email-editor-title").textContent = acc ? `编辑邮箱（${maskEmailAddr(acc.username)}）` : "添加新同步邮箱";
    $("em-host").value = (acc && acc.host) || "imap.qq.com";
    const presetSel = $("em-preset");
    if (Array.from(presetSel.options).some((o) => o.value === $("em-host").value)) {
      presetSel.value = $("em-host").value;
    }
    $("em-user").value = (acc && acc.username) || "";
    $("em-pass").value = (acc && acc.password) || "";
    $("em-pass").type = "password";
    $("btn-toggle-pass").textContent = "显示";
    $("em-only-kw").checked = acc ? acc.only_kw !== false : true;
    box.classList.remove("hidden");
  }

  function closeEmailEditor() {
    editingEmailId = null;
    $("em-pass").value = "";
    $("em-pass").type = "password";
    $("btn-toggle-pass").textContent = "显示";
    $("email-editor-box").classList.add("hidden");
  }

  function renderEmailAccounts() {
    const box = $("email-accounts-list");
    if (!box) return;
    const accs = (cachedEmailCfg && cachedEmailCfg.accounts) || [];
    if (!accs.length) {
      box.innerHTML = `<div class="empty-inline" style="padding:14px 8px;">暂未绑定邮箱，点右上角「＋ 添加邮箱」配置（支持添加多个邮箱同时同步）</div>`;
      return;
    }
    box.innerHTML = "";
    accs.forEach((acc, idx) => {
      const item = document.createElement("div");
      item.className = `email-acc-item${acc.enabled === false ? " disabled" : ""}`;
      item.innerHTML = `
        <div class="email-acc-top">
          <div>
            <div class="email-acc-name">${esc(maskEmailAddr(acc.username))}</div>
            <div class="email-acc-meta">${esc(acc.host)} · 授权码已隐藏保护 · ${acc.only_kw !== false ? "仅抓取发票邮件" : "扫描全部附件"}</div>
          </div>
          <label class="chk" style="font-size:12px;font-weight:700;color:var(--pine);flex-shrink:0;">
            <input type="checkbox" class="acc-enable-chk" ${acc.enabled !== false ? "checked" : ""} />
            <span>启用</span>
          </label>
        </div>
        <div class="email-acc-actions">
          <button type="button" class="btn btn-sm btn-secondary acc-test-btn">测试</button>
          <button type="button" class="btn btn-sm btn-secondary acc-edit-btn">编辑</button>
          <button type="button" class="btn btn-sm btn-danger-outline acc-del-btn">删除</button>
        </div>
      `;
      item.querySelector(".acc-enable-chk").addEventListener("change", async (e) => {
        accs[idx].enabled = e.target.checked;
        await W.saveEmail(cachedEmailCfg);
        renderEmailAccounts();
        renderTrip();
        toast(e.target.checked ? "已启用该邮箱同步" : "已暂停该邮箱同步");
      });
      item.querySelector(".acc-test-btn").addEventListener("click", async (e) => {
        await withBusyButton(e.currentTarget, "测试中...", async () => {
          try {
            const resp = await fetch("/api/scan-email", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ imap_host: acc.host, username: acc.username, password: acc.password, test_only: true }),
            });
            const data = await resp.json();
            toast(data.ok ? `${maskEmailAddr(acc.username)} 连接成功！` : `❌ ${data.error || "连接失败"}`);
          } catch (_) {
            toast("❌ 无法连接测试接口，请检查网络");
          }
        });
      });
      item.querySelector(".acc-edit-btn").addEventListener("click", () => openEmailEditor(acc));
      item.querySelector(".acc-del-btn").addEventListener("click", async () => {
        if (!confirm(`确定删除已绑定的邮箱 ${maskEmailAddr(acc.username)} 吗？`)) return;
        accs.splice(idx, 1);
        await W.saveEmail(cachedEmailCfg);
        closeEmailEditor();
        renderEmailAccounts();
        renderTrip();
        toast("已删除该邮箱配置");
      });
      box.appendChild(item);
    });
  }

  $("em-preset").addEventListener("change", (e) => {
    $("em-host").value = e.target.value;
  });
  $("btn-add-email").addEventListener("click", () => openEmailEditor(null));
  $("btn-close-email-editor").addEventListener("click", closeEmailEditor);
  $("btn-toggle-pass").addEventListener("click", () => {
    const inp = $("em-pass");
    inp.type = inp.type === "password" ? "text" : "password";
    $("btn-toggle-pass").textContent = inp.type === "password" ? "显示" : "隐藏";
  });
  $("em-poll-min").addEventListener("change", async (e) => {
    if (!cachedEmailCfg) cachedEmailCfg = normalizeEmailCfg(null);
    cachedEmailCfg.poll_min = parseInt(e.target.value, 10) || 0;
    await W.saveEmail(cachedEmailCfg);
    setupAutoEmailPoller();
    renderTrip();
    toast(cachedEmailCfg.poll_min > 0 ? `已设为每 ${cachedEmailCfg.poll_min} 分钟自动扫描` : "已关闭自动刷新（仅手动同步）");
  });

  async function syncEmail(silent = false) {
    if (busy() || dialog.open || document.body.classList.contains("is-reordering")) return;
    if (!activeTrip || activeTrip.status !== "active") {
      if (!silent) toast("请先开启处于进行中的出差行程");
      return;
    }
    if (!cachedEmailCfg) {
      cachedEmailCfg = normalizeEmailCfg(await W.loadEmail());
    }
    const accounts = getEnabledEmailAccounts();
    if (!accounts.length) {
      if (!silent) toast("请先在底部【设置】添加并启用至少一个邮箱");
      return;
    }
    isSyncingEmail = true;
    lastAutoSyncTs = Date.now();
    forceAutoSyncPending = false;
    const syncBtn = $("btn-sync-email");
    const origBtnText = syncBtn ? syncBtn.innerHTML : "";
    if (!silent && syncBtn) {
      syncBtn.disabled = true;
      syncBtn.textContent = "扫描中...";
    }
    if (!silent) toast(`正在增量扫描 ${accounts.length} 个邮箱的发票、压缩包与下载链接...`);
    try {
      const knownSet = new Set([
        ...(activeTrip.files || [])
          .filter((f) => f.sha256 && f.invoice && f.invoice.date && f.invoice.category !== "other")
          .map((f) => f.sha256),
        ...archivedHashes,
        ...parked.flatMap(t=>t.files.map(f=>f.sha256).filter(Boolean)),
      ]);

      let totalAdded = 0;
      let totalUpdated = 0;
      let totalZips = 0;
      let totalSkipped = 0, totalDeletedSkipped = 0;
      let totalLinked = 0, totalLinkFailed = 0, totalLinkDeferred = 0, totalDirect = 0, totalRelay = 0;
      let anyHasMore = false;
      const errors = [];

      for (let ai = 0; ai < accounts.length; ai++) {
        const acc = accounts[ai];
        if (!silent && accounts.length > 1) {
          toast(`正在扫描第 ${ai + 1}/${accounts.length} 个邮箱（${maskEmailAddr(acc.username)}）...`);
        }
        try {
          if(pendingManualImports.length) break;
          const ctrl=new AbortController();
          if(silent) silentMailFetch=ctrl;
          let data;
          try { const resp = await fetch("/api/scan-email", {
            signal:ctrl.signal,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imap_host: acc.host,
              username: acc.username,
              password: acc.password,
              since_date: activeTrip.start_date,
              only_invoice_keywords: acc.only_kw !== false,
              known_hashes: [...knownSet],
              deleted_hashes: [...deletedInvoiceHashes],
            }),
          });
          data = await resp.json();
          } finally { if(silentMailFetch===ctrl) silentMailFetch=null; }
          if (!data.ok) {
            errors.push(`${maskEmailAddr(acc.username)}：${data.error || "同步失败"}`);
            continue;
          }
          totalZips += Number(data.unpacked_zips || 0);
          totalSkipped += Number(data.skipped_known || 0);
          totalDeletedSkipped += Number(data.skipped_deleted || 0);
          totalLinked += Number(data.links_downloaded || 0);
          totalRelay += Number(data.links_relayed || 0);
          totalLinkFailed += Number(data.links_failed || 0);
          totalLinkDeferred += Number(data.links_deferred || 0);
          if (data.has_more) anyHasMore = true;

          const files = data.files || [];
          const entries = [];
          for (const f of files) {
            const bin = atob(f.base64);
            const u8 = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
            let finalBuf = u8.buffer;
            let finalName = f.name;
            const kind = E.detectFileMagic(finalBuf);
            if (kind === "jpg" || kind === "png") {
              try {
                finalBuf = await E.convertImageToPdfBuffer(finalBuf, kind);
                finalName = `${finalName.replace(/\.[^.]+$/, "")}.pdf`;
              } catch (_) {
                continue;
              }
            }
            entries.push({
              name: finalName,
              buffer: finalBuf,
              from_archive: f.from_archive || "",
              zip_inner_path: f.zip_inner_path || "",
              zip_entry_date: f.zip_entry_date || "",
              zip_meta_text: f.zip_meta_text || "",
              subject: f.subject || "",
              mail_body: f.mail_body || "",
              mail_date: f.mail_date || "",
            });
          }
          // Cloud connectivity may fail even though the phone can reach the mainland provider.
          // Preserve normal attachments and download allowlisted failed links directly on this device.
          const candidates = Array.isArray(data.client_links) ? data.client_links.slice(0, 16) : [];
          for (const candidate of candidates) {
            if(pendingManualImports.length) break;
            try {
              if (!silent) toast("云端下载失败，正在尝试本机直连发票平台…");
              const direct = await E.downloadInvoiceInBrowser(candidate);
              entries.push(...direct.entries);
              totalLinked++; totalDirect++;
              if (direct.kind === "zip") totalZips++;
              if (candidate.reason === "deferred") totalLinkDeferred = Math.max(0, totalLinkDeferred - 1);
              else totalLinkFailed = Math.max(0, totalLinkFailed - 1);
            } catch (_) { /* Keep the original failure count; normal attachments still import. */ }
          }
          if (!entries.length) continue;
          const res = await addPdfBuffers(entries, "email");
          totalAdded += res ? res.added : 0;
          totalUpdated += res ? res.updated : 0;
          totalDeletedSkipped += res?.skippedDeleted || 0;
          for (const f of activeTrip.files || []) {
            if (f.sha256) knownSet.add(f.sha256);
          }
        } catch (_) {
          errors.push(`${maskEmailAddr(acc.username)}：网络连接失败`);
        }
      }

      if(pendingManualImports.length) forceAutoSyncPending=true;
      activeTrip.last_sync_time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
      await persistState();
      renderTrip();

      const moreTip = anyHasMore ? "（附件较多，再点一次「同步邮箱」可继续拉取剩余批次）" : "";
      const linkTip = (totalLinkFailed ? `（${totalLinkFailed} 个发票链接云端和本机均未取得有效文件，请核对网络或邮件）` : "") + (totalLinkDeferred ? `（${totalLinkDeferred} 个链接暂未下载）` : "");
      const errTip = (errors.length ? `（部分失败：${errors[0]}）` : "") + linkTip + (totalDeletedSkipped ? `（跳过 ${totalDeletedSkipped} 份已删除原件）` : "");
      if (totalAdded > 0) {
        const zipNote = (totalZips > 0 ? `（含 ${totalZips} 个压缩包自动解压）` : "") + (totalLinked > 0 ? `（含邮件下载链接${totalRelay ? "·Mac 中转" : ""}${totalDirect ? "·本机直连" : ""}）` : "");
        const msg = `新归集 ${totalAdded} 张发票${zipNote}，已按当前规则排列。${moreTip}${errTip}`;
        sendAppNotification(`${activeTrip.destination}出差收到新发票`, msg);
        toast(msg);
      } else if (totalUpdated > 0 && !silent) {
        toast(`已从压缩包/邮件补全识别 ${totalUpdated} 张发票！${moreTip}${errTip}`);
      } else if (!silent) {
        if (errors.length === accounts.length) {
          toast(`邮箱同步失败：${errors[0]}`);
        } else {
          toast(
            totalSkipped > 0
              ? `已扫描 ${accounts.length} 个邮箱，${totalSkipped} 张已有发票自动去重，暂无新增${errTip}`
              : `已扫描 ${accounts.length} 个邮箱，暂无新增发票${errTip}`
          );
        }
      }
    } finally {
      isSyncingEmail = false;
      if(pendingManualImports.length) drainManualImports();
      if (!silent && syncBtn) {
        syncBtn.disabled = false;
        syncBtn.innerHTML = origBtnText;
      }
    }
  }

  function setupAutoEmailPoller() {
    if (autoPollTimer !== null) clearInterval(autoPollTimer);
    autoPollTimer = null;
    const pollMin = Number(cachedEmailCfg?.poll_min ?? DEFAULT_POLL_MIN);
    if (!pollMin || pollMin <= 0) { forceAutoSyncPending = false; return; }
    // 轻量检查不发送网络请求；到达间隔才扫描，忙碌结束后可立即补扫。
    autoPollTimer = setInterval(maybeAutoSyncEmail, 1000);
    maybeAutoSyncEmail();
  }

  function maybeAutoSyncEmail(force = false) {
    if (force === true && !isSyncingEmail) forceAutoSyncPending = true;
    const pollMin = Number(cachedEmailCfg?.poll_min ?? DEFAULT_POLL_MIN);
    if (!pollMin || pollMin <= 0) { forceAutoSyncPending = false; return; }
    if (document.visibilityState !== "visible" || navigator.onLine === false) return;
    if (!activeTrip || activeTrip.status !== "active" || !getEnabledEmailAccounts().length) return;
    if (busy() || dialog.open || document.body.classList.contains("is-reordering")) return;
    const elapsed = Date.now() - lastAutoSyncTs;
    const due = !lastAutoSyncTs || elapsed >= pollMin * 60 * 1000;
    // 连续切换、回前台或恢复网络时，5秒内已发起扫描则不重复。
    const resumeDue = forceAutoSyncPending && (!lastAutoSyncTs || elapsed >= 5000);
    forceAutoSyncPending = false;
    if (due || resumeDue) syncEmail(true).catch(() => {});
  }

  $("btn-test-email").addEventListener("click", () =>
    withBusyButton($("btn-test-email"), "测试中...", async () => {
      const host = $("em-host").value.trim();
      const username = $("em-user").value.trim();
      const password = $("em-pass").value.trim();
      if (!host || !username || !password) {
        toast("请先填写邮箱服务器、账号和授权码");
        return;
      }
      try {
        const resp = await fetch("/api/scan-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imap_host: host, username, password, test_only: true }),
        });
        const data = await resp.json();
        toast(data.ok ? `${data.message || "邮箱连接成功！"}` : `❌ ${data.error || "连接失败"}`);
      } catch (_) {
        toast("❌ 无法连接测试接口，请检查网络");
      }
    })
  );

  $("btn-save-email").addEventListener("click", async () => {
    const host = $("em-host").value.trim();
    const username = $("em-user").value.trim();
    const password = $("em-pass").value.trim();
    const only_kw = $("em-only-kw").checked;
    if (!host || !username || !password) {
      toast("请填写完整的 IMAP 服务器、邮箱账号和授权码");
      return;
    }
    if (!cachedEmailCfg || !Array.isArray(cachedEmailCfg.accounts)) {
      cachedEmailCfg = normalizeEmailCfg(null);
    }
    if (editingEmailId) {
      const target = cachedEmailCfg.accounts.find((a) => a.id === editingEmailId);
      if (target) {
        target.host = host;
        target.username = username;
        target.password = password;
        target.only_kw = only_kw;
      }
    } else {
      cachedEmailCfg.accounts.push({
        id: `acc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        host,
        username,
        password,
        only_kw,
        enabled: true,
      });
    }
    cachedEmailCfg.poll_min = parseInt($("em-poll-min").value, 10) || 0;
    await W.saveEmail(cachedEmailCfg);
    closeEmailEditor();
    renderEmailAccounts();
    setupAutoEmailPoller();
    renderTrip();
    toast(`已安全保存并隐藏（当前共 ${cachedEmailCfg.accounts.length} 个邮箱）`);
  });

  $("btn-sync-email").addEventListener("click", () => syncEmail(false));

  // 平滑迁移旧版内联二进制到独立的 blobs 表（老用户升级零数据丢失）
  async function migrateLegacyBlobs() {
    let migrated = false;
    if (activeTrip && Array.isArray(activeTrip.files)) {
      for (const f of activeTrip.files) {
        if (f.buffer) {
          const key = f.blob_key || `inv_${f.sha256 || f.id}`;
          await saveBlobData(key, f.buffer);
          f.blob_key = key;
          delete f.buffer;
          migrated = true;
        }
      }
    }
    if (Array.isArray(archivedTrips)) {
      for (const a of archivedTrips) {
        if (a.pdf_bytes) {
          const key = a.pdf_blob_key || `arch_${a.id}`;
          await saveBlobData(key, a.pdf_bytes);
          a.pdf_blob_key = key;
          delete a.pdf_bytes;
          migrated = true;
        }
      }
    }
    if (migrated) await persistState();
  }

  // 初始化恢复数据
  async function init() {
    parked = await E.dbGet("parked",[]);
    templates = await E.dbGet("templates",[]);
    reportForm = await E.dbGet("report_form", W.defaultForm);
    activeTrip = await E.dbGet("active_trip", null);
    archivedTrips = await E.dbGet("archived_trips", []);
    archivedHashes = new Set((await E.dbGet("archived_hashes", [])) || []);
    deletedInvoiceHashes = new Set(W.normalizeDeletedHashes(await E.dbGet("deleted_invoice_hashes", [])));
    archivedFileNames = new Set((await E.dbGet("archived_filenames", [])) || []);
    rebuildArchivedIndex();
    try {
      const raw = await W.loadEmail();
      cachedEmailCfg = normalizeEmailCfg(raw);
      if (raw && raw.poll_policy_version !== POLL_POLICY_VERSION) {
        // 仅迁移频率与标记，保留原账号、授权码及加密存储。
        try { await W.saveEmail({ ...raw, poll_min: cachedEmailCfg.poll_min, poll_policy_version: POLL_POLICY_VERSION }); } catch (_) {}
      }
    } catch {
      cachedEmailCfg = normalizeEmailCfg(null);
      $("view-email").querySelector(".hint-text").textContent="邮箱配置无法解密，已暂停邮箱操作。请使用原浏览器和 HTTPS。";
      $("btn-add-email").disabled=true;
      $("em-poll-min").disabled=true;
    }
    await migrateLegacyBlobs();
    $("em-poll-min").value = String(cachedEmailCfg.poll_min ?? DEFAULT_POLL_MIN);
    renderEmailAccounts();
    updateNotifyStatusUI();
    const routeMigration=activeTrip && activeTrip.route_policy_version!==E.ROUTE_VERSION;
    if(routeMigration) {
      activeTrip.rule=null; activeTrip.manual_order_locked=false;
      activeTrip.route_policy_version=E.ROUTE_VERSION;
      isInvoiceListCollapsed=false;
    }
    if (activeTrip?.files?.length) sortCurrent();
    if(routeMigration) await persistState();
    renderTrip();
    renderArchive();

    // 旧版记录仅在解析器就绪后补全一次轨迹字段。
    if (window.pdfjsLib && activeTrip?.files?.length) {
      let autoFixed = 0;
      for (const f of activeTrip.files) {
        const needRecheck = f.invoice?.route_version !== E.ROUTE_VERSION || f.invoice.fields_version !== 44 || (!f.invoice.amount_manual && E.amountNeedsRefresh(f.invoice)) || (f.invoice.scan_only===undefined && f.invoice.category?.startsWith("hotel"));
        if (needRecheck) {
          const buf = await getFileBuffer(f);
          if (buf) {
            try {
              const extracted = await E.extractPdfTextInBrowser(buf, { allowOcr: false,filename:f.name });
              const fresh = analyzeExtractedInvoice(extracted,f.name,f.extra_ctx || f.from_archive || "");
              if (f.invoice) {
                const prior=JSON.stringify(f.invoice);
                refreshEvidence(f.invoice,fresh,Boolean(extracted.amountBody?.replace(/\s/g,"").length>=12));
                if (JSON.stringify(f.invoice)!==prior) autoFixed++;
              }
              if (!f.invoice) { f.invoice = fresh; autoFixed += 1; }
              else {
                if (canUpdateCategory(f.invoice,fresh) && fresh.category !== f.invoice.category) {
                  f.invoice.category = fresh.category;
                  f.invoice.category_label = fresh.category_label;
                  f.invoice.category_icon = fresh.category_icon;
                  if (fresh.hotel_key) f.invoice.hotel_key = fresh.hotel_key;
                  if (fresh.checkin_date && !f.invoice.stay_dates_manual) f.invoice.checkin_date = fresh.checkin_date;
                  if (fresh.checkout_date && !f.invoice.stay_dates_manual) f.invoice.checkout_date = fresh.checkout_date;
                  if (!f.invoice.date_manual && !fresh.category_unread && (fresh.category === "hotel_invoice" || fresh.category === "hotel_folio") && fresh.date && !/元数据|文件名|邮件/.test(fresh.date_source||"")) {
                    f.invoice.date = fresh.date;
                  }
                  autoFixed += 1;
                }
                if (!f.invoice.date && fresh.date) { f.invoice.date = fresh.date; autoFixed += 1; }
                if (!f.invoice.time && fresh.time) f.invoice.time = fresh.time;

              }
            } catch (_) {}
          }
        }
      }
      // 检查是否存在油票未置底（油票后面还有非油票）
      let seenFuel = false;
      let fuelMisplaced = false;
      for (const f of activeTrip.files) {
        if (f.invoice && f.invoice.category === "fuel") seenFuel = true;
        else if (seenFuel) { fuelMisplaced = true; break; }
      }
      if (autoFixed > 0 || (fuelMisplaced && !activeTrip.rule && !activeTrip.manual_order_locked)) {
        invalidateMerged();
        sortCurrent();
        await persistState();
        renderTrip();
      }
    }
  }

  // PDF.js 使用 defer 加载。旧记录迁移不能在解析器就绪前用空文本覆盖票种。
  function startApp() {
    init().then(()=>{
      clearTimeout(window.invoiceStartupTimer);
      const n=$("startup-notice"); if(n)n.hidden=true;
      // 本地行程、账号及删除指纹恢复成功后立即发起首次同步。
      initializing=false;
      setupAutoEmailPoller();
      scheduleScanRecovery();
    }).catch(()=>{
      clearTimeout(window.invoiceStartupTimer);
      const n=$("startup-notice");
      if(n){n.textContent="本地行程暂时无法读取。请关闭后重新打开或刷新页面；不要清除网站数据。";n.hidden=false;}
    }).finally(()=>{ initializing=false; });
  }
  if (document.readyState==="loading") document.addEventListener("DOMContentLoaded", startApp, {once:true});
  else startApp();
})();
