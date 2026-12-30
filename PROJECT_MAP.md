# Anyone Play — Master Project Map & AI Handoff Guide

> **Purpose:** Agar aap naye AI assistant ya developer ko is project par aage kaam dena chahte hain, toh bas ye `PROJECT_MAP.md` padhne ko dein. Isme poora codebase map, Drive IDs, Socket/REST contracts, current status, aur next-step roadmap documented hai.

---

## 1. Project Identity
- **Project Name:** Anyone Play
- **Goal:** Self-hosted, **₹0 budget** WePlay-inspired voice-first social party gaming platform (live voice rooms + multiplayer mini-games + gift/coin economy + full owner control).
- **Local Directory:** `/Users/aniketbhati/.gemini/antigravity/scratch/anyone-play`
- **Google Drive Root Folder (`anyone play`):** `1yytYQPprDTUGzn4dgKqYlf_y86izc-Wd`
  - Link: https://drive.google.com/drive/folders/1yytYQPprDTUGzn4dgKqYlf_y86izc-Wd
- **Runtime:** Node.js (`v26.5.1` ESM), Express, Socket.IO, Browser WebRTC Mesh

---

## 2. Complete File & Google Drive Map

| Local Path | Drive File / Folder ID | Role & Responsibilities |
|---|---|---|
| `PROJECT_MAP.md` | `11CMcmtNGYPlZ6SyZer3Z68QnPewZIZdR` | Master architecture map & AI handoff guide |
| `IDEAS_ROADMAP.md` | *(in repo & Drive)* | 20 Creative Ideas list (15 built live + 5 next-wave ideas) |
| `README.md` | `1D9aeNiqSlAZRcT6f9Uq0EU_SGniKeP1P` | Local run instructions (`npm start`) |
| `ZERO_BUDGET_GUIDE.md` | `1e_ATeDxSBdSQOouYImi03zSeJB1oKvPN` | ₹0 stack choices, Cloudflare Tunnel HTTPS, free TURN/hosting |
| `weplay-research.md` | `13dvTH2wzeJ7rQHTxm8_Sa5KJzt6nerCi` | Initial WePlay gameplay, search & architecture research |
| `package.json` | `1h_tk9srW4sY0w-EgEhQ13p60N8NlFyWN` | Dependencies: `express`, `socket.io`, `cors` |
| `package-lock.json` | `1Yuccarg3V7D-pZJ0w6qnLkZw25aIXlIx` | Locked dependency tree |
| `Dockerfile` | `1Vud636673_H0e944R3gOosicSODW5gZ9` | Production container build with healthcheck |
| `render.yaml` | `1iQ6e7s2DRbAxM0gO7rrzLgZOs43iocvY` | One-click ₹0 Render Free Tier deployment blueprint |
| `.env.example` | `1z0TlWL837MTnRbaOGZGJ-iuBEOJeD0zw` | Production env vars template (`PORT`, `SESSION_SECRET`, `OWNER_USERNAME`, `TURN_*`) |
| `.gitignore` | `1-zd8BkIbuVcM2UkJDmnsvXF4Ify8dcfg` | Ignores `node_modules/`, `data/`, `.DS_Store` |
| `server.js` | `1YdMUBUwFKi7oMIyluxDDjr1eB02wtWoV` | Entrypoint: Express static + REST + Socket.IO rooms, WebRTC signaling, game events |
| `src/` *(folder)* | `1albNU27GNV-oK6Ym8xIbDBeEllV7dkFf` | Backend modules |
| `src/store.js` | `10DWi-IcSx1ZZj1xi1R3xH0m5Tx5AvuJX` | Node native `node:sqlite` WAL persistence (`data/anyone-play.db`), gifts, word banks, `getIceServers()`, `getPublicSettings()` |
| `src/auth.js` | `1dnCe0f536tR8zXle-dLqMOF35QGRnxwz` | Built-in `scryptSync` password hashing, HMAC session tokens, Owner auth |
| `src/games/` *(folder)* | `10_sC1_mQRthu-En5riIlGj0cZ01zIjmc` | Game engines |
| `src/games/engine.js` | `1rZPzl05imSySLSrAxmyreEhfhZ18dB_o` | Room model, 8 voice seats, `GAME_MODES` (`voice`, `spy`, `draw`, `micgrab`, `werewolf`, `truthdare`, `wordchain`, `ludo`), win rewards |
| `src/routes/` *(folder)* | `1UiLbMD_WKw8UXsXy0phFWTJi1v3ziZxj` | HTTP API routes |
| `src/routes/api.js` | `1G6XPGhqJL98UuQ3hBfRRVQu8yOJ7heW1` | Auth, RTC config, room search, quick match, friends, moments, rewards, protected `/api/admin/*` |
| `public/` *(folder)* | `1hGVa9Dwko_qHUB6okk-30m-6blgT-4Lv` | Frontend static assets |
| `public/index.html` | `192pvolxGKlYySdy5oIxhS6NzutpeCIdE` | Mobile-first player SPA shell (`Party`, `Social`, `Profile` tabs + Live Room + Tiered Gift Drawer + Auth/Seat Modals) |
| `public/admin.html` | `1lsQGenAf2l7cEAy6DLJfGd0swoqt7uGH` | Separate Owner-Only Admin Login & Command Center (`/admin`) |
| `public/manifest.json` | `1LpU5kLw0QEFs9ls7venxZSC3kx5lHJSA` | PWA manifest for mobile Home Screen install |
| `public/styles.css` | `1b720MsNy6JnojbvEDt8o04-4eOu2FGg_` | Dark neon party theme, voice glow, 2D ship map, luxury gift animation |
| `public/js/` *(folder)* | `1lb2sw9AwmUJ7_CYASt_qw2PF6hoDrAUC` | Client JS modules |
| `public/js/app.js` | `1Q7OlHBM_9padpYnQE8GzC4-3j01P_MOO` | Socket.IO client, WebRTC mesh + DSP + PTT, tiered gift drawer, seat action sheet, auth modal, social |
| `public/js/admin.js` | `1LeU0ApkADaLHZ8Vqjs4SRF4-vhhqFCuR` | Separate `/admin` login, live telemetry, online users, create ID, coin/point/gift dispatch, gift ledger |
| `public/js/games.js` | `1Yy5e-OJIs8k6QRWgBZFJ8OlAeOzgEJxp` | Renders all 7 mini-games + 2D Space Werewolf map + Draw & Guess color canvas + Word Chain + Ludo |

