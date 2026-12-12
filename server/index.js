import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { randomBytes, randomUUID } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const rooms = new Map();
const PORT = Number(process.env.PORT || 3001);
const HEARTBEAT_MS = 25_000;
const MAX_CHAT_LENGTH = 300;
const MAX_ROOM_NAME = 24;
const MAX_ROOMS = 1000;

app.disable("x-powered-by");
app.get("/health", (_req, res) => res.json({ ok: true, service: "together-watch", rooms: rooms.size }));
app.use(express.static(path.resolve(__dirname, "../dist"), { maxAge: "1h", etag: true }));
app.get("*", (_req, res) => res.sendFile(path.resolve(__dirname, "../dist/index.html")));

function makeRoomId() {
  return randomBytes(6).toString("hex").toUpperCase();
}

function safeSend(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

function roomSnapshot(room) {
  return {
    type: "room-state",
    roomId: room.id,
    members: [...room.members.values()].map((m) => ({ id: m.id, nickname: m.nickname })),
    playback: room.playback,
    mediaUrl: room.mediaUrl,
    updatedAt: Date.now()
  };
}

function broadcast(room, payload, exceptId = null) {
  for (const member of room.members.values()) {
    if (member.id !== exceptId) safeSend(member.ws, payload);
  }
}

function validMediaUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function joinRoom(ws, message) {
  if (ws.roomId) {
    safeSend(ws, { type: "error", code: "ALREADY_JOINED", message: "当前连接已经加入房间" });
    return;
  }
  const requestedId = typeof message.roomId === "string" ? message.roomId.toUpperCase() : "";
  if (requestedId && !/^[A-F0-9]{12}$/.test(requestedId)) {\n    safeSend(ws, { type: "error", code: "INVALID_ROOM_ID", message: "房间号格式不正确" });\n    ws.close(1008, "Invalid room id");\n    return;\n  }\n  const roomId = requestedId || makeRoomId();
  let room = rooms.get(roomId);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      safeSend(ws, { type: "error", code: "SERVER_BUSY", message: "当前房间数量已达上限，请稍后再试" });
      ws.close(1013, "Server busy");
      return;
    }
    if (requestedId) {
      safeSend(ws, { type: "error", code: "ROOM_NOT_FOUND", message: "房间不存在或已关闭" });
      ws.close(1008, "Room not found");
      return;
    }
    room = {
      id: roomId,
      members: new Map(),
      playback: { paused: true, currentTime: 0, playbackRate: 1, changedAt: Date.now() },
      mediaUrl: "",
      createdAt: Date.now()
    };
    rooms.set(roomId, room);
  }
  if (room.members.size >= 2) {
    safeSend(ws, { type: "error", code: "ROOM_FULL", message: "房间已满，每个房间最多两人" });
    ws.close(1008, "Room full");
    return;
  }

  const nickname = String(message.nickname || "访客").trim().slice(0, MAX_ROOM_NAME) || "访客";
  const member = { id: randomUUID(), nickname, ws, joinedAt: Date.now(), lastChatAt: 0 };
  room.members.set(member.id, member);
  ws.memberId = member.id;
  ws.roomId = roomId;
  safeSend(ws, { type: "joined", memberId: member.id, roomId, isHost: room.members.size === 1 });
  safeSend(ws, roomSnapshot(room));
  broadcast(room, { type: "member-joined", member: { id: member.id, nickname }, count: room.members.size }, member.id);
  broadcast(room, { type: "presence", count: room.members.size });
}

function handleMessage(ws, raw) {
  let message;
  try {
    message = JSON.parse(raw.toString());
  } catch {
    safeSend(ws, { type: "error", code: "BAD_JSON", message: "消息格式错误" });
    return;
  }
  if (!message || typeof message.type !== "string") return;
  if (message.type === "join") return joinRoom(ws, message);

  const room = rooms.get(ws.roomId);
  const member = room?.members.get(ws.memberId);
  if (!room || !member) return;

  if (message.type === "playback") {
    const currentTime = Number(message.currentTime);
    const playbackRate = Number(message.playbackRate);
    if (!Number.isFinite(currentTime) || currentTime < 0 || currentTime > 60 * 60 * 24) return;
    if (!Number.isFinite(playbackRate) || playbackRate < 0.5 || playbackRate > 2) return;
    room.playback = {
      paused: Boolean(message.paused),
      currentTime,
      playbackRate,
      changedAt: Date.now()
    };
    broadcast(room, { type: "playback", playback: room.playback }, member.id);
    return;
  }

  if (message.type === "media") {
    if (!validMediaUrl(message.url)) {
      safeSend(ws, { type: "error", code: "INVALID_MEDIA_URL", message: "请提供有效的 HTTP 或 HTTPS 视频直链" });
      return;
    }
    room.mediaUrl = message.url;
    room.playback = { paused: true, currentTime: 0, playbackRate: 1, changedAt: Date.now() };
    broadcast(room, { type: "media", url: room.mediaUrl, playback: room.playback });
    return;
  }

  if (message.type === "chat") {
    const now = Date.now();
    if (now - member.lastChatAt < 650) return;
    const text = String(message.text || "").trim().slice(0, MAX_CHAT_LENGTH);
    if (!text) return;
    member.lastChatAt = now;
    const item = { id: randomUUID(), nickname: member.nickname, text, sentAt: now };
    broadcast(room, { type: "chat", item });
    return;
  }

  if (message.type === "reaction") {
    const allowed = ["❤️", "👍", "😂", "😮", "👏"];
    if (allowed.includes(message.emoji)) broadcast(room, { type: "reaction", emoji: message.emoji, nickname: member.nickname });
  }
}

server.on("upgrade", (request, socket, head) => {
  const pathname = new URL(request.url, "http://localhost").pathname;
  if (pathname !== "/ws") {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit("connection", ws, request));
});

wss.on("connection", (ws) => {
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  ws.on("message", (raw) => handleMessage(ws, raw));
  ws.on("close", () => {
    const room = rooms.get(ws.roomId);
    if (!room || !ws.memberId) return;
    const member = room.members.get(ws.memberId);
    room.members.delete(ws.memberId);
    if (room.members.size === 0) rooms.delete(room.id);
    else {
      broadcast(room, { type: "member-left", nickname: member?.nickname || "访客", count: room.members.size });
      broadcast(room, { type: "presence", count: room.members.size });
    }
  });
  ws.on("error", () => {});
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_MS);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Together Watch server listening on :${PORT}`);
});

process.on("SIGTERM", () => {
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1001, "Server shutting down");
  server.close(() => process.exit(0));
});