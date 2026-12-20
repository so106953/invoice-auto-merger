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
      bgImage: "/bg/shanghai.jpg",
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
      bgImage: "/bg/beijing.jpg",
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
      keys: ["广州", "广东", "穗", "白云", "珠江新城", "天河", "佛山", "东莞"],
      en: "GUANGZHOU",
      landmark: "广州塔 · 珠江新城",
      bgImage: "/bg/guangzhou.jpg",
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
      keys: ["深圳", "深", "福田", "南山", "宝安", "前海", "蛇口", "珠海", "厦门", "福建", "福州", "青岛", "大连", "烟台", "威海", "宁波", "三亚", "海口", "海南", "南宁", "广西", "香港", "澳门", "台北", "台湾"],
      en: "SHENZHEN",
      landmark: "滨海天际线 · 商旅",
      bgImage: "/bg/shenzhen.jpg",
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
      keys: ["杭州", "浙江", "杭", "西湖", "萧山", "滨江", "余杭", "绍兴", "嘉兴", "湖州", "金华", "义乌", "温州", "台州"],
      en: "HANGZHOU",
      landmark: "西湖 · 雷峰塔 · 江南",
      bgImage: "/bg/shanghai.jpg",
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
      keys: ["苏州", "苏", "园区", "昆山", "吴江", "姑苏", "金鸡湖", "无锡", "常州", "南通", "太仓", "张家港", "常熟", "扬州", "镇江"],
      en: "SUZHOU",
      landmark: "东方之门 · 姑苏水乡",
      bgImage: "/bg/shanghai.jpg",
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
      keys: ["南京", "江苏", "宁", "禄口", "新街口", "江宁", "玄武", "徐州", "盐城", "淮安", "泰州", "合肥", "安徽", "芜湖", "南昌", "江西"],
      en: "NANJING",
      landmark: "紫峰大厦 · 古都城墙",
      bgImage: "/bg/beijing.jpg",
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
      keys: ["成都", "四川", "蓉", "双流", "天府", "锦江", "绵阳", "昆明", "云南", "贵阳", "贵州", "拉萨", "西藏"],
      en: "CHENGDU",
      landmark: "天府熊猫塔 · 锦城",
      bgImage: "/bg/guangzhou.jpg",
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
      bgImage: "/bg/guangzhou.jpg",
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
      keys: ["武汉", "湖北", "汉", "武昌", "汉口", "光谷", "长沙", "湖南", "郑州", "河南", "宜昌", "襄阳"],
      en: "WUHAN",
      landmark: "黄鹤楼 · 长江大桥",
      bgImage: "/bg/guangzhou.jpg",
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
      keys: ["西安", "陕西", "陕", "咸阳", "长安", "太原", "山西", "石家庄", "河北", "天津", "济南", "山东", "沈阳", "辽宁", "长春", "吉林", "哈尔滨", "黑龙江", "呼和浩特", "内蒙古", "兰州", "甘肃", "银川", "宁夏", "西宁", "青海", "乌鲁木齐", "新疆"],
      en: "XI'AN",
      landmark: "大雁塔 · 钟楼 · 古城",
      bgImage: "/bg/beijing.jpg",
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
    bgImage: "/bg/shanghai.jpg",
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

  // 优先用具体城市精准经纬度查实时天气（覆盖全国 34 省 + 常用地级市，其余任意县市由云端地理编码自动定位）
  const EXTRA_COORDS = {
    上海: [31.2304, 121.4737], 北京: [39.9042, 116.4074], 广州: [23.1291, 113.2644],
    深圳: [22.5431, 114.0579], 杭州: [30.2741, 120.1551], 苏州: [31.2989, 120.5853],
    南京: [32.0603, 118.7969], 成都: [30.5728, 104.0668], 重庆: [29.5630, 106.5516],
    武汉: [30.5928, 114.3055], 西安: [34.3416, 108.9398],
    广东: [23.1291, 113.2644], 浙江: [30.2741, 120.1551], 江苏: [32.0603, 118.7969],
    四川: [30.5728, 104.0668], 湖北: [30.5928, 114.3055], 陕西: [34.3416, 108.9398],
    福建: [26.0745, 119.2965], 福州: [26.0745, 119.2965], 厦门: [24.4798, 118.0894],
    山东: [36.6512, 117.1201], 济南: [36.6512, 117.1201], 青岛: [36.0671, 120.3826],
    烟台: [37.4638, 121.4479], 威海: [37.5131, 122.1204],
    湖南: [28.2282, 112.9388], 长沙: [28.2282, 112.9388], 河南: [34.7466, 113.6253],
    郑州: [34.7466, 113.6253], 安徽: [31.8206, 117.2272], 合肥: [31.8206, 117.2272],
    芜湖: [31.3529, 118.4329], 天津: [39.0842, 117.2009], 宁波: [29.8683, 121.5440],
    温州: [27.9943, 120.6994], 绍兴: [30.0303, 120.5802], 嘉兴: [30.7461, 120.7555],
    金华: [29.0791, 119.6474], 义乌: [29.3067, 120.0750],
    无锡: [31.4912, 120.3119], 常州: [31.8107, 119.9741], 南通: [31.9802, 120.8943],
    昆山: [31.3856, 120.9807], 扬州: [32.3942, 119.4129], 徐州: [34.2044, 117.2858],
    东莞: [23.0207, 113.7518], 佛山: [23.0215, 113.1214], 珠海: [22.2707, 113.5767],
    中山: [22.5176, 113.3926], 惠州: [23.1118, 114.4162],
    大连: [38.9140, 121.6147], 沈阳: [41.8057, 123.4315], 辽宁: [41.8057, 123.4315],
    长春: [43.8171, 125.3235], 吉林: [43.8171, 125.3235], 哈尔滨: [45.8038, 126.5350],
    黑龙江: [45.8038, 126.5350], 太原: [37.8706, 112.5489], 山西: [37.8706, 112.5489],
    石家庄: [38.0428, 114.5149], 河北: [38.0428, 114.5149],
    呼和浩特: [40.8426, 111.7492], 内蒙古: [40.8426, 111.7492],
    昆明: [24.8801, 102.8329], 云南: [24.8801, 102.8329], 贵阳: [26.6470, 106.6302],
    贵州: [26.6470, 106.6302], 海口: [20.0440, 110.1999], 三亚: [18.2528, 109.5119],
    海南: [20.0440, 110.1999], 南宁: [22.8170, 108.3665], 广西: [22.8170, 108.3665],
    南昌: [28.6829, 115.8582], 江西: [28.6829, 115.8582],
    兰州: [36.0611, 103.8343], 甘肃: [36.0611, 103.8343], 银川: [38.4872, 106.2309],
    宁夏: [38.4872, 106.2309], 西宁: [36.6171, 101.7782], 青海: [36.6171, 101.7782],
    乌鲁木齐: [43.8256, 87.6168], 新疆: [43.8256, 87.6168], 拉萨: [29.6500, 91.1000],
    西藏: [29.6500, 91.1000], 香港: [22.3193, 114.1694], 澳门: [22.1987, 113.5439],
    台北: [25.0330, 121.5654], 台湾: [25.0330, 121.5654],
  };

  function decodeWmoWeather(code, isDay = 1) {
    if (code === 0) return isDay ? { kind: "sunny", text: "晴" } : { kind: "night", text: "晴夜" };
    if (code === 1 || code === 2) return isDay ? { kind: "partly", text: "多云" } : { kind: "cloudy", text: "多云" };
    if (code === 3) return { kind: "cloudy", text: "阴" };
    if (code === 45 || code === 48) return { kind: "fog", text: "雾" };
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
      const label = code <= 57 ? "小雨" : code >= 80 ? "阵雨" : code >= 65 ? "大雨" : "雨";
      return { kind: "rain", text: label };
    }
    if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return { kind: "snow", text: "雪" };
    if (code >= 95) return { kind: "thunder", text: "雷阵雨" };
    return { kind: "partly", text: "微风" };
  }

  function renderWeatherSvg(kind) {
    if (kind === "sunny") {
      return `<svg class="w-svg w-sunny" viewBox="0 0 28 28" fill="none">
        <g class="w-sun-rays" stroke="#f59e0b" stroke-width="2" stroke-linecap="round">
          <line x1="14" y1="2.5" x2="14" y2="5.5"/><line x1="14" y1="22.5" x2="14" y2="25.5"/>
          <line x1="2.5" y1="14" x2="5.5" y2="14"/><line x1="22.5" y1="14" x2="25.5" y2="14"/>
          <line x1="5.9" y1="5.9" x2="8" y2="8"/><line x1="20" y1="20" x2="22.1" y2="22.1"/>
          <line x1="22.1" y1="5.9" x2="20" y2="8"/><line x1="8" y1="20" x2="5.9" y2="22.1"/>
        </g>
        <circle class="w-sun-core" cx="14" cy="14" r="5.5" fill="url(#wSunGrad)"/>
        <defs><radialGradient id="wSunGrad" cx="35%" cy="35%" r="70%"><stop offset="0%" stop-color="#fde047"/><stop offset="100%" stop-color="#f59e0b"/></radialGradient></defs>
      </svg>`;
    }
    if (kind === "night") {
      return `<svg class="w-svg w-night" viewBox="0 0 28 28" fill="none">
        <path class="w-moon" d="M18.8 17.6A7.2 7.2 0 0 1 10.4 9.2a7.2 7.2 0 1 0 8.4 8.4Z" fill="#fbbf24"/>
        <circle class="w-star s1" cx="19.5" cy="7.5" r="1.3" fill="#fde68a"/>
        <circle class="w-star s2" cx="22.5" cy="11.5" r="1" fill="#fef08a"/>
      </svg>`;
    }
    if (kind === "partly") {
      return `<svg class="w-svg w-partly" viewBox="0 0 28 28" fill="none">
        <circle class="w-sun-core" cx="17.5" cy="10" r="4.8" fill="#fbbf24"/>
        <path class="w-cloud-front" d="M8.5 21.5h11a4 4 0 0 0 .5-7.95A5.5 5.5 0 0 0 9.4 12.2 4.2 4.2 0 0 0 8.5 21.5Z" fill="#ffffff" stroke="#93c5fd" stroke-width="1.2"/>
      </svg>`;
    }
    if (kind === "rain") {
      return `<svg class="w-svg w-rain" viewBox="0 0 28 28" fill="none">
        <path class="w-cloud-front" d="M7.5 16.5h12.5a3.6 3.6 0 0 0 .4-7.16A5.2 5.2 0 0 0 10.2 8.2 3.8 3.8 0 0 0 7.5 16.5Z" fill="#cbd5e1" stroke="#64748b" stroke-width="1"/>
        <g stroke="#0ea5e9" stroke-width="1.8" stroke-linecap="round">
          <line class="w-drop d1" x1="10" y1="18.5" x2="8.8" y2="22.5"/>
          <line class="w-drop d2" x1="14.5" y1="18.5" x2="13.3" y2="22.5"/>
          <line class="w-drop d3" x1="19" y1="18.5" x2="17.8" y2="22.5"/>
        </g>
      </svg>`;
    }
    if (kind === "snow") {
      return `<svg class="w-svg w-snow" viewBox="0 0 28 28" fill="none">
        <path class="w-cloud-front" d="M7.5 16.5h12.5a3.6 3.6 0 0 0 .4-7.16A5.2 5.2 0 0 0 10.2 8.2 3.8 3.8 0 0 0 7.5 16.5Z" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1"/>
        <circle class="w-flake f1" cx="10" cy="20.5" r="1.4" fill="#38bdf8"/>
        <circle class="w-flake f2" cx="14.5" cy="22" r="1.4" fill="#0ea5e9"/>
        <circle class="w-flake f3" cx="19" cy="20.5" r="1.4" fill="#38bdf8"/>
      </svg>`;
    }
    if (kind === "thunder") {
      return `<svg class="w-svg w-thunder" viewBox="0 0 28 28" fill="none">
        <path class="w-cloud-front" d="M7.5 16h12.5a3.6 3.6 0 0 0 .4-7.16A5.2 5.2 0 0 0 10.2 7.7 3.8 3.8 0 0 0 7.5 16Z" fill="#94a3b8" stroke="#475569" stroke-width="1"/>
        <polygon class="w-bolt" points="15,15.5 11.2,21 14,21 12.6,25.5 17.6,19.5 14.6,19.5" fill="#f59e0b"/>
      </svg>`;
    }
    if (kind === "fog") {
      return `<svg class="w-svg w-fog" viewBox="0 0 28 28" fill="none">
        <g stroke="#64748b" stroke-width="2" stroke-linecap="round">
          <line class="w-fog-l1" x1="5" y1="10" x2="21" y2="10"/>
          <line class="w-fog-l2" x1="7" y1="15" x2="23" y2="15"/>
          <line class="w-fog-l1" x1="5" y1="20" x2="19" y2="20"/>
        </g>
      </svg>`;
    }
    // cloudy (阴天：双层视差流动云朵)
    return `<svg class="w-svg w-cloudy" viewBox="0 0 28 28" fill="none">
      <path class="w-cloud-back" d="M11 15.5h9.5a3 3 0 0 0 .3-5.95A4.2 4.2 0 0 0 12.7 8.7 3.1 3.1 0 0 0 11 15.5Z" fill="#cbd5e1"/>
      <path class="w-cloud-front" d="M6.8 20.5h12.8a3.8 3.8 0 0 0 .45-7.55A5.4 5.4 0 0 0 9.6 11.6 4 4 0 0 0 6.8 20.5Z" fill="#f1f5f9" stroke="#94a3b8" stroke-width="1.15"/>
    </svg>`;
  }

  const _weatherCache = new Map();
  async function weatherRequest(url) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("天气服务暂不可用");
      return await response.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  async function fetchCityWeather(destination, forceRefresh = false) {
    const dest = String(destination || "").trim();
    if (!dest || typeof fetch === "undefined") return null;
    const cached = _weatherCache.get(dest);
    if (!forceRefresh && cached && Date.now() - cached.ts < 10 * 60 * 1000) return cached.data;

    try {
      // 优先查具体城市精准经纬度（避免区域兜底场景把“厦门/青岛/长沙”误查成主城坐标）
      let lat = null;
      let lon = null;
      // 优先匹配最具体的地名，避免“山东青岛”落到省会。
      const city = dest.replace(/市$/, "");
      const key = Object.keys(EXTRA_COORDS).find(k => city.endsWith(k));
      if (key && !(key === "吉林" && dest.endsWith("市"))) [lat, lon] = EXTRA_COORDS[key];
      let wJson = null;
      // 优先走同源 Vercel 云端天气代理（国内 4G/5G 手机直连秒开，不受直连海外超时影响）
      try {
        const q = new URLSearchParams({ city: dest });
        if (lat != null && lon != null) {
          q.set("lat", String(lat));
          q.set("lon", String(lon));
        }
        const pj = await weatherRequest(`/api/weather?${q.toString()}`);
        if (pj?.ok && pj.current) wJson = pj;
      } catch (_) {}

      if (!wJson) {
        if (lat == null || lon == null) {
          const geo = await weatherRequest(
            `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(dest)}&count=1&language=zh&format=json`
          );
          const hit = geo && geo.results && geo.results[0];
          if (!hit) return null;
          lat = hit.latitude;
          lon = hit.longitude;
        }
        wJson = await weatherRequest(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto`
        );
      }
      const cur = wJson && wJson.current;
      if (!Number.isFinite(cur?.temperature_2m) || !Number.isFinite(cur.weather_code)) return null;
      const w = decodeWmoWeather(cur.weather_code, cur.is_day);
      const daily = wJson.daily || {};
      const tMax = Number.isFinite(daily.temperature_2m_max?.[0]) ? Math.round(daily.temperature_2m_max[0]) : null;
      const tMin = Number.isFinite(daily.temperature_2m_min?.[0]) ? Math.round(daily.temperature_2m_min[0]) : null;
      const data = {
        city: dest,
        timestamp: Date.now(),
        temp: Math.round(cur.temperature_2m),
        feels: typeof cur.apparent_temperature === "number" ? Math.round(cur.apparent_temperature) : null,
        humidity: typeof cur.relative_humidity_2m === "number" ? Math.round(cur.relative_humidity_2m) : null,
        wind: typeof cur.wind_speed_10m === "number" ? Math.round(cur.wind_speed_10m) : null,
        tMax,
        tMin,
        kind: w.kind,
        text: w.text,
        svg: renderWeatherSvg(w.kind),
      };
      _weatherCache.set(dest, { ts: Date.now(), data });
      return data;
    } catch (_) {
      return null;
    }
  }

  /**
   * 实时动态天气粒子引擎（Canvas 2D，自动适配晴/夜/多云/阴/雨/雪/雷阵雨/雾，隐藏页面自动暂停省电）
   */
  let _wxRaf = null;
  let _wxKind = "";
  let observer;
  function startWeatherCanvas(canvas, kind) {
    if (!canvas || (kind === _wxKind && _wxRaf)) return;
    cancelAnimationFrame(_wxRaf);
    _wxRaf = null;
    observer?.disconnect();
    _wxKind = kind;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = 0;
    if (!kind) return;

    const W = () => canvas.clientWidth;
    const H = () => canvas.clientHeight;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(W() * dpr);
      canvas.height = Math.floor(H() * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    observer = new ResizeObserver(resize);
    observer.observe(canvas);

    // 真实自然大气物理粒子（仿 Apple Weather 质感：体积感积云、渐变雨丝+水花、柔焦阳光晕、景深飘雪、真实薄雾）
    const particles = [];
    const splashes = [];

    // 预生成蓬松自然云朵簇（多球叠合+顶部受光底部微影，彻底告别抽象椭圆与波浪线）
    const makeCloudCluster = (startX, y, scale, alpha, speed) => {
      const puffs = [
        { dx: -48, dy: 8, r: 30 },
        { dx: -20, dy: -6, r: 40 },
        { dx: 18, dy: -10, r: 44 },
        { dx: 52, dy: 4, r: 32 },
        { dx: 0, dy: 12, r: 38 },
      ];
      return { x: startX, y, scale, alpha, vx: speed, puffs };
    };

    if (kind === "rain" || kind === "thunder") {
      const count = kind === "thunder" ? 70 : 48;
      for (let i = 0; i < count; i++) {
        const depth = Math.random();
        particles.push({
          x: Math.random() * (W() + 120),
          y: Math.random() * H(),
          len: 20 + depth * 32,
          vy: 7 + depth * 8,
          vx: -2.4 - depth * 1.8,
          alpha: 0.18 + depth * 0.34,
          w: 0.7 + depth * 0.9,
          depth,
        });
      }
      // 顶部加 3 朵真实积雨云
      for (let i = 0; i < 3; i++) {
        splashes.push(makeCloudCluster(i * (W() * 0.45), 26 + i * 18, 1.3 + i * 0.25, 0.32, 0.2 + i * 0.08));
      }
    } else if (kind === "snow") {
      for (let i = 0; i < 80; i++) {
        const depth = Math.random();
        particles.push({
          x: Math.random() * W(),
          y: Math.random() * H(),
          r: 1.5 + depth * 4.2,
          vy: 0.65 + depth * 1.55,
          phase: Math.random() * Math.PI * 2,
          amp: 0.45 + depth * 0.95,
          alpha: 0.4 + depth * 0.55,
          depth,
        });
      }
    } else if (kind === "partly" || kind === "cloudy") {
      const count = kind === "cloudy" ? 6 : 4;
      for (let i = 0; i < count; i++) {
        particles.push(
          makeCloudCluster(
            (i / count) * (W() + 260) - 100,
            24 + (i % 3) * 48 + Math.random() * 20,
            0.95 + Math.random() * 0.75,
            kind === "cloudy" ? 0.52 + Math.random() * 0.2 : 0.42 + Math.random() * 0.18,
            0.22 + Math.random() * 0.28
          )
        );
      }
    } else if (kind === "fog") {
      for (let i = 0; i < 6; i++) {
        particles.push({
          x: Math.random() * (W() + 400) - 200,
          y: H() * (0.32 + i * 0.11),
          rx: 220 + Math.random() * 180,
          ry: 55 + Math.random() * 45,
          vx: (i % 2 === 0 ? 1 : -1) * (0.2 + Math.random() * 0.25),
          alpha: 0.22 + Math.random() * 0.14,
        });
      }
    } else if (kind === "night") {
      for (let i = 0; i < 55; i++) {
        particles.push({
          x: Math.random() * W(),
          y: Math.random() * H() * 0.52,
          r: 0.6 + Math.random() * 1.4,
          phase: Math.random() * Math.PI * 2,
          speed: 0.02 + Math.random() * 0.035,
        });
      }
    }

    const drawVolumetricCloud = (c, shadowRgb) => {
      for (const pf of c.puffs) {
        const cx = c.x + pf.dx * c.scale;
        const cy = c.y + pf.dy * c.scale;
        const rad = pf.r * c.scale;
        const g = ctx.createRadialGradient(cx - rad * 0.15, cy - rad * 0.25, rad * 0.1, cx, cy + rad * 0.1, rad);
        g.addColorStop(0, `rgba(255, 255, 255, ${c.alpha})`);
        g.addColorStop(0.62, `rgba(${shadowRgb}, ${c.alpha * 0.62})`);
        g.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    let t = 0;
    let flashAlpha = 0;
    let nextFlashAt = 150 + Math.random() * 220;
    let meteor = null;
    const ripples = [];

    let lastFrame = 0;
    const tick = (now = 0) => {
      _wxRaf = requestAnimationFrame(tick);
      if (document.hidden || now - lastFrame < 32 || !W() || !H()) return;
      lastFrame = now;
      t += 1;
      const w = W();
      const h = H();
      ctx.clearRect(0, 0, w, h);

      if (kind === "sunny") {
        // 真实柔和自然晨光晕 + 镜头微光环（无抽象三角块和黄点）
        const breath = 0.5 + 0.5 * Math.sin(t * 0.018);
        const sx = w * 0.86 + Math.sin(t * 0.008) * 14;
        const sy = h * 0.05;
        const sunGrad = ctx.createRadialGradient(sx, sy, 4, sx, sy, w * 0.72);
        sunGrad.addColorStop(0, `rgba(255, 248, 214, ${0.58 + breath * 0.12})`);
        sunGrad.addColorStop(0.22, `rgba(255, 232, 160, ${0.28 + breath * 0.07})`);
        sunGrad.addColorStop(0.55, `rgba(255, 244, 210, ${0.09 + breath * 0.03})`);
        sunGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = sunGrad;
        ctx.fillRect(0, 0, w, h);

        // 2 枚极柔和的自然光学散景光斑（沿太阳对角线缓缓微动）
        const flares = [
          { f: 0.34, r: 34, a: 0.11 + breath * 0.04 },
          { f: 0.58, r: 20, a: 0.08 + breath * 0.03 },
        ];
        for (const fl of flares) {
          const fx = sx - (w * 0.65) * fl.f;
          const fy = sy + (h * 0.42) * fl.f;
          const fg = ctx.createRadialGradient(fx, fy, 1, fx, fy, fl.r);
          fg.addColorStop(0, `rgba(255, 240, 185, ${fl.a})`);
          fg.addColorStop(0.7, `rgba(255, 224, 140, ${fl.a * 0.4})`);
          fg.addColorStop(1, "rgba(255, 255, 255, 0)");
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.arc(fx, fy, fl.r, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (kind === "night") {
        // 柔和星夜月晕 + 真实闪烁微星 + 偶发流星
        const mg = ctx.createRadialGradient(w * 0.84, h * 0.08, 4, w * 0.84, h * 0.08, 120);
        mg.addColorStop(0, "rgba(254, 249, 195, 0.34)");
        mg.addColorStop(0.45, "rgba(191, 219, 254, 0.12)");
        mg.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = mg;
        ctx.fillRect(0, 0, w, h * 0.45);

        for (const p of particles) {
          p.phase += p.speed;
          const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(p.phase));
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 251, 235, ${a})`;
          ctx.fill();
        }
        if (!meteor && t % 260 === 100) {
          meteor = { x: w * (0.35 + Math.random() * 0.55), y: h * 0.06, vx: -7.5, vy: 3.4, life: 32 };
        }
        if (meteor) {
          const mg2 = ctx.createLinearGradient(meteor.x, meteor.y, meteor.x - meteor.vx * 6, meteor.y - meteor.vy * 6);
          mg2.addColorStop(0, `rgba(255, 255, 255, ${meteor.life / 32})`);
          mg2.addColorStop(1, "rgba(255, 255, 255, 0)");
          ctx.strokeStyle = mg2;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(meteor.x, meteor.y);
          ctx.lineTo(meteor.x - meteor.vx * 6, meteor.y - meteor.vy * 6);
          ctx.stroke();
          meteor.x += meteor.vx;
          meteor.y += meteor.vy;
          meteor.life -= 1;
          if (meteor.life <= 0) meteor = null;
        }
      } else if (kind === "partly" || kind === "cloudy") {
        // 多云带一点柔和天光，阴天云底偏淡灰蓝，自然飘过城市上空
        if (kind === "partly") {
          const sg = ctx.createRadialGradient(w * 0.85, h * 0.06, 6, w * 0.85, h * 0.06, w * 0.55);
          sg.addColorStop(0, "rgba(255, 243, 196, 0.28)");
          sg.addColorStop(1, "rgba(255, 255, 255, 0)");
          ctx.fillStyle = sg;
          ctx.fillRect(0, 0, w, h * 0.55);
        }
        const shadowRgb = kind === "cloudy" ? "186, 200, 218" : "215, 232, 247";
        for (const c of particles) {
          c.x += c.vx;
          if (c.x - 120 * c.scale > w + 40) c.x = -120 * c.scale;
          drawVolumetricCloud(c, shadowRgb);
        }
      } else if (kind === "fog") {
        for (const f of particles) {
          f.x += f.vx;
          if (f.x - f.rx > w + 80) f.x = -f.rx - 40;
          if (f.x + f.rx < -80) f.x = w + f.rx + 40;
          const fg = ctx.createRadialGradient(f.x, f.y, f.ry * 0.1, f.x, f.y, f.rx);
          fg.addColorStop(0, `rgba(248, 250, 252, ${f.alpha})`);
          fg.addColorStop(0.65, `rgba(226, 232, 240, ${f.alpha * 0.5})`);
          fg.addColorStop(1, "rgba(255, 255, 255, 0)");
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.ellipse(f.x, f.y, f.rx, f.ry, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (kind === "rain" || kind === "thunder") {
        // 顶部漂浮真实雨云
        for (const c of splashes) {
          c.x += c.vx;
          if (c.x - 130 * c.scale > w + 40) c.x = -130 * c.scale;
          drawVolumetricCloud(c, "164, 184, 206");
        }
        // 真实渐变细密雨丝（尾透明→头微亮，更有真实雨幕层次）
        ctx.lineCap = "round";
        for (const d of particles) {
          d.x += d.vx;
          d.y += d.vy;
          if (d.y > h - 18) {
            if (d.depth > 0.65 && ripples.length < 18) {
              ripples.push({ x: d.x, y: h - 14 - Math.random() * 28, r: 1, maxR: 8 + Math.random() * 7, a: 0.35 });
            }
            d.y = -24;
            d.x = Math.random() * (w + 120);
          }
          if (d.x < -30) d.x = w + 30;
          const x2 = d.x + d.vx * 1.9;
          const y2 = d.y + d.len;
          const rg = ctx.createLinearGradient(d.x, d.y, x2, y2);
          rg.addColorStop(0, "rgba(186, 230, 253, 0)");
          rg.addColorStop(0.75, `rgba(192, 230, 254, ${d.alpha * 0.75})`);
          rg.addColorStop(1, `rgba(210, 242, 255, ${d.alpha})`);
          ctx.strokeStyle = rg;
          ctx.lineWidth = d.w;
          ctx.beginPath();
          ctx.moveTo(d.x, d.y);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        // 底部雨滴溅起微涟漪
        for (let i = ripples.length - 1; i >= 0; i--) {
          const rp = ripples[i];
          rp.r += 0.45;
          rp.a *= 0.9;
          ctx.strokeStyle = `rgba(210, 242, 255, ${rp.a})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, rp.r, rp.r * 0.35, 0, 0, Math.PI * 2);
          ctx.stroke();
          if (rp.r >= rp.maxR || rp.a < 0.02) ripples.splice(i, 1);
        }
        if (kind === "thunder") {
          if (t >= nextFlashAt) {
            flashAlpha = 0.14;
            nextFlashAt = t + 160 + Math.random() * 240;
          }
          if (flashAlpha > 0.01) {
            ctx.fillStyle = `rgba(224, 242, 254, ${flashAlpha})`;
            ctx.fillRect(0, 0, w, h);
            flashAlpha *= 0.84;
          }
        }
      } else if (kind === "snow") {
        // 柔焦景深雪花
        for (const s of particles) {
          s.phase += 0.024;
          s.y += s.vy;
          s.x += Math.sin(s.phase) * s.amp;
          if (s.y > h + 12) { s.y = -12; s.x = Math.random() * w; }
          const sg = ctx.createRadialGradient(s.x, s.y, 0.2, s.x, s.y, s.r);
          sg.addColorStop(0, `rgba(255, 255, 255, ${s.alpha})`);
          sg.addColorStop(0.65, `rgba(224, 242, 254, ${s.alpha * 0.7})`);
          sg.addColorStop(1, "rgba(255, 255, 255, 0)");
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    tick();
  }

  globalScope.CitySkyline = { cityNames:Object.keys(EXTRA_COORDS), resolveCityScene, fetchCityWeather, startWeatherCanvas };
})(typeof window !== "undefined" ? window : globalThis);
