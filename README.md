# Together Watch

双人实时同步观影网站（手机优先）。

## 当前 MVP 功能

- [x] 公开创建独立房间，每个房间最多 2 人
- [x] 无需注册，使用昵称进入
- [x] 房间内播放状态广播（播放、暂停、进度、倍速）
- [x] 文字聊天、表情回应、在线状态
- [x] 安卓与 iPhone 浏览器优先适配
- [x] Docker 单服务构建
- [x] VPS + Docker Compose + Caddy 部署配置
- [ ] 双设备真实联机验收
- [ ] 断线自动重连与房间恢复
- [x] Cloudflare Workers + Durable Objects 后端迁移配置
- [x] 红果网页 iframe 兼容性测试页（需用户在页面内粘贴分享链接）
- [ ] Cloudflare 账户连接与线上部署
- [ ] 双设备真实联机验收
- [ ] 红果官方接入/授权验证

## 多源影视目录 MVP（独立测试分支）

访问 `/catalog` 可管理公开可访问的苹果 CMS JSON API：单个添加或导入 `[{name,api}]` / 包含 `sites` 数组的 TVBox JSON 配置；搜索时并行请求启用的数据源，按片名和年份去重；可读取详情分集，并把可识别的 HTTP(S) 播放地址带入双人房间。接口配置保存在浏览器 localStorage，不会上传到服务器。

**兼容边界：** 当前是浏览器直连模式，数据源必须允许跨域（CORS）并返回兼容的 JSON 格式；不支持 XPath/嗅探型采集器，不提供服务端代理，不会自动发现或收录来源。TVBox 配置只导入可识别的 `api` 字段，不能保证全部 TVBox 站点格式兼容。HLS 是否能播放取决于浏览器及播放地址格式；此版本尚未加入 HLS.js。

仅添加你有权访问和使用的公开或授权接口。接口返回的内容、图片及播放地址来自第三方，可能失效或含有不安全内容；不要导入来源不明的配置。MVP 不抓取受保护内容、不绕过 DRM、不转发视频流。

## 红果网页嵌入测试

代码中已增加独立测试页：部署后访问 `/embed-test`，将 Chrome 地址栏中的红果播放页链接粘贴到测试框。链接仅在当前浏览器中作为 iframe 地址使用，不会提交给后端或写入仓库。测试结果只用于判断浏览器是否允许嵌入；即使成功显示，也仍须取得红果/版权方授权，才可正式接入和提供同步观看。

## 红果短剧接入限制

目前尚未验证红果短剧提供可供第三方网站使用的官方网页播放器、公开播放 API 或授权嵌入方式。在取得平台许可或确认官方支持方式前，本项目不会抓取受保护的视频流、提取签名/密钥、绕过 DRM、复制客户端缓存或代理播放受限制内容。

当前视频功能仅支持用户提供、双方有权访问且浏览器可直接加载的 HTTP(S) 视频文件直链（如 MP4/WebM）。双方浏览器分别加载视频，服务器只广播媒体地址和播放状态，不转发视频流。因此当前版本不能宣称已经实现红果短剧站内播放。

## 技术架构

- 前端：React + TypeScript + Vite
- 后端（Cloudflare 部署）：Cloudflare Workers + Durable Objects WebSocket
- 旧版自托管后端：Node.js + Express + WebSocket
- 房间状态（Cloudflare）：Durable Object SQLite Storage + WebSocket 会话
- 旧版自托管房间状态：单实例内存状态
- 部署（推荐）：Cloudflare Workers + Static Assets + Durable Objects（workers.dev 域名）
- 旧版部署：VPS + Docker Compose + Caddy（自动 HTTPS）
- 房间邀请码：12 位十六进制随机码

## 部署

Cloudflare 部署参阅 [docs/CLOUDFLARE_DEPLOYMENT.md](docs/CLOUDFLARE_DEPLOYMENT.md)。无需 Render、VPS 或自定义域名。旧版自托管方式参阅 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

## 安全与运行限制

- 房间最多两人，服务端限制消息大小和聊天长度。
- Cloudflare 版本将媒体地址与播放状态保存在 Durable Object Storage；聊天记录只在房间在线期间广播，不作为历史消息保存。
- 当前没有账号系统、断线自动重连或历史聊天持久化。
- 项目尚未完成安全审计和双设备验收，不应视为可直接投入商业运营的正式服务。
