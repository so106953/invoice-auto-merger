/**
 * 商旅目的地标志性建筑矢量天际线库（纯 SVG，离线高清、不依赖外链）
 * 根据出差目的地自动匹配：上海、北京、广州、深圳、杭州、苏州、南京、成都、重庆、武汉、西安等
 */
(function (globalScope) {
  const CITY_SCENES = [
    {
      id: "shanghai",
      keys: ["上海", "沪", "虹桥", "浦东", "陆家嘴", "外滩"],
      en: "SHANGHAI",
      landmark: "东方明珠 · 外滩",
      lat: 31.2304,
      lon: 121.4737,
      svg: `
        <!-- 外滩海关大楼钟楼 -->
        <rect x="34" y="138" width="62" height="92" rx="2"/>
        <rect x="48" y="98" width="34" height="40" rx="1.5"/>
        <polygon points="48,98 65,70 82,98"/>
        <circle cx="65" cy="116" r="8" fill="#ebf5ff" opacity="0.7"/>
        <!-- 外滩欧式圆顶建筑群 -->
        <rect x="108" y="152" width="54" height="78" rx="2"/>
        <path d="M114 152 Q135 122 156 152 Z"/>
        <rect x="172" y="160" width="46" height="70" rx="2"/>
        <!-- 东方明珠广播电视塔（双球+太空舱+天线） -->
        <line x1="290" y1="16" x2="290" y2="54" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
        <circle cx="290" cy="60" r="8"/>
        <rect x="285" y="66" width="10" height="22"/>
        <circle cx="290" cy="96" r="16"/>
        <rect x="282" y="110" width="5" height="44"/>
        <rect x="293" y="110" width="5" height="44"/>
        <circle cx="290" cy="160" r="22"/>
        <path d="M274 178 L256 230 L268 230 L282 182 Z"/>
        <path d="M306 178 L324 230 L312 230 L298 182 Z"/>
        <rect x="286" y="180" width="8" height="50"/>
        <!-- 金茂大厦（阶梯宝塔摩天楼） -->
        <rect x="366" y="112" width="48" height="118" rx="2"/>
        <rect x="372" y="88" width="36" height="24"/>
        <rect x="378" y="68" width="24" height="20"/>
        <rect x="385" y="48" width="10" height="20"/>
        <line x1="390" y1="28" x2="390" y2="48" stroke="currentColor" stroke-width="3"/>
        <!-- 上海环球金融中心（开瓶器造型） -->
        <path d="M446 230 L454 56 L504 56 L512 230 Z"/>
        <rect x="466" y="72" width="26" height="16" rx="2" fill="#ebf5ff" opacity="0.85"/>
        <!-- 上海中心大厦（螺旋流线最高楼） -->
        <path d="M548 230 Q552 120 568 26 L596 36 Q612 125 616 230 Z"/>
        <!-- 浦东现代楼群 -->
        <rect x="638" y="132" width="42" height="98" rx="2"/>
        <rect x="692" y="148" width="52" height="82" rx="2"/>
        <rect x="754" y="166" width="32" height="64" rx="2"/>
      `,
    },
    {
      id: "beijing",
      keys: ["北京", "京", "首都", "大兴", "国贸", "中关村", "朝阳", "海淀"],
      en: "BEIJING",
      landmark: "故宫 · 天坛 · CBD",
      lat: 39.9042,
      lon: 116.4074,
      svg: `
        <!-- 天坛祈年殿（三重檐圆顶） -->
        <rect x="52" y="196" width="116" height="34" rx="2"/>
        <rect x="64" y="180" width="92" height="16"/>
        <path d="M58 180 Q110 156 162 180 Z"/>
        <rect x="78" y="156" width="64" height="14"/>
        <path d="M70 156 Q110 134 150 156 Z"/>
        <rect x="92" y="132" width="36" height="14"/>
        <path d="M84 132 Q110 104 136 132 Z"/>
        <circle cx="110" cy="100" r="5"/>
        <!-- 故宫 / 天安门重檐大殿 -->
        <rect x="206" y="176" width="218" height="54" rx="2"/>
        <path d="M242 230 V204 Q252 194 262 204 V230 Z" fill="#ebf5ff" opacity="0.8"/>
        <path d="M298 230 V200 Q315 186 332 200 V230 Z" fill="#ebf5ff" opacity="0.8"/>
        <path d="M368 230 V204 Q378 194 388 204 V230 Z" fill="#ebf5ff" opacity="0.8"/>
        <rect x="228" y="148" width="174" height="28"/>
        <path d="M202 152 Q232 140 248 134 H382 Q398 140 428 152 L416 160 H214 Z"/>
        <rect x="252" y="118" width="126" height="18"/>
        <path d="M232 122 Q262 104 282 96 H348 Q368 104 398 122 L384 128 H246 Z"/>
        <!-- 央视总部大楼 -->
        <path d="M472 230 L492 108 L536 108 L528 144 L548 144 L558 108 L586 108 L602 230 L574 230 L564 166 L516 166 L504 230 Z"/>
        <!-- 中国尊（中信大厦收腰摩天楼） -->
        <path d="M642 230 Q658 140 656 90 Q654 58 648 34 H706 Q700 58 698 90 Q696 140 712 230 Z"/>
        <rect x="728" y="146" width="48" height="84" rx="2"/>
      `,
    },
    {
      id: "guangzhou",
      keys: ["广州", "穗", "白云", "珠江新城", "天河"],
      en: "GUANGZHOU",
      landmark: "广州塔 · 珠江新城",
      lat: 23.1291,
      lon: 113.2644,
      svg: `
        <rect x="46" y="146" width="52" height="84" rx="2"/>
        <rect x="112" y="114" width="56" height="116" rx="2"/>
        <!-- 西塔 IFC -->
        <path d="M196 230 Q200 120 212 66 L252 66 Q264 120 268 230 Z"/>
        <!-- 广州塔（小蛮腰） -->
        <line x1="398" y1="12" x2="398" y2="66" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
        <path d="M362 230 Q384 146 382 118 Q380 94 374 66 H422 Q416 94 414 118 Q412 146 434 230 Z"/>
        <line x1="376" y1="118" x2="420" y2="118" stroke="#ebf5ff" stroke-width="2" opacity="0.65"/>
        <line x1="370" y1="162" x2="426" y2="162" stroke="#ebf5ff" stroke-width="2" opacity="0.55"/>
        <!-- 东塔 CTF -->
        <path d="M512 230 V62 H554 V84 H568 V112 H580 V230 Z"/>
        <!-- 猎德大桥弧拱 -->
        <path d="M600 218 Q686 130 772 218" stroke="currentColor" stroke-width="6" fill="none"/>
        <rect x="598" y="216" width="178" height="14"/>
      `,
    },
    {
      id: "shenzhen",
      keys: ["深圳", "深", "福田", "南山", "宝安", "前海", "蛇口"],
      en: "SHENZHEN",
      landmark: "平安中心 · 春笋",
      lat: 22.5431,
      lon: 114.0579,
      svg: `
        <!-- 地王大厦双尖 -->
        <rect x="58" y="112" width="54" height="118" rx="2"/>
        <line x1="72" y1="74" x2="72" y2="112" stroke="currentColor" stroke-width="3"/>
        <line x1="98" y1="74" x2="98" y2="112" stroke="currentColor" stroke-width="3"/>
        <!-- 京基100 弧顶 -->
        <path d="M148 230 V82 Q178 48 208 82 V230 Z"/>
        <!-- 平安金融中心（深圳第一高） -->
        <path d="M294 230 L306 58 L334 20 L362 58 L374 230 Z"/>
        <!-- 春笋（中国华润大厦流线塔） -->
        <path d="M466 230 Q470 118 504 54 Q538 118 542 230 Z"/>
        <!-- 深圳湾现代楼群 -->
        <rect x="580" y="128" width="48" height="102" rx="2"/>
        <rect x="642" y="106" width="54" height="124" rx="2"/>
        <rect x="710" y="144" width="56" height="86" rx="2"/>
      `,
    },
    {
      id: "hangzhou",
      keys: ["杭州", "杭", "西湖", "萧山", "滨江", "余杭"],
      en: "HANGZHOU",
      landmark: "西湖 · 雷峰塔 · 莲花碗",
      lat: 30.2741,
      lon: 120.1551,
      svg: `
        <!-- 西湖远山与断桥 -->
        <path d="M0 230 Q140 164 290 212 T580 198 T800 220 V230 Z" opacity="0.45"/>
        <!-- 三潭印月小石塔 -->
        <rect x="112" y="196" width="12" height="34"/>
        <circle cx="118" cy="190" r="8"/>
        <polygon points="108,184 118,172 128,184"/>
        <!-- 雷峰塔（重檐宝塔） -->
        <rect x="266" y="182" width="96" height="48" rx="2"/>
        <path d="M254 184 L274 168 H354 L374 184 Z"/>
        <rect x="278" y="146" width="72" height="24"/>
        <path d="M266 148 L284 134 H344 L362 148 Z"/>
        <rect x="288" y="114" width="52" height="22"/>
        <path d="M278 116 L296 102 H332 L350 116 Z"/>
        <rect x="298" y="86" width="32" height="18"/>
        <polygon points="290,88 314,54 338,88"/>
        <!-- 钱江新城日月同辉 + 杭州奥体莲花碗 -->
        <circle cx="486" cy="166" r="38"/>
        <rect x="448" y="180" width="76" height="50"/>
        <path d="M564 230 Q598 156 644 176 Q674 146 704 176 Q750 156 782 230 Z"/>
      `,
    },
    {
      id: "suzhou",
      keys: ["苏州", "苏", "园区", "昆山", "吴江", "姑苏", "金鸡湖"],
      en: "SUZHOU",
      landmark: "东方之门 · 姑苏水乡",
      lat: 31.2989,
      lon: 120.5853,
      svg: `
        <!-- 江南马头墙粉墙黛瓦 -->
        <path d="M36 230 V168 H62 V154 H96 V174 H134 V158 H168 V230 Z"/>
        <path d="M188 230 Q222 186 256 230 Z"/>
        <!-- 虎丘塔 -->
        <rect x="284" y="154" width="36" height="76"/>
        <polygon points="278,154 302,134 326,154"/>
        <rect x="290" y="114" width="24" height="22"/>
        <polygon points="284,114 302,88 320,114"/>
        <!-- 东方之门（标志性双塔拱门） -->
        <path d="M402 230 V54 Q402 42 424 42 H540 Q562 42 562 54 V230 H508 V126 Q508 98 482 98 Q456 98 456 126 V230 Z"/>
        <!-- 金鸡湖摩天楼群 -->
        <rect x="602" y="118" width="52" height="112" rx="2"/>
        <rect x="668" y="138" width="46" height="92" rx="2"/>
        <rect x="726" y="156" width="44" height="74" rx="2"/>
      `,
    },
    {
      id: "nanjing",
      keys: ["南京", "宁", "禄口", "新街口", "江宁", "玄武"],
      en: "NANJING",
      landmark: "紫峰大厦 · 古都城墙",
      lat: 32.0603,
      lon: 118.7969,
      svg: `
        <!-- 明城墙与城门垛口 -->
        <path d="M24 230 V166 H48 V178 H72 V166 H96 V178 H120 V166 H148 V230 Z"/>
        <path d="M68 230 V198 Q86 182 104 198 V230 Z" fill="#ebf5ff" opacity="0.8"/>
        <!-- 紫峰大厦 -->
        <path d="M312 230 L328 54 L366 30 L388 86 L396 230 Z"/>
        <line x1="366" y1="10" x2="366" y2="32" stroke="currentColor" stroke-width="3"/>
        <!-- 南京长江大桥桥头堡 -->
        <rect x="478" y="132" width="34" height="98"/>
        <polygon points="474,132 495,112 516,132"/>
        <rect x="648" y="132" width="34" height="98"/>
        <polygon points="644,132 665,112 686,132"/>
        <rect x="460" y="176" width="250" height="12"/>
        <path d="M512 176 Q580 144 648 176" stroke="currentColor" stroke-width="4" fill="none"/>
      `,
    },
    {
      id: "chengdu",
      keys: ["成都", "蓉", "双流", "天府", "锦江"],
      en: "CHENGDU",
      landmark: "天府熊猫塔 · 锦城",
      lat: 30.5728,
      lon: 104.0668,
      svg: `
        <!-- 川西远山 -->
        <path d="M0 230 L120 154 L230 198 L360 146 L480 202 L650 158 L800 206 V230 Z" opacity="0.32"/>
        <!-- 望江楼川西飞檐 -->
        <rect x="92" y="168" width="96" height="62"/>
        <path d="M74 170 Q140 140 206 170 Z"/>
        <rect x="112" y="132" width="56" height="22"/>
        <path d="M98 134 Q140 108 182 134 Z"/>
        <!-- 天府熊猫塔（339） -->
        <line x1="368" y1="14" x2="368" y2="62" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>
        <rect x="352" y="62" width="32" height="18" rx="4"/>
        <path d="M358 80 L344 230 H392 L378 80 Z"/>
        <!-- 天府双子塔 -->
        <rect x="488" y="88" width="48" height="142" rx="3"/>
        <rect x="556" y="88" width="48" height="142" rx="3"/>
        <!-- 环球中心大弧顶 -->
        <path d="M632 230 V164 Q704 134 776 164 V230 Z"/>
      `,
    },
    {
      id: "chongqing",
      keys: ["重庆", "渝", "江北", "渝中", "解放碑"],
      en: "CHONGQING",
      landmark: "来福士 · 朝天门 · 山城",
      lat: 29.563,
      lon: 106.5516,
      svg: `
        <!-- 洪崖洞层叠山城轮廓 -->
        <rect x="32" y="168" width="110" height="62"/>
        <path d="M24 170 H150 L138 156 H36 Z"/>
        <rect x="46" y="134" width="84" height="24"/>
        <path d="M38 136 H138 L126 122 H50 Z"/>
        <!-- 解放碑 -->
        <rect x="208" y="114" width="24" height="116"/>
        <polygon points="204,114 220,94 236,114"/>
        <!-- 重庆来福士朝天扬帆（弧形帆船群塔+水晶连廊） -->
        <path d="M320 230 Q326 130 342 74 H368 Q356 130 356 230 Z"/>
        <path d="M384 230 Q390 120 408 58 H434 Q422 120 422 230 Z"/>
        <path d="M448 230 Q454 116 472 52 H498 Q486 116 486 230 Z"/>
        <path d="M512 230 Q518 124 536 66 H562 Q550 124 550 230 Z"/>
        <!-- 横向水晶连廊 -->
        <rect x="336" y="86" width="222" height="16" rx="8"/>
        <!-- 跨江斜拉桥 -->
        <line x1="654" y1="92" x2="654" y2="230" stroke="currentColor" stroke-width="6"/>
        <line x1="654" y1="100" x2="594" y2="196" stroke="currentColor" stroke-width="2"/>
        <line x1="654" y1="100" x2="736" y2="196" stroke="currentColor" stroke-width="2"/>
        <rect x="580" y="194" width="196" height="8"/>
      `,
    },
    {
      id: "wuhan",
      keys: ["武汉", "汉", "武昌", "汉口", "光谷", "天河机场"],
      en: "WUHAN",
      landmark: "黄鹤楼 · 长江大桥",
      lat: 30.5928,
      lon: 114.3055,
      svg: `
        <!-- 黄鹤楼（经典三层飞檐） -->
        <rect x="148" y="182" width="144" height="48"/>
        <path d="M126 184 Q166 168 184 162 H256 Q274 168 314 184 Z"/>
        <rect x="166" y="140" width="108" height="24"/>
        <path d="M148 142 Q182 126 196 120 H244 Q258 126 292 142 Z"/>
        <rect x="184" y="98" width="72" height="24"/>
        <path d="M168 100 Q220 64 272 100 Z"/>
        <!-- 武汉绿地中心 -->
        <path d="M396 230 L410 46 Q430 22 450 46 L464 230 Z"/>
        <!-- 武汉长江大桥 -->
        <rect x="520" y="142" width="28" height="88"/>
        <rect x="700" y="142" width="28" height="88"/>
        <rect x="500" y="182" width="260" height="10"/>
        <path d="M548 182 Q624 148 700 182" stroke="currentColor" stroke-width="4" fill="none"/>
      `,
    },
    {
      id: "xian",
      keys: ["西安", "陕", "咸阳", "长安", "高新"],
      en: "XI'AN",
      landmark: "大雁塔 · 钟楼 · 古城墙",
      lat: 34.3416,
      lon: 108.9398,
      svg: `
        <!-- 古城墙垛口 -->
        <path d="M26 230 V168 H52 V180 H78 V168 H104 V180 H130 V168 H156 V230 Z"/>
        <!-- 大雁塔（七层方形古塔） -->
        <rect x="278" y="186" width="84" height="44"/>
        <rect x="286" y="158" width="68" height="28"/>
        <rect x="293" y="132" width="54" height="26"/>
        <rect x="299" y="108" width="42" height="24"/>
        <rect x="305" y="86" width="30" height="22"/>
        <rect x="311" y="66" width="18" height="20"/>
        <polygon points="306,66 320,42 334,66"/>
        <!-- 西安钟楼 -->
        <rect x="468" y="176" width="156" height="54"/>
        <path d="M446 178 Q546 144 646 178 Z"/>
        <rect x="496" y="136" width="100" height="26"/>
        <path d="M478 138 Q546 100 614 138 Z"/>
        <polygon points="536,104 546,84 556,104"/>
      `,
    },
  ];

  const DEFAULT_SCENE = {
    id: "default",
    en: "BUSINESS TRIP",
    landmark: "商旅云端天际线",
    svg: `
      <rect x="30" y="138" width="38" height="92" rx="2"/>
      <rect x="80" y="102" width="44" height="128" rx="2"/>
      <rect x="138" y="148" width="34" height="82" rx="2"/>
      <path d="M190 230 V78 L210 46 L230 78 V230 Z"/>
      <rect x="248" y="118" width="48" height="112" rx="2"/>
      <rect x="312" y="150" width="36" height="80" rx="2"/>
      <rect x="364" y="88" width="42" height="142" rx="2"/>
      <path d="M424 230 V62 L438 22 L452 62 V230 Z"/>
      <rect x="476" y="124" width="52" height="106" rx="2"/>
      <rect x="544" y="100" width="40" height="130" rx="2"/>
      <rect x="600" y="142" width="46" height="88" rx="2"/>
      <path d="M664 230 V82 L684 52 L704 82 V230 Z"/>
      <rect x="722" y="124" width="46" height="106" rx="2"/>
    `,
  };

  function resolveCityScene(destination) {
    const dest = String(destination || "").trim();
    if (!dest) return DEFAULT_SCENE;
    for (const s of CITY_SCENES) {
      if (s.keys.some((k) => dest.includes(k))) return s;
    }
    return {
      ...DEFAULT_SCENE,
      en: "BUSINESS TRIP",
      landmark: `${dest} · 商旅行程`,
    };
  }

  function decodeWmoWeather(code) {
    if (code === 0) return { icon: "☀️", text: "晴" };
    if (code === 1 || code === 2) return { icon: "⛅", text: "多云" };
    if (code === 3) return { icon: "☁️", text: "阴" };
    if (code === 45 || code === 48) return { icon: "🌫️", text: "雾" };
    if (code >= 51 && code <= 57) return { icon: "🌦️", text: "毛毛雨" };
    if (code >= 61 && code <= 67) return { icon: "🌧️", text: "雨" };
    if (code >= 71 && code <= 77) return { icon: "❄️", text: "雪" };
    if (code >= 80 && code <= 82) return { icon: "🌦️", text: "阵雨" };
    if (code >= 85 && code <= 86) return { icon: "🌨️", text: "阵雪" };
    if (code >= 95) return { icon: "⛈️", text: "雷阵雨" };
    return { icon: "🌤️", text: "微风" };
  }

  const _weatherCache = new Map();
  async function fetchCityWeather(destination) {
    const dest = String(destination || "").trim();
    if (!dest || typeof fetch === "undefined") return null;
    const cached = _weatherCache.get(dest);
    if (cached && Date.now() - cached.ts < 15 * 60 * 1000) return cached.data;

    try {
      const scene = resolveCityScene(dest);
      let lat = scene.lat;
      let lon = scene.lon;
      if (lat == null || lon == null) {
        const geoResp = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(dest)}&count=1&language=zh&format=json`
        );
        if (!geoResp.ok) return null;
        const geo = await geoResp.json();
        const hit = geo && geo.results && geo.results[0];
        if (!hit) return null;
        lat = hit.latitude;
        lon = hit.longitude;
      }
      const wResp = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`
      );
      if (!wResp.ok) return null;
      const wJson = await wResp.json();
      const cur = wJson && wJson.current;
      if (!cur || typeof cur.temperature_2m !== "number") return null;
      const w = decodeWmoWeather(cur.weather_code);
      const data = {
        city: dest,
        temp: Math.round(cur.temperature_2m),
        icon: w.icon,
        text: w.text,
      };
      _weatherCache.set(dest, { ts: Date.now(), data });
      return data;
    } catch (_) {
      return null;
    }
  }

  globalScope.CitySkyline = { resolveCityScene, fetchCityWeather };
})(typeof window !== "undefined" ? window : globalThis);
