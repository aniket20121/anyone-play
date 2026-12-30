# Anyone Play

Self-hosted voice-first social party game platform inspired by WePlay — built with full owner control over rooms, voice chat, mini-games, economy, gifts, and rewards.

## Login Gate
The game link opens a **login page first** — the game itself is accessible only after login. New players use **Create Account** (display name, unique username, password + confirm password, min 8 characters; passwords are scrypt-hashed) and get an `AP-xxxx` ID; existing players log in with username + password. Sessions persist across reloads; logout is in Profile. Game APIs and socket joins reject unauthenticated/guest access. Old guest IDs without a username/password can no longer enter — create an account instead. Email/OTP verification is a future option (needs an email service); account verification today is confirm-password + activation. Owner admin stays separate at `/admin`.

## Features Included in Base Build
- **Live Voice Rooms & 8-Seat Stage:** Self-hosted WebRTC mesh audio + Socket.IO signaling + mic mute/unmute + speaking glow indicator.
- **10 Playable Multiplayer Mini-Games:**
  1. **Who's the Spy (`spy`)** — Private word assignment, clue round, voting, and coin rewards.
  2. **Space Werewolf (`werewolf`)** — Crewmate vs Impostor roles, ship tasks, eliminations, emergency meetings, and voting.
  3. **Mic Grab (`micgrab`)** — Lyric prompt race, grab-the-mic buzzer, and audience voting.
  4. **Draw & Guess (`draw`)** — Live synced HTML5 Canvas drawing + real-time chat guess matching.
  5. **Truth or Dare (`truthdare`)** — Spin wheel, truth/dare prompts, host pass/skip.
  6. **Word Chain (`wordchain`)** — Last-letter word chain race, first to 3 words wins.
  7. **Quick Ludo (`ludo`)** — 2–4 player dice race to step 20.
  8. **Emoji Quiz (`emojiquiz`)** — Guess the movie/song from emojis in chat.
  9. **Bestie Match (`bestie`)** — Pair vibe-match questions.
  10. **Lucky Spin (`luckywheel`)** — Spin wheel prizes.
- **Search & Matchmaking Engine:** Search rooms by Room ID / title / tags, filter by mode & language, Quick Match queue, and User UID (`AP-xxxx`) search + friends + Moments feed.
- **Gift & Reward Economy:** Coins, Diamonds, animated room gift banners, 7-day daily streak, daily challenges, coin shop (UPI reference + admin approval), and win rewards.
- **Owner Control Panel:** Edit signup bonus, daily reward, win reward, host diamond split %, add/update gifts, and grant user coins directly from the app UI.

## Run Locally
```bash
npm install
npm start
```
Open `http://localhost:3000`.

## Self-Hosting Later
Deploy directly to any Node.js host (Render, Railway, Fly.io, or VPS) with `npm start` (`PORT` env supported). For production internet voice chat behind strict NATs, add a TURN server to `RTCPeerConnection` `iceServers` in `public/js/app.js`.
