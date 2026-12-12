import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

type ChatItem = { id: string; nickname: string; text: string; sentAt: number };
type Playback = { paused: boolean; currentTime: number; playbackRate: number; changedAt: number };
type ServerMessage = Record<string, any>;

const WS_URL = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";

function App() {
  const [nickname, setNickname] = useState(localStorage.getItem("tw-nickname") || "");
  const [roomId, setRoomId] = useState(new URLSearchParams(location.search).get("room") || "");
  const [joined, setJoined] = useState(false);
  const [connected, setConnected] = useState(false);
  const [memberCount, setMemberCount] = useState(0);
  const [isHost, setIsHost] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const [urlInput, setUrlInput] = useState("");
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
    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;
    setNotice("正在连接房间…");
    ws.onopen = () => {
      setConnected(true);
      localStorage.setItem("tw-nickname", name);
      ws.send(JSON.stringify({ type: "join", nickname: name, roomId: createNew ? "" : roomId.trim().toUpperCase() }));
    };
    ws.onmessage = (event) => {
      const data: ServerMessage = JSON.parse(event.data);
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
    ws.onclose = () => { setConnected(false); setJoined(false); };
    ws.onerror = () => setNotice("连接失败，请确认服务已启动后重试。");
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
      <span className={"connection " + (connected ? "online" : "")}><i />{connected ? "已连接" : "未连接"}</span>
    </header>

    {!joined ? <section className="welcome panel">
      <div className="eyebrow">WATCH TOGETHER · TWO PEOPLE</div>
      <h1>把距离，<br /><em>缩短到同一帧。</em></h1>
      <p className="intro">创建一个双人房间。播放进度、暂停和聊天实时同步。</p>
      <label className="field-label" htmlFor="nickname">你的昵称</label>
      <input id="nickname" className="text-input" value={nickname} onChange={e => setNickname(e.target.value)} placeholder="输入昵称" maxLength={24} />
      <div className="join-actions">
        <button className="primary-btn" onClick={() => connect(true)}>创建房间 <span>↗</span></button>
        <div className="join-existing">
          <input className="text-input" value={roomId} onChange={e => setRoomId(e.target.value.toUpperCase())} placeholder="输入房间号" maxLength={12} />
          <button className="secondary-btn" onClick={() => connect(false)}>加入</button>
        </div>
      </div>
      <div className="privacy-note"><span>●</span> 每个房间最多 2 人 · 无需注册</div>
    </section> : <section className="room-layout">
      <div className="main-column">
        <div className="room-heading panel">
          <div><div className="eyebrow">PRIVATE WATCH ROOM</div><h2>房间 <strong>{roomId}</strong></h2></div>
          <button className="secondary-btn compact" onClick={copyInvite}>复制邀请链接</button>
        </div>
        <div className="player panel">
          {mediaUrl ? <video ref={videoRef} src={mediaUrl} controls playsInline onLoadedMetadata={() => applyPlayback(playback)} onPlay={publishPlayback} onPause={publishPlayback} onSeeked={publishPlayback} onRateChange={publishPlayback} /> :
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

createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);