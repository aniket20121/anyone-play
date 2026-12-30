# Anyone Play — Zero-Budget (₹0) Architecture & Hosting Guide

Har cheez ko **₹0 kharch** me build aur run karne ka complete blueprint:

| Component | Paid Option (Avoided) | ₹0 Free Alternative Used |
|---|---|---|
| **Voice Audio** | Agora / ZEGOCLOUD paid minutes | Browser **WebRTC Mesh + Native DSP** (`echoCancellation`, `noiseSuppression`, `autoGainControl`) |
| **NAT Traversal (STUN/TURN)** | Twilio TURN | Free STUN (`stun.l.google.com`, `stun.cloudflare.com`) + **Self-hosted `coturn`** (Oracle Cloud Always Free) ya Metered Free Tier |
| **Auth & Security** | Auth0 / Firebase Paid | Built-in Node `crypto.scryptSync` + HMAC-SHA256 tokens (`src/auth.js`) + Owner Admin Key |
| **Database** | Managed Cloud DB | File-backed JSON (`data/store.json`) -> Next step: Node 22+ built-in `node:sqlite` (₹0) |
| **HTTPS Live Testing** | Paid Domain/SSL | `cloudflared tunnel --url http://localhost:3000` (instant free HTTPS link for mobile WebRTC mic!) |
| **Production Hosting** | AWS EC2 / Paid VPS | **Render Free Tier / Koyeb / Fly.io / Oracle Cloud Always Free** (`Dockerfile` included) |

## Instant Free HTTPS URL (Friends ke saath Mobile Mic Test ke liye)
Mobile browsers sirf `https://` par microphone allow karte hain. Apne Mac par free Cloudflare Tunnel chalayein:
```bash
cloudflared tunnel --url http://localhost:3000
```
Ye bina kisi account ya paise ke aapko turant ek `https://...trycloudflare.com` URL de dega jise aapke friends mobile par khol kar live voice chat aur saare 5 games khel sakte hain!

## Owner Control Panel Unlock
- Dedicated `/admin` portal par Owner username (`admin`) aur aapke set kiye gaye password (ya `OWNER_ADMIN_KEY` env var) se login karein.
- Bina Owner authentication ke koi bhi player `/api/admin/*` endpoints access nahi kar sakta.
