import { DurableObject } from "cloudflare:workers";

function makeRoomId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("WebSocket upgrade required", { status: 426 });
      }
      const requestedRoom = url.searchParams.get("room")?.toUpperCase() || "";
      const isNewRoom = !requestedRoom;
      const roomId = requestedRoom || makeRoomId();
      if (!/^[A-F0-9]{12}$/.test(roomId)) {
        return new Response("Invalid room id", { status: 400 });
      }
      const room = env.ROOMS.get(env.ROOMS.idFromName(roomId));
      const target = new URL(request.url);
      target.searchParams.set("room", roomId);
      target.searchParams.set("new", isNewRoom ? "1" : "0");
      const headers = new Headers(request.headers);
      headers.set("x-room-id", roomId);
      return room.fetch(new Request(target, { method: "GET", headers }));
    }
    return env.ASSETS.fetch(request);
  }
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket upgrade required", { status: 426 });
    }
    const url = new URL(request.url);
    const roomId = url.searchParams.get("room") || "";
    const isNewRoom = url.searchParams.get("new") === "1";
    if (!/^[A-F0-9]{12}$/.test(roomId)) {
      return new Response("Invalid room id", { status: 400 });
    }

    const exists = await this.ctx.storage.get("active");
    if (isNewRoom) {
      if (exists) return new Response("Room already exists", { status: 409 });
      await this.ctx.storage.put("active", true);
    } else if (!exists) {
      return new Response(JSON.stringify({ type: "error", code: "ROOM_NOT_FOUND", message: "房间不存在或已关闭" }), {
        status: 404,
        headers: { "content-type": "application/json; charset=utf-8" }
      });
    }

    const sockets = this.ctx.getWebSockets();
    if (sockets.length >= 2) {
      return new Response(JSON.stringify({ type: "error", code: "ROOM_FULL", message: "房间已满，每个房间最多两人" }), {
        status: 409,
        headers: { "content-type": "application/json; charset=utf-8" }
      });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), nickname: "", lastChatAt: 0 });

    const playback = await this.ctx.storage.get("playback") || {
      paused: true, currentTime: 0, playbackRate: 1, changedAt: Date.now()
    };
    const mediaUrl = await this.ctx.storage.get("mediaUrl") || "";

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    let message;
    try { message = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)); }
    catch {
      ws.send(JSON.stringify({ type: "error", code: "BAD_JSON", message: "消息格式错误" }));
      return;
    }
    if (!message || typeof message.type !== "string") return;

    let member = ws.deserializeAttachment() || { id: crypto.randomUUID(), nickname: "", lastChatAt: 0 };
    if (message.type === "join") {
      if (member.nickname) {
        ws.send(JSON.stringify({ type: "error", code: "ALREADY_JOINED", message: "当前连接已经加入房间" }));
        return;
      }
      const sockets = this.ctx.getWebSockets();
      if (sockets.length > 2) {
        ws.send(JSON.stringify({ type: "error", code: "ROOM_FULL", message: "房间已满，每个房间最多两人" }));
        ws.close(1008, "Room full");
        return;
      }
      member.nickname = String(message.nickname || "访客").trim().slice(0, 24) || "访客";
      ws.serializeAttachment(member);
      const roomId = new URL(this.ctx.getWebSockets()[0] ? "https://room.invalid" : "https://room.invalid").pathname;
      const playback = await this.ctx.storage.get("playback") || {
        paused: true, currentTime: 0, playbackRate: 1, changedAt: Date.now()
      };
      const mediaUrl = await this.ctx.storage.get("mediaUrl") || "";
      const current = this.ctx.getWebSockets();
      const members = current.map((socket) => {
        const data = socket.deserializeAttachment() || {};
        return { id: data.id, nickname: data.nickname || "访客" };
      });
      ws.send(JSON.stringify({ type: "joined", memberId: member.id, roomId: this.env.ROOM_ID || "", isHost: current.length === 1 }));
      ws.send(JSON.stringify({ type: "room-state", roomId: this.env.ROOM_ID || "", members, playback, mediaUrl, updatedAt: Date.now() }));
      this.broadcast({ type: "presence", count: current.length }, ws);
      return;
    }

    if (!member.nickname) return;
    if (message.type === "playback") {
      const currentTime = Number(message.currentTime);
      const playbackRate = Number(message.playbackRate);
      if (!Number.isFinite(currentTime) || currentTime < 0 || currentTime > 86400) return;
      if (!Number.isFinite(playbackRate) || playbackRate < 0.5 || playbackRate > 2) return;
      const playback = { paused: Boolean(message.paused), currentTime, playbackRate, changedAt: Date.now() };
      await this.ctx.storage.put("playback", playback);
      this.broadcast({ type: "playback", playback }, ws);
      return;
    }
    if (message.type === "media") {
      if (!this.validMediaUrl(message.url)) {
        ws.send(JSON.stringify({ type: "error", code: "INVALID_MEDIA_URL", message: "请提供有效的 HTTP 或 HTTPS 视频直链" }));
        return;
      }
      const playback = { paused: true, currentTime: 0, playbackRate: 1, changedAt: Date.now() };
      await this.ctx.storage.put("mediaUrl", message.url);
      await this.ctx.storage.put("playback", playback);
      this.broadcast({ type: "media", url: message.url, playback });
      return;
    }
    if (message.type === "chat") {
      const now = Date.now();
      if (now - member.lastChatAt < 650) return;
      const text = String(message.text || "").trim().slice(0, 300);
      if (!text) return;
      member.lastChatAt = now;
      ws.serializeAttachment(member);
      this.broadcast({ type: "chat", item: { id: crypto.randomUUID(), nickname: member.nickname, text, sentAt: now } });
      return;
    }
    if (message.type === "reaction") {
      if (["❤️", "👍", "😂", "😮", "👏"].includes(message.emoji)) {
        this.broadcast({ type: "reaction", emoji: message.emoji, nickname: member.nickname });
      }
    }
  }

  webSocketClose(ws) {
    const member = ws.deserializeAttachment() || {};
    const sockets = this.ctx.getWebSockets();
    if (sockets.length <= 1) {
      this.ctx.storage.deleteAll();
    } else {
      this.broadcast({ type: "member-left", nickname: member.nickname || "访客", count: sockets.length - 1 });
      this.broadcast({ type: "presence", count: sockets.length - 1 });
    }
  }

  webSocketError() {}

  broadcast(payload, except = null) {
    const encoded = JSON.stringify(payload);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket !== except) {
        try { socket.send(encoded); } catch {}
      }
    }
  }

  validMediaUrl(value) {
    if (typeof value !== "string" || value.length > 2048) return false;
    try {
      const url = new URL(value);
      return (url.protocol === "https:" || url.protocol === "http:") &&
        !["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    } catch { return false; }
  }
}
