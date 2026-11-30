# 出差发票自动合并 Web App（PWA）

独立可部署的移动端优先 Web App，手机浏览器直接打开即可使用（并可添加到手机主屏幕作为独立 App）。

- **线上地址**：https://invoice-auto-merger.vercel.app
- **GitHub**：https://github.com/so106953/invoice-auto-merger

## 核心特性
- **纯前端原版无损合并**：基于 `pdf-lib` 直接复制原始 PDF 页面对象，**零压缩、零重绘、不乱码**，发票印章与字体 100% 原版保留。
- **隐私安全**：发票识别、排序、合并、IndexedDB 封存全部在你的手机浏览器本地完成。
- **行踪轨迹自动排序（油票置底）**：
  - 当天交通（过路费 / 高铁票 / 打车发票 & 行程单）→ 紧跟当天酒店发票 + 配对酒店水单；
  - 所有油票统一置底，按开票日期升序排列；
  - 每张发票清晰标明日期与用途，支持手动改日期/金额、`↑` / `↓` 手动调序。
- **自然语言行程周期**：支持输入 `下周一去上海出差` / `12月5号去北京出差3天` / `行程结束` 自动归档封存（导出原版 PDF + 报销明细 CSV）。
- **邮箱增量同步**：云端 Serverless API (`api/scan-email.py`) 拉取发票附件，自动解压 ZIP、跳过已同步发票。
- **支持照片上传**：JPG/PNG 自动无损转为 PDF 参与排序合并。

## 自动同步与部署链路
```
本地修改 public/ api/ vercel.json
   → LaunchAgent(com.chuck.invoice-merger-sync) 触发 sync-github.sh
   → 自动 commit + push 到 GitHub main
   → Vercel 检测到推送，自动构建并更新线上地址
```
- 同步脚本：`sync-github.sh`（外置盘未挂载时自动跳过）
- 手动立即同步：`./sync-github.sh`
