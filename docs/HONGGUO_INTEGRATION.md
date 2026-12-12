# Hongguo player and two-person room integration

## Goal

Use the independently maintained `kyrqon/hongguo-web` project as the short-drama catalog/player foundation and keep this repository responsible for two-person rooms, presence, chat, reactions, and synchronized playback controls.

This branch is an integration work area. It does not change `main`, deploy Cloudflare resources, or enable paid infrastructure.

## Verified project boundary

- `kyrqon/hongguo-web` is a React/Vite frontend plus a separate Node.js API.
- Its API owns catalog, episode, account/history, and playback-provider operations.
- The current `together-watch` production entry is a Cloudflare Worker with Durable Objects. It handles WebSocket rooms and static assets; it is not a Node.js/FFmpeg host.
- The two applications therefore cannot be combined by copying the player page or placing the Node API inside the Worker.

## Target topology

```text
Browser A ─┬─ Hongguo web UI + authorized provider API
           └─ Together Watch WebSocket ─┐
                                        ├─ one room state (max 2 members)
Browser B ─┬─ Hongguo web UI + authorized provider API
           └─ Together Watch WebSocket ─┘
```

The short-drama service supplies catalog/episode metadata and a playback URL only where the provider permits it. The room service never fetches, proxies, decrypts, or stores video bytes.

## Playback event contract

The room protocol should evolve from a plain media URL to a stable media identity:

- `media`: `provider`, `dramaId`, `episodeId`, optional display title, and an authorized playback reference where permitted.
- `playback`: `mediaKey`, `paused`, `currentTime`, `playbackRate`, `sequence`, and server timestamp.
- `episode-change`: stable drama and episode IDs plus the sender's current playback state.
- `chat` and `reaction`: retain the existing two-person room behavior.

Do not broadcast account cookies, device identifiers, provider signatures, content keys, or other credentials. Prefer stable episode IDs and let each participant's browser obtain its own permitted playback session from the provider service.

## Synchronization behavior

1. The room host selects a drama/episode; both clients resolve that stable episode ID through their own authorized API session.
2. A client reports play, pause, seek, and rate changes to the room.
3. The other client applies the state, correcting drift only when it exceeds a small threshold.
4. Ignore stale events using the monotonic sequence number; avoid echoing remotely applied events back to the room.
5. If a participant cannot resolve or play the selected episode, show a local error without breaking room chat or the other participant's player.

## Deployment gate

No paid Cloudflare Container, third-party paid host, or production deployment is authorized by this branch.

Before enabling a real provider backend, confirm a lawful and documented source/API authorization and select a Node.js hosting target. The public project documentation describes an anonymous-device provider integration and protected-stream processing; its code license is not a license to redistribute the catalog or bypass platform access controls. Do not port private signing, credential extraction, DRM/CENC decryption, or access-control circumvention.

Until a permitted backend is available, keep a clearly labeled fallback for user-supplied video URLs that the user has the right to play. Do not present the fallback as Red Fruit catalog integration.

## Acceptance checks

- Existing room creation/join, two-member limit, chat, reactions, and presence continue to work.
- Selecting an episode updates both clients to the same stable episode ID.
- Play, pause, seek, and playback-rate changes synchronize without feedback loops.
- A failed episode request on one client does not disconnect the room.
- No provider secrets or video bytes pass through the room Durable Object.
- Mobile browser layout and autoplay restrictions are handled with an explicit tap-to-play fallback.
