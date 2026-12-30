# Anyone Play — 20 Creative Ideas & Feature Expansion Blueprint

> **Goal:** Make **Anyone Play** a vibrant, girlish-chic, viral WePlay-grade social party platform at **₹0 cost**.

## Implemented Live Right Now (15 Ideas Coded & Active)
1. **Sakura Glassmorphic Girlish-Vibrant UI (`🌸 Sakura / 🌙 Midnight`)** — Frosted rose-glass cards, sakura pink & lavender gradients, soft rounded typography, plus live theme switcher (`public/styles.css`).
2. **Room Mood Backgrounds** — Host switches live room ambiance (`🌸 Sakura`, `💜 Lavender`, `⚡ Neon`, `✨ Starlight`) via `room:theme`.
3. **Live Speaking Equalizer Bars** — Animated 3-bar equalizer (`eq-bars`) on active speakers' voice seats.
4. **Floating Live Emoji Reactions (`💖`, `🌸`, `👑`)** — Real-time floating hearts & sparkles drifting across the stage (`room:react`).
5. **Raise Hand / Mic Queue (`✋`)** — Audience members request a mic seat cleanly without interrupting (`room:raise-hand`).
6. **One-Tap Room Invite Link (`🔗` / `?room=XXXX`)** — Copyable URL that auto-joins friends straight into your room.
7. **New Mini-Game #8: 🎬 Emoji Quiz (`emojiquiz`)** — Emoji puzzles with live chat auto-win & coin rewards.
8. **New Mini-Game #9: 💖 Bestie Match (`bestie`)** — 3 rapid-fire compatibility questions calculating match % between two players.
9. **New Mini-Game #10: 🎡 Lucky Spin Wheel (`luckywheel`)** — Instant spin prizes (`+25`, `+50`, `+100` coins, Rose Gift, Dare).
10. **Girlish Cute Gift Catalog Additions** — Added `🦋 Crystal Butterfly (75)`, `🧸 Plush Teddy (150)`, `💍 Diamond Ring (2000)`, `🦄 Rainbow Unicorn (3500)`.
11. **Global Luxury Gift Marquee (`global:marquee`)** — Top-of-screen broadcast across ALL rooms when someone sends a `2000+` coin luxury gift.
12. **Unlockable Profile Title Badges** — `🌸 Rose Queen Title` & `🦋 Social Butterfly Title` in Shop (`SHOP_ITEMS`), displayed on header & voice seats.
13. **Sakura & Lavender Cosmetics** — `Sakura Blossom Frame` (`150 🪙`) & `Lavender Dream Bubble` (`350 🪙`).
14. **Promo Redeem Code System (`/api/rewards/redeem`)** — Players redeem codes (`ANYONE50`, `QUEEN100`); Owner creates new promo codes in `/admin`.
15. **Cute Avatar Dress-Up Picker** — `🌸`, `🦋`, `🎀`, `💖`, `👑`, `🦄`, `🍓`, `🧚‍♀️`, `🎧`, `✨` in Profile.

## Next Wave Ideas (Ready for Phase 5 — Ideas 16–20)
16. **Couple / CP Space & Bestie Badge Pairing:** Mutual Bestie/CP link on both profiles with shared heart streak & special room entrance.
17. **Club / Family Guilds (Clans):** Create a Girl Gang / Squad Club (`max 30 members`), club chat, and weekly Club Gift Wars leaderboard.
18. **Live Karaoke Lyric Sync for Mic Grab:** Scrolling synchronized lyrics + pitch/applause meter.
19. **Voice Changer Filters (Web Audio API `₹0`):** Cute Chipmunk, Robot, Deep Bass, and Echo filters locally in browser before sending WebRTC audio.
20. **Cloud SQLite (`Turso` Free Tier) Sync:** Migrate `node:sqlite` local file to free Turso LibSQL URL so Render free-tier redeploys never reset user coins or accounts.