---

## 3. Architecture & Contracts

```mermaid
flowchart TD
    UI["Client SPA (public/index.html + app.js + games.js)"]
    API["REST API (/api/* in src/routes/api.js)"]
    WS["Socket.IO (server.js)"]
    ENG["Game & Seat Engine (src/games/engine.js)"]
    AUTH["Auth & Admin Key (src/auth.js)"]
    DB["Persistence (src/store.js -> data/store.json)"]
    RTC["Browser WebRTC Mesh (STUN/TURN via /api/rtc/config)"]

    UI -->|HTTP JSON| API
    UI <-->|Real-time Events| WS
    UI <-->|Peer Audio| RTC
    API --> AUTH
    API --> DB
    WS --> ENG
    ENG --> DB
```

### Key REST Endpoints (`/api/...`)
- `GET /api/health` — Server status, active rooms, total users
- `GET /api/rtc/config` — Returns `iceServers` (Google + Cloudflare STUN + optional TURN)
- `POST /api/auth/session` — Resume a registered account session only (login gate; no guest IDs are created)
- `POST /api/auth/register` & `POST /api/auth/login` — Password-based accounts (`scryptSync`)
- `GET /api/rooms?q=&mode=&language=` — Room ID / title / tag search + filters
- `POST /api/rooms` & `POST /api/matchmaking/quick` — Create room or Quick Match
- `GET /api/users?q=`, `POST /api/friends/add`, `POST /api/friends/accept` — UID search & friends
- `GET/POST /api/moments`, `GET /api/rewards/status/:uid`, `POST /api/rewards/daily` (7-day streak: 25→175 coins), `GET /api/gifts`
- `GET /api/challenges/:uid`, `POST /api/challenges/claim` — Daily challenges for Points & Coins
- `GET /api/shop/packs`, `POST /api/shop/buy` — Coin purchase store + UPI order submission
- `GET /api/leaderboards` — Live Top Charm, Top Gifters, Top Levels & Hot Rooms rankings
- `POST /api/wallet/convert-diamonds`, `POST /api/wallet/payout`, `GET /api/wallet/payouts/:uid` — Diamond->Coin exchange & UPI payout requests
- `GET /api/shop/items`, `POST /api/shop/unlock-item` — VIP Entry Banner, Neon Avatar Frames, Chat Bubble Colors
- `GET /api/dm/:uid/:peerUid`, `POST /api/dm/send` — 1-on-1 Friends DM & Room Invites
- **Owner-Locked (`/api/admin/*`, requires Owner login `/api/admin/login` or `x-admin-key`):**
  - `POST /api/admin/login`, `GET /api/admin/overview`, `POST /api/admin/settings`, `POST/DELETE /api/admin/gifts`, `POST /api/admin/users`, `POST /api/admin/users/:uid/coins`, `POST /api/admin/users/:uid/points`, `POST /api/admin/users/:uid/send-gift`, `POST /api/admin/orders/:orderId/approve|reject`, `POST /api/admin/payouts/:id/approve|reject`

