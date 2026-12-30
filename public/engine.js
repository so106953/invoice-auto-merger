/**
 * 出差发票 Web App 核心引擎（纯前端离线可用）
 * - 自然语言出差指令解析（下周一去上海出差 / 12月5号去北京出差 / 行程结束）
 * - PDF 文本提取（pdf.js）+ 8 类发票识别 + 日期/时间/金额/酒店名提取
 * - 行踪轨迹排序铁律：当天交通（过路费/高铁/打车/行程单）→ 当天酒店发票+配对水单；油票统一置底
 * - 原版无损合并（pdf-lib PDFDocument.copyPages，零重绘、不压缩、不乱码）
 * - IndexedDB 本地持久化（手机刷新/关闭不丢数据）
 */

(function (globalScope) {
  const CATEGORY_META = {
    toll: { label: "过路费", icon: "🛣️", order: 10 },
    toll_itinerary: { label: "过路费行程单", icon: "🗺️", order: 15 },
    train: { label: "高铁/机票", icon: "🚄", order: 20 },
    taxi: { label: "打车发票", icon: "🚕", order: 30 },
    taxi_itinerary: { label: "打车行程单", icon: "🗺️", order: 35 },
    other: { label: "其他发票", icon: "📄", order: 40 },
    hotel_invoice: { label: "酒店发票", icon: "🏨", order: 80 },
    hotel_folio: { label: "酒店水单", icon: "🧾", order: 85 },
    fuel: { label: "油票", icon: "⛽", order: 999 },
  };

  const WEEKDAY_MAP = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7, "1": 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7 };

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatDateYMD(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function addDays(d, days) {
    const res = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    res.setDate(res.getDate() + days);
    return res;
  }

  function naturalCompare(a, b) {
    return String(a || "").localeCompare(String(b || ""), "zh-CN", { numeric: true, sensitivity: "base" });
  }

  /**
   * 1. 自然语言出差指令解析
   */
  function parseTripCommand(text, todayDate) {
    const raw = (text || "").trim();
    const now = todayDate ? new Date(todayDate) : new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (!raw) return { action: "unknown", error: "请输入出差指令" };

    const endKws = ["行程结束", "结束行程", "出差结束", "结束出差", "归档封存", "封存行程", "报销完成"];
    if (endKws.some((k) => raw.includes(k))) {
      return { action: "end" };
    }

    let startD = null;
    const mYmd = raw.match(/(20\d{2})\s*[年\-/.]\s*(\d{1,2})\s*[月\-/.]\s*(\d{1,2})\s*[日号]?/);
    if (mYmd) {
      startD = new Date(parseInt(mYmd[1], 10), parseInt(mYmd[2], 10) - 1, parseInt(mYmd[3], 10));
    }
    if (!startD) {
      const mMd = raw.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/);
      if (mMd) {
        const mm = parseInt(mMd[1], 10) - 1;
        const dd = parseInt(mMd[2], 10);
        let cand = new Date(base.getFullYear(), mm, dd);
        if ((base - cand) / 86400000 > 30) cand = new Date(base.getFullYear() + 1, mm, dd);
        startD = cand;
      }
    }
    if (!startD) {
      const mDay = raw.match(/(?:本月|这个月|下个月|下月)?(\d{1,2})\s*号/);
      if (mDay) {
        const dd = parseInt(mDay[1], 10);
        let yy = base.getFullYear();
        let mm = base.getMonth();
        if (raw.includes("下月") || raw.includes("下个月")) {
          mm += 1;
          if (mm > 11) { mm = 0; yy += 1; }
        }
        let cand = new Date(yy, mm, dd);
        if (cand < base && !raw.includes("下月") && !raw.includes("下个月") && (base - cand) / 86400000 > 7) {
          mm += 1;
          if (mm > 11) { mm = 0; yy += 1; }
          cand = new Date(yy, mm, dd);
        }
        startD = cand;
      }
    }
    if (!startD) {
      const mWk = raw.match(/(下周|下星期|本周|这周|这星期|周|星期)([一二三四五六日天1-7])/);
      if (mWk) {
        const prefix = mWk[1];
        const targetWd = WEEKDAY_MAP[mWk[2]]; // 1..7
        const curWd = base.getDay() === 0 ? 7 : base.getDay();
        const mondayThisWeek = addDays(base, 1 - curWd);
        if (prefix === "下周" || prefix === "下星期") {
          startD = addDays(mondayThisWeek, 7 + targetWd - 1);
        } else if (prefix === "本周" || prefix === "这周" || prefix === "这星期") {
          startD = addDays(mondayThisWeek, targetWd - 1);
        } else {
          const delta = (targetWd - curWd + 7) % 7;
          startD = addDays(base, delta);
        }
      }
    }
    if (!startD) {
      if (raw.includes("大后天")) startD = addDays(base, 3);
      else if (raw.includes("后天")) startD = addDays(base, 2);
      else if (raw.includes("明天")) startD = addDays(base, 1);
      else startD = base;
    }

    let endDateStr = "";
    const mDur = raw.match(/(\d{1,2})\s*天/);
    if (mDur) {
      const days = Math.max(1, parseInt(mDur[1], 10));
      endDateStr = formatDateYMD(addDays(startD, days - 1));
    }

    let destination = "出差行程";
    const mDest = raw.match(/(?:去|到|赴|前往|出差去|出差到)\s*([\u4e00-\u9fa5A-Za-z]{2,12}?)(?:出差|公干|开会|参会|拜访|办事|，|,|。|$)/);
    if (mDest) {
      destination = mDest[1].trim();
    } else {
      const mDest2 = raw.match(/([\u4e00-\u9fa5]{2,8})出差/);
      if (mDest2) {
        const cleaned = mDest2[1].replace(/^(?:我|准备|计划|打算|要|明天|后天|今天|下周[一二三四五六日天]|本周[一二三四五六日天]|\d+号|\d+月\d+[日号])+/, "");
        if (cleaned) destination = cleaned;
      }
    }

    if (destination === "出差行程") {
      if (/^[一-龥A-Za-z]{2,12}$/.test(raw) && !/出差|明天|今天|后天|下周|行程|^去|^到/.test(raw)) destination = raw;
      else return { action: "unknown", error: "请写明目的地，例如「明天去上海出差」" };
    }
    return {
      action: "start",
      destination,
      start_date: formatDateYMD(startD),
      end_date: endDateStr,
      raw_command: raw,
    };
  }

  /**
   * 2. 发票文本分析（分类、日期、时间、金额、酒店名）
   */
  function normalizeDateStr(y, m, d) {
    const yi = parseInt(y, 10), mi = parseInt(m, 10), di = parseInt(d, 10);
    if (yi >= 2000 && yi <= 2099 && mi >= 1 && mi <= 12 && di >= 1 && di <= new Date(yi, mi, 0).getDate()) {
      return `${yi}-${pad2(mi)}-${pad2(di)}`;
    }
    return "";
  }

  function extractDateAndTime(text, filename, extraContext, category) {
    const rawAll = `${text || ""}\n${filename || ""}\n${extraContext || ""}`;
    // 关键修复：中国电子发票在 pdf.js 中常被拆成单字带空格（如 "开 票 日 期 ： 2 0 2 6 年 1 1 月 3 0 日"）
    // 生成去空白紧凑版文本，彻底解决逐字空格导致日期与关键词匹配失败的问题
    const nospace = rawAll.replace(/[\s\u00A0\u3000]+/g, "");
    const compact = rawAll.replace(/[ \t]+/g, " ");

    let eventTime = "";
    const timePats = [
      /(?:发车时间|上车时间|乘车时间|出口时间|通行时间|开票时间|交易时间)[:：;；]?(?:\d{4}[年\-/.]\d{1,2}[月\-/.]\d{1,2}日?)?(\d{1,2}:\d{2})/,
      /\d{4}[年\-/.]\d{1,2}[月\-/.]\d{1,2}日?(\d{1,2}:\d{2})/,
    ];
    for (const tp of timePats) {
      const tm = nospace.match(tp) || compact.match(tp);
      if (tm) {
        const [hh, mm] = tm[1].split(":").map((x) => parseInt(x, 10));
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
          eventTime = `${pad2(hh)}:${pad2(mm)}`;
          break;
        }
      }
    }

    const travelPats = [
      /(?:乘车日期|发车日期|出行日期|通行日期|上车时间|交易日期)[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
    ];
    // 酒店入住/离店日期单独提取（用于还原“当天交通 → 当晚入住酒店+水单 → 次日返程交通”的真实行动轨迹）
    let checkinDate = "";
    let checkoutDate = "";
    const ciM = nospace.match(/(?:入住日期|入住时间|到店日期|到店时间|入店日期|入店时间|抵店日期|抵店时间)[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/);
    if (ciM) checkinDate = normalizeDateStr(ciM[1], ciM[2], ciM[3]);
    const coM = nospace.match(/(?:离店日期|离店时间|离开日期|离开时间|结账日期|结账时间|退房日期|退房时间)[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/);
    if (coM) checkoutDate = normalizeDateStr(coM[1], coM[2], coM[3]);
    if (!checkinDate && (category === "hotel_invoice" || category === "hotel_folio")) {
      const rangeM = nospace.match(/(20\d{2})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?(?:至|~|到|-)(20\d{2})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/);
      if (rangeM) {
        checkinDate = normalizeDateStr(rangeM[1], rangeM[2], rangeM[3]);
        if (!checkoutDate) checkoutDate = normalizeDateStr(rangeM[4], rangeM[5], rangeM[6]);
      }
    }

    const hotelPats = [
      /(?:离店日期|离店时间|离开日期|离开时间|结账日期|结账时间|退房日期|退房时间)[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
      /(?:入住日期|入住时间|到店日期|到店时间|入店日期|入店时间|抵店日期|抵店时间)[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
    ];
    const issuePats = [
      /开票日期[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
      /填开日期[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
      /制单日期[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
      /(?:打印日期|打印时间)[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
      /申请(?:开票)?(?:日期|时间)[:：;；]?(\d{4})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/,
    ];

    // 精准识别开票/出行日期：酒店发票优先开票日期、酒店水单优先离店日期、交通优先出行/通行日、油票优先开票日
    let orderedPats;
    if (category === "hotel_invoice") {
      orderedPats = [...issuePats, ...hotelPats, ...travelPats];
    } else if (category === "hotel_folio") {
      orderedPats = [...hotelPats, ...issuePats, ...travelPats];
    } else if (category === "fuel") {
      orderedPats = [...issuePats, ...travelPats, ...hotelPats];
    } else {
      orderedPats = [...travelPats, ...issuePats, ...hotelPats];
    }

    const ret = (date, time, date_source) => ({
      date,
      time,
      date_source,
      checkin_date: checkinDate,
      checkout_date: checkoutDate,
    });

    for (const pat of orderedPats) {
      const m = nospace.match(pat);
      if (m) {
        const dt = normalizeDateStr(m[1], m[2], m[3]);
        if (dt) return ret(dt, eventTime, "出行/开票日期");
      }
    }
    const anyDate = nospace.match(/(20\d{2})[年\-/.](\d{1,2})[月\-/.](\d{1,2})日?/);
    if (anyDate) {
      const dt = normalizeDateStr(anyDate[1], anyDate[2], anyDate[3]);
      if (dt) return ret(dt, eventTime, "正文日期");
    }
    const fnDate = `${filename || ""} ${extraContext || ""}`.match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/);
    if (fnDate) {
      const dt = normalizeDateStr(fnDate[1], fnDate[2], fnDate[3]);
      if (dt) return ret(dt, eventTime, "文件名/上下文日期");
    }
    // 兜底：解析 PDF Metadata 的 D:YYYYMMDDHHMMSS
    const pdfMetaDate = rawAll.match(/D:(20\d{2})(\d{2})(\d{2})(?:(\d{2})(\d{2}))?/);
    if (pdfMetaDate) {
      const dt = normalizeDateStr(pdfMetaDate[1], pdfMetaDate[2], pdfMetaDate[3]);
      const tm = pdfMetaDate[4] && pdfMetaDate[5] ? `${pdfMetaDate[4]}:${pdfMetaDate[5]}` : eventTime;
      if (dt) return ret(dt, tm, "PDF元数据日期");
    }
    // 兜底：解析邮件 RFC2822 英文日期（如 "30 Nov 2026 12:05:06"）
    const enMonths = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
    const rfcDate = rawAll.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(20\d{2})(?:\s+(\d{1,2}):(\d{2}))?/i);
    if (rfcDate) {
      const mo = enMonths[rfcDate[2].toLowerCase()];
      const dt = normalizeDateStr(rfcDate[3], mo, rfcDate[1]);
      const tm = rfcDate[4] && rfcDate[5] ? `${pad2(parseInt(rfcDate[4], 10))}:${rfcDate[5]}` : eventTime;
      if (dt) return ret(dt, tm, "邮件/压缩包时间");
    }
    return ret("", eventTime, "未识别日期");
  }

  const AMOUNT_VERSION = 55;
  // V55 only changes road toll itinerary amounts: do not needlessly re-read V54 scans.
  function amountNeedsRefresh(inv) {
    return Boolean(inv && !inv.amount_manual &&
      (inv.amount_version < (inv.category === "toll_itinerary" ? AMOUNT_VERSION : 54) || !inv.amount_version));
  }
  const OCR_VERSION = 60;
  const ROUTE_VERSION = 53;
  const amountNumber = "(?:\\d{1,3}(?:,\\d{3})+|\\d{1,7})(?:\\.\\d{1,2})?";
  const amountValue = "[:=]?\\s*[【\\[(]?\\s*[¥￥]?\\s*(" + amountNumber + ")(?![\\d.,%])";
  const amountText = value => normalizeExtracted(value).replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, "$1");
  const cents = s => {
    const n = Number(String(s).replace(/,/g,""));
    return Number.isFinite(n) && n >= 0 && n < 1000000 ? Math.round(n*100) : null;
  };
  const unique = xs => [...new Set(xs.filter(n=>n!==null))];
  const moneyMatches = (text, labels) => unique([...text.matchAll(new RegExp("(?:"+labels+")\\s*"+amountValue,"g"))].map(m=>cents(m[1])));
  function chineseAmount(value) {
    const digits = {零:0,壹:1,贰:2,叁:3,肆:4,伍:5,陆:6,柒:7,捌:8,玖:9};
    const units = {拾:10,佰:100,仟:1000};
    const m = value.match(/^([零壹贰叁肆伍陆柒捌玖拾佰仟万]+)[元圆]([零壹贰叁肆伍陆柒捌玖角分整正]*)$/);
    if (!m) return null;
    let total=0,section=0,n=null,lastUnit=10000;
    for (const ch of m[1]) {
      if (ch in digits) {
        if (n!==null && n!==0) return null;
        n=digits[ch];
      } else if (ch==="万") {
        if (total || !section && !n) return null;
        total=(section+(n||0))*10000; section=0;n=null;lastUnit=10000;
      } else {
        if (!n || units[ch]>=lastUnit) return null;
        section+=n*units[ch];n=null;lastUnit=units[ch];
      }
    }
    const fraction=m[2].match(/^(?:([壹贰叁肆伍陆柒捌玖])角)?(?:零?([壹贰叁肆伍陆柒捌玖])分)?(?:整|正)?$/);
    if (!fraction) return null;
    const result=(total+section+(n||0))*100+(digits[fraction[1]]||0)*10+(digits[fraction[2]]||0);
    return result<100000000?result:null;
  }
  function readFolioCharges(layout, body) {
    const rows=String(layout||body||"").split(/\r?\n/).map(line=>normalizeReceiptOcr(line));
    const text=rows.join("\n"), dt=extractDateAndTime(text,"","","hotel_folio");
    const days=dayDiff(dt.checkin_date,dt.checkout_date);
    if(!Number.isInteger(days)||days<1||days>60) return null;
    const charges=new Map();
    const paidAt=rows.findIndex(r=>/付款合计|支付合计|实付合计/.test(r));
    const spentAt=rows.findIndex((r,i)=>i>paidAt && /消费合计|费用合计|房费合计/.test(r));
    const isolated=paidAt>=0 && spentAt>paidAt;
    const section=isolated?rows.slice(paidAt+1,spentAt):rows;
    let named=0;
    for(const row of section) {
      // 优先使用明确标注房费的行；若总付款和总消费间有独立收费明细表，允许OCR错读某个项目名，
      // 但仍要求入住范围内每晚一条、清楚的金额、且付款总计严格等于这些行之和。
      const m=row.match(/^\s*(20\d{2})[-./年~](\d{1,2})[-./月~](\d{1,2})\s*(?:日)?\s*(.{1,45}?)\s*[¥￥]?\s*((?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2})\s*$/);
      if(!m) continue;
      const label=m[4].trim(),isRoom=/房(?:费|员|賣|貴)/.test(label);
      if(!isRoom && (!isolated || /付款|支付|押金|退款|余额|预授权/.test(label))) {
        if(isolated) return null;
        continue;
      }
      const date=normalizeDateStr(m[1],m[2],m[3]),n=cents(m[5]);
      if(!date||date<dt.checkin_date||date>=dt.checkout_date||n===null||n<=0||charges.has(date)) return null;
      if(isRoom) named++;
      charges.set(date,n);
    }
    if(!named || (isolated && named<Math.ceil(days/2))) return null;
    if(charges.size!==days) return null;
    const sum=[...charges.values()].reduce((a,b)=>a+b,0);
    return sum<100000000?sum:null;
  }
  function extractAmountEvidence(text, filename, category, layout="") {
    // 票面金额独立解析：禁止将邮件、文件属性和同压缩包其他票据与票面金额混在一起。
    const raw=amountText(text), lines=amountText(layout);
    const variants=[raw,lines].filter(Boolean);
    // 坐标重建行优先于 PDF 内部绘制顺序；没有明确字段时才回退原文字顺序。
    const layoutMatches=labels=>unique(lines.split(/\r?\n/).flatMap(line=>moneyMatches(line,labels)));
    const find=labels=> {
      const positioned=layoutMatches(labels);
      return positioned.length?positioned:moneyMatches(raw,labels);
    };
    const result=(n,source,warning="")=>({amount:n===null?null:n/100,amount_source:source,amount_warning:warning,amount_version:AMOUNT_VERSION});
    const conflict=()=>result(null,"","票面存在不同的总金额，请核对原件");
    if (category!=="hotel_folio" && variants.some(v=>/(?:价税合计|小写|含税总金额|发票金额|实付金额)\s*[）)]?\s*[:=]?\s*(?:[¥￥]\s*)?[-−]|(?:价税合计|小写)\s*[）)]?\s*[:=]?\s*[-−]\s*[¥￥]?\s*\d/.test(v)))
      return result(null,"","负数或红字发票金额，请人工核对");
    if(category==="toll_itinerary") {
      // Jiangsu and other vehicle toll itinerary tables have a total field with the unit in parentheses.
      // Keep it specific to itinerary documents, and do not substitute a paired invoice's amount.
      const aggregate="累计金额|累计通行费|交易总金额|交易金额合计|通行费合计|通行费总额";
      const unit="(?:\\s*[(（]\\s*(?:人民币)?元\\s*[)）])?";
      const labels="(?:"+aggregate+")"+unit;
      if(variants.some(v=>new RegExp(labels+"\\s*[:=]?\\s*[¥￥]?\\s*[-−]").test(v))) return result(null,"","负数通行费金额，请核对原件");
      const declared=find(labels);
      if(declared.length>1) return conflict();
      // When layout retains a complete trip table, cross-check its last (交易金额) column.
      // A truncated table is not a total; only sum all rows if their sequence and printed count agree.
      const rows=lines.split(/\r?\n/);
      const counts=unique(rows.flatMap(row=>[...row.matchAll(/(?:行程数量|交易笔数|行程笔数)\s*[:=]?\s*(\d{1,3})(?!\d)/g)].map(m=>Number(m[1]))));
      const header=rows.findIndex(row=>/序号/.test(row)&&/入口时间/.test(row)&&/出口时间/.test(row)&&/交易金额/.test(row));
      let sum=null;
      if(header>=0 && counts.length===1 && counts[0]>=1 && counts[0]<=500) {
        const values=[];
        const seen=new Set();
        for(const row of rows.slice(header+1)) {
          const dates=row.match(/20\d{2}[-./年]\d{1,2}[-./月]\d{1,2}日?\s*\d{1,2}:\d{2}(?::\d{2})?/g)||[];
          const seq=row.match(/^\s*(\d{1,3})\s+/);
          const last=row.match(/(?:^|\s)[¥￥]?\s*((?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2})\s*$/);
          if(dates.length!==2 || !seq || !last) continue;
          const idx=Number(seq[1]), val=cents(last[1]);
          if(seen.has(idx)||val===null||idx<1||idx>counts[0]) {values.length=0;break;}
          seen.add(idx);values.push(val);
        }
        if(values.length===counts[0]) {
          const total=values.reduce((a,b)=>a+b,0);
          if(total<100000000) sum=total;
        }
      }
      if(declared.length===1) {
        if(sum!==null && sum!==declared[0]) return conflict();
        return result(declared[0],sum!==null?"行程单累计金额＋完整交易明细核对":"行程单累计金额");
      }
      if(sum!==null) return result(sum,"行程单完整交易金额合计");
    }
    const taxLayout=variants.some(v=>/价税合计|税额|税率|不含税|未税金额/.test(v));
    const formal=/^dzfp[_-]/i.test(filename)||variants.some(v=>/电子发票|增值税|发票号码|价税合计/.test(v));
    const upper=unique(variants.flatMap(v=>[...v.matchAll(/(?:价税合计\s*[（(]?\s*大写[）)]?|大写[）)]?)\s*[:=]?\s*([零壹贰叁肆伍陆柒捌玖拾佰仟万元圆角分整正]+)/g)].map(m=>chineseAmount(m[1]))));
    const grossLabels="价税合计(?:金额)?(?:\\s*[（(]\\s*小写\\s*[）)])?|(?<!不)含税总金额|(?<!不)含税合计金额|(?<!不)含税合计|(?<!不)含税总价";
    const lowerLabels="小写\\s*[）)]?";
    const positioned=unique([...layoutMatches(grossLabels),...layoutMatches(lowerLabels)]);
    const gross=moneyMatches(raw,grossLabels),lower=moneyMatches(raw,lowerLabels);
    const totals=unique([...(positioned.length?positioned:[...gross,...lower]),...upper]);
    const isAux=["hotel_folio","taxi_itinerary","toll_itinerary"].includes(category);
    // 明确的两项合计可用于交叉验证；不能把项目行的单价、税率、单项税额误作总额。
    const net=find("不含税合计|合计不含税|未税合计|不含税金额|未税金额|金额合计(?=\\s*[:=])");
    const tax=find("税额合计|合计税额|税额(?=\\s*[:=])");
    const subtotal=unique(lines.split(/\r?\n/).flatMap(row=>{
      if(!/^\s*合计\s*[:=]?\s*[¥￥]/.test(row)) return [];
      const matches=[...row.matchAll(new RegExp("[¥￥]\\s*("+amountNumber+")(?![\\d.,%])","g"))].map(m=>cents(m[1]));
      return matches.length===2 && matches.every(n=>n!==null) && matches[0]+matches[1]<100000000?[matches[0]+matches[1]]:[];
    }));
    const explicitSum=net.length===1 && tax.length===1 && net[0]+tax[0]<100000000?net[0]+tax[0]:null;
    const aggregateLabels=variants.some(v=>/不含税合计|合计不含税|未税合计|金额合计/.test(v)) && variants.some(v=>/税额合计|合计税额/.test(v));
    const sums=taxLayout && formal && !isAux?unique([(!totals.length||aggregateLabels)?explicitSum:null,...subtotal]):[];
    if (totals.length>1 || sums.length>1 || (totals.length && sums.length && totals[0]!==sums[0])) return conflict();
    if (totals.length===1) return result(totals[0],positioned.length||gross.length||lower.length?"票面价税合计（小写）":"票面金额大写");
    if (taxLayout && formal && !isAux) {
      if(sums.length===1) return result(sums[0],"票面不含税合计＋税额");
      return result(null,"","未能确认价税合计；不把税额、单价或未税金额当作报销金额");
    }
    if(category==="hotel_folio") {
      const spent=find("消费合计|房费合计|结账金额|费用合计|总消费|消费总额|应收合计|应收金额|账单总额|总金额|消费总计|合计金额|共计");
      const paid=find("付款合计|支付合计|实付合计|已付合计|付款总额");
      const charges=readFolioCharges(lines,raw);
      if(spent.length>1 || paid.length>1) return conflict();
      // 红章会盖住消费合计：只有付款合计与覆盖所有住宿夜晚的逐晚房费完全一致，才恢复金额。
      if(paid.length===1 && charges!==null && paid[0]===charges) {
        if(spent.length===1 && spent[0]!==charges) return result(charges,"水单付款合计＋逐晚房费核对","消费合计图像受印章或OCR影响，请核对原件");
        return result(charges,spent.length?"水单消费、付款与逐晚房费一致":"水单付款合计＋逐晚房费核对");
      }
      if(spent.length===1) return result(spent[0],"水单消费合计");
      // 只有付款金额而无完整消费记录，不猜测为房费；可能包含预授权、押金、退款。
      if(paid.length) return result(null,"","已读到付款合计，消费金额尚待核对");
    }
    const labels=category==="hotel_folio"
      ?"消费合计|房费合计|结账金额|费用合计|总消费|消费总额|应收合计|应收金额|账单总额|总金额|消费总计|合计金额|共计"
      :"消费合计|付款合计|合计金额|实付金额|总金额|发票金额|结账金额|房费合计|共计|票价|应付金额|开票金额|费用合计|金额总计";
    const explicit=find(labels);
    if (explicit.length>1) return conflict();
    if (explicit.length===1) return result(explicit[0],"票面明确金额");
    // 水单可能同时包含消费、预授权、退款、余额；只有实际消费合计才可作为配对金额。
    if(category==="hotel_folio" && /押金|预授权|退款|余额|找零|付款|支付/.test(raw+" "+lines))
      return result(null,"","水单含押金、付款或余额，消费总额待核对");
    const fallback=unique(variants.flatMap(v=>[...v.matchAll(new RegExp("(?<![-−])[¥￥]\\s*("+amountNumber+")(?![\\d.,%])|(?<![\\d.,-−])("+amountNumber+")(?![\\d.,%])\\s*元","g"))].map(m=>cents(m[1]||m[2]))));
    if(fallback.length>1) return conflict();
    if(fallback.length===1 && (!formal || isAux || category==="train")) return result(fallback[0],"票面唯一货币金额");
    // 票根规范文件名中的金额，独立于邮件其它票据。
    if(category==="toll" || category==="toll_itinerary") {
      const file=normalizeExtracted(filename).match(new RegExp("(?:[+_ -])("+amountNumber+")元(?:\\.pdf)?$","i"));
      if(file && cents(file[1])!==null) return result(cents(file[1]),"通行费文件名金额");
    }
    return result(null,"","未识别出明确总金额，请核对原件");
  }
  function refreshAmountEvidence(inv,fresh) {
    if(inv.amount_manual) return false;
    if(fresh.amount_version!==AMOUNT_VERSION) return false;
    const previous=inv.amount;
    if (Number.isFinite(previous) && previous!==fresh.amount) inv.previous_amount=previous;
    for(const k of ["amount","amount_source","amount_warning","amount_version"]) inv[k]=fresh[k];
    return previous!==inv.amount;
  }

  function extractHotelKey(text, filename) {
    const cleanFn = String(filename || "").replace(/\.(pdf|jpg|jpeg|png)$/i, "");
    const combined = `${cleanFn}|${String(text || "").replace(/[\s\u00A0\u3000]+/g, "")}`;
    const m = combined.match(/([\u4e00-\u9fa5A-Za-z0-9]{2,16}(?:酒店|宾馆|旅馆|客栈|民宿|饭店|公寓|假日|全季|亚朵|汉庭|如家|维也纳|桔子|希尔顿|万豪|洲际))/);
    if (!m) return "";
    return m[1].replace(/^(?:名称|销方名称|销售方|发票|水单|账单|明细|酒店|住宿)[:：\s_-]*/, "").slice(0, 12);
  }

  function classifyInvoiceText(text, filename, extraContext) {
    const fn = String(filename || "").toLowerCase();
    const rawTextNoSpace = String(text || "").replace(/[\s\u00A0\u3000]+/g, "");
    const full = `${filename || ""}${rawTextNoSpace}${String(extraContext || "").replace(/[\s\u00A0\u3000]+/g, "")}`;
    const fullLower = full.toLowerCase();

    // 行程单上的酒店、车站和车牌是途经地点或车辆信息，不能据此改判为住宿或通行费。
    const own = fn+"|"+rawTextNoSpace;
    if (/铁路电子客票|铁路旅客|航空运输电子客票|航班号|高铁票|火车票|登机牌/.test(own) && !/网约车行程单|打车行程单/.test(own)) return "train";
    if (/滴滴|打车|网约车|出租车|上车地点|下车地点/.test(own)) {
      if (/行程单|行程报销单|上车地点|下车地点/.test(own) && !/价税合计/.test(rawTextNoSpace)) return "taxi_itinerary";
      return "taxi";
    }
    if (/通行费|高速公路|过路费|收费站/.test(own) && /行程单|通行明细|通行记录|通行清单|收费明细/.test(own)) return "toll_itinerary";
    const fuelKws = ["成品油", "汽油", "柴油", "车用乙醇汽油", "92#", "95#", "98#", "0#柴油", "中国石化", "中石化", "中国石油", "中石油", "中国海油", "加油站", "加油费", "油票", "油费", "燃油费"];
    const ownLodging=/住宿服务|住宿费|房费|酒店发票|酒店水单|结账单|宾客账单|入住日期|离店日期/.test(own);
    if (!ownLodging && fuelKws.some(k=>own.includes(k))) return "fuel";

    const folioKws = ["水单", "宾客账单", "消费明细", "住宿明细", "结账单", "入住登记", "客账单", "离店结算", "房费明细", "guestfolio", "folio", "账单明细"];
    const hotelKws = ["住宿服务", "住宿费", "酒店", "宾馆", "旅馆", "客栈", "民宿", "房费", "全季", "亚朵", "汉庭", "如家", "维也纳", "希尔顿", "万豪", "桔子", "华住"];
    const isFolio = folioKws.some(k=>own.toLowerCase().includes(k));
    const isHotel = hotelKws.some(k=>own.includes(k));

    // 正式发票强特征：dzfp_ 电子发票文件名、发票号码、价税合计、税额、销售方/购买方信息
    const fnFolio = /水单|账单|结账|folio|明细/.test(fn);
    const invoiceSignals = [
      /^dzfp[_-]/i.test(fn),
      /发票号码|发票代码/.test(rawTextNoSpace),
      /价税合计/.test(rawTextNoSpace),
      /电子发票|增值税|普通发票|专用发票/.test(rawTextNoSpace),
      /购买方|销售方|购方|销方|纳税人识别号|统一社会信用代码/.test(rawTextNoSpace),
      /税率|税额/.test(rawTextNoSpace),
    ].filter(Boolean).length;
    const strongFormal = /^dzfp[_-]/i.test(fn) ||
      (/价税合计/.test(rawTextNoSpace) && /电子发票|增值税(?:普通|专用)发票/.test(rawTextNoSpace) && /发票号码|发票代码/.test(rawTextNoSpace));
    const isFormalInvoice = strongFormal || (!fnFolio && invoiceSignals >= 2);

    if (isFolio || isHotel) {
      if(!strongFormal && /结账单|宾客账单|酒店水单|客账单|离店结算/.test(rawTextNoSpace) && /入住|离店|房号|房费/.test(rawTextNoSpace)) return "hotel_folio";
      // 有正式发票特征 → 酒店住宿发票（即便正文里出现“住宿明细/房费明细”等字样）
      if (isFormalInvoice) return "hotel_invoice";
      if (isFolio && (isHotel || own.includes("水单") || own.includes("房号") || own.includes("离店") || /结账单|宾客账单/.test(own))) return "hotel_folio";
      if (isHotel && /入住日期|入住时间|到店日期|到店时间|入店日期|入店时间|抵店日期|抵店时间/.test(rawTextNoSpace) &&
          /离店日期|离店时间|退房日期|房号|结账日期|消费明细/.test(rawTextNoSpace) && !/发票号码|价税合计|电子发票|开票日期/.test(rawTextNoSpace)) return "hotel_folio";
      if (isHotel) return "hotel_invoice";
    }

    if (fuelKws.some(k=>full.includes(k)) && !/通行费|高速公路|过路费|铁路电子客票|网约车|出租车/.test(own)) return "fuel";
    const tollKws = ["通行费", "车辆通行费", "收费公路", "高速公路", "高速费", "过路费", "路桥费", "路桥", "etc", "入口站", "出口站", "通行日期", "票根", "人工收费", "txffp", "车牌号", "收费站"];
    // 票根网通行费电子发票专属命名格式：如 G0002310010_831a838bddbc17cd10a22d09ce15d9dd.pdf
    // 或压缩包/文件名中带车牌号（如 苏EP9550_...）
    const plateRe = /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼][A-Z][A-Z0-9]{5,6}/;
    if (tollKws.some((k) => fullLower.includes(k)) || /^g\d{8,14}_[0-9a-f]{16,}/i.test(fn) || plateRe.test(full)) {
      // 区分过路费正式票据 vs 过路费行程单（如“江苏高速通行费电子票据行程单_20261201.pdf”）
      const isTollItin =
        /行程单|通行明细|通行记录|通行清单|收费明细/.test(fn) ||
        /电子票据行程单|通行费.*行程单|通行行程单|高速.*行程单/.test(rawTextNoSpace) ||
        (rawTextNoSpace.includes("行程单") && !/发票号码|发票代码/.test(rawTextNoSpace));
      return isTollItin ? "toll_itinerary" : "toll";
    }

    const trainKws = ["铁路电子客票", "铁路旅客", "电子客票", "高铁", "动车", "二等座", "一等座", "商务座", "硬卧", "软卧", "12306", "火车票", "中国铁路", "检票口", "航空运输电子客票", "机票", "航班号", "登机牌"];
    if (trainKws.some((k) => full.includes(k)) || /\b[GDCZTK]\d{1,4}\b/.test(text || "")) return "train";

    const taxiItinKws = ["行程报销单", "出行行程单", "网约车行程单", "高德打车行程", "滴滴出行行程", "行程单", "上车地点", "下车地点"];
    const taxiKws = ["打车", "出租车", "网约车", "滴滴", "高德打车", "曹操出行", "t3出行", "享道出行", "首汽约车", "客运服务", "旅客运输服务", "乘车人"];
    if (taxiItinKws.some((k) => fullLower.includes(k))) return "taxi_itinerary";
    if (taxiKws.some((k) => fullLower.includes(k))) return "taxi";
    if (hotelKws.some(k=>full.includes(k))) return isFormalInvoice?"hotel_invoice":folioKws.some(k=>fullLower.includes(k))?"hotel_folio":"hotel_invoice";
    return "other";
  }

  // PDF 字体有时把“日、月、车”等映射为偏旁部首，肉眼相同但无法直接匹配。
  function normalizeExtracted(value) {
    return String(value || "").normalize("NFKC").replace(/⻋/g,"车").replace(/⻔/g,"门")
      .replace(/⻢/g,"马").replace(/⻓/g,"长").replace(/⻜/g,"飞").replace(/[\u200B-\u200D\uFEFF]/g,"");
  }

  // 只接收带明确标签的票号或数电票标准文件名，保留前导零。
  function readNumber(text, filename) {
    const raw=normalizeExtracted(text).replace(/\s/g,"");
    const collect=re=>[...new Set([...raw.matchAll(re)].map(m=>m[1]))];
    const ids=collect(/(?:发票号码|发票号(?!码)|票据号码|InvoiceNo\.?)[:#]?(\d{20}|\d{8})(?!\d)/gi);
    const codes=collect(/发票代码:?(\d{12}|\d{10})(?!\d)/g);
    const file=normalizeExtracted(filename).match(/(?:^|[\/_\s-])dzfp[_-](\d{20})(?!\d)/i)?.[1]||"";
    const id=ids.length===1?ids[0]:"";
    const number=id.length===8 && codes.length===1?codes[0]+"-"+id:id||(!ids.length?file:"");
    let number_warning="";
    if(ids.length>1 || (id.length===8 && codes.length>1)) number_warning="票面有多个号码或代码，请核对";
    else if(id && file && id!==file) number_warning="票面与文件名票号不同，请核对";
    else if(id.length===8 && !codes.length) number_warning="缺少发票代码，短票号仅供核对";
    return {number,number_warning,file_number:file,number_source:id?(file===id?"票面与文件名一致":"票面"):number?"文件名":""};
  }

  function invoiceFields(text,filename,category) {
    const raw=normalizeExtracted(text).replace(/\s/g,"");
    const data={...readNumber(text,filename),fields_version:44};
    if (["hotel_folio","taxi_itinerary","toll_itinerary"].includes(category)) {
      data.reference_number=data.number;
      data.number="";
    }
    const stop=/[;|,，]|(?:购买方|购方|销售方|销方|卖方|统一社会信用代码|纳税人识别号|开户行|银行账号|电话|税号|入住日期|离店日期|开票日期|项目名称|备注|收款人|经办人|开票人|邮编|房号|订单号|确认码|联系人|入住房型|门店名称|酒店地址|住宿地址|订单编号|开票人|房费合计|价税合计|[购销]名称:|买售方方|[买售]方信|信统一社会)/;
    function take(label) {
      const m=raw.match(label);
      if(!m) return "";
      const value=raw.slice(m.index+m[0].length,m.index+m[0].length+100).split(stop)[0].replace(/[-:、]+$/,"");
      return value.length>=2 && !/^(?:不详|未填|暂无)$/.test(value)?value:"";
    }
    data.buyer_name=take(/(?:购买方|购方|买方|购)(?:信息)?名称:?/);
    data.seller_name=take(/(?:销售方|销方|卖方|销)(?:信息)?名称:?/);
    data.buyer_address=take(/(?:购买方|购方|买方)(?:信息)?地址(?:、电话)?:?/);
    data.seller_address=take(/(?:销售方|销方|卖方)(?:信息)?地址(?:、电话)?:?/);
    data.hotel_address=take(/(?:酒店|门店|宾馆|住宿|入住)地址:?/);
    if(category==="hotel_folio" && !data.hotel_address)
      data.hotel_address=take(/(?:^|电话[0-9-]+)地址:/);
    const taxes=[...raw.matchAll(/(?:统一社会信用代码(?:\/纳税人识别号)?|纳税人识别号|税号):?([A-Z0-9]{18}|[A-Z0-9]{15})(?![A-Z0-9])/gi)].map(m=>m[1].toUpperCase());
    // 双栏票面仅在两侧名称和两组税号均存在时采用顺序。
    if(taxes.length===2 && data.buyer_name && data.seller_name && raw.indexOf(data.buyer_name)<raw.indexOf(data.seller_name)){
      [data.buyer_tax,data.seller_tax]=taxes;
    }
    for(const [key,label] of [["buyer_tax",/(?:购买方|购方|买方)(?:信息)?(?:税号|纳税人识别号|统一社会信用代码):?([A-Z0-9]{18}|[A-Z0-9]{15})(?![A-Z0-9])/i],["seller_tax",/(?:销售方|销方|卖方)(?:信息)?(?:税号|纳税人识别号|统一社会信用代码):?([A-Z0-9]{18}|[A-Z0-9]{15})(?![A-Z0-9])/i]]){
      const id=raw.match(label)?.[1];
      if(id) data[key]=id.toUpperCase();
    }
    data.confirmation=raw.match(/(?:预订确认码|确认码):?([A-Z0-9-]{4,32})(?![A-Z0-9-])/i)?.[1]||"";
    data.hotel_name=take(/(?:酒店名称|门店名称|宾馆名称):/) ||
      (category==="hotel_folio"?raw.match(/(?:全季|亚朵|汉庭|如家|维也纳|桔子|希尔顿|万豪|丽枫)[\u4e00-\u9fa5A-Za-z0-9·-]{2,30}?酒店/)?.[0]:"");

    return data;
  }

  function analyzeInvoiceMeta(text, filename, extraContext, destination="", amountBody=null, amountLayout="") {
    text=normalizeExtracted(text);
    filename=normalizeExtracted(filename);
    extraContext=normalizeExtracted(extraContext);
    const body=normalizeExtracted(amountBody ?? text);
    const category = classifyInvoiceText(text, filename, extraContext);
    const bodyReadable=body.replace(/\s/g,"").length>=12;
    const categoryFormal=/^dzfp[_-]/i.test(filename)||/发票号码|发票代码|价税合计|电子发票|增值税(?:普通|专用)发票|开票日期/.test(body.replace(/\s/g,""));
    const categoryWarning=category==="hotel_invoice" && !categoryFormal?(bodyReadable?"未找到正式发票特征，请确认是酒店发票还是水单":"住宿扫描件未读出正文，请确认是酒店发票还是水单"):"";
    const dt = extractDateAndTime(text, filename, extraContext, category);
    const evidence = routeEvidence(text, filename, category, destination);
    const fields=invoiceFields(text,filename,category);
    if (category.startsWith("hotel") && (!evidence.city || evidence.city_source==="销方线索")) {
      const stay=locationOf(fields.hotel_address)||locationOf(fields.hotel_name);
      const seller=locationOf(fields.seller_address)||locationOf(fields.seller_name);
      if(stay || seller) Object.assign(evidence,{city:stay||seller,city_source:stay?"住宿信息":"销方线索"});
    }
    // 可信电子发票邮件的单票链接：原件优先，只有票面缺失才取正文明确字段。
    const linkedSingle = extraContext.includes("正文链接单票") && category === "fuel";
    let amountMeta = extractAmountEvidence(amountBody ?? text, filename, category, amountLayout);
    const paidCandidates=category==="hotel_folio"?unique([...(amountText(amountLayout||body)).matchAll(/(?:付款合计|支付合计|实付合计|已付合计|付款总额)\s*[:=]?\s*[¥￥]?\s*((?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2})(?![\d.,%])/g)].map(m=>cents(m[1]))):[];
    const folio_payment=paidCandidates.length===1&&paidCandidates[0]>0?paidCandidates[0]/100:null;
    let linkedDateFromMail=false;
    if (linkedSingle) {
      const body = extraContext.replace(/\s/g, "");
      const mailNumber = [...new Set([...body.matchAll(/发票号码[:：]?[【\[]?(\d{20})(?!\d)/g)].map(m=>m[1]))];
      if (mailNumber.length === 1) {
        if (!fields.number && !fields.number_warning) {
          fields.number=mailNumber[0];
          fields.number_source="邮件正文（待核对）";
        } else if (fields.number && fields.number!==mailNumber[0] && !fields.number_warning) {
          fields.number_warning="票面/文件名与邮件票号不同，请核对";
        }
      }
      const mailAmount = [...new Set([...body.matchAll(/开票金额[:：]?[【\[]?[￥¥]?(\d{1,7}(?:,\d{3})*(?:\.\d{1,2})?)(?![\d.])/g)].map(m=>Number(m[1].replace(/,/g,""))))];
      if (amountMeta.amount == null && !/不同|税额/.test(amountMeta.amount_warning) && mailAmount.length===1 && mailAmount[0]>0 && mailAmount[0]<1000000)
        amountMeta={amount:mailAmount[0],amount_source:"单票邮件明确开票金额（待核对）",amount_warning:"",amount_version:AMOUNT_VERSION};
      if (!evidence.issue_date) {
        const mailDate = [...new Set([...body.matchAll(/开票日期[:：]?[【\[]?(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/g)].map(m=>normalizeDateStr(m[1],m[2],m[3])).filter(Boolean))];
        if (mailDate.length===1) { evidence.issue_date=mailDate[0]; linkedDateFromMail=true; }
      }
    }
    const hotelKey = category === "hotel_invoice" || category === "hotel_folio" ? extractHotelKey(text, filename) : "";
    const meta = CATEGORY_META[category] || CATEGORY_META.other;
    return {
      category,
      category_label: meta.label,
      category_icon: meta.icon,
      category_formal:categoryFormal, category_unread:!bodyReadable, category_warning:categoryWarning,
      ...evidence,
      ...fields,
      date: evidence.issue_date || evidence.travel_date || dt.date,
      time: evidence.travel_time || dt.time,
      date_source: linkedDateFromMail ? "邮件正文（待核对）" : evidence.issue_date ? "开票日期" : evidence.travel_date ? "实际出行日期" : dt.date_source,
      checkin_date: dt.checkin_date || "",
      checkout_date: dt.checkout_date || "",
      ...amountMeta,
      folio_payment,
      hotel_key: hotelKey,
    };
  }

  // 开票日仅作凭证信息。轨迹使用独立的出行/入住时间，不回写票面日期。
  // 酒店只使用住宿相关证据。省级目的地与下属城市允许匹配。
  const regions = {
    浙江:"杭州 宁波 温州 绍兴 嘉兴 金华 义乌 湖州 台州 衢州 丽水 舟山 海宁 慈溪 余姚 乐清 永康 诸暨",
    江苏:"南京 苏州 昆山 无锡 常州 南通 扬州 徐州 镇江 泰州 盐城 淮安 宿迁 连云港 常熟 张家港 太仓 江阴",
    广东:"广州 深圳 东莞 佛山 珠海 中山 惠州",四川:"成都",湖北:"武汉",陕西:"西安",福建:"福州 厦门",
    山东:"济南 青岛 烟台 威海",湖南:"长沙",河南:"郑州",安徽:"合肥 芜湖",辽宁:"沈阳 大连",吉林:"长春",
    黑龙江:"哈尔滨",山西:"太原",河北:"石家庄",内蒙古:"呼和浩特",云南:"昆明",贵州:"贵阳",海南:"海口 三亚",
    广西:"南宁",江西:"南昌",甘肃:"兰州",宁夏:"银川",青海:"西宁",新疆:"乌鲁木齐",西藏:"拉萨",台湾:"台北"
  };
  const province = new Map(Object.entries(regions).flatMap(([p,list])=>list.split(" ").map(c=>[c,p])));
  const cities = [...province.keys(),"北京","上海","天津","重庆","香港","澳门"].sort((a,b)=>b.length-a.length);
  function locationOf(value) {
    const s=String(value||"").trim().replace(/^(中国|中华人民共和国)/,"");
    const region=Object.keys(regions).find(p=>s.startsWith(p));
    const rest=region?s.slice(region.length).replace(/^(省|壮族自治区|回族自治区|维吾尔自治区|自治区)/,""):s;
    return cities.find(c=>rest.startsWith(c)) || rest.match(/^([\u4e00-\u9fa5]{2,6}?)市/)?.[1] || region || "";
  }
  function compareLocations(a,b) {
    if (!a || !b) return null;
    if (a===b) return true;
    if (regions[a] || regions[b]) {
      const area=c=>regions[c]||["北京","上海","天津","重庆"].includes(c)?c:province.get(c);
      return area(a)&&area(b)?area(a)===area(b):null;
    }
    return false;
  }
  function lodging(text,folio) {
    const explicit=text.match(/(?:住宿城市|入住城市|酒店城市|酒店地址|住宿地址|门店地址|宾馆地址|酒店所在地):?([^|]{2,40})/);
    const city=locationOf(explicit?.[1]);
    if (city) return {city,city_source:"住宿信息"};
    const label=text.match(/(?:酒店名称|宾馆名称|门店名称|入住酒店|酒店名):?(.{2,40})/);
    const named=locationOf(label?.[1]);
    if (named) return {city:named,city_source:"酒店名称"};
    // 不扫描购方段落、文件名和压缩包名。仅接受直接紧邻酒店标识的城市。
    const safe=text.split(/购买方|购方|发票抬头|客户名称|单位名称|付款单位|销售方|销方/)[0];
    // 水单抬头常为“品牌 + 城市 + 区域/商圈 + 酒店”，只在店名内找城市。
    if (folio) {
      const matches=new Set();
      for (const m of safe.matchAll(/(?:全季|汉庭|亚朵|如家|桔子|维也纳|锦江之星|丽枫|希尔顿|万豪|喜来登|香格里拉|格林豪泰)(?:酒店)?[（(·-]?([\u4e00-\u9fa5A-Za-z0-9·-]{2,32}?)(?:酒店|宾馆|店[）)])/g)) {
        const area=locationOf(m[1]);
        if (area && !regions[area]) matches.add(area);
      }
      if (matches.size===1) return {city:[...matches][0],city_source:"水单酒店名称"};
    }
    const found=cities.filter(c=>["酒店","全季","亚朵","如家","汉庭","宾馆","大酒店"].some(tag=>safe.includes(c+tag)||safe.includes(c+"市"+tag)));
    if (found.length===1) return {city:found[0],city_source:"酒店名称"};
    const address=folio && text.match(/(?:^|电话[0-9-]+)地址:(.{2,40})/);
    const stay=locationOf(address?.[1]);
    if (stay) return {city:stay,city_source:"水单地址"};
    const seller=text.match(/(?:销售方|销方|卖方)(?:信息)?(?:地址(?:、电话)?|名称):?(.{2,40})/);
    const sellerCity=locationOf(seller?.[1]);
    return sellerCity?{city:sellerCity,city_source:"销方线索"}:{city:"",city_source:""};
  }

  // PDF 表头经常与地名粘连。读取新票、重排缓存记录时共用同一过滤规则。
  function cleanPlace(value) {
    return String(value||"").split(/交易|通行时间|通行日期|通行费|收费金额|车牌|车型|支付方式|订单号|开票日期|票据编号/)[0].trim();
  }

  function routeEvidence(text, filename, category, destination) {
    const compact = String(text || "")
      .replace(/(\d{4}[年./-]\d{1,2}[月./-]\d{1,2})\s+(\d:\d{2})/g,"$1T0$2")
      .replace(/\s/g, "").replace(/：/g, ":");
    const file = String(filename || "").replace(/\.[^.]+$/, "");
    const own = compact + "|" + file;
    const day = /^(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})日?/;
    const clock = /^(?:T|日)?([01]?\d|2[0-3]):([0-5]\d)/;
    function readStamp(s) {
      // 去除空格后，2026-3-7 09:30 中的日和小时会粘连，先按时刻分界。
      const split = s.match(/^(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2}?)(?:日|T)?([01]\d|2[0-3]):([0-5]\d)/);
      const m = split || s.match(day);
      if (!m) return {};
      const date = normalizeDateStr(m[1], m[2], m[3]);
      const time = split ? split[4]+":"+split[5] : s.slice(m[0].length).match(clock)?.[0];
      return {date, time:time || ""};
    }
    const issue = readStamp(own.split(/(?:开票日期|填开日期|开票时间):?/)[1] || "");
    const events = [];
    for (const m of own.matchAll(/(?:出发|发车|乘车|乘机|起飞|出行|上车|用车|行程|通行|出口|入口|进站|出站|交易|出港)(?:日期|时间|时刻|日):?/g)) {
      const stamp = readStamp(own.slice(m.index+m[0].length));
      if (stamp.date) events.push(stamp);
    }
    const separateTime = own.match(/(?:发车|起飞|出发|乘车|上车|通行|出口)时间:?([01]?\d|2[0-3]):([0-5]\d)/);
    const isItin = category === "taxi_itinerary" || category === "toll_itinerary";
    if (isItin || (category==="train" && !events.length)) {
      // 行程表常常没有逐行字段名，跳过页眉的打印、申请或开票时间。
      for (const row of own.matchAll(/20\d\d[年./-]\d{1,2}[月./-]\d{1,2}(?:日|T)?\d{1,2}:\d{2}/g)) {
        if (/(?:打印|生成|开票|申请|制单|导出)(?:日期|时间)?:?$/.test(own.slice(0,row.index))) continue;
        const stamp = readStamp(row[0]);
        if (stamp.date && stamp.time) events.push(stamp);
      }
    }
    events.sort((a,b)=>a.date.localeCompare(b.date) || (a.time||"99").localeCompare(b.time||"99"));
    const travel = events[0] || {};
    const cityNames = [...(globalScope.CitySkyline?.cityNames || []), String(destination||"").replace(/市$/,"")]
      .filter(Boolean).sort((a,b)=>b.length-a.length);
    function cityOf(place) {
      place=cleanPlace(place);
      if (!place) return "";
      return cityNames.find(k=>place.startsWith(k)) ||
        place.match(/^([\u4e00-\u9fa5]{2,6}?)市/)?.[1] ||
        place.replace(/(?:火车站|高铁站|机场|站|市)$/,"").slice(0,12);
    }
    function field(label) {
      const match = own.match(label);
      if (!match) return "";
      return cityOf(match[1].split(/出发地|目的地|到达站|到达地|终点|起点|下车地点|上车地点|出口站|入口站|车次|日期|时间|票价|金额|行程单|入住|离店/)[0]);
    }
    const arrow = own.match(/([\u4e00-\u9fa5]{2,10})(?:→|至|->|—|-)([\u4e00-\u9fa5]{2,10})/);
    const origin = field(/(?:出发城市|出发地|出发站|发站|始发站|上车地点|起点|入口站):?([\u4e00-\u9fa5]{2,20})/) || cityOf(arrow?.[1]?.replace(/^.*(?:客票|火车票|高铁票|行程单|航班|高铁|机票)/,""));
    const arrival = field(/(?:目的地|到达城市|到达地|到达站|到站|终点|下车地点|出口站):?([\u4e00-\u9fa5]{2,20})/) || cityOf(arrow?.[2]);
    const specified = field(/(?:所在城市|出行城市|住宿城市|用车城市|城市):?([\u4e00-\u9fa5]{2,15})/);
    const hotel=category.startsWith("hotel");
    const location=hotel?lodging(compact,category==="hotel_folio"):
      {city:specified || cityNames.find(k=>!origin && !arrival && file.includes(k)) || ""};
    if (category==="hotel_folio" && !location.city) {
      location.folio_hint=hotelFilenameCity(file);
    }
    const order = compact.match(/(?:订单号码|订单编号|订单号|行程编号|预订号|预定号|确认号):?([A-Za-z0-9-]{5,40})(?![A-Za-z0-9-])/)?.[1] || "";
    return { route_version:ROUTE_VERSION, issue_date:issue.date || "", travel_date:travel.date || "",
      travel_time:travel.time || (separateTime ? pad2(+separateTime[1])+":"+separateTime[2] : ""),
      travel_end:events.at(-1)?.date || "", origin:hotel?"":origin, arrival:hotel?"":arrival, ...location, order_ref:order };
  }

  function hotelFilenameCity(filename) {
    const name=String(filename||"").replace(/\.(pdf|jpg|jpeg|png)$/i,"");
    if (/^dzfp[_-]/i.test(name)) return "";
    const direct=cities.find(c=>name===c+"水单" || name===c+"酒店水单");
    if(direct) return direct;
    const m=name.match(/^(?:全季|汉庭|亚朵|如家|桔子|维也纳|锦江之星|丽枫|希尔顿|万豪|喜来登|香格里拉|格林豪泰)(?:酒店)?[（(· -]?(.{2,40}?)(?:酒店|宾馆|客栈|门店|店[）)])(?:.*)?$/);
    return locationOf(m?.[1]) || "";
  }

  // 对历史扫描件仅使用已经读取到的入住日期及现有票面证据，而非 PDF 创建日。
  // 有明确发票号、正式发票文件名或用户手动分类时绝不改成水单。
  function reconcileHotelRecord(record) {
    const v=record.invoice;
    if(!v || !v.category?.startsWith("hotel")) return;
    const name=record.name||"";
    const formal=v.number || v.file_number || /^dzfp[_-]/i.test(name) || v.issue_date || v.category_formal;
    if(v.category==="hotel_invoice" && !v.category_manual && !formal && v.checkin_date &&
       (v.checkout_date || hotelFilenameCity(name)) && (v.category_unread || v.amount_warning?.includes("旧金额") || v.route_version!==ROUTE_VERSION)) {
      v.category="hotel_folio";v.category_label=CATEGORY_META.hotel_folio.label;v.category_icon=CATEGORY_META.hotel_folio.icon;
      v.category_warning="扫描住宿单据疑似水单（已有入住日期），请核对原件类型";
    }
    if(v.category==="hotel_folio" && !v.city && !v.folio_hint) v.folio_hint=hotelFilenameCity(name);
  }

  function legOf(v,destination) {
    const target=locationOf(destination);
    const from=locationOf(v.origin),to=locationOf(v.arrival);
    const fromMatch=compareLocations(target,from),toMatch=compareLocations(target,to);
    if(toMatch===true && fromMatch===false) return "out";
    if(fromMatch===true && toMatch===false) return "back";
    return "";
  }

  // 从已知交通实际发生日期构建目的地停留区间。只推断分组日期，不改写入住日、开票日。
  function stayWindows(files,destination) {
    const rows=files.filter(f=>["toll","toll_itinerary","train","taxi","taxi_itinerary"].includes(f.invoice?.category))
      .map(f=>({v:f.invoice,date:f.invoice.date_manual?f.invoice.date:f.invoice.travel_date}))
      .filter(x=>x.date && legOf(x.v,destination))
      .map(x=>({date:x.date,time:x.v.travel_time||"",leg:legOf(x.v,destination)}))
      .sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
    const windows=[];let current=null;
    for(const r of rows) {
      if(r.leg==="out") {
        if(!current) current={start:r.date,end:""};
      } else if(current && r.date>=current.start) {
        current.end=r.date;windows.push(current);current=null;
      }
    }
    if(current) windows.push(current);
    return windows;
  }
  function windowFor(v,windows,destination,folio=false) {
    const where=folio?(v.city_source==="销方线索"?v.folio_hint:v.city||v.folio_hint):v.city||v.folio_hint;
    if(!where || compareLocations(locationOf(destination),locationOf(where))!==true) return null;
    const date=folio?(v.checkin_date || (v.date_manual?v.date:"")):
      (v.date_manual?v.date:v.checkin_date||v.issue_date||((v.category_formal||v.number||v.file_number) && !v.category_unread && /正文日期|出行\/开票日期/.test(v.date_source||"")?v.date:""));
    if(!date) return null;
    const hits=windows.filter(w=>date>=w.start && (w.end?date<=w.end:dayDiff(date,w.start)<=7));
    return hits.length===1?hits[0]:null;
  }

  function dayDiff(a,b) {
    return a && b ? Math.abs(Date.parse(a)-Date.parse(b))/86400000 : Infinity;
  }

  // 同号订单优先。城市冲突、同分或证据不足时保留独立票据，供用户核对。
  function pairDocuments(primaries, attachments, hotel=false, windows=[], destination="") {
    const map = new Map(primaries.map(p=>[p,[]])), loose=[];
    for (const child of attachments) {
      const b=child.invoice;
      const candidates=[], conflicts=new Set();
      for (const parent of primaries) {
        const a=parent.invoice;
        const ref=b.reference_number;
        const sameNumber=ref && a.number===ref && ref.length>8;
        const sameOrder=a.order_ref && a.order_ref===b.order_ref;
        const sameCode=a.confirmation && a.confirmation===b.confirmation;
        const sameTax=a.seller_tax && a.seller_tax===b.seller_tax;
        if ((a.number_warning && !a.number_manual && !(a.number?.length===8 && !ref)) || (b.number_warning && !b.number_manual)) {
          conflicts.add("票号需核对"); continue;
        }
        if (ref && !sameNumber) { conflicts.add("关联票号未匹配"); continue; }
        if (a.order_ref && b.order_ref && !sameOrder) { conflicts.add("订单号不同"); continue; }
        if (a.confirmation && b.confirmation && !sameCode) { conflicts.add("确认码不同"); continue; }
        if (a.seller_tax && b.seller_tax && !sameTax) { conflicts.add("销方税号不同"); continue; }
        if (a.buyer_tax && b.buyer_tax && a.buyer_tax!==b.buyer_tax) { conflicts.add("购方税号不同"); continue; }
        const strong=sameNumber||sameOrder||sameCode;
        const placeA=a.city_source==="销方线索"?"":a.city, placeB=b.city_source==="销方线索"?"":b.city||b.folio_hint;
        const sameCity=placeA && placeA===placeB;
        if (placeA && placeB && !sameCity && (hotel ? compareLocations(placeA,placeB)===false && !b.folio_hint : !sameOrder)) {
          conflicts.add("城市不同"); continue;
        }
        if (!strong && b.folio_hint && placeA && !sameCity) continue;
        const wa=hotel&&windowFor(a,windows,destination), wb=hotel&&windowFor(b,windows,destination,true);
        const sameWindow=wa && wb && wa===wb;
        // 只有实际入住日期和明确往返窗口同时吻合，才允许在金额尚未读取时暂按轨迹归组。
        const routeSupport=hotel && b.checkin_date && sameWindow && (sameCity || (a.city && (b.city||b.folio_hint) && compareLocations(a.city,b.city||b.folio_hint)===true));
        const disputedAmount=(a.amount_warning && !a.amount_manual && /不同|税额|押金|负数|旧金额/.test(a.amount_warning)) || (b.amount_warning && !b.amount_manual && /不同|税额|押金|负数|旧金额/.test(b.amount_warning));
        if(disputedAmount && !strong && !routeSupport) { conflicts.add("总金额待核对"); continue; }
        const archive=parent.from_archive && parent.from_archive===child.from_archive;
        const amount=a.amount>0 && b.amount>0 && Math.abs(a.amount-b.amount)<0.01;
        const name=hotel && a.hotel_name && a.hotel_name===b.hotel_name;
        const address=hotel && (a.hotel_address||a.seller_address);
        const addressKey=value=>String(value||"").replace(/^(?:中国|中华人民共和国)/,"").replace(/^.{2,3}省(?=.{2,5}市)/,"").replace(/[，,。·]/g,"");
        const sameAddress=address && addressKey(address).length>=6 && addressKey(address)===addressKey(b.hotel_address);
        if(hotel && a.hotel_address && b.hotel_address && !sameAddress && addressKey(a.hotel_address)!==addressKey(b.hotel_address)) {
          conflicts.add("住宿地址不同"); continue;
        }
        const sellerCity=hotel && a.city_source==="销方线索" && a.city && a.city===b.city;
        const distance=dayDiff(a.date,hotel ? b.checkout_date || b.date : b.travel_date || b.date);
        const sameStay=hotel && a.checkin_date && a.checkin_date===b.checkin_date;
        const sameEvent=!hotel && a.travel_date && a.travel_date===b.travel_date;
        if (a.amount>0 && b.amount>0 && !amount) { conflicts.add("金额不同"); continue; }
        if (hotel && ((a.checkin_date && b.checkin_date && !sameStay) ||
            (a.checkout_date && b.checkout_date && a.checkout_date!==b.checkout_date))) {
          conflicts.add("住宿日期不同"); continue;
        }
        if (!strong && !archive && distance>31 && Number.isFinite(distance) && !sameStay && !sameEvent) continue;
        const facts=[[sameNumber,"发票号"],[sameOrder,"订单号"],[sameCode,"确认码"],[sameTax,"销方税号"],
          [sameAddress,"地址"],[name,"酒店名称"],[amount,"金额"],[sameStay,"入住日"],[sameEvent,"出行日"],
          [distance===0 && !sameEvent && !sameStay,hotel && b.checkout_date?"开票日与离店日":"日期"],
          [distance>0 && distance<=7 && amount && (primaries.length===1 && attachments.length===1 || sameCity),"日期相近（"+distance+"天）"],
          [sameCity&&b.folio_hint,"水单文件名城市"],[sameCity&&!b.folio_hint,"城市"],[sellerCity,"销方与住宿城市"],[archive,"同一压缩包"],[routeSupport,"实际入住与往返区间"]];
        const reasons=facts.filter(([ok])=>ok).map(([,label])=>label);
        if (!strong && !routeSupport && !(reasons.length>=2 && (amount||sameStay||sameEvent||sameAddress||name||sameTax||distance===0))) continue;
        const score=(sameNumber?1000:0)+(sameOrder?500:0)+(sameCode?250:0)+(sameTax?80:0)+
          (sameAddress?70:0)+(archive?20:0)+(name?60:0)+(amount?50:0)+(sellerCity?16:0)+
          (sameCity?24:0)+(sameStay||sameEvent?40:0)+(distance===0?15:0)+(routeSupport?45:0);
        candidates.push({parent,score,reasons,provisional:!!(routeSupport && !strong && (!amount||disputedAmount||b.category_warning))});
      }
      candidates.sort((a,b)=>b.score-a.score);
      if (candidates.length && candidates[0].score!==candidates[1]?.score) {
        const winner=candidates[0];
        map.get(winner.parent).push(child);
        b.pair_reason=winner.reasons.join("、");
        if(winner.provisional) b.route_review="按入住与实际往返区间暂归组，金额或水单类型仍需核对";
        winner.parent.invoice.pair_reason=[winner.parent.invoice.pair_reason,b.pair_reason].filter(Boolean).join(" / ");
      } else {
        b.pair_problem=candidates.length?"多张候选票依据相同":[...conflicts].join("、")||"匹配依据不足";
        loose.push(child);
      }
    }
    // 同一张酒店发票出现多份同等候选水单时，不能仅凭先后次序决定归属。
    if(hotel) for(const [parent,children] of map) {
      if(children.length<2) continue;
      const exact=children.filter(c=>c.invoice.reference_number && c.invoice.reference_number===parent.invoice.number);
      const keep=exact.length===1?exact:[];
      for(const c of children) if(!keep.includes(c)) {
        delete c.invoice.pair_reason;
        delete c.invoice.route_review;
        c.invoice.pair_problem="同一主票有多份候选水单";
        loose.push(c);
      }
      parent.invoice.pair_reason=keep[0]?.invoice.pair_reason||"";
      map.set(parent,keep);
    }
    return {map,loose};
  }

  function sortInvoicesByItinerary(files, destination="") {
    const groups=new Map();
    for (const item of files) {
      const v=item.invoice ||= {category:"other",date:"",time:"",amount:null};
      for (const key of ["traj_date","traj_time","traj_reason","traj_place","route_review","paired_date","pair_reason","pair_problem"]) delete v[key];
      reconcileHotelRecord(item);
      const cat=v.category || "other";
      if (cat.startsWith("hotel") && v.route_version===38) {
        v.city=v.origin=v.arrival="";
      }
      if (cat==="toll" || cat==="toll_itinerary") {
        v.origin=cleanPlace(v.origin);
        v.arrival=cleanPlace(v.arrival);
      }
      if (!groups.has(cat)) groups.set(cat,[]);
      groups.get(cat).push(item);
    }
    const dest=String(destination || "").trim().replace(/市$/,"");
    const items=k=>groups.get(k)||[];
    const windows=stayWindows(files,dest);
    const paired=new Map(), used=new Set();
    for (const [main,aux] of [["hotel_invoice","hotel_folio"],["taxi","taxi_itinerary"],["toll","toll_itinerary"]]) {
      const {map,loose}=pairDocuments(items(main),items(aux),main==="hotel_invoice",windows,dest);
      for (const [parent,children] of map) {
        for (const c of children) used.add(c);
        paired.set(parent,children);
      }
      for (const c of loose) c.invoice.route_review="未能唯一匹配主票（"+c.invoice.pair_problem+"），请核对";
    }
    const tolls=[...items("toll"),...items("toll_itinerary")].map(f=>f.invoice);
    function sellerMatches(city,day,end) {
      const target=locationOf(dest);
      if (target) return compareLocations(target,city)===true;
      // 目的地不明确时，需要入住和退房两天的通行记录同时佐证。
      return day && end && tolls.some(t=>(t.travel_date||t.date)===day && compareLocations(locationOf(t.arrival),city)===true)
        && tolls.some(t=>(t.travel_date||t.date)===end && compareLocations(locationOf(t.origin),city)===true);
    }
    const units=[];
    for (const primary of files) {
      if (used.has(primary)) continue;
      const v=primary.invoice, fuel=v.category==="fuel", hotel=v.category?.startsWith("hotel");
      const children=paired.get(primary)||[];
      const actual=x=>x.date_manual?x.date:x.travel_date||x.date||"";
      children.sort((a,b)=>((actual(a.invoice)||"9999")+(a.invoice.travel_time||"99")).localeCompare(
        (actual(b.invoice)||"9999")+(b.invoice.travel_time||"99")) || naturalCompare(a.name,b.name));
      const child=children[0]?.invoice;
      const ci=v.checkin_date || (child?.date_manual ? child.date : child?.checkin_date);
      const inferredWindow=hotel && !ci && !v.date_manual && windowFor(v,windows,dest,v.category==="hotel_folio");
      const event=child && (child.date_manual || child.travel_date || (!v.travel_date && child.date && !child.issue_date && child.date_source!=="PDF元数据日期")) ? child : v;
      let date=v.date, time="", reason=v.issue_date===v.date && v.date?"开票日期":v.date_source||"票据日期";
      if (v.date_manual) reason="手动日期";
      else if (fuel) { date=v.issue_date||v.date; reason="油票置底"; }
      else if (hotel && ci) { date=ci; reason=v.checkin_date?"入住日期":child?.date_manual?"水单手动日期":"水单入住日期"; }
      else if (hotel && inferredWindow) { date=inferredWindow.start;reason="按实际往返区间推断"; }
      else if (hotel) { date="";reason="入住日期待核对"; }
      else if (!hotel) {
        date=actual(event);
        time=event.travel_time || "";
        if (event!==v && (event.date_manual||event.travel_date)) reason="行程单出行日期";
        else if (v.travel_date) reason="实际出行日期";
        else if (["toll","toll_itinerary","train","taxi","taxi_itinerary"].includes(v.category)) {
          date="";time="";reason="实际出行日期待核对";
        } else if (/元数据|文件名|邮件|压缩包/.test(event.date_source||"")) {date="";time="";reason="实际日期待核对";}
      }
      const origin=event.origin||v.origin, arrival=event.arrival||v.arrival;
      const trusted=x=>x?.city_source==="销方线索"?"":x?.city;
      const city=hotel?trusted(child)||trusted(v):v.city||child?.city;
      const seller=hotel && !city && v.city_source==="销方线索" && v.city;
      const inferred=seller && sellerMatches(seller,ci,child?.checkout_date||v.checkout_date||v.issue_date);
      const place=hotel?(city || (inferred?seller+"（据销方推断）":(v.folio_hint||child?.folio_hint)?(v.folio_hint||child.folio_hint)+"（据文件名推断）":"")):origin && origin===arrival ? origin : [origin,arrival].filter(Boolean).join(" → ") || city || "";
      const direction=legOf({origin,arrival},dest);
      const going=direction==="out",returning=direction==="back";
      const leg=going?"到达目的地":returning?"离开目的地":"";
      if (hotel && !city && !inferred && !v.route_review) v.route_review=v.city_source==="销方线索"?"住宿城市待确认（销方所在地："+v.city+"）":"住宿城市待确认";
      else if (hotel && city && dest) {
        const match=compareLocations(locationOf(dest),city);
        if (match===false) v.route_review=[v.route_review,"住宿城市（"+city+"）与目的地（"+dest+"）不同，请核对"].filter(Boolean).join("；");
        else if (match===null) v.route_review=[v.route_review,"住宿城市与目的地的对应关系待确认"].filter(Boolean).join("；");
      }
      if (!date && !fuel) v.route_review=[v.route_review,reason].filter(Boolean).join("；");
      else if (inferredWindow) v.route_review=[v.route_review,"仅按往返区间推断，入住日期待确认"].filter(Boolean).join("；");
      else if (reason==="PDF元数据日期") v.route_review="仅找到文件创建日期，请核对";
      const members=[primary,...children];
      for (const f of members) {
        Object.assign(f.invoice,{traj_date:date||"",traj_time:time,traj_place:place,
          traj_reason:f===primary ? [reason,leg].filter(Boolean).join(" · ") : "随主票 · "+primary.name});
      }
      units.push({members,day:date||"9999",fuel,clock:hotel?"24:00":time || (going?"00:00":returning?"23:59":"12:00"),
        rank:going?-1:returning?100:CATEGORY_META[v.category]?.order||40,name:primary.name});
    }
    units.sort((a,b)=>Number(a.fuel)-Number(b.fuel)||a.day.localeCompare(b.day)||
      a.clock.localeCompare(b.clock)||a.rank-b.rank||naturalCompare(a.name,b.name));
    return units.flatMap(u=>u.members);
  }

  function validateInvoicesBeforeMerge(files) {
    const issues = [];
    const auxCats = new Set(["hotel_folio", "toll_itinerary", "taxi_itinerary"]);
    let auxCount = 0;
    files.forEach((f, i) => {
      const inv = f.invoice || {};
      const cat = inv.category || "other";
      const isAux = auxCats.has(cat);
      if (isAux) auxCount += 1;
      if (inv.category_warning && !inv.category_manual) issues.push("第 "+(i+1)+" 张："+inv.category_warning);
      if (inv.amount_warning && !inv.amount_manual) issues.push("第 "+(i+1)+" 张："+inv.amount_warning);
      if (inv.number_warning && !inv.number_manual) issues.push("第 "+(i+1)+" 张："+inv.number_warning);
      if (inv.route_review) issues.push(`第 ${i+1} 张「${f.name}」${inv.route_review}`);
      if (!inv.date) issues.push(`第 ${i + 1} 张「${f.name}」缺少开票/出行日期`);
      if (cat === "other") issues.push(`第 ${i + 1} 张「${f.name}」用途未识别（当前为其他发票）`);
      if (!isAux && (inv.amount == null || Number.isNaN(inv.amount))) {
        issues.push(`第 ${i + 1} 张「${f.name}」未识别出报销金额`);
      }
    });
    return { ok: issues.length === 0, issues, total: files.length, auxCount };
  }

  function computeSummary(files) {
    let reimbursable = 0;
    const byCategory = {};
    for (const f of files) {
      const cat = (f.invoice && f.invoice.category) || "other";
      const meta = CATEGORY_META[cat] || CATEGORY_META.other;
      if (!byCategory[cat]) byCategory[cat] = { label: meta.label, icon: meta.icon, count: 0, amount: 0, missing: 0 };
      byCategory[cat].count += 1;
      const amt = f.invoice && f.invoice.amount;
      if (!Number.isFinite(amt)) byCategory[cat].missing += 1;
      else {
        byCategory[cat].amount = Math.round((byCategory[cat].amount + amt) * 100) / 100;
        if (cat !== "hotel_folio" && cat !== "taxi_itinerary" && cat !== "toll_itinerary") {
          reimbursable = Math.round((reimbursable + amt) * 100) / 100;
        }
      }
    }
    return { total_files: files.length, reimbursable_amount: reimbursable, by_category: byCategory };
  }

  function buildReimbursementCsv(files) {
    const header = ["序号", "日期", "时间", "用途分类", "金额(元)", "来源", "文件名", "备注"];
    const rows = [header];
    files.forEach((f, idx) => {
      const inv = f.invoice || {};
      const meta = CATEGORY_META[inv.category] || CATEGORY_META.other;
      const note =
        inv.category === "hotel_folio" || inv.category === "taxi_itinerary" || inv.category === "toll_itinerary"
          ? "辅助凭证(不重复计入总额)"
          : "";
      rows.push([
        idx + 1,
        inv.date || "未识别",
        inv.time || "",
        meta.label,
        typeof inv.amount === "number" ? inv.amount.toFixed(2) : "",
        f.source === "email" ? "邮箱同步" : "手动上传",
        f.name || "",
        note,
      ]);
    });
    return "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  }

  /**
   * 4. 浏览器端文本提取（pdf.js）与原版无损合并（pdf-lib）
   */
  function bytesToLatin1Safe(u8) {
    if (typeof TextDecoder !== "undefined") {
      try {
        return new TextDecoder("latin1").decode(u8);
      } catch (_) {}
    }
    const chunks = [];
    for (let i = 0; i < u8.length; i += 4096) {
      chunks.push(String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + 4096, u8.length))));
    }
    return chunks.join("");
  }

  function extractPdfRawCreationHint(arrayBuffer) {
    try {
      const u8 = new Uint8Array(arrayBuffer);
      let scanStr = "";
      if (u8.length <= 524288) {
        scanStr = bytesToLatin1Safe(u8);
      } else {
        scanStr = bytesToLatin1Safe(u8.subarray(0, 131072)) + "\n" + bytesToLatin1Safe(u8.subarray(u8.length - 131072));
      }
      const hints = [];
      const m1 = scanStr.match(/D:(20\d{2})(\d{2})(\d{2})(?:(\d{2})(\d{2}))?/);
      if (m1) hints.push(m1[0]);
      const m2 = scanStr.match(/(20\d{2})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
      if (m2) hints.push(`${m2[1]}-${m2[2]}-${m2[3]} ${m2[4]}:${m2[5]}`);
      return hints.join(" ");
    } catch (_) {
      return "";
    }
  }

  let _ocrWorkerPromise = null;
  const OCR_BASE="/vendor/ocr-v5/";
  function loadScriptOnce(src) {
    return new Promise((resolve, reject) => {
      if (globalScope.Tesseract) return resolve();
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => {s.remove();reject(new Error("OCR 引擎加载失败"));};
      document.head.appendChild(s);
    });
  }
  function withTimeout(promise,ms,message) {
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(message)),ms);})]).finally(()=>clearTimeout(timer));
  }
  async function getOcrWorker() {
    if (_ocrWorkerPromise) return _ocrWorkerPromise;
    _ocrWorkerPromise = (async () => {
      const base=new URL(OCR_BASE,globalScope.location.href).href;
      await withTimeout(loadScriptOnce(base+"tesseract.min.js"),45000,"OCR模块加载超时");
      // 全部识别依赖与模型均从本应用同域加载，图片从不上传到服务器。
      // Safari may report SIMD support but fail to start the optimized WASM
      // worker under memory pressure. Use the bundled non-SIMD core on iOS.
      const ios=/iPhone|iPad|iPod/.test(globalScope.navigator?.userAgent||"") ||
        (globalScope.navigator?.platform==="MacIntel" && globalScope.navigator?.maxTouchPoints>1);
      const initialize=async (core,cacheMethod="write")=>{
        const pending=globalScope.Tesseract.createWorker("chi_sim+eng",1,{
          workerPath:base+"worker.min.js",corePath:base,langPath:base,workerBlobURL:false,
          cachePath:"invoice-ocr-v54",cacheMethod,gzip:true,...(core?{corePath:base+core}:{})
        });
        try{return await withTimeout(pending,80000,"OCR模型初始化超时");}
        catch(err){pending.then(w=>w.terminate()).catch(()=>{});throw err;}
      };
      if(ios){try{return await initialize("tesseract-core-lstm.wasm.js");}catch(_){return initialize("tesseract-core-lstm.wasm.js","none");}}
      try{return await initialize("");}catch(_){return initialize("tesseract-core-lstm.wasm.js");}
    })().catch(err=>{ _ocrWorkerPromise=null;throw err; });
    return _ocrWorkerPromise;
  }
  function ocrCoordinateRows(items) {
    const valid=(items||[]).filter(x=>x.text?.trim() && x.bbox && Number.isFinite(x.bbox.y0) && Number.isFinite(x.bbox.x0));
    const rows=[];
    for(const item of valid) {
      const h=Math.max(1,item.bbox.y1-item.bbox.y0),cy=(item.bbox.y0+item.bbox.y1)/2;
      const row=rows.find(r=>Math.abs(r.cy-cy)<=Math.max(4,Math.min(r.h,h)*0.62));
      if(row) row.items.push(item);else rows.push({cy,h,items:[item]});
    }
    return rows.sort((a,b)=>a.cy-b.cy).map(row=>{
      const items=row.items.sort((a,b)=>a.bbox.x0-b.bbox.x0);
      return {...row,items,text:items.map(x=>x.text.trim()).join(" "),bbox:{x0:Math.min(...items.map(i=>i.bbox.x0)),x1:Math.max(...items.map(i=>i.bbox.x1)),y0:Math.min(...items.map(i=>i.bbox.y0)),y1:Math.max(...items.map(i=>i.bbox.y1))}};
    });
  }
  function ocrLayoutRows(result) {
    const data=result?.data||result||{};
    return ocrCoordinateRows(data.lines?.length?data.lines:data.words).map(row=>row.text).join("\n");
  }
  function folioCropGeometry(data,paymentCents) {
    const pay=/付款合计|支付合计|实付合计|已付合计|付款总额/;
    const spend=/消费合计|费用合计|房费合计|消费总计|消费总额/;
    const compact=t=>amountText(t).replace(/\s/g,"");
    const words=data.words?.length?data.words:(data.lines||[]).flatMap(l=>l.words||[]);
    // Engines can split a label across words and a decimal across several tokens.
    // Rebuild visual rows and locate a contiguous amount token span.
    const wordRows=ocrCoordinateRows(words),lineRows=ocrCoordinateRows(data.lines||[]);
    const candidateRows=[wordRows,lineRows];
    for(const rows of candidateRows) {
      const paid=rows.filter(r=>pay.test(compact(r.text)));
      const totals=rows.filter(r=>spend.test(compact(r.text)));
      if(paid.length!==1||totals.length!==1)continue;
      const a=paid[0],b=totals[0];
      if(Math.abs(a.cy-b.cy)<Math.max(a.h,b.h))continue;
      const spans=wordRows.filter(r=>Math.abs(r.cy-a.cy)<=Math.max(5,a.h*.65)).flatMap(r=>{
        const items=r.items,out=[];
        for(let i=0;i<items.length;i++)for(let j=i;j<Math.min(i+4,items.length);j++){
          if(j>i&&items[j].bbox.x0-items[j-1].bbox.x1>r.h*.85)break;
          const value=items.slice(i,j+1).map(w=>w.text).join("").replace(/[¥￥\s]/g,"");
          if(!/^(?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2}$/.test(value)||cents(value)!==paymentCents)continue;
          const ws=items.slice(i,j+1);
          out.push({x0:ws[0].bbox.x0,x1:ws.at(-1).bbox.x1,y0:Math.min(...ws.map(w=>w.bbox.y0)),y1:Math.max(...ws.map(w=>w.bbox.y1))});
        }
        return out;
      });
      if(!spans.length)continue;
      const box=spans.sort((a,b)=>b.x1-a.x1)[0];
      const aLine=lineRows.find(r=>pay.test(compact(r.text)))||a;
      const bLine=lineRows.find(r=>spend.test(compact(r.text)))||b;
      const labelBounds=(row,regex)=>{
        const first=(data.lines||[]).find(l=>regex.test(compact(l.text)));
        const label=(first?.words||[]).filter(w=>w.bbox.x1<box.x0*.65 && /[\u3400-\u9fff]/.test(w.text));
        if(!label.length)return null;
        return Math.min(...label.map(w=>w.bbox.y0));
      };
      const ap=labelBounds(aLine,pay),bp=labelBounds(bLine,spend);
      const tight=ap!==null&&bp!==null?{y0:bp+box.y0-ap,y1:bp+box.y1-ap}:null;
      return {box,target:b.bbox,tight};
    }
    return null;
  }
  function normalizeReceiptOcr(text) {
    // 有限修正常见扫描错字与日期标点；只在明确的日期字段或日期列内处理。
    return normalizeExtracted(text).replace(/陶店日期|离店曰期|离店日朔/g,"离店日期")
      .replace(/(入住日期|离店日期|打印日期|打印时间|入住时间|到店日期|到店时间|入店日期|入店时间|抵店日期|抵店时间|离店时间)\s*[“”‘’"'|;；,，]+\s*(?=20\d{2})/g,"$1:")
      .replace(/(20\d{2})\s*[-./年~～]\s*(\d{1,2})\s*[-./月~～\s]\s*(\d{1,2})(?=\D|$)/g,"$1-$2-$3")
      .replace(/(20\d{2}-\d{1,2}-\d{1,2}\s+\d{1,2})\s*[;；,，]\s*(\d{2})(?!\d)/g,"$1:$2")
      .replace(/(\d)\s*,\s*(?=\d{3}(?:\.|\b))/g,"$1,")
      .replace(/(\d)\s*\.\s*(?=\d{2}(?:\D|$))/g,"$1.");
  }
  function suppressRedStamp(ctx,w,h) {
    const image=ctx.getImageData(0,0,w,h), pixels=image.data;
    for(let i=0;i<pixels.length;i+=4) {
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      // 红色印章用红通道提亮，黑色印刷文字不修改，原PDF与预览不受影响。
      if(r-g>22 && r-b>22 && r>100) pixels[i]=pixels[i+1]=pixels[i+2]=r;
    }
    ctx.putImageData(image,0,0);
  }

  function confirmCroppedFolioTotal(paymentCents, reads) {
    // At least one actual decimal result is required; digits-only results corroborate
    // but must not determine the position of the decimal point.
    if(!Number.isSafeInteger(paymentCents)||paymentCents<=0)return null;
    const clean=reads.map(s=>String(s).trim().replace(/ /g,""));
    const exact=clean.filter(v=>/^(?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2}$/.test(v)).map(cents);
    if(!exact.length || exact.some(v=>v!==paymentCents))return null;
    const digits=String(paymentCents);
    const agreeing=clean.filter(v=>/^[\d,.]+$/.test(v)&&v.replace(/[.,]/g,"").replace(/^0+(?=\d)/,"")===digits);
    return agreeing.length>=2?exact[0]:null;
  }

  function hasFolioDecimalSpace(counts,digitH,digitCount,expectedWidth) {
    // A faded decimal can still leave its printed character-width slot.
    // Verify the independent subtotal's glyph positions, not merely its text.
    if(digitCount<3||digitCount>7||digitH<10)return false;
    const cutoff=Math.max(3,Math.ceil(digitH*.09)),runs=[];
    let start=null;
    for(let x=0;x<=counts.length;x++){
      if(counts[x]>=cutoff&&start===null)start=x;
      if(!(counts[x]>=cutoff)&&start!==null){runs.push([start,x]);start=null;}
    }
    const merged=[];
    for(const run of runs){
      const last=merged.at(-1);
      if(last&&run[0]-last[1]<=digitH*.065)last[1]=run[1];
      else merged.push(run);
    }
    const glyphs=merged.filter(([a,b])=>b-a>=digitH*.18);
    if(glyphs.length!==digitCount)return false;
    const median=a=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)];};
    const widths=glyphs.map(([a,b])=>b-a),width=median(widths);
    if(widths.some(v=>v<width*.52||v>width*1.55))return false;
    const span=glyphs.at(-1)[1]-glyphs[0][0];
    if(span<expectedWidth*.85||span>expectedWidth*1.15)return false;
    const gaps=glyphs.slice(1).map((g,i)=>g[0]-glyphs[i][1]),decimalIndex=digitCount-3;
    const ordinary=gaps.filter((_,i)=>i!==decimalIndex),gap=gaps[decimalIndex];
    // Only a single enlarged gap immediately before the last two digits is
    // evidence. A normal integer, ambiguous comma, or mis-segmented glyph fails.
    return ordinary.every(v=>v>=0&&v<=width*.55)&&gap>=Math.max(width*.73,median(ordinary)*2.2)&&gap<=width*1.8;
  }

  function confirmSpacedFolioTotal(paymentCents,reads,spaces) {
    if(!Number.isSafeInteger(paymentCents)||paymentCents<=0||spaces<2)return null;
    const clean=reads.map(s=>String(s).trim().replace(/ /g,""));
    const exact=clean.filter(v=>/^(?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2}$/.test(v)).map(cents);
    if(exact.some(v=>v!==paymentCents))return null;
    // Only unpunctuated digits from at least three OCR passes confirm the
    // geometry; their decimal slot is independently measured from the image.
    return clean.filter(v=>v===String(paymentCents)).length>=3?paymentCents:null;
  }

  // Score actual page text and labelled evidence, never a guessed file date or amount.
  // A stamped folio can contain OCR noise between the left-hand label and
  // a clearly printed decimal in the right-hand amount column. Locate the
  // actual label row from OCR coordinates, never from a paired invoice.
  function folioLabelAmountCell(data,width,height) {
    const label=/^(?:消费合计|消费总计|消费总额|费用合计|房费合计|账单总额|应收合计)(?:[:：])?/;
    const clean=t=>amountText(t).trim();
    for(const rows of [ocrCoordinateRows(data.words||[]),ocrCoordinateRows(data.lines||[])]) {
      const matches=rows.filter(r=>label.test(clean(r.text).replace(/\s/g,"")));
      if(matches.length!==1)continue;
      const row=matches[0],numeric=[];
      const tokens=row.items;
      for(let i=0;i<tokens.length;i++)for(let j=i;j<Math.min(i+3,tokens.length);j++) {
        const part=tokens.slice(i,j+1);
        if(part[0].bbox.x0<width*.56)continue;
        if(j>i && tokens[j].bbox.x0-tokens[j-1].bbox.x1>row.h*.7)break;
        const str=part.map(p=>p.text.trim()).join("").replace(/^[¥￥]/,"");
        if(!/^(?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2}$/.test(str))continue;
        numeric.push({amount:cents(str),x0:part[0].bbox.x0,x1:part.at(-1).bbox.x1,y0:Math.min(...part.map(p=>p.bbox.y0)),y1:Math.max(...part.map(p=>p.bbox.y1))});
      }
      // Reject multiple distinct amounts or an overlapping/oversized token.
      if(unique(numeric.map(n=>n.amount)).length!==1)continue;
      const n=numeric.sort((a,b)=>(a.x1-a.x0)-(b.x1-b.x0))[0];
      if(!n||n.amount<=0||n.x1-n.x0>width*.35||n.y1-n.y0>height*.1)continue;
      return n;
    }
    return null;
  }
  function ocrPngBytes(canvas) {
    // Tesseract internally calls canvas.toBlob, whose callback can stall in
    // offscreen/background WebKit. Send explicit PNG bytes instead, never the
    // original PDF and never across the network.
    const url=canvas.toDataURL("image/png"), prefix="data:image/png;base64,";
    if(!url.startsWith(prefix))throw new Error("票面图像编码失败");
    const binary=globalScope.atob(url.slice(prefix.length)), bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return bytes;
  }
  async function verifyFolioCell(page,viewportScale,angle,canvas,data,layout,worker,setOcrParameters) {
    if(!/结账单|宾客账单|水单|房费/.test(amountText(layout)))return null;
    if(extractAmountEvidence(layout,"","hotel_folio",layout).amount!=null)return null;
    const cell=folioLabelAmountCell(data||{},canvas.width,canvas.height);
    if(!cell)return null;
    const lines=layout.split("\n"),rows=lines.map((t,i)=>/^(?:消费合计|消费总计|消费总额|费用合计|房费合计|账单总额|应收合计)/.test(amountText(t).trim())?i:-1).filter(i=>i>=0);
    if(rows.length!==1)return null;
    const height=Math.max(8,cell.y1-cell.y0),left=Math.max(0,Math.floor(cell.x0-height*.35)),right=Math.min(canvas.width,Math.ceil(cell.x1+height*.45));
    const top=Math.max(0,Math.floor(cell.y0-height*.27)),bottom=Math.min(canvas.height,Math.ceil(cell.y1+height*.27));
    const crop=document.createElement("canvas"),reads=[];
    try{
      for(const [zoom,threshold] of [[2,180],[2,210],[3,195]]) {
        crop.width=(right-left)*zoom;crop.height=(bottom-top)*zoom;
        const cc=crop.getContext("2d",{willReadFrequently:true});
        cc.fillStyle="#fff";cc.fillRect(0,0,crop.width,crop.height);
        await withTimeout(page.render({intent:"print",canvasContext:cc,viewport:page.getViewport({scale:viewportScale*zoom,rotation:angle}),transform:[1,0,0,1,-left*zoom,-top*zoom]}).promise,20000,"票面金额重绘超时");
        const im=cc.getImageData(0,0,crop.width,crop.height);
        for(let i=0;i<im.data.length;i+=4) {
          const v=im.data[i]<threshold?0:255;
          im.data[i]=im.data[i+1]=im.data[i+2]=v;
        }
        cc.putImageData(im,0,0);
        await setOcrParameters({tessedit_pageseg_mode:"7",tessedit_char_whitelist:"0123456789.,",preserve_interword_spaces:"1"});
        const rr=await withTimeout(worker.recognize(ocrPngBytes(crop)),15000,"票面金额复识别超时");
        reads.push(String(rr?.data?.text||"").trim().replace(/\s/g,""));
      }
      const valid=reads.filter(v=>/^(?:\d{1,3}(?:,\d{3})+|\d{1,7})\.\d{2}$/.test(v)).map(cents);
      if(valid.length<2||valid.some(v=>v!==cell.amount))return null;
      lines[rows[0]]="消费合计 "+(cell.amount/100).toFixed(2);
      return lines.join("\n");
    }catch(_){return null;}finally{
      crop.width=1;crop.height=1;
      await setOcrParameters({tessedit_char_whitelist:"",tessedit_pageseg_mode:"3"}).catch(()=>{});
    }
  }

  function inspectPageEvidence(text, layout="", filename="") {
    const body=normalizeExtracted(text), compact=amountText(body).replace(/\s/g,"");
    const readable=(compact.match(/[\u3400-\u9fffA-Za-z0-9]/g)||[]).length;
    const markers=(compact.match(/电子发票|发票号码|开票日期|价税合计|购买方|销售方|税额|酒店|宾客账单|结账单|入住日期|离店日期|入住时间|到店日期|到店时间|入店日期|入店时间|抵店日期|抵店时间|离店时间|消费合计|费用合计|房费|付款合计|通行费|行程单|票价|累计金额|实付金额|合计金额|总金额|开票金额|结账金额|应付金额|交易金额|订单号|行程日期|铁路电子客票|住宿费|应收金额/g)||[]).length;
    const category=classifyInvoiceText(body,filename,"");
    const amount=extractAmountEvidence(body,filename,category,layout);
    const dates=extractDateAndTime(body,"","",category);
    const folio=category==="hotel_folio";
    const complete=readable>=12 && markers>=1 && amount.amount!=null &&
      (!folio || Boolean(dates.checkin_date && dates.checkout_date));
    const score=(amount.amount!=null?70:0)+(dates.checkin_date?25:0)+(dates.checkout_date?20:0)+Math.min(markers,12)*8+Math.min(readable,240)/20;
    return {readable,markers,score,complete,amount:amount.amount,category};
  }
  function needsImageOcr(text,layout="",filename="") {
    const e=inspectPageEvidence(text,layout,filename);
    // An invisible/broken text layer may have many characters but no usable
    // invoice evidence. It needs OCR just like an image-only PDF.
    return e.readable<12 || !e.complete;
  }
  function selectPageRead(candidates,filename="") {
    const ranked=candidates.filter(c=>c.text?.trim()).map(c=>({...c,evidence:inspectPageEvidence(c.text,c.layout,filename)})).sort((a,b)=>Number(b.evidence.complete)-Number(a.evidence.complete)||b.evidence.score-a.evidence.score);
    if(!ranked.length)return {text:"",layout:"",error:"OCR未识别到文字"};
    const best=ranked[0];
    // Never select different monetary values just by confidence or by the amount
    // on another document. Expose a review warning instead.
    const values=new Set(ranked.filter(c=>c.evidence.markers>=1 && c.evidence.amount!=null).map(c=>Math.round(c.evidence.amount*100)));
    return {...best,amountConflict:Boolean(best.amountConflict||values.size>1),error:best.error||""};
  }

  async function readFolioStrips(page,base,canvas,worker,setOcrParameters,filename,onStatus) {
    const strip=document.createElement("canvas"), parts=[];
    try {
      // Separate dense header and accounting section at higher resolution,
      // while keeping each canvas below mobile memory limits.
      const sections=[[0,.42],[.30,.72],[.60,1]];
      for(const [start,end] of sections) {
        const scale=Math.min(4,2100/Math.max(1,base.width),Math.sqrt(3200000/Math.max(1,base.width*base.height*(end-start))));
        const vp=page.getViewport({scale,rotation:base.rotation});
        const top=Math.floor(vp.height*start),height=Math.ceil(vp.height*end)-top;
        strip.width=Math.ceil(vp.width);strip.height=height;
        const ctx=strip.getContext("2d",{willReadFrequently:true});
        ctx.fillStyle="#fff";ctx.fillRect(0,0,strip.width,strip.height);
        if(onStatus)onStatus("正在分区复识别入住日期和消费合计...");
        await withTimeout(page.render({intent:"print",canvasContext:ctx,viewport:vp,transform:[1,0,0,1,0,-top]}).promise,25000,"票面分区绘制超时");
        suppressRedStamp(ctx,strip.width,strip.height);
        await setOcrParameters({tessedit_pageseg_mode:"6",tessedit_char_whitelist:"",preserve_interword_spaces:"1"});
        const result=await withTimeout(worker.recognize(ocrPngBytes(strip)),60000,"票面分区识别超时");
        const data=result?.data||{}, layout=normalizeReceiptOcr(ocrLayoutRows(data)),words=normalizeReceiptOcr(ocrCoordinateRows(data.words||[]).map(r=>r.text).join("\n"));
        // Keep each crop as a separate observation; duplicate rows in the
        // overlapping strips must not create additional charges.
        parts.push(layout||words||normalizeReceiptOcr(data.text||""));
      }
      const rows=[...new Set(parts.flatMap(p=>p.split("\n")).map(r=>r.trim()).filter(Boolean))];
      const merged=rows.join("\n");
      return {text:merged,layout:merged,amountRepaired:false};
    } finally {strip.width=1;strip.height=1;}
  }

  async function ocrPdfPage(pdf, onStatus, filename="", pageNumber=1, scanAttempt=1) {
    if (typeof document === "undefined") return {text:"",layout:"",error:"当前环境无法运行图片OCR"};
    let canvas=null;
    try {
      if (onStatus) onStatus("扫描件：正在加载本地 OCR（首次需要下载识别模型）...");
      const page=await pdf.getPage(pageNumber), base=page.getViewport({scale:1});
      // 扫描长票据读取整页，不截断底部消费合计；限制总像素以兼容手机。
      const targetWidth=scanAttempt===2?1900:scanAttempt>=3?1250:1550;
      const scale=Math.min(3,targetWidth/Math.max(1,base.width),4500/Math.max(1,base.height),Math.sqrt(6000000/Math.max(1,base.width*base.height)));
      const vp=page.getViewport({scale});
      canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(vp.width));canvas.height=Math.max(1,Math.round(vp.height));
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
      await withTimeout(page.render({intent:"print",canvasContext:ctx,viewport:vp}).promise,25000,"票面绘制超时");
      // Only a tiny preview is used to reject a genuinely blank page, avoiding
      // an extra full-resolution pixel buffer on mobile.
      const thumb=document.createElement("canvas");thumb.width=128;thumb.height=128;
      const tc=thumb.getContext("2d",{willReadFrequently:true});
      tc.drawImage(canvas,0,0,128,128);
      const pixels=tc.getImageData(0,0,128,128).data;
      let ink=0;
      for(let i=0;i<pixels.length;i+=4)if(pixels[i]<250||pixels[i+1]<250||pixels[i+2]<250)ink++;
      thumb.width=1;thumb.height=1;
      if(!ink)return {text:"",layout:"",error:"此页为空白"};
      suppressRedStamp(ctx,canvas.width,canvas.height);
      const pending=getOcrWorker();
      const worker=await withTimeout(pending,215000,"OCR 初始化超时");
      const setOcrParameters=params=>withTimeout(worker.setParameters(params),12000,"OCR参数设置超时");
      if(onStatus) onStatus("正在识别整张水单（含消费合计与印章区域）...");
      await setOcrParameters({tessedit_pageseg_mode:"3",tessedit_char_whitelist:"",preserve_interword_spaces:"1"});
      const res=await withTimeout(worker.recognize(ocrPngBytes(canvas)),120000,"OCR 识别超时");
      let layout=normalizeReceiptOcr(ocrLayoutRows(res)),amountRepaired=false,cellVerified=false;
      const raw=normalizeReceiptOcr(res?.data?.text||"");
      // Use the clearly printed payment's right-aligned amount column as a locator.
      // Re-read the consumption total in its own numeric cell rather than allowing red-stamp text from adjacent columns.
      if(/结账单|宾客账单|水单/.test(layout) && extractAmountEvidence(layout,"","hotel_folio",layout).amount==null) {
        const rows=layout.split("\n");
        const payLabel="付款合计|支付合计|实付合计|已付合计|付款总额";
        const spendLabel=/消费合计|费用合计|房费合计|消费总计|消费总额/;
        const spendIndexes=rows.map((r,i)=>spendLabel.test(amountText(r))?i:-1).filter(i=>i>=0);
        const before=moneyMatches(amountText(layout),payLabel);
        const geometry=before.length===1?folioCropGeometry(res?.data||{},before[0]):null;
        if(before.length===1 && before[0]>0 && geometry && spendIndexes.length===1) {
          let crop=null;
          try {
            const {box,target,tight}=geometry;
            const digitH=Math.max(8,box.y1-box.y0);
            // Use different margins and resolutions; Safari's rasterizer may
            // render punctuation and red-stamp edges differently from Chromium.
            const passes=[
              [.45,.35,.20,.12,1,165], [.45,.35,.20,.12,1,175], [.45,.35,.20,.12,1,185],
              [.9,.55,.35,.25,2,165], [.9,.55,.35,.25,2,185], [.65,.55,.35,.25,2,205],
              [.65,.55,.35,.25,2,0], [.25,.35,.10,.10,3,145], [.25,.35,.10,.10,3,195], [.25,.35,.10,.10,3,215]
            ];
            const readCell=async(target,stopEarly)=>{
              const reads=[];let spaces=0;
              for(const [lm,rm,tm,bm,resize,threshold] of passes) {
              const left=Math.max(0,Math.floor(box.x0-digitH*lm)),right=Math.min(canvas.width,Math.ceil(box.x1+digitH*rm));
              const y=Math.max(0,Math.floor(target.y0-digitH*tm)),end=Math.min(canvas.height,Math.ceil(target.y1+digitH*bm));
              if(right<=left||end<=y||end-y>=canvas.height*.12)continue;
              crop=crop||document.createElement("canvas");crop.width=(right-left)*resize;crop.height=(end-y)*resize;
              const cc=crop.getContext("2d",{willReadFrequently:true});
              cc.fillStyle="#fff";cc.fillRect(0,0,crop.width,crop.height);
              if(resize>1) {
                const high=page.getViewport({scale:scale*resize});
                await page.render({intent:"print",canvasContext:cc,viewport:high,transform:[1,0,0,1,-left*resize,-y*resize]}).promise;
              } else cc.drawImage(canvas,left,y,right-left,end-y,0,0,crop.width,crop.height);
              suppressRedStamp(cc,crop.width,crop.height);
              if(threshold){
                const im=cc.getImageData(0,0,crop.width,crop.height);
                for(let i=0;i<im.data.length;i+=4){
                  const v=im.data[i];
                  const n=v<threshold?0:255;im.data[i]=im.data[i+1]=im.data[i+2]=n;
                }
                cc.putImageData(im,0,0);
                if(resize===1){
                  const counts=Array(crop.width).fill(0);
                  for(let y=0;y<crop.height;y++)for(let x=0;x<crop.width;x++)if(im.data[(y*crop.width+x)*4]===0)counts[x]++;
                  if(hasFolioDecimalSpace(counts,digitH,String(before[0]).length,box.x1-box.x0))spaces++;
                }
              }
              await setOcrParameters({tessedit_pageseg_mode:"7",tessedit_char_whitelist:"0123456789.,",preserve_interword_spaces:"1"});
              const reread=await withTimeout(worker.recognize(ocrPngBytes(crop)),12000,"水单金额区域识别超时");
              reads.push(String(reread?.data?.text||"").trim().replace(/ /g,""));
              // Verify each 3-pass group independently; conflicting decimal reads must not be accepted.
              if(stopEarly&&reads.length===3&&(confirmCroppedFolioTotal(before[0],reads)!==null||confirmSpacedFolioTotal(before[0],reads,spaces)!==null))break;
              }
              return {reads,spaces};
            };
            const first=await readCell(target,true),reads=first.reads;
            let confirmed=confirmCroppedFolioTotal(before[0],reads)??confirmSpacedFolioTotal(before[0],reads,first.spaces);
            if(confirmed===null&&tight){
              const precise=await readCell(tight,true);
              reads.push(...precise.reads);
              confirmed=confirmCroppedFolioTotal(before[0],reads)??confirmSpacedFolioTotal(before[0],reads,first.spaces+precise.spaces);
            }
            if(confirmed!==null){
              rows[spendIndexes[0]]="消费合计 "+(confirmed/100).toFixed(2);
              layout=rows.join("\n");amountRepaired=true;
            }
          } catch(_) {} finally {if(crop){crop.width=1;crop.height=1;}await setOcrParameters({tessedit_char_whitelist:"",tessedit_pageseg_mode:"3"}).catch(()=>{});}
        }
      }
      // Keep every pass independent. If one pass cannot find labelled fields,
      // retry unfiltered and with alternate text segmentation, rather than
      // treating the first sparse result as final.
      if(!amountRepaired) {
        const verified=await verifyFolioCell(page,scale,base.rotation,canvas,res?.data,layout,worker,setOcrParameters);
        if(verified){layout=verified;amountRepaired=true;cellVerified=true;}
      }
      const candidates=[{text:layout||raw,layout,amountRepaired,cellVerified}];
      // A successfully verified crop is stronger than the uncorrected same pass.
      if(!amountRepaired && raw && raw!==layout && !inspectPageEvidence(layout,layout,filename).complete)candidates.push({text:raw,layout:"",amountRepaired:false});
      let chosen=selectPageRead(candidates,filename);
      if(!chosen.evidence?.complete && (chosen.evidence?.category==="hotel_folio" || /酒店|宾客|水单|结账单/.test(filename+" "+chosen.text))) {
        try {
          const strips=await readFolioStrips(page,base,canvas,worker,setOcrParameters,filename,onStatus);
          if(strips.text)candidates.push(strips);
          chosen=selectPageRead(candidates,filename);
        }catch(err) {
          // Retain any trustworthy fields from earlier passes and retry with
          // a fresh worker in the next bounded recovery cycle.
          const old=_ocrWorkerPromise;_ocrWorkerPromise=null;old?.then(w=>w.terminate()).catch(()=>{});
          return {...chosen,error:String(err?.message||"分区识别未完成").slice(0,120)};
        }
      }
      if(!chosen.evidence?.complete) {
        for(const [mode,angle,removeStamp] of [["11",0,false],["6",0,true],["11",0,"contrast"],["11",90,false],["11",270,false],["11",180,false]]) {
          // Rotations are only useful when the page is almost unreadable.
          if(angle && chosen.evidence?.markers>=2)continue;
          try {
          if(onStatus)onStatus("正在复识别票面文字与金额...");
          const alt=page.getViewport({scale,rotation:(base.rotation+angle)%360});
          canvas.width=Math.max(1,Math.round(alt.width));canvas.height=Math.max(1,Math.round(alt.height));
          ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
          await withTimeout(page.render({intent:"print",canvasContext:ctx,viewport:alt}).promise,25000,"票面重绘超时");
          if(removeStamp)suppressRedStamp(ctx,canvas.width,canvas.height);
          if(removeStamp==="contrast"){
            const im=ctx.getImageData(0,0,canvas.width,canvas.height);
            for(let i=0;i<im.data.length;i+=4){const v=im.data[i]<205?0:255;im.data[i]=im.data[i+1]=im.data[i+2]=v;}
            ctx.putImageData(im,0,0);
          }
          await setOcrParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:"",preserve_interword_spaces:"1"});
          const retry=await withTimeout(worker.recognize(ocrPngBytes(canvas)),60000,"OCR复识别超时");
          let alternate=normalizeReceiptOcr(ocrLayoutRows(retry));const plain=normalizeReceiptOcr(retry?.data?.text||"");
          const verified=await verifyFolioCell(page,scale,alt.rotation,canvas,retry?.data,alternate,worker,setOcrParameters);
          if(verified)alternate=verified;
          if(alternate)candidates.push({text:alternate,layout:alternate,amountRepaired:Boolean(verified),cellVerified:Boolean(verified)});
          if(plain && plain!==alternate && !inspectPageEvidence(alternate,alternate,filename).complete)candidates.push({text:plain,layout:"",amountRepaired:false});
          chosen=selectPageRead(candidates,filename);
          if(chosen.evidence?.complete)break;
          }catch(err) {
            // Keep the best successful pass even if later OCR hits a timeout.
            const old=_ocrWorkerPromise;_ocrWorkerPromise=null;
            old?.then(w=>w.terminate()).catch(()=>{});
            return {...chosen,error:String(err?.message||"OCR复识别未完成").slice(0,120)};
          }
        }
      }
      if(!chosen.evidence?.markers || chosen.evidence.readable<12)
        return {...chosen,error:"OCR未识别到有效文字"};
      return chosen;
    } catch(err) {
      const old=_ocrWorkerPromise;
      _ocrWorkerPromise=null;
      old?.then(w=>w.terminate()).catch(()=>{});
      if(onStatus) onStatus("扫描件 OCR 未完成，可点击重新识别或手动核对");
      return {text:"",layout:"",error:String(err?.message||"扫描件OCR识别失败").slice(0,120)};
    } finally {
      if(canvas){canvas.width=1;canvas.height=1;}
    }
  }

  // 根据 PDF 文字坐标重建同一行，用于避免 PDF 内部绘制顺序将税额与小写总额错接。
  function amountRows(items) {
    const rows=[];
    const valid=items.filter(i=>i.str?.trim() && i.transform?.length>=6 && Number.isFinite(i.transform[4]) && Number.isFinite(i.transform[5]));
    for(const item of valid) {
      const x=item.transform[4],y=item.transform[5],h=Math.abs(item.height||item.transform[3]||8);
      const row=rows.find(r=>Math.abs(r.y-y)<=Math.min(2.5,Math.max(1,h*0.23)));
      const cell={x,end:x+Math.abs(item.width||0),text:item.str,h};
      if(row) row.cells.push(cell); else rows.push({y,cells:[cell]});
    }
    return rows.sort((a,b)=>b.y-a.y).map(r=>{
      const cells=r.cells.sort((a,b)=>a.x-b.x);
      return cells.map((c,i)=>((i && c.x-cells[i-1].end>Math.max(1.5,c.h*0.18))?" ":"")+c.text).join("");
    }).join("\n");
  }

  async function extractPdfTextInBrowser(arrayBuffer, opts = {}) {
    const rawDateHint = extractPdfRawCreationHint(arrayBuffer);
    if (!globalScope.pdfjsLib) return { text: rawDateHint, pageCount: 0, scanOnly:true };
    if (globalScope.pdfjsLib.GlobalWorkerOptions && !globalScope.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      globalScope.pdfjsLib.GlobalWorkerOptions.workerSrc =
        "/vendor/pdf.worker.min.js?v=60";
    }
    const copy = arrayBuffer.slice(0);
    const loadingTask = globalScope.pdfjsLib.getDocument({
      data: copy,
      cMapUrl: new URL("/vendor/pdfjs-data/cmaps/",globalScope.location.href).href,
      cMapPacked: true,
      standardFontDataUrl: new URL("/vendor/pdfjs-data/standard_fonts/",globalScope.location.href).href,
    });
    try {
    const pdf = await withTimeout(loadingTask.promise,25000,"PDF读取超时");
    const maxPages = Math.min(pdf.numPages, 6);
    const parts = [], amountLayouts=[];
    let nativeError="";
    for (let i = 1; i <= maxPages; i++) {
      try {
        const page = await pdf.getPage(i);
        const content = await withTimeout(page.getTextContent(),20000,"PDF文字读取超时");
        parts.push(content.items.map((it) => (it.str || "") + (it.hasEOL ? "\n" : "")).join(""));
        amountLayouts.push(amountRows(content.items));
      } catch(err) { nativeError=String(err?.message||"PDF文字读取失败"); }
    }
    let ocrUsed=false,ocrError="",ocrAmountRepaired=false,ocrAmountConflict=false,ocrCellVerified=false;
    const filename=opts.filename||"";
    const nativeText=normalizeExtracted(parts.join("\n")),nativeLayout=amountLayouts.join("\n");
    const scanOnly=needsImageOcr(nativeText,nativeLayout,filename);
    if(scanOnly && opts.allowOcr!==false) {
      const candidates=[{text:nativeText,layout:nativeLayout,amountRepaired:false}];
      const pages=Math.min(pdf.numPages,3);
      let chosen=selectPageRead(candidates,filename);
      for(let i=1;i<=pages;i++) {
        const ocr=await ocrPdfPage(pdf,opts.onStatus,filename,i,opts.scanAttempt||1);
        if(ocr.text?.trim()) {
          ocrUsed=true;
          if(ocr.error)ocrError=ocr.error;
          candidates.push(ocr);
          // A multi-page scan may put dates on one page and the total on another.
          const scans=candidates.slice(1);
          if(scans.length>1)candidates.push({text:scans.filter(c=>!c.combined).map(c=>c.text).join("\n"),layout:scans.filter(c=>!c.combined).map(c=>c.layout||c.text).join("\n"),combined:true,amountRepaired:false});
          chosen=selectPageRead(candidates,filename);
          if(chosen.evidence?.complete)break;
        } else ocrError=ocr.error||"OCR未识别到文字";
      }
      if(chosen.text?.trim()) {
        parts.splice(0,parts.length,chosen.text);amountLayouts.splice(0,amountLayouts.length,chosen.layout||"");
        ocrAmountRepaired=Boolean(chosen.amountRepaired);
        ocrCellVerified=Boolean(chosen.cellVerified);
        ocrAmountConflict=Boolean(chosen.amountConflict||candidates.some(c=>c.amountConflict));
        if(chosen.evidence?.complete)ocrError="";
        else if(!ocrError)ocrError="OCR已读取部分文字，关键字段未完整识别";
      } else ocrError=ocrError||nativeError||"OCR未识别到文字";
    }
    const amountBody=normalizeExtracted(parts.join("\n"));
    // 补充 PDF Info 元数据（CreationDate/ModDate/Title/Subject），对无文字层/轮廓字体发票极其有效
    try {
      const meta = await pdf.getMetadata();
      const info = (meta && meta.info) || {};
      const metaLine = [info.Title, info.Subject, info.Author, info.Creator, info.CreationDate, info.ModDate, rawDateHint]
        .filter(Boolean)
        .join(" ");
      if (metaLine) parts.push(metaLine);
    } catch (_) {
      if (rawDateHint) parts.push(rawDateHint);
    }
    return { text: normalizeExtracted(parts.join("\n")), amountBody, amountLayout:amountLayouts.join("\n"), pageCount: pdf.numPages, ocrUsed, ocrError, scanOnly,ocrAmountRepaired,ocrAmountConflict,ocrCellVerified };
    } finally { await loadingTask.destroy().catch(()=>{}); }
  }

  async function mergeInvoicesLossless(fileRecords) {
    if (!globalScope.PDFLib) throw new Error("PDF 合并引擎正在加载，请稍后重试");
    const { PDFDocument, degrees } = globalScope.PDFLib;
    const mergedPdf = await PDFDocument.create();
    let totalPages = 0;
    const skipped = [];
    const A4_W = 595.28;
    const A4_H = 841.89;
    const MARGIN = 24;

    for (const rec of fileRecords) {
      try {
        const srcDoc = await PDFDocument.load(rec.buffer, { ignoreEncryption: false });
        const pageIndices = srcDoc.getPageIndices();
        if (!pageIndices.length) throw new Error("空白文档");
        for (const idx of pageIndices) {
          const srcPage = srcDoc.getPage(idx);
          const { width, height } = srcPage.getSize();
          const rawRot = srcPage.getRotation ? srcPage.getRotation().angle : 0;
          const rot = ((rawRot % 360) + 360) % 360;
          // 仅对超出标准 A4 的超大扫描页（如 1053×2628pt）做无损 A4 适配；严格保留原横竖方向与 /Rotate 角度，绝不随意旋转
          const maxDim = Math.max(width, height);
          const minDim = Math.min(width, height);
          if (maxDim > 900 || minDim > 650) {
            const pageW = width > height ? A4_H : A4_W;
            const pageH = width > height ? A4_W : A4_H;
            const scale = Math.min((pageW - MARGIN * 2) / width, (pageH - MARGIN * 2) / height);
            const drawW = width * scale;
            const drawH = height * scale;
            const embedded = await mergedPdf.embedPage(srcPage);
            const newPage = mergedPdf.addPage([pageW, pageH]);
            newPage.drawPage(embedded, {
              x: (pageW - drawW) / 2,
              y: (pageH - drawH) / 2,
              width: drawW,
              height: drawH,
            });
            if (rot !== 0 && degrees) newPage.setRotation(degrees(rot));
          } else {
            // 电子发票、高铁票、过路费、行程单等标准尺寸 PDF：100% 原版原尺寸原方向无损复制（不放大、不缩小、不压缩、不旋转）
            const [copied] = await mergedPdf.copyPages(srcDoc, [idx]);
            mergedPdf.addPage(copied);
          }
          totalPages += 1;
        }
      } catch (err) {
        skipped.push({ name: rec.name, reason: err.message || "加密或损坏" });
      }
    }
    if (skipped.length) {
      throw new Error(`有 ${skipped.length} 份 PDF 无法读取，请检查加密或损坏的文件：${skipped.map(x => x.name).join("、")}`);
    }
    if (totalPages === 0) throw new Error("没有可合并的有效 PDF 页面");
    const bytes = await mergedPdf.save({ useObjectStreams: false });
    return { bytes, totalPages, skipped };
  }

  /**
   * 5. IndexedDB 本地持久化存储（v2：元数据与大体积二进制拆分，大幅提速并降低内存占用）
   */
  const DB_NAME = "InvoiceWebAppDB";
  const DB_VER = 2;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
        if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function dbGet(key, fallback = null) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("kv", "readonly");
      const req = tx.objectStore("kv").get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? req.result : fallback);
      req.onerror = () => reject(req.error);
    });
  }

  function dbSet(key, value) {
    return dbSetMany({ [key]: value });
  }

  // 行程、归档与去重索引共同提交，避免只清空了当前行程。
  async function dbSetMany(entries) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("kv", "readwrite");
      tx.onabort = () => reject(tx.error || new Error("保存已中止"));
      try {
        const store = tx.objectStore("kv");
        for (const [key, value] of Object.entries(entries)) store.put(value, key);
      } catch (err) {
        tx.abort();
        reject(err);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function blobGet(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("blobs", "readonly");
      const req = tx.objectStore("blobs").get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  }

  async function blobSet(key, data) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("blobs", "readwrite");
      tx.objectStore("blobs").put(data, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function blobDelete(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("blobs", "readwrite");
      tx.objectStore("blobs").delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function sha256Hex(arrayBuffer) {
    const digest = await crypto.subtle.digest("SHA-256", arrayBuffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  function decodeZipEntryName(bytes) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (_) {
      try {
        return new TextDecoder("gb18030").decode(bytes);
      } catch (_) {
        return new TextDecoder("latin1").decode(bytes);
      }
    }
  }

  function isPdfBuffer(buf) {
    if (!buf || buf.byteLength < 5) return false;
    const u8 = new Uint8Array(buf, 0, Math.min(16, buf.byteLength));
    const head = String.fromCharCode(...u8).trimStart();
    return head.startsWith("%PDF-");
  }

  function isZipBuffer(buf) {
    if (!buf || buf.byteLength < 4) return false;
    const u8 = new Uint8Array(buf, 0, 4);
    return u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 0x03 || u8[2] === 0x05);
  }

  function isJpgBuffer(buf) {
    if (!buf || buf.byteLength < 3) return false;
    const u8 = new Uint8Array(buf, 0, 3);
    return u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff;
  }

  function isPngBuffer(buf) {
    if (!buf || buf.byteLength < 8) return false;
    const u8 = new Uint8Array(buf, 0, 8);
    return u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47;
  }

  function isHeicBuffer(buf) {
    if (!buf || buf.byteLength<16) return false;
    const bytes=new Uint8Array(buf,0,Math.min(128,buf.byteLength));
    const ascii=(i)=>String.fromCharCode(...bytes.subarray(i,i+4));
    if(ascii(4)!=="ftyp") return false;
    const size=new DataView(buf).getUint32(0,false);
    const brands=["heic","heix","hevc","hevx","heim","heis","hevm","hevs","mif1","msf1"];
    // Exclude AVIF/MP4 even if they use the generic mif1 brand.
    if(["avif","avis"].includes(ascii(8)))return false;
    const known=brands.includes(ascii(8));
    for(let i=16;i+4<=Math.min(bytes.length,size);i+=4) {
      if(["avif","avis"].includes(ascii(i)))return false;
      if(brands.slice(0,8).includes(ascii(i)))return true;
    }
    return known;
  }
  function detectFileMagic(buf) {
    if (isZipBuffer(buf)) return "zip";
    if (isPdfBuffer(buf)) return "pdf";
    if (isJpgBuffer(buf)) return "jpg";
    if (isPngBuffer(buf)) return "png";
    if (isHeicBuffer(buf)) return "heic";
    return "unknown";
  }

  /**
   * 读取 JPEG EXIF Orientation（0x0112）以保持手机照片的真实正向显示（不重新编码、零压缩）
   * 返回需要应用到 PDF 页面的顺时针旋转角度：0 / 90 / 180 / 270
   */
  function readJpegExifRotation(arrayBuffer) {
    try {
      const view = new DataView(arrayBuffer);
      if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) return 0;
      let offset = 2;
      while (offset + 4 <= view.byteLength) {
        const marker = view.getUint16(offset, false);
        offset += 2;
        if (marker === 0xffe1) {
          if (offset + 10 > view.byteLength) return 0;
          if (view.getUint32(offset + 2, false) !== 0x45786966) return 0; // "Exif"
          const tiffStart = offset + 8;
          const little = view.getUint16(tiffStart, false) === 0x4949;
          const firstIfd = view.getUint32(tiffStart + 4, little);
          const dirStart = tiffStart + firstIfd;
          if (dirStart + 2 > view.byteLength) return 0;
          const entries = view.getUint16(dirStart, little);
          for (let i = 0; i < entries; i++) {
            const entryOff = dirStart + 2 + i * 12;
            if (entryOff + 12 > view.byteLength) break;
            if (view.getUint16(entryOff, little) === 0x0112) {
              const orient = view.getUint16(entryOff + 8, little);
              if (orient === 3) return 180;
              if (orient === 6) return 90;
              if (orient === 8) return 270;
              return 0;
            }
          }
          return 0;
        }
        if ((marker & 0xff00) !== 0xff00) break;
        const size = view.getUint16(offset, false);
        if (size < 2) break;
        offset += size;
      }
    } catch (_) {}
    return 0;
  }

  async function convertHeicToPng(arrayBuffer) {
    if(typeof document==="undefined")throw new Error("此环境无法解码 HEIC，请将照片导出为 PDF、JPG 或 PNG");
    const url=URL.createObjectURL(new Blob([arrayBuffer],{type:"image/heic"}));
    const image=new Image();
    let canvas;
    try {
      await withTimeout(new Promise((resolve,reject)=>{
        image.onload=resolve;
        image.onerror=()=>reject(new Error("当前浏览器无法直接读取 HEIC，请从照片分享时选择兼容格式，或存为 PDF"));
        image.src=url;
      }),20000,"HEIC 读取超时，请导出为 PDF 或 JPG 后重试");
      const w=image.naturalWidth,h=image.naturalHeight;
      if(!w||!h||w*h>20000000) throw new Error("该 HEIC 照片尺寸过大，请先保存为 PDF 或 JPEG");
      canvas=document.createElement("canvas");
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext("2d");
      if(!ctx) throw new Error("无法分配图片转换空间，请先保存为 PDF");
      ctx.drawImage(image,0,0);
      const blob=await withTimeout(new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("HEIC 转换失败，请导出为 PDF")),"image/png")),20000,"HEIC 转换超时");
      return await blob.arrayBuffer();
    } finally {
      image.src="";URL.revokeObjectURL(url);
      if(canvas){canvas.width=1;canvas.height=1;}
    }
  }

  async function convertImageToPdfBuffer(arrayBuffer, kind) {
    if(kind==="heic") { arrayBuffer=await convertHeicToPng(arrayBuffer);kind="png"; }
    if (!globalScope.PDFLib) throw new Error("PDF 引擎正在加载，请稍后重试");
    const { PDFDocument, degrees } = globalScope.PDFLib;
    const pdfDoc = await PDFDocument.create();
    const img = kind === "png" ? await pdfDoc.embedPng(arrayBuffer) : await pdfDoc.embedJpg(arrayBuffer);
    const exifRot = kind === "jpg" ? readJpegExifRotation(arrayBuffer) : 0;
    // 严格保持原图横竖方向与 EXIF 正向，无损居中排版到对应方向的 A4 纸张（零重绘压缩、小图不放大）
    const A4_W = 595.28;
    const A4_H = 841.89;
    const MARGIN = 24;
    const pageW = img.width > img.height ? A4_H : A4_W;
    const pageH = img.width > img.height ? A4_W : A4_H;
    const scale = Math.min(1, (pageW - MARGIN * 2) / img.width, (pageH - MARGIN * 2) / img.height);
    const drawW = Math.max(40, img.width * scale);
    const drawH = Math.max(40, img.height * scale);
    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(img, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
    if (exifRot !== 0 && degrees) page.setRotation(degrees(exifRot));
    const bytes = await pdfDoc.save({ useObjectStreams: false });
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }

  function cleanMaybeEncodedName(name) {
    const raw = String(name || "").trim();
    if (raw.startsWith("=?") && /[?][Qq][?]/.test(raw)) {
      const body = raw.replace(/^=\?[^?]+\?[Qq]\?/, "").replace(/\?=$/, "");
      try {
        const pct = body.replace(/=([0-9A-Fa-f]{2})/g, "%$1").replace(/_/g, " ");
        return decodeURIComponent(pct).trim() || raw;
      } catch (_) {}
    }
    return raw;
  }

  function formatZipEntryDate(dt) {
    if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return "";
    const y = dt.getFullYear();
    if (y < 2000 || y > 2099) return "";
    return `${y}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  }

  async function extractPdfsFromZipBuffer(arrayBuffer, archiveName, depth = 0, strictBudget = null, includePhotos=false) {
    if (!globalScope.JSZip || depth > 3) return [];
    const out = [];
    const metaByStem = new Map();
    const metaByDir = new Map();
    const allMetaHints = [];
    const pendingPdfs = [];
    const zip = await globalScope.JSZip.loadAsync(arrayBuffer, { decodeFileName: decodeZipEntryName });
    const entries = Object.values(zip.files);
    if (strictBudget) {
      // Bound automatic email extraction before inflating any entries.
      strictBudget.entries -= entries.length;
      if (strictBudget.entries < 0) throw new Error("压缩包文件过多");
      for (const entry of entries) {
        if (entry.dir) continue;
        const size = entry._data?.uncompressedSize;
        if (!Number.isSafeInteger(size) || size < 0 || size > strictBudget.bytes) throw new Error("压缩包解压大小超限");
        strictBudget.bytes -= size;
      }
    }
    for (const entry of entries) {
      if (entry.dir) continue;
      const norm = String(entry.name || "").replace(/\\/g, "/");
      const parts = norm.split("/");
      const base = parts[parts.length - 1] || "";
      const parentDir = parts.slice(0, -1).join("/");
      if (norm.includes("__MACOSX") || base.startsWith(".") || base.startsWith("._")) continue;
      const lower = base.toLowerCase();

      // 同压缩包内 XML/TXT/JSON 文件包含数电/票根明文信息，按同名/同目录精准映射
      if (lower.endsWith(".xml") || lower.endsWith(".txt") || lower.endsWith(".json")) {
        try {
          const rawU8 = await entry.async("uint8array");
          const decoded = decodeZipEntryName(rawU8.subarray(0, Math.min(32768, rawU8.length)));
          const cleaned = decoded.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 2000);
          if (cleaned) {
            const entryHint = `${base} ${cleaned}`;
            const stem = lower.replace(/\.[^.]+$/, "");
            if (!metaByStem.has(stem)) metaByStem.set(stem, []);
            metaByStem.get(stem).push(entryHint);
            if (!metaByDir.has(parentDir)) metaByDir.set(parentDir, []);
            metaByDir.get(parentDir).push(entryHint);
            allMetaHints.push(entryHint);
          }
        } catch (_) {}
        continue;
      }

      if (/\.(gif|ofd|xlsx|xls|doc|docx)$/i.test(lower) || (!includePhotos && /\.(jpg|jpeg|png|heic|heif)$/i.test(lower))) continue;

      try {
        const innerBuf = await entry.async("arraybuffer");
        const magic = detectFileMagic(innerBuf);
        if (magic === "zip" || lower.endsWith(".zip")) {
          const nested = await extractPdfsFromZipBuffer(innerBuf, base, depth + 1, strictBudget, includePhotos);
          out.push(...nested);
        } else if (magic === "pdf" || (includePhotos && ["jpg","png","heic"].includes(magic))) {
          const buffer=magic==="pdf"?innerBuf:await convertImageToPdfBuffer(innerBuf,magic);
          const pdfName = lower.endsWith(".pdf") ? base : magic==="pdf"?`${base}.pdf`:`${base.replace(/\.[^.]+$/,"")}.pdf`;
          pendingPdfs.push({
            name: pdfName,
            stem: lower.replace(/\.[^.]+$/, ""),
            parentDir,
            buffer,
            from_archive: archiveName,
            zip_inner_path: norm,
            zip_entry_date: formatZipEntryDate(entry.date),
          });
        }
      } catch (_) {}
    }
    const joinedAll = allMetaHints.join(" ").slice(0, 3000);
    for (const p of pendingPdfs) {
      const stemHits = metaByStem.get(p.stem);
      const dirHits = metaByDir.get(p.parentDir);
      const sameDirPdfCount = pendingPdfs.filter((x) => x.parentDir === p.parentDir).length;
      if (stemHits && stemHits.length) {
        p.zip_meta_text = stemHits.join(" ").slice(0, 3000);
      } else if (dirHits && dirHits.length && sameDirPdfCount === 1) {
        p.zip_meta_text = dirHits.join(" ").slice(0, 3000);
      } else if (pendingPdfs.length === 1) {
        p.zip_meta_text = joinedAll;
      } else {
        p.zip_meta_text = "";
      }
      delete p.stem;
      delete p.parentDir;
      out.push(p);
    }
    return out;
  }

  // The original /p/ link is a preview, so construct only the verified same-origin ZIP endpoint.
  function trustedInvoiceDownload(url) {
    const match = /^https:\/\/i\.kunlunjyk\.com\/p\/([A-Za-z0-9_-]{1,200}\.(?:zip|pdf))$/i.exec(String(url || ""));
    if (!match) throw new Error("非受信任的发票链接");
    const name = match[1];
    return { name, url: "https://i.kunlunjyk.com/" + (/\.zip$/i.test(name) ? "zip/" : "p/") + name };
  }

  async function downloadInvoiceInBrowser(candidate, fetchImpl = globalScope.fetch.bind(globalScope)) {
    const target = trustedInvoiceDownload(candidate?.url);
    const limit = 20 * 1024 * 1024;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const response = await fetchImpl(target.url, { method: "GET", mode: "cors", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal: ctrl.signal });
      if (!response.ok) throw new Error("下载失败");
      const length = Number(response.headers?.get("content-length"));
      if (length > limit) throw new Error("发票文件太大");
      let buffer;
      if (response.body?.getReader) {
        const reader = response.body.getReader(), chunks = []; let size = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > limit) { await reader.cancel(); throw new Error("发票文件太大"); }
          chunks.push(value);
        }
        const bytes = new Uint8Array(size); let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        buffer = bytes.buffer;
      } else {
        buffer = await response.arrayBuffer();
        if (buffer.byteLength > limit) throw new Error("发票文件太大");
      }
      const kind = detectFileMagic(buffer);
      let entries = [];
      if (kind === "zip") entries = await extractPdfsFromZipBuffer(buffer, target.name, 0, { bytes: 45*1024*1024, entries: 256 });
      else if (kind === "pdf") entries = [{ name: target.name.replace(/\.zip$/i,".pdf"), buffer, from_archive: "" }];
      if (!entries.length) throw new Error("压缩包内没有可用 PDF 发票");
      return { kind, entries: entries.map(entry => ({ ...entry, subject: String(candidate.subject || "").slice(0,300), mail_body: String(candidate.mail_body || "").slice(0,1400) + (entries.length === 1 ? " 正文链接单票" : ""), mail_date: String(candidate.mail_date || "").slice(0,100) })) };
    } finally { clearTimeout(timer); }
  }

  const exported = {
    CATEGORY_META,
    formatLocalDateYMD: formatDateYMD,
    parseTripCommand,
    analyzeInvoiceMeta,
    AMOUNT_VERSION, OCR_VERSION, ROUTE_VERSION, amountNeedsRefresh, refreshAmountEvidence, amountRows, reconcileHotelRecord, ocrLayoutRows, normalizeReceiptOcr, confirmCroppedFolioTotal, folioCropGeometry, hasFolioDecimalSpace, confirmSpacedFolioTotal, inspectPageEvidence, needsImageOcr, selectPageRead, folioLabelAmountCell,
    readNumber,
    sortInvoicesByItinerary,
    validateInvoicesBeforeMerge,
    computeSummary,
    buildReimbursementCsv,
    extractPdfTextInBrowser,
    extractPdfsFromZipBuffer,
    trustedInvoiceDownload,
    downloadInvoiceInBrowser,
    detectFileMagic,
    convertImageToPdfBuffer,
    cleanMaybeEncodedName,
    mergeInvoicesLossless,
    openDB, dbGet,
    dbSet, dbSetMany,
    blobGet,
    blobSet,
    blobDelete,
    sha256Hex,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  } else {
    globalScope.InvoiceEngine = exported;
  }
})(typeof window !== "undefined" ? window : globalThis);
