import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import { CatalogPage } from "./catalog";
import Hls from "hls.js";

type ChatItem = { id: string; nickname: string; text: string; sentAt: number };
type Playback = { paused: boolean; currentTime: number; playbackRate: number; changedAt: number };
type ServerMessage = Record<string, any>;

const WS_URL = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";

function App() {
  const [nickname, setNickname] = useState(localStorage.getItem("tw-nickname") || "");
  const [roomId, setRoomId] = useState(new URLSearchParams(location.search).get("room") || "");
  const [joined, setJoined] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [memberCount, setMemberCount] = useState(0);
  const [isHost, setIsHost] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const [urlInput, setUrlInput] = useState(() => new URLSearchParams(location.search).get("video") || "");
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [notice, setNotice] = useState("创建房间后，把邀请链接发给另一位观众。");
  const [playback, setPlayback] = useState<Playback>({ paused: true, currentTime: 0, playbackRate: 1, changedAt: Date.now() });
  const [reaction, setReaction] = useState("");
  const wsRef = useRef<WebSocket | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const applyingRemote = useRef(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const ws = wsRef.current;
    return () => ws?.close();
  }, []);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !mediaUrl) return;

    const isHls = (() => {
      try {
        const parsed = new URL(mediaUrl);
        return /\.m3u8$/i.test(parsed.pathname) || /(?:^|[?&])format=m3u8(?:&|$)/i.test(parsed.search);
      } catch { return /\.m3u8(?:$|[?#])/i.test(mediaUrl); }
    })();

    let hls: Hls | null = null;
    video.removeAttribute("src");
    video.load();

    if (isHls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false });
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => hls?.loadSource(mediaUrl));
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setNotice("HLS 视频加载失败：" + data.details + "。请检查播放地址、跨域设置或来源是否仍可访问。");
          hls?.destroy();
          hls = null;
        }
      });
    } else if (isHls && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = mediaUrl;
    } else if (isHls) {
      setNotice("当前浏览器不支持 HLS 播放。请使用支持 MediaSource 的最新版 Chrome，或更换 MP4/WebM 直链。");
    } else {
      video.src = mediaUrl;
    }

    return () => {
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [mediaUrl]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function send(data: object) {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
  }

  function connect(createNew: boolean) {
    const name = nickname.trim().slice(0, 24);
    if (!name) { setNotice("先填写昵称。"); return; }
    if (!createNew && !roomId.trim()) { setNotice("请输入房间号或使用邀请链接。"); return; }
    wsRef.current?.close();
    setConnecting(true);
    setConnected(false);
    setJoined(false);
    const wsUrl = new URL(WS_URL);
    if (!createNew) wsUrl.searchParams.set("room", roomId.trim().toUpperCase());
    const ws = new WebSocket(wsUrl.toString());
    wsRef.current = ws;
    setNotice("正在连接房间…");
    const connectTimeout = window.setTimeout(() => {
      if (ws.readyState === WebSocket.CONNECTING) {
        setNotice("连接超时：服务器 WebSocket 暂未响应，请稍后重试。");
        setConnecting(false);
        ws.close();
      }
    }, 10000);
    ws.onopen = () => {
      window.clearTimeout(connectTimeout);
      setConnecting(false);
      setConnected(true);
      localStorage.setItem("tw-nickname", name);
      ws.send(JSON.stringify({ type: "join", nickname: name, roomId: createNew ? "" : roomId.trim().toUpperCase() }));
    };
    ws.onmessage = (event) => {
      let data: ServerMessage;
      try { data = JSON.parse(event.data); }
      catch { setNotice("服务器返回的数据无法识别，请刷新页面后重试。"); return; }
      if (data.type === "joined") {
        setJoined(true);
        setRoomId(data.roomId);
        setIsHost(Boolean(data.isHost));
        history.replaceState(null, "", "?room=" + data.roomId);
        setNotice("已进入房间。等待另一位观众加入，或分享邀请链接。");
      } else if (data.type === "room-state") {
        setMemberCount(data.members.length);
        setMediaUrl(data.mediaUrl || "");
        setPlayback(data.playback);
        setNotice(data.members.length === 2 ? "两位观众已连接，可以开始同步观看。" : "房间已创建，等待另一位观众加入。");
      } else if (data.type === "presence") {
        setMemberCount(data.count);
      } else if (data.type === "playback") {
        setPlayback(data.playback);
        applyPlayback(data.playback);
      } else if (data.type === "media") {
        setMediaUrl(data.url);
        setPlayback(data.playback);
        setNotice("视频地址已同步给房间成员。");
      } else if (data.type === "chat") {
        setMessages((old) => [...old, data.item].slice(-100));
      } else if (data.type === "reaction") {
        setReaction(data.nickname + " " + data.emoji);
        window.setTimeout(() => setReaction(""), 1800);
      } else if (data.type === "member-left") {
        setNotice(data.nickname + " 离开了房间。");
      } else if (data.type === "error") {
        setNotice(data.message || "连接发生错误。");
        if (data.code === "ROOM_FULL" || data.code === "ROOM_NOT_FOUND") {
          setJoined(false);
          setConnected(false);
        }
      }
    };
    ws.onclose = (event) => {
      window.clearTimeout(connectTimeout);
      setConnecting(false);
      setConnected(false);
      setJoined(false);
      if (event.code !== 1000 && event.code !== 1005) {
        setNotice("连接已断开（代码 " + event.code + (event.reason ? "：" + event.reason : "）"));
      }
    };
    ws.onerror = () => {
      setConnecting(false);
      setNotice("WebSocket 连接失败。请检查网络，或稍后重试；如果持续失败，需要检查 Cloudflare Worker 日志。");
    };
  }

  function applyPlayback(state: Playback) {
    const video = videoRef.current;
    if (!video || !mediaUrl) return;
    applyingRemote.current = true;
    const drift = Math.abs(video.currentTime - state.currentTime);
    if (drift > 1.2) video.currentTime = state.currentTime;
    video.playbackRate = state.playbackRate;
    if (state.paused) video.pause();
    else void video.play().catch(() => setNotice("浏览器阻止了自动播放，请手动点击播放。"));
    window.setTimeout(() => { applyingRemote.current = false; }, 250);
  }

  function publishPlayback() {
    const video = videoRef.current;
    if (!video || applyingRemote.current) return;
    const state = {
      type: "playback",
      paused: video.paused,
      currentTime: video.currentTime,
      playbackRate: video.playbackRate
    };
    setPlayback({ ...state, changedAt: Date.now() });
    send(state);
  }

  function shareMedia() {
    if (!/^https?:\/\//i.test(urlInput.trim())) { setNotice("请输入以 http:// 或 https:// 开头的视频直链。"); return; }
    send({ type: "media", url: urlInput.trim() });
    setMediaUrl(urlInput.trim());
  }

  function sendChat(event: React.FormEvent) {
    event.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    send({ type: "chat", text });
    setChatInput("");
  }

  async function copyInvite() {
    const invite = location.origin + "/?room=" + roomId;
    try { await navigator.clipboard.writeText(invite); setNotice("邀请链接已复制。"); }
    catch { setNotice(invite); }
  }

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="/"><span className="brand-mark">TW</span><span>TOGETHER<span className="brand-light"> WATCH</span></span></a>
      <div className="topbar-actions"><a className="secondary-btn compact" href="/catalog">影视资源</a><span className={"connection " + (connected ? "online" : "")}><i />{connected ? "已连接" : "未连接"}</span></div>
    </header>

    {!joined ? <section className="welcome panel">
      <div className="eyebrow">WATCH TOGETHER · TWO PEOPLE</div>
      <h1>把距离，<br /><em>缩短到同一帧。</em></h1>
      <p className="intro">创建一个双人房间。播放进度、暂停和聊天实时同步。</p>
      <label className="field-label" htmlFor="nickname">你的昵称</label>
      <input id="nickname" className="text-input" value={nickname} onChange={e => setNickname(e.target.value)} placeholder="输入昵称" maxLength={24} />
      <div className="join-actions">
        <button className="primary-btn" onClick={() => connect(true)} disabled={connecting}>{connecting ? "正在连接…" : "创建房间"} <span>{connecting ? "…" : "↗"}</span></button>
        <div className="join-existing">
          <input className="text-input" value={roomId} onChange={e => setRoomId(e.target.value.toUpperCase())} placeholder="输入房间号" maxLength={12} />
          <button className="secondary-btn" onClick={() => connect(false)}>加入</button>
        </div>
      </div>
      <div className="status-strip" role="status" aria-live="polite">{notice}</div>
      <div className="privacy-note"><span>●</span> 每个房间最多 2 人 · 无需注册</div>
    </section> : <section className="room-layout">
      <div className="main-column">
        <div className="room-heading panel">
          <div><div className="eyebrow">PRIVATE WATCH ROOM</div><h2>房间 <strong>{roomId}</strong></h2></div>
          <button className="secondary-btn compact" onClick={copyInvite}>复制邀请链接</button>
        </div>
        <div className="player panel">
          {mediaUrl ? <video ref={videoRef} controls playsInline onLoadedMetadata={() => applyPlayback(playback)} onPlay={publishPlayback} onPause={publishPlayback} onSeeked={publishPlayback} onRateChange={publishPlayback} onError={() => setNotice("视频无法播放：可能是格式不兼容、地址失效、跨域限制或来源禁止网页播放。")} /> :
            <div className="player-empty"><div className="play-symbol">▶</div><h3>准备好一起看了吗？</h3><p>由房主粘贴双方有权观看的视频直链。</p></div>}
          <div className="media-share">
            <input className="text-input" value={urlInput} onChange={e => setUrlInput(e.target.value)} placeholder="粘贴 MP4 / WebM 等可公开访问的视频直链" />
            <button className="primary-btn" onClick={shareMedia}>同步视频</button>
          </div>
          <div className="player-foot"><span>播放控制会同步给房间内另一位观众</span><span>{playback.paused ? "已暂停" : "播放中"}</span></div>
        </div>
        <div className="status-strip"><span className="status-dot" />{notice}</div>
      </div>
      <aside className="side-column">
        <section className="panel people-panel">
          <div className="section-title"><h3>房间成员</h3><span>{memberCount}/2</span></div>
          <div className="person"><div className="avatar">{nickname.trim().charAt(0) || "我"}</div><div><b>{nickname || "我"}</b><small>你 · {isHost ? "房主" : "观众"}</small></div><i className="online-dot" /></div>
          <div className="person"><div className="avatar muted-avatar">+</div><div><b>{memberCount > 1 ? "另一位观众" : "等待加入"}</b><small>{memberCount > 1 ? "已连接" : "分享链接邀请"}</small></div><i className={memberCount > 1 ? "online-dot" : "offline-dot"} /></div>
        </section>
        <section className="panel chat-panel">
          <div className="section-title"><h3>实时聊天</h3><span>LIVE</span></div>
          <div className="chat-list">{messages.map(item => <div className="chat-message" key={item.id}><b>{item.nickname}</b><p>{item.text}</p></div>)}<div ref={chatEndRef} /></div>
          {reaction && <div className="reaction-toast">{reaction}</div>}
          <div className="reactions">{["❤️", "👍", "😂", "😮", "👏"].map(emoji => <button key={emoji} onClick={() => send({ type: "reaction", emoji })}>{emoji}</button>)}</div>
          <form className="chat-form" onSubmit={sendChat}><input value={chatInput} onChange={e => setChatInput(e.target.value)} placeholder="发送一条消息…" maxLength={300} /><button aria-label="发送">↑</button></form>
        </section>
      </aside>
    </section>}

    <footer><span>TOGETHER WATCH <span className="footer-muted">· EARLY BUILD</span></span><span>视频内容由用户自行提供并确认使用权限</span></footer>
  </main>;
}


function EmbedTest() {
  const [shareUrl, setShareUrl] = useState("");
  const [testedUrl, setTestedUrl] = useState("");
  const [error, setError] = useState("");
  function loadPage(event: React.FormEvent) {
    event.preventDefault();
    let parsed: URL;
    try { parsed = new URL(shareUrl.trim()); }
    catch { setError("请输入完整的 https:// 分享链接。"); return; }
    if (parsed.protocol !== "https:" || parsed.hostname !== "novelquickapp.com") {
      setError("目前只允许测试红果分享页域名 novelquickapp.com。"); return;
    }
    setError("");
    setTestedUrl(parsed.toString());
  }
  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="/"><span className="brand-mark">TW</span><span>TOGETHER<span className="brand-light"> WATCH</span></span></a>
      <a className="secondary-btn compact" href="/">返回双人房间</a>
    </header>
    <section className="embed-test panel">
      <div className="eyebrow">HONGGUO · EMBED COMPATIBILITY TEST</div>
      <h1>红果网页嵌入测试</h1>
      <p className="intro">在下方粘贴你从 Chrome 地址栏复制的红果分享播放页完整链接。链接只在当前浏览器页面使用，不会发送到我们的服务器或保存到仓库。</p>
      <form className="embed-form" onSubmit={loadPage}>
        <label className="field-label" htmlFor="hongguo-url">红果网页播放链接</label>
        <textarea id="hongguo-url" className="text-input embed-url" value={shareUrl} onChange={e=>setShareUrl(e.target.value)} placeholder="https://novelquickapp.com/hongguo/..." />
        <button className="primary-btn" type="submit">在下方测试嵌入</button>
        {error && <p className="embed-error">{error}</p>}
      </form>
      <div className="embed-result">
        <div className="section-title"><h3>嵌入测试窗口</h3><span>{testedUrl ? "已加载请求" : "等待链接"}</span></div>
        {testedUrl ? <iframe title="红果网页嵌入兼容性测试" src={testedUrl} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /> : <div className="embed-placeholder">粘贴播放页链接后，这里会尝试加载红果网页。</div>}
      </div>
      <div className="embed-warning"><b>如何判断：</b>如果窗口内能显示画面并播放，说明浏览器层面可能允许嵌入；如果出现空白、拒绝连接或控制台 frame/CSP 错误，则可能被网站安全策略阻止。即使技术上能嵌入，也仍需红果或版权方授权，才能正式提供第三方同步观看。</div>
      <p className="embed-privacy">请勿把含有个人账号、设备标识或加密追踪参数的链接公开发给他人。测试页面不会把链接写入房间或同步给另一位观众。</p>
    </section>
    <footer><span>TOGETHER WATCH <span className="footer-muted">· EMBED TEST</span></span><span>仅做浏览器兼容性验证，不代表已获内容授权</span></footer>
  </main>;
}

createRoot(document.getElementById("root")!).render(<React.StrictMode>{location.pathname === "/embed-test" ? <EmbedTest /> : location.pathname === "/catalog" ? <CatalogPage /> : <App />}</React.StrictMode>);