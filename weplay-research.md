# WePlay Research Report — Project: Anyone Play

**Date:** 2026-12-30  
**Target App Studied:** WePlay (Party Game & Chat by WEJOY Pte. Ltd.)

---

## 1. WePlay Kaise Kaam Karta Hai (Core Concept & Gameplay Loop)

WePlay ek **voice-first social party gaming platform** hai jo casual multiplayer mini-games ko real-time voice chat rooms aur social networking ke saath combine karta hai.

### Core User Flow
1. **Profile & 3D Avatar:** Users apna profile aur customizable 3D avatar (face pinching, outfits, accessories) banate hain.
2. **Entry Modes:**
   - **Quick Match:** Kisi bhi game mode (e.g., *Space Werewolf*, *Mic Grab*, *Who's the Spy*, *Draw & Guess*) par tap karke turant open lobby me match ho jana.
   - **Voice Rooms / Party Lobbies:** Live voice chat rooms join ya host karna — yahan log sirf baat karne, music sunne, ya mini-games khelne ke liye ikattha hote hain.
   - **Friends / Party Up:** Friends ko private ya public room me invite karna.
3. **Live Voice Interaction:** Har game aur room ke andar real-time voice chat (mic grab / open mic / push-to-talk / seat-based mic queue) core mechanic hota hai.
4. **Social Economy & Retention:** Virtual coins/diamonds, gifts, room hosts ko support, profile customization, aur community *Moments* feed.

### Popular Games & Modes
- **Space Werewolf (WeParty):** Social deduction game (4–12 players; Crewmates tasks karte hain, Impostors sabotage/eliminate karte hain, aur emergency meetings me voice debate + voting hoti hai).
- **Mic Grab:** Fast-paced music/karaoke race — screen par word/lyric cue aata hai, jo player pehle mic grab karta hai wo us word wala gaana gaata hai.
- **Who's the Spy:** Word-bluffing party game — civilians ko ek secret word milta hai aur spy ko thoda alag/related word; turn-by-turn clues aur voice voting se spy pakda jata hai.
- **Draw & Guess:** Ek player prompt draw karta hai, baaki players real-time me guess karte hain.

---

## 2. Search & Discovery / Matchmaking Engine Kaise Kaam Karta Hai

WePlay me "search" aur player-to-room matching teen layers par kaam karta hai:

1. **Exact ID Lookup (Room ID & User ID / UID):**
   - **Room Search:** Lounge/Rooms screen ke search bar me exact **Room ID / Code** daalkar user seedha us specific voice ya game room me jump kar sakta hai.
   - **Friend/User Search:** *Add Friends* me unique **WePlay UID** search karke profile milta hai (one-way add + mutual add-back model).
2. **Filtered Room Discovery & Feed Ranking:**
   - Voice rooms aur game lobbies ko **category/game mode**, **language/region**, **tags**, aur **active occupancy** ke basis par filter aur browse kiya jata hai.
   - Discovery feed aur *Moments* tab active rooms aur community posts ko surface karte hain jahan se users directly profile ya room join kar sakte hain.
3. **Real-Time Matchmaking Queue:**
   - *Quick Play / Match* dabane par matchmaking service player ko region, selected game mode, aur open seat availability ke hisaab se active lobby me assign karti hai (low-wait room filling).

---

## 3. Technical Architecture & Game Engine Stack (High-Level)

WePlay proprietary app hai, isliye iska exact internal source code public nahi hai, lekin industry analysis aur app behavior ke hisaab se is tarah ke platforms ka architecture 3 main layers me divided hota hai:

1. **Client & Rendering Layer:**
   - Native / cross-platform social shell (UI, feed, chat, store, rooms) ke saath embedded **lightweight 2D/3D mini-game engines** (jaise **Cocos Creator** lightweight 2D/instant board games ke liye aur **Unity** richer 3D/avatar ya complex games ke liye).
   - Mini-games modular/hot-loadable bundles ke roop me load hote hain taaki har naye game par poora app update na karna pade.
2. **Real-Time Voice (RTC) Layer:**
   - Ultra-low-latency multi-user VoIP (e.g., **TRTC / Agora / ZEGOCLOUD / WebRTC SFU** style infrastructure) jo Echo Cancellation (AEC), Noise Suppression (ANS), mic-seat routing, aur spatial audio handle karta hai.
   - Voice channel game-state server se decoupled rehta hai taaki game sync me slight lag aaye tab bhi voice chat smooth chale.
3. **Multiplayer State Sync & Backend Layer:**
   - **WebSockets / low-latency custom protocols** turn states, voting, drawing strokes, aur player positions sync karte hain (network culling ke saath sirf relevant room participants ko updates bheje jaate hain).
   - **Backend Microservices + In-Memory State (Redis):** Room lifecycle, matchmaking queues, UID/Room ID indexing, social graph, aur virtual economy manage karte hain.

---

## 4. "Anyone Play" Project Ke Liye Key Takeaways

Agar hum **Anyone Play** ko WePlay jaisa modern social party game platform banana chahte hain, toh MVP ke liye ye 4 core pillars zaroori honge:
1. **Room & Matchmaking Engine:** Room ID search + Quick Match queue + Category/Language filters.
2. **Real-Time Voice Layer:** Low-latency voice rooms with mic seats / mute / host controls (WebRTC / Agora / LiveKit / ZEGOCLOUD).
3. **Real-Time Game State Sync:** WebSockets / Realtime DB se turn-based & deduction game loops (*Who's the Spy*, *Draw & Guess*, *Mic Grab*, etc.).
4. **Social Identity:** User ID (UID) search, friends system, aur customizable avatars.
