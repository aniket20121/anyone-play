import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { store, persistStore, getPublicUser, onlineUids, recordDailyAction } from './src/store.js';
import {
  rooms,
  createRoom,
  serializeRoomPublic,
  addSystemMessage,
  startGame,
  rewardWinners,
  getAllParticipantUids,
} from './src/games/engine.js';
import { createApiRouter } from './src/routes/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self)');
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.get('/admin', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});
app.use('/api', createApiRouter(io));

// Seed starter public rooms if empty
function ensureStarterRooms() {
  if (rooms.size > 0) return;
  const owner = store.users['AP-1001'];
  if (!owner) return;
  createRoom({
    title: 'Anyone Play Main Lounge',
    mode: 'voice',
    language: 'Hindi / English',
    tags: ['chill', 'music', 'friends'],
    hostUser: owner,
  });
  createRoom({
    title: "Who's the Spy Arena",
    mode: 'spy',
    language: 'Hindi / English',
    tags: ['spy', 'voice', 'party'],
    hostUser: owner,
  });
}
ensureStarterRooms();

function emitRoomState(room) {
  io.to(room.roomId).emit('room:state', serializeRoomPublic(room));
  io.emit('rooms:updated');
}

function removePlayerFromRoom(room, uid) {
  room.players.delete(uid);
  for (const seat of room.seats) {
    if (seat.uid === uid) {
      seat.uid = null;
      seat.muted = false;
    }
  }
  if (room.hostUid === uid && room.players.size > 0) {
    room.hostUid = room.players.keys().next().value;
  }
}

