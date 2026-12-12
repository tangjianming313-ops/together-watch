# 部署说明

## 推荐方式：VPS + Docker + Caddy

此方案不需要连接 Render，也不要求把 GitHub 账号授权给托管平台。需要自行准备一台可公网访问的 Linux VPS（建议 Ubuntu 22.04/24.04）、一个域名，并能将域名 DNS 指向 VPS 公网 IP。

### 1. 获取代码

在 VPS 上安装 Docker Engine 和 Docker Compose 插件，然后执行：

```bash
git clone https://github.com/tangjianming313-ops/together-watch.git
cd together-watch
```

### 2. 配置域名

将域名的 A 记录指向 VPS 公网 IPv4。确保云服务器防火墙/安全组开放 TCP 80 和 443。

### 3. 启动服务

将仓库中的 `Caddyfile.example` 复制为 `Caddyfile`，把 `watch.example.com` 替换成自己的域名，然后运行：

```bash
docker compose up -d --build
docker compose logs -f
```

Caddy 会自动申请和续期 HTTPS 证书，并转发 WebSocket 连接。部署成功后检查：

- `https://你的域名/`：网站首页
- `https://你的域名/health`：健康检查，预期返回 `{"ok":true,...}`

### 4. 更新版本

```bash
git pull
docker compose up -d --build
```

### 5. 双设备验收

1. 手机 A 打开网站，输入昵称并创建房间。
2. 复制邀请链接，发给手机 B。
3. 手机 B 打开链接并输入昵称加入。
4. 检查成员数是否为 2，互发聊天和表情。
5. 使用双方均有权访问的测试 MP4/WebM 直链，检查加载、播放、暂停、拖动进度和倍速同步。
6. 断开其中一台手机网络再恢复，记录是否能重新加入；当前版本不保证断线自动恢复。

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

第一版只接受浏览器可直接访问的 HTTP(S) 视频文件地址（例如 MP4/WebM）。视频由每位观众的浏览器直接加载，服务端不下载、不转码、不代理视频流。视频源必须由用户确认有权使用，并满足浏览器可访问、服务器支持 Range 请求等条件。

这不等于已经接入红果短剧。红果官方网页播放器/API/SDK 的接入须先取得官方文档或书面授权；不会抓取受保护的视频流、提取签名/密钥、绕过 DRM 或代理未经授权的内容。

## 运行限制

- 房间和聊天状态保存在服务进程内存中；服务重启后房间会消失。
- 当前没有数据库、账号系统、断线自动恢复或多实例共享状态。
- VPS 费用、带宽和域名费用由服务商决定；正式公开使用前应增加限流、监控、备份和滥用防护。
- 不建议把当前 MVP 当作已经完成安全审计的正式商业服务。