### Key Socket.IO Events (`server.js`)
- **Room & Voice:** `room:join`, `room:leave`, `room:add-bot`, `room:kick`, `seat:take`, `seat:leave`, `seat:mute`, `seat:lock`, `seat:force-mute`, `voice:speaking`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice`, `vip:entry`, `sound:effect`, `room:react`, `room:theme`, `room:raise-hand`, `global:marquee`
- **Chat, DM & Gifts:** `chat:send`, `dm:message`, `gift:send` (`gift:effect`)
- **Games:** `game:start`, `game:secret`, `draw:stroke`, `draw:clear`, `game:spy:clue`, `game:spy:vote`, `game:micgrab:buzz`, `game:micgrab:vote`, `game:werewolf:move`, `game:werewolf:task`, `game:werewolf:kill`, `game:werewolf:meeting`, `game:werewolf:vote`, `game:truthdare:pick`, `game:truthdare:complete`, `game:wordchain:submit`, `game:ludo:roll`, `game:bestie:answer`, `game:wheel:spin`

---

## 4. What Is Already Built (Verified Working)
- [x] **Vibrant Sakura Girlish-Chic Glassmorphic UI (`🌸 Sakura` / `🌙 Midnight` toggle):** Rose-pink/lavender glass cards, animated equalizer bars, floating heart/petal reactions, room mood backgrounds (`sakura`, `lavender`, `neon`, `starlight`), and global luxury gift marquee
- [x] **10 Playable Mini-Games + Voice Lounge:** `Who's the Spy`, `Space Werewolf` (2D ship map), `Mic Grab`, `Draw & Guess` (5-color canvas), `Truth or Dare`, `Word Chain`, `Quick Ludo`, `Emoji Quiz`, `Bestie Match`, `Lucky Spin`
- [x] **Promo Redeem Codes (`ANYONE50`, `QUEEN100`):** Player redeem UI + `/admin` Promo Code creator (`POST /api/admin/promos`)
- [x] **Cute Cosmetics & Gifts:** `Sakura Rose`, `Pink Bouquet`, `Crystal Butterfly`, `Plush Teddy`, `Diamond Ring`, `Rainbow Unicorn`, `Private Jet`, `Sakura Castle` + `Sakura Frame`, `Lavender Bubble`, `Rose Queen Title`
- [x] Separate Owner-Only Admin Login Portal at `/admin` (live online users count, all IDs table, coin/point grants, gift activity ledger, gift catalog manager, STUN/TURN & reward settings)
- [x] WePlay-style Tiered Gift System (`20` to `10,000` coins: Rose, Bouquet, Love Bird, Gold Mic, Party Crown, Super Car, Private Plane, Royal Castle + `x1/x5/x10` combo + luxury full-screen animations + Charm & Points)
- [x] 8-seat Voice Stage with WebRTC audio, speaking ring detector, DSP (`echoCancellation`, `noiseSuppression`, `autoGainControl`), Push-to-Talk (`PTT`), and Host moderation (`force-mute`, `kick`)
- [x] **7 playable games:** `Who's the Spy`, `Space Werewolf` (interactive 2D ship map), `Mic Grab`, `Draw & Guess` (5-color canvas), `Truth or Dare` (spin wheel), `Word Chain` (`wordchain`), and `Quick Ludo` (`ludo`)
- [x] **Node Native `node:sqlite` (`data/anyone-play.db`, WAL mode):** Crash-safe database persistence with zero external dependencies
- [x] **PWA Installable App (`manifest.json`, `sw.js`, `icon.svg`):** Installable on Android/iOS Home Screen
- [x] Room ID search, UID search, Quick Matchmaking, Friends, Moments feed
- [x] Login gate page (Login + Create Account tabs) — game, APIs and sockets require a registered account; logout in Profile
- [x] Host Seat Moderation Action Sheet (`#modal-seat-action`: Mute, Kick, Lock/Unlock Seat, Send Gift)
- [x] **7-Day Progressive Daily Login Streak:** `25, 50, 75, 100, 125, 150, 175` coins with visual streak calendar
- [x] **Coin Buying Store & Admin Approval:** Coin packs (`500`–`12000` coins, ₹49–₹899), UPI reference order submission, Admin Approve/Reject + Instant Demo toggle
- [x] **Daily Challenges & Player Level System:** Challenges award Points + Coins; Player Level (`Lv. X`) automatically levels up from total gift value (`charm + giftsSentValue`)
- [x] **Live Leaderboards (`#modal-leaderboards`):** Top Charm, Top Gifters, Top Levels, and Hot Rooms
- [x] **Diamond Exchange & Host Payouts:** Convert Diamonds -> Coins + Submit UPI Payout Requests + `/admin` Approve/Reject
- [x] **VIP, Avatar Frames & Chat Bubbles Shop:** Unlock & equip Gold/Neon Frames, VIP Entry Banner, Pink/Gold Chat Bubbles
- [x] **1-on-1 Friends DM & Room Invites (`#modal-dm`):** Real-time friend messaging & one-tap room invites
- [x] **Live Voice Soundboard & Game Turn Timers:** Clap/Laugh/Drum/Alert sound reactions + turn countdown timer
- [x] `Dockerfile`, `render.yaml`, `.env.example`, + `ZERO_BUDGET_GUIDE.md`