io.on('connection', (socket) => {
  let activeUid = null;
  let activeRoomId = null;

  const markOnline = (uid) => {
    if (!uid || !store.users[uid]) return;
    activeUid = uid;
    if (!onlineUids.has(uid)) onlineUids.set(uid, new Set());
    onlineUids.get(uid).add(socket.id);
  };

  socket.on('auth:online', ({ uid }) => {
    markOnline(uid);
  });

  socket.on('room:join', ({ roomId, uid }) => {
    const room = rooms.get(String(roomId));
    const user = store.users[uid];
    if (!room || !user) {
      socket.emit('error:toast', 'Room ya User nahi mila.');
      return;
    }
    markOnline(uid);

    if (activeRoomId && activeRoomId !== room.roomId) {
      const prevRoom = rooms.get(activeRoomId);
      if (prevRoom && activeUid) {
        removePlayerFromRoom(prevRoom, activeUid);
        socket.leave(activeRoomId);
        emitRoomState(prevRoom);
      }
    }

    activeUid = uid;
    activeRoomId = room.roomId;
    socket.join(room.roomId);

    room.players.set(uid, {
      uid: user.uid,
      socketId: socket.id,
      name: user.name,
      avatar: user.avatar,
      color: user.color,
    });

    // Auto-seat first joiner or host if seat 0 is open
    if (!room.seats.some((s) => s.uid === uid)) {
      const openSeat = room.seats.find((s) => !s.uid && !s.locked);
      if (openSeat && room.players.size <= 8) {
        openSeat.uid = uid;
      }
    }

    addSystemMessage(room, `${user.avatar} ${user.name} room me join hue.`);
    if (user.hasVipEntry) {
      io.to(room.roomId).emit('vip:entry', { name: user.name, avatar: user.avatar });
    }
    emitRoomState(room);
  });

  socket.on('room:leave', () => {
    if (!activeRoomId || !activeUid) return;
    const room = rooms.get(activeRoomId);
    if (room) {
      removePlayerFromRoom(room, activeUid);
      socket.leave(activeRoomId);
      emitRoomState(room);
    }
    activeRoomId = null;
  });

  // Voice Seats & WebRTC Signaling
  socket.on('seat:take', ({ seatIndex }) => {
    const room = rooms.get(activeRoomId);
    if (!room || !activeUid) return;
    const target = room.seats[seatIndex];
    if (!target || target.locked || target.uid) return;

    for (const s of room.seats) {
      if (s.uid === activeUid) s.uid = null;
    }
    target.uid = activeUid;
    target.muted = false;
    recordDailyAction(store.users[activeUid], 'joinedSeat');
    emitRoomState(room);
  });

  socket.on('seat:leave', () => {
    const room = rooms.get(activeRoomId);
    if (!room || !activeUid) return;
    for (const s of room.seats) {
      if (s.uid === activeUid) {
        s.uid = null;
        s.muted = false;
      }
    }
    emitRoomState(room);
  });

  socket.on('seat:mute', ({ muted }) => {
    const room = rooms.get(activeRoomId);
    if (!room || !activeUid) return;
    const seat = room.seats.find((s) => s.uid === activeUid);
    if (seat) {
      seat.muted = Boolean(muted);
      emitRoomState(room);
    }
  });

  socket.on('seat:lock', ({ seatIndex, locked }) => {
    const room = rooms.get(activeRoomId);
    if (!room || activeUid !== room.hostUid) return;
    const seat = room.seats[seatIndex];
    if (seat) {
      seat.locked = Boolean(locked);
      if (seat.locked) seat.uid = null;
      emitRoomState(room);
    }
  });

  socket.on('seat:force-mute', ({ targetUid }) => {
    const room = rooms.get(activeRoomId);
    if (!room || activeUid !== room.hostUid) return;
    const seat = room.seats.find((s) => s.uid === targetUid);
    if (seat) {
      seat.muted = true;
      const targetPlayer = room.players.get(targetUid);
      if (targetPlayer) {
        io.to(targetPlayer.socketId).emit('voice:force-muted');
      }
      addSystemMessage(room, `🔇 Host ne ${targetUid} ka mic mute kar diya.`);
      emitRoomState(room);
    }
  });

  socket.on('room:kick', ({ targetUid }) => {
    const room = rooms.get(activeRoomId);
    if (!room || activeUid !== room.hostUid || targetUid === activeUid) return;
    const targetPlayer = room.players.get(targetUid);
    if (targetPlayer) {
      io.to(targetPlayer.socketId).emit('room:kicked', 'Host ne aapko room se remove kar diya.');
      io.sockets.sockets.get(targetPlayer.socketId)?.leave(room.roomId);
    }
    room.bots = room.bots.filter((b) => b.uid !== targetUid);
    removePlayerFromRoom(room, targetUid);
    addSystemMessage(room, `🚪 ${targetUid} ko room se remove kiya gaya.`);
    emitRoomState(room);
  });

  socket.on('webrtc:offer', ({ targetSocketId, offer }) => {
    io.to(targetSocketId).emit('webrtc:offer', { fromSocketId: socket.id, offer });
  });

  socket.on('webrtc:answer', ({ targetSocketId, answer }) => {
    io.to(targetSocketId).emit('webrtc:answer', { fromSocketId: socket.id, answer });
  });

  socket.on('webrtc:ice', ({ targetSocketId, candidate }) => {
    io.to(targetSocketId).emit('webrtc:ice', { fromSocketId: socket.id, candidate });
  });

  socket.on('voice:speaking', ({ speaking }) => {
    if (!activeRoomId || !activeUid) return;
    socket.to(activeRoomId).emit('voice:speaking', { uid: activeUid, speaking: Boolean(speaking) });
  });

  // Add practice bot for solo testing
  socket.on('room:add-bot', () => {
    const room = rooms.get(activeRoomId);
    if (!room || activeUid !== room.hostUid) return;
    if (room.bots.length >= 6) return;
    const botIndex = room.bots.length + 1;
    const botUid = `BOT-${room.roomId}-${botIndex}`;
    const avatars = ['🤖', '🦊', '🐼', '🐯', '👽', '🦄'];
    const bot = {
      uid: botUid,
      name: `Bot ${botIndex}`,
      avatar: avatars[(botIndex - 1) % avatars.length],
      color: '#10b981',
    };
    room.bots.push(bot);
    const openSeat = room.seats.find((s) => !s.uid && !s.locked);
    if (openSeat) openSeat.uid = botUid;
    addSystemMessage(room, `${bot.avatar} ${bot.name} (Practice Bot) room me add hua.`);
    emitRoomState(room);
  });

  // Chat + Draw & Guess checking
  socket.on('chat:send', ({ text }) => {
    const room = rooms.get(activeRoomId);
    const user = store.users[activeUid];
    if (!room || !user) return;
    const cleanText = String(text || '').trim().slice(0, 200);
    if (!cleanText) return;

    // Check Draw & Guess auto-match
    if (
      room.game.mode === 'draw' &&
      room.game.status === 'active' &&
      room.game.drawData &&
      activeUid !== room.game.drawData.drawerUid
    ) {
      const targetWord = room.game.drawData.word.toLowerCase();
      if (cleanText.toLowerCase() === targetWord) {
        if (!room.game.drawData.guessedUids.includes(activeUid)) {
          room.game.drawData.guessedUids.push(activeUid);
          room.game.drawData.scores[activeUid] = (room.game.drawData.scores[activeUid] || 0) + 100;
          room.game.drawData.scores[room.game.drawData.drawerUid] =
            (room.game.drawData.scores[room.game.drawData.drawerUid] || 0) + 50;
          const reward = rewardWinners([activeUid, room.game.drawData.drawerUid]);
          room.game.status = 'ended';
          room.game.phase = 'ended';
          room.game.winner = `${user.name} ne sahi guess kiya! (+${reward} coins)`;
          addSystemMessage(room, `🎉 ${user.name} ne sahi word "${room.game.drawData.word}" guess kar liya!`);
          io.to(socket.id).emit('user:updated', getPublicUser(user));
          emitRoomState(room);
          return;
        }
      }
    }

    // Check Emoji Quiz auto-match
    if (room.game.mode === 'emojiquiz' && room.game.status === 'active' && room.game.emojiQuizData) {
      if (cleanText.toLowerCase() === room.game.emojiQuizData.answer.toLowerCase()) {
        const reward = rewardWinners([activeUid]);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `🎬 ${user.name} ne sahi jawab "${room.game.emojiQuizData.answer}" diya! (+${reward} coins)`;
        addSystemMessage(room, `🎉 ${user.name} ne Emoji Quiz jeet liya!`);
        io.to(socket.id).emit('user:updated', getPublicUser(user));
        emitRoomState(room);
        return;
      }
    }

    const msg = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'user',
      uid: user.uid,
      name: user.name,
      avatar: user.avatar,
      bubble: user.activeBubble || null,
      text: cleanText,
      ts: Date.now(),
    };
    room.chat.push(msg);
    if (room.chat.length > 80) room.chat.shift();
    io.to(room.roomId).emit('chat:message', msg);
  });

  // Live Voice Soundboard Reactions & Floating Emojis & Room Moods
  socket.on('sound:effect', ({ soundId }) => {
    const room = rooms.get(activeRoomId);
    const user = store.users[activeUid];
    if (!room || !user) return;
    const allowed = ['clap', 'laugh', 'drum', 'alert'];
    if (!allowed.includes(soundId)) return;
    io.to(room.roomId).emit('sound:effect', { uid: user.uid, name: user.name, soundId });
  });

  socket.on('room:react', ({ emoji }) => {
    const room = rooms.get(activeRoomId);
    const user = store.users[activeUid];
    if (!room || !user) return;
    const allowed = ['💖', '🌸', '🔥', '😂', '✨', '👑'];
    if (!allowed.includes(emoji)) return;
    io.to(room.roomId).emit('room:react', { emoji, name: user.name });
  });

  socket.on('room:theme', ({ mood }) => {
    const room = rooms.get(activeRoomId);
    if (!room || activeUid !== room.hostUid) return;
    if (['sakura', 'lavender', 'neon', 'starlight'].includes(mood)) {
      room.themeMood = mood;
      emitRoomState(room);
    }
  });

  socket.on('room:raise-hand', () => {
    const room = rooms.get(activeRoomId);
    if (!room || !activeUid) return;
    if (!room.raisedHands.includes(activeUid)) {
      room.raisedHands.push(activeUid);
      addSystemMessage(room, `✋ ${store.users[activeUid]?.name || activeUid} mic seat mang rahe hain!`);
    } else {
      room.raisedHands = room.raisedHands.filter((u) => u !== activeUid);
    }
    emitRoomState(room);
  });

  // Gift & Reward System (WePlay-style tiered + quantity combo)
  socket.on('gift:send', ({ targetUid, giftId, qty = 1 }) => {
    const room = rooms.get(activeRoomId);
    const sender = store.users[activeUid];
    const gift = store.gifts.find((g) => g.id === giftId);
    if (!room || !sender || !gift) return;

    const cleanQty = Math.max(1, Math.min(99, Number(qty) || 1));
    const totalCost = gift.cost * cleanQty;

    if (sender.coins < totalCost) {
      socket.emit('error:toast', `Coins kam hain! ${cleanQty}x ${gift.name} ke liye ${totalCost} coins chahiye.`);
      return;
    }

    sender.coins -= totalCost;
    sender.points = (sender.points || 0) + totalCost;
    sender.giftsSentValue = (sender.giftsSentValue || 0) + totalCost;
    room.giftVolume = (room.giftVolume || 0) + totalCost;
    recordDailyAction(sender, 'sentGift');

    const sharePct = Number(store.settings.hostDiamondSharePercent || 80) / 100;
    const receiverDiamonds = Math.max(1, Math.round(totalCost * sharePct));

    const receiver = store.users[targetUid];
    if (receiver) {
      receiver.diamonds = (receiver.diamonds || 0) + receiverDiamonds;
      receiver.charm = (receiver.charm || 0) + totalCost;
      const receiverPlayer = room.players.get(targetUid);
      if (receiverPlayer) {
        io.to(receiverPlayer.socketId).emit('user:updated', getPublicUser(receiver));
      }
    }

    const targetObj = receiver || room.bots.find((b) => b.uid === targetUid);
    const targetName = targetObj?.name || 'Room Host';
    const targetAvatar = targetObj?.avatar || '👑';

    store.giftHistory.push({
      id: `gh-${Date.now()}`,
      roomId: room.roomId,
      fromUid: sender.uid,
      fromName: sender.name,
      toUid: targetUid,
      toName: targetName,
      giftId: gift.id,
      giftName: gift.name,
      giftIcon: gift.icon,
      tier: gift.tier || 'normal',
      qty: cleanQty,
      cost: totalCost,
      diamondsEarned: receiverDiamonds,
      ts: Date.now(),
    });
    if (store.giftHistory.length > 300) store.giftHistory.shift();
    persistStore();

    io.to(socket.id).emit('user:updated', getPublicUser(sender));
    io.to(room.roomId).emit('gift:effect', {
      fromName: sender.name,
      fromAvatar: sender.avatar,
      toName: targetName,
      toAvatar: targetAvatar,
      gift,
      qty: cleanQty,
      totalCost,
    });
    if (totalCost >= 2000) {
      io.emit('global:marquee', {
        text: `✨ ${sender.name} ne Room #${room.roomId} me ${targetName} ko ${cleanQty}x ${gift.icon} ${gift.name} bheja!`,
      });
    }
    addSystemMessage(
      room,
      `🎁 ${sender.name} ne ${targetName} ko ${cleanQty}x ${gift.icon} ${gift.name} (${totalCost} 🪙) bheja!`
    );
    emitRoomState(room);
  });

  // Mini-Game Events
  socket.on('game:start', () => {
    const room = rooms.get(activeRoomId);
    if (!room || activeUid !== room.hostUid) return;
    const result = startGame(room, io);
    if (!result.ok) {
      socket.emit('error:toast', result.error);
      return;
    }
    for (const p of room.players.values()) {
      recordDailyAction(store.users[p.uid], 'playedGame');
    }
    emitRoomState(room);
  });

  // Draw & Guess strokes
  socket.on('draw:stroke', (stroke) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'draw' || room.game.drawData?.drawerUid !== activeUid) return;
    socket.to(room.roomId).emit('draw:stroke', stroke);
  });

  socket.on('draw:clear', () => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'draw' || room.game.drawData?.drawerUid !== activeUid) return;
    io.to(room.roomId).emit('draw:clear');
  });

  // Who's the Spy actions
  socket.on('game:spy:clue', ({ clue }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'spy' || room.game.status !== 'active') return;
    const spy = room.game.spyData;
    if (!spy.aliveUids.includes(activeUid)) return;
    spy.clues[activeUid] = String(clue || '').trim().slice(0, 80);

    // Move to voting once all alive players have given clues
    if (spy.aliveUids.every((uid) => spy.clues[uid])) {
      room.game.phase = 'voting';
      // Bots cast random vote
      for (const b of room.bots) {
        if (spy.aliveUids.includes(b.uid)) {
          const candidates = spy.aliveUids.filter((u) => u !== b.uid);
          spy.votes[b.uid] = candidates[Math.floor(Math.random() * candidates.length)];
        }
      }
      addSystemMessage(room, '🗳️ Sab clues aa gaye! Ab Spy ko vote out karo.');
    }
    emitRoomState(room);
  });

  socket.on('game:spy:vote', ({ targetUid }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'spy' || room.game.phase !== 'voting') return;
    const spy = room.game.spyData;
    if (!spy.aliveUids.includes(activeUid) || !spy.aliveUids.includes(targetUid)) return;

    spy.votes[activeUid] = targetUid;
    if (spy.aliveUids.every((uid) => spy.votes[uid])) {
      const tally = {};
      for (const v of Object.values(spy.votes)) tally[v] = (tally[v] || 0) + 1;
      const ejectedUid = Object.entries(tally).sort((a, b) => b[1] - a[1])[0][0];
      spy.aliveUids = spy.aliveUids.filter((u) => u !== ejectedUid);
      spy.eliminated.push(ejectedUid);

      if (ejectedUid === spy.spyUid) {
        const civilians = getAllParticipantUids(room).filter((u) => u !== spy.spyUid);
        const reward = rewardWinners(civilians);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `Civilians Jeet Gaye! (+${reward} coins)`;
        addSystemMessage(room, `🕵️ Spy pakda gaya! Civilians jeet gaye!`);
      } else if (spy.aliveUids.length <= 2) {
        const reward = rewardWinners([spy.spyUid]);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `Spy Jeet Gaya! (+${reward} coins)`;
        addSystemMessage(room, `🎭 Spy bach nikla aur jeet gaya!`);
      } else {
        room.game.round += 1;
        room.game.phase = 'clues';
        spy.clues = {};
        spy.votes = {};
        addSystemMessage(room, `❌ ${ejectedUid} Spy nahi tha! Agla round shuru.`);
      }
    }
    emitRoomState(room);
  });

  // Mic Grab actions
  socket.on('game:micgrab:buzz', () => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'micgrab' || room.game.status !== 'active') return;
    const mic = room.game.micData;
    if (mic.holderUid) return;
    mic.holderUid = activeUid;
    room.game.phase = 'singing';
    const user = store.users[activeUid];
    addSystemMessage(room, `🎤 ${user?.name || activeUid} ne Mic Grab kar liya! Ab gaana sunao!`);
    emitRoomState(room);
  });

  socket.on('game:micgrab:vote', ({ like }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'micgrab' || room.game.phase !== 'singing') return;
    const mic = room.game.micData;
    if (!mic.holderUid || activeUid === mic.holderUid) return;
    mic.votes[activeUid] = Boolean(like);

    const votersCount = Math.max(1, room.players.size - 1);
    if (Object.keys(mic.votes).length >= votersCount) {
      const likes = Object.values(mic.votes).filter(Boolean).length;
      if (likes >= Math.ceil(votersCount / 2)) {
        const reward = rewardWinners([mic.holderUid]);
        room.game.winner = `Mic Star Pass! (+${reward} coins)`;
        addSystemMessage(room, `🌟 Audience ko gaana pasand aaya! +${reward} coins reward!`);
      } else {
        room.game.winner = 'Better luck next round!';
        addSystemMessage(room, `😅 Is round me pass votes nahi mile.`);
      }
      room.game.status = 'ended';
      room.game.phase = 'ended';
    }
    emitRoomState(room);
  });

  // Space Werewolf actions
  socket.on('game:werewolf:move', ({ zone }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (!ww.aliveUids.includes(activeUid) || !ww.zones.includes(zone)) return;
    ww.playerLocations[activeUid] = zone;
    emitRoomState(room);
  });

  socket.on('game:werewolf:task', () => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (ww.impostorUids.includes(activeUid) || !ww.aliveUids.includes(activeUid)) return;

    const done = ww.playerTasksDone[activeUid] || 0;
    if (done >= 3) return;
    ww.playerTasksDone[activeUid] = done + 1;
    ww.tasksDone += 1;

    if (ww.tasksDone >= ww.totalTasks) {
      const crew = getAllParticipantUids(room).filter((u) => !ww.impostorUids.includes(u));
      const reward = rewardWinners(crew);
      room.game.status = 'ended';
      room.game.phase = 'ended';
      room.game.winner = `Crewmates ne saare tasks pure kiye! (+${reward} coins)`;
      addSystemMessage(room, `🛸 Crewmates Jeet Gaye! Sabhi ship tasks complete!`);
    }
    emitRoomState(room);
  });

  socket.on('game:werewolf:kill', ({ targetUid }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (!ww.impostorUids.includes(activeUid) || !ww.aliveUids.includes(targetUid)) return;
    if (ww.impostorUids.includes(targetUid)) return;

    ww.aliveUids = ww.aliveUids.filter((u) => u !== targetUid);
    ww.eliminated.push(targetUid);
    addSystemMessage(room, `💀 Ek player ship me eliminate ho gaya! Emergency Meeting bulao!`);

    const aliveImpostors = ww.aliveUids.filter((u) => ww.impostorUids.includes(u));
    const aliveCrew = ww.aliveUids.filter((u) => !ww.impostorUids.includes(u));
    if (aliveImpostors.length >= aliveCrew.length) {
      const reward = rewardWinners(ww.impostorUids);
      room.game.status = 'ended';
      room.game.phase = 'ended';
      room.game.winner = `Impostors Jeet Gaye! (+${reward} coins)`;
    }
    emitRoomState(room);
  });

  socket.on('game:werewolf:meeting', () => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (!ww.aliveUids.includes(activeUid)) return;
    room.game.phase = 'voting';
    ww.meetingReason = `${store.users[activeUid]?.name || activeUid} ne Emergency Meeting bulayi!`;
    ww.votes = {};
    for (const b of room.bots) {
      if (ww.aliveUids.includes(b.uid)) {
        const candidates = ww.aliveUids.filter((u) => u !== b.uid);
        ww.votes[b.uid] = candidates[Math.floor(Math.random() * candidates.length)];
      }
    }
    addSystemMessage(room, `🚨 ${ww.meetingReason} Voice discussion karke vote karein!`);
    emitRoomState(room);
  });

  socket.on('game:werewolf:vote', ({ targetUid }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'voting') return;
    const ww = room.game.werewolfData;
    if (!ww.aliveUids.includes(activeUid) || !ww.aliveUids.includes(targetUid)) return;

    ww.votes[activeUid] = targetUid;
    if (ww.aliveUids.every((uid) => ww.votes[uid])) {
      const tally = {};
      for (const v of Object.values(ww.votes)) tally[v] = (tally[v] || 0) + 1;
      const ejectedUid = Object.entries(tally).sort((a, b) => b[1] - a[1])[0][0];
      ww.aliveUids = ww.aliveUids.filter((u) => u !== ejectedUid);
      ww.eliminated.push(ejectedUid);

      const aliveImpostors = ww.aliveUids.filter((u) => ww.impostorUids.includes(u));
      const aliveCrew = ww.aliveUids.filter((u) => !ww.impostorUids.includes(u));

      if (aliveImpostors.length === 0) {
        const crew = getAllParticipantUids(room).filter((u) => !ww.impostorUids.includes(u));
        const reward = rewardWinners(crew);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `Crewmates Jeet Gaye! (+${reward} coins)`;
      } else if (aliveImpostors.length >= aliveCrew.length) {
        const reward = rewardWinners(ww.impostorUids);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `Impostors Jeet Gaye! (+${reward} coins)`;
      } else {
        room.game.phase = 'tasks';
        ww.votes = {};
        addSystemMessage(room, `🚀 ${ejectedUid} eject hua! Game jaari hai.`);
      }
    }
    emitRoomState(room);
  });

  // Truth or Dare actions
  socket.on('game:truthdare:pick', ({ choice }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'truthdare' || room.game.status !== 'active') return;
    const td = room.game.truthDareData;
    if (td.targetUid !== activeUid) return;
    td.choice = choice === 'dare' ? 'dare' : 'truth';
    td.prompt = td.choice === 'dare' ? td.dareSample : td.truthSample;
    room.game.phase = 'performing';
    addSystemMessage(room, `🎯 ${activeUid} ne ${td.choice.toUpperCase()} chuna: "${td.prompt}"`);
    emitRoomState(room);
  });

  socket.on('game:truthdare:complete', ({ passed }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'truthdare' || room.game.phase !== 'performing') return;
    if (activeUid !== room.hostUid) return;
    const td = room.game.truthDareData;
    if (passed) {
      const reward = rewardWinners([td.targetUid]);
      room.game.winner = `${td.targetUid} ne challenge poora kiya! (+${reward} coins)`;
    } else {
      room.game.winner = 'Challenge skip hua — next spin!';
    }
    room.game.status = 'ended';
    room.game.phase = 'ended';
    emitRoomState(room);
  });

  // Word Chain actions
  socket.on('game:wordchain:submit', ({ word }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'wordchain' || room.game.status !== 'active') return;
    const wc = room.game.wordChainData;
    if (wc.turnUid !== activeUid) return;

    const clean = String(word || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (clean.length < 2) {
      socket.emit('error:toast', 'Kam se kam 2 letters ka English word likho.');
      return;
    }
    if (!clean.startsWith(wc.requiredLetter)) {
      socket.emit('error:toast', `Word "${wc.requiredLetter}" se shuru hona chahiye!`);
      return;
    }
    if (wc.usedWords.includes(clean)) {
      socket.emit('error:toast', `"${clean}" pehle hi use ho chuka hai!`);
      return;
    }

    const advanceWordChain = (uid, submittedWord) => {
      wc.usedWords.push(submittedWord);
      wc.currentWord = submittedWord;
      wc.requiredLetter = submittedWord.slice(-1);
      wc.scores[uid] = (wc.scores[uid] || 0) + 1;

      if (wc.scores[uid] >= 3) {
        const reward = rewardWinners([uid]);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `${uid} Word Chain Champion! (+${reward} coins)`;
        addSystemMessage(room, `🔤 ${uid} ne 3 words pure karke game jeet liya!`);
        return true;
      }
      wc.turnIndex = (wc.turnIndex + 1) % wc.turnOrder.length;
      wc.turnUid = wc.turnOrder[wc.turnIndex];
      room.game.turnEndsAt = Date.now() + 30000;
      return false;
    };

    const ended = advanceWordChain(activeUid, clean);
    addSystemMessage(room, `🔤 ${activeUid}: "${clean}" → Next letter: "${wc.requiredLetter}"`);

    // Auto-play if next player is a Bot
    const botWords = {
      A: 'APPLE', B: 'BALL', C: 'CLOUD', D: 'DREAM', E: 'EAGLE', F: 'FIRE',
      G: 'GAME', H: 'HEART', I: 'ICE', J: 'JUMP', K: 'KING', L: 'LION',
      M: 'MOON', N: 'NIGHT', O: 'OCEAN', P: 'PIZZA', Q: 'QUEEN', R: 'RAIN',
      S: 'STAR', T: 'TIGER', U: 'UNION', V: 'VOICE', W: 'WATER', X: 'XRAY',
      Y: 'YOUTH', Z: 'ZEBRA',
    };
    while (!ended && room.game.status === 'active' && wc.turnUid.startsWith('BOT-')) {
      const botUid = wc.turnUid;
      const pick = botWords[wc.requiredLetter] && !wc.usedWords.includes(botWords[wc.requiredLetter])
        ? botWords[wc.requiredLetter]
        : `${wc.requiredLetter}X${Math.floor(Math.random() * 9) + 1}`.replace(/[0-9]/g, 'A');
      const botWon = advanceWordChain(botUid, pick);
      addSystemMessage(room, `🤖 ${botUid}: "${pick}"`);
      if (botWon) break;
    }

    emitRoomState(room);
  });

  // Quick Ludo actions
  socket.on('game:ludo:roll', () => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'ludo' || room.game.status !== 'active') return;
    const ld = room.game.ludoData;
    if (ld.turnUid !== activeUid) return;

    const applyRoll = (uid) => {
      const roll = Math.floor(Math.random() * 6) + 1;
      ld.lastRoll = { uid, roll };
      ld.positions[uid] = Math.min(ld.goal, (ld.positions[uid] || 0) + roll);
      addSystemMessage(room, `🎲 ${ld.tokens[uid]} ${uid} rolled ${roll} → Step ${ld.positions[uid]}/${ld.goal}`);

      if (ld.positions[uid] >= ld.goal) {
        const reward = rewardWinners([uid]);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `${ld.tokens[uid]} ${uid} Ludo Jeet Gaya! (+${reward} coins)`;
        return true;
      }
      if (roll !== 6) {
        ld.turnIndex = (ld.turnIndex + 1) % ld.turnOrder.length;
        ld.turnUid = ld.turnOrder[ld.turnIndex];
      } else {
        addSystemMessage(room, `🔥 6 aaya! ${uid} ko bonus roll mila!`);
      }
      return false;
    };

    let finished = applyRoll(activeUid);
    while (!finished && room.game.status === 'active' && ld.turnUid.startsWith('BOT-')) {
      finished = applyRoll(ld.turnUid);
    }

    emitRoomState(room);
  });

  // Bestie Vibe Match actions
  socket.on('game:bestie:answer', ({ answers }) => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'bestie' || room.game.status !== 'active') return;
    const bd = room.game.bestieData;
    if (!bd.pairUids.includes(activeUid) || !Array.isArray(answers)) return;
    bd.answers[activeUid] = answers.slice(0, bd.questions.length);

    const [u1, u2] = bd.pairUids;
    if (bd.answers[u1]?.length === bd.questions.length && bd.answers[u2]?.length === bd.questions.length) {
      let matches = 0;
      for (let i = 0; i < bd.questions.length; i++) {
        if (bd.answers[u1][i] === bd.answers[u2][i]) matches++;
      }
      const pct = Math.round((matches / bd.questions.length) * 100);
      bd.scorePercent = pct;
      const reward = rewardWinners(bd.pairUids);
      room.game.status = 'ended';
      room.game.phase = 'ended';
      room.game.winner = `💖 ${u1} & ${u2} Vibe Match: ${pct}%! (+${reward} coins)`;
      addSystemMessage(room, `💖 Bestie Compatibility: ${pct}% match!`);
    }
    emitRoomState(room);
  });

  // Lucky Spin Wheel action
  socket.on('game:wheel:spin', () => {
    const room = rooms.get(activeRoomId);
    if (!room || room.game.mode !== 'luckywheel' || room.game.status !== 'active') return;
    const wd = room.game.wheelData;
    const seg = wd.segments[Math.floor(Math.random() * wd.segments.length)];
    const spinner = store.users[activeUid];
    let bonus = 0;
    if (seg.includes('+50')) bonus = 50;
    if (seg.includes('+100')) bonus = 100;
    if (seg.includes('+25')) bonus = 25;
    if (spinner && bonus > 0) {
      spinner.coins = (spinner.coins || 0) + bonus;
      persistStore();
      io.to(socket.id).emit('user:updated', getPublicUser(spinner));
    }
    wd.lastSpin = { uid: activeUid, name: spinner?.name || activeUid, prize: seg };
    room.game.status = 'ended';
    room.game.phase = 'ended';
    room.game.winner = `🎡 ${spinner?.name || activeUid} jeete: ${seg}!`;
    addSystemMessage(room, `🎡 Lucky Wheel landed on ${seg} for ${spinner?.name || activeUid}!`);
    emitRoomState(room);
  });

  socket.on('disconnect', () => {
    if (activeUid && onlineUids.has(activeUid)) {
      const set = onlineUids.get(activeUid);
      set.delete(socket.id);
      if (set.size === 0) onlineUids.delete(activeUid);
    }
    if (activeRoomId && activeUid) {
      const room = rooms.get(activeRoomId);
      if (room) {
        removePlayerFromRoom(room, activeUid);
        emitRoomState(room);
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Anyone Play server running at http://localhost:${PORT}`);
});

function gracefulShutdown(signal) {
  console.log(`Received ${signal}, flushing SQLite store...`);
  persistStore();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
