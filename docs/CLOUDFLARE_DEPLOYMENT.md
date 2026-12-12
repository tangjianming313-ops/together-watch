# Cloudflare 部署

本项目已迁移为 Cloudflare Workers + Durable Objects + Static Assets 架构：

- Worker 托管 Vite 构建后的前端静态资源。
- Durable Object 按房间号隔离 WebSocket 连接和状态。
- 每个房间最多两名成员。
- 房间的媒体地址与播放状态保存在 Durable Object Storage；最后一名成员离开后清理房间。
- 不需要 Render、VPS 或自定义域名；首次部署可使用 Cloudflare 提供的 `workers.dev` 域名。

## 1. 创建 Cloudflare 账号

在 https://dash.cloudflare.com/ 注册或登录。Workers Free 可用于初期测试，当前官方文档列出的免费额度包括 Workers 100,000 次请求/天、SQLite Durable Objects 100,000 次请求/天及 13,000 GB-s/天持续时间额度；免费 SQLite 存储总额度为 5 GB。超出免费额度、规则调整或启用付费计划可能产生费用，部署前请在控制台查看当前价格并设置 Spending Limit。详见 [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)、[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/) 和 [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)。

## 2. 连接 GitHub 仓库

1. 打开 Cloudflare Dashboard。
2. 进入 **Workers & Pages**。
3. 选择 **Create application**，再选择 **Workers**。
4. 选择连接 GitHub 仓库（Workers Builds / Git integration）。
5. 授权 Cloudflare Workers & Pages GitHub App 访问仓库 `tangjianming313-ops/together-watch`。建议只授权这个仓库。
6. 选择默认分支 `main`。

## 3. 构建与部署设置

仓库根目录包含 `wrangler.jsonc`，Cloudflare 应从该配置读取 Worker 入口、静态资源和 Durable Object 绑定。

如果界面要求填写构建命令：
- Build command: `npm install && npm run build`
- Deploy command: `npm run deploy`
- Root directory: `/`

首次部署时，Cloudflare 会按 `wrangler.jsonc` 建立 Durable Object SQLite migration。若控制台提示迁移或配置错误，先停止部署并保留错误信息，不要手动删除或重建 Durable Object。

## 4. 验收地址

部署成功后，Cloudflare 会显示一个 `https://<worker-name>.<account-subdomain>.workers.dev` 地址。

- 主页面：该 workers.dev 地址
- 红果 iframe 兼容性测试页：在主地址后加 `/embed-test`
- 健康/部署状态：查看 Cloudflare Worker 的 Deployments 和 Logs

## 5. 双手机验收

1. 手机 A 打开主页面，输入昵称并创建房间。
2. 复制邀请链接发给手机 B。
3. 手机 B 打开链接并输入昵称加入。
4. 测试双方成员数、聊天、表情和媒体播放状态同步。
5. 用双方都获准访问的 MP4/WebM 直链测试播放器。

红果分享页即使能在 Chrome 单独播放，也仍须单独验证 iframe 是否允许，以及是否取得第三方嵌入/同步观看授权。不要把含设备标识、用户标识或加密追踪参数的完整链接发到公开群组。

## 注意

- 目前房间只支持两人。
- Worker/DO 后端取代原本 VPS Express 部署方式；Docker 文件仅保留作旧方案参考，不是 Cloudflare 部署入口。
- 还没有完成 Cloudflare 账户部署、线上构建验证和双设备验收之前，不得将网站称为已正式上线。