---

## 5. Recommended Next Enhancements (Phase 4 — Production Polish, ₹0 Cost)
1. **SFU Voice Scaling (LiveKit Self-Hosted on Oracle Cloud Always Free):** Jab ek room me 8+ simultaneous speakers hon, P2P mesh ki jagah free self-hosted LiveKit SFU lagana.
2. **Public HTTPS Deployment + TURN (`coturn`):** Render/Fly.io/Oracle Cloud par `render.yaml` / `Dockerfile` deploy karke permanent HTTPS domain + free `coturn` connect karna.

---

## 6. Copy-Paste Prompt for Any Next AI
> "We are building **Anyone Play**, a ₹0-budget self-hosted social party game & voice platform. Read `PROJECT_MAP.md` first to understand the complete file map, REST/Socket contracts, and current state. Continue from **Section 5 (Phase 3 Roadmap)** and help me build the next feature while keeping everything ₹0 cost and synced to the `anyone play` Google Drive folder (`1yytYQPprDTUGzn4dgKqYlf_y86izc-Wd`)."


---

## 7. Security Fixes Merged (2026-12-30, Tyson — Admin)
Verified audit fixes merged into latest code: admin takeover via session resume blocked (own-token required, admin claim required), socket impersonation blocked (token verified), uid-trust removed from all mutating APIs including wallet convert/payout, shop unlock, promo redeem and DM send/read (ownership check), malformed socket payload crash fixed, kicked-player cleanup, forged-token/default-secret fixed (set `SESSION_SECRET` in production; render.yaml generates it), economy validation (negative/NaN/self-gift), XSS escaping, WebRTC joiner/mic/PTT fixes, bot game hangs, room lifecycle, IST daily dates, CORS same-origin, auth rate limiting. Test suite: 102-check audit suite + 9 probes + new-endpoint auth tests, isolated throwaway DB. Do not revert these checks when adding features; every new mutating endpoint must verify the caller owns the uid it acts as.
