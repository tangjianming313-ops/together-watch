# 部署说明

## 当前架构

- 前端：React + Vite，构建到 `dist/`
- 后端：Node.js + Express + WebSocket
- 单服务部署：Express 同时提供前端静态文件、健康检查和 `/ws` WebSocket
- Docker：仓库根目录的 `Dockerfile`
- Render：仓库根目录的 `render.yaml`

GitHub Pages 不能运行本项目所需的 WebSocket 服务端，因此不能只发布到 GitHub Pages。

## Render 部署

1. 登录 Render，选择 New → Blueprint。
2. 连接 GitHub 仓库 `tangjianming313-ops/together-watch`。
3. 选择仓库根目录的 `render.yaml` 并创建服务。
4. 等待 Docker 构建和部署完成。
5. 打开 Render 分配的 HTTPS 域名，检查页面能否加载。
6. 打开 `https://你的域名/health`，确认返回 JSON 中 `ok` 为 true。
7. 用两台设备分别创建/加入同一房间，测试成员数、聊天、视频和播放同步。

注意：Render 免费实例可能休眠或重启；房间状态目前只保存在服务进程内存中，服务重启后房间会消失。正式长期使用前应选择稳定实例并补充持久化/恢复设计。

## 本地运行

需要 Node.js 22 或兼容版本。

```bash
npm install
npm run dev
```

- 前端开发地址通常为 `http://localhost:5173`
- WebSocket/健康检查服务为 `http://localhost:3001`
- 生产构建：`npm run build`
- 生产启动：`npm start`

## 当前媒体接入边界

第一版只接受浏览器可直接访问的 HTTP(S) 视频文件地址（例如 MP4/WebM）。视频由每位观众的浏览器直接加载，服务端不下载、不转码、不代理视频流。播放源必须由用户确认有权使用，并满足浏览器可访问、服务器支持 Range 请求等条件。

红果短剧 App 的私有接口、受保护缓存、DRM 内容和未经授权的播放流不属于本版本支持范围。红果官方网页播放器/API/SDK 的接入须先取得官方文档或书面授权。