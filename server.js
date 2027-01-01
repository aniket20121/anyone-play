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
  addBotSpyClues,
  nameOf,
  switchGameMode,
} from './src/games/engine.js';
import { createApiRouter } from './src/routes/api.js';
import { verifySessionToken } from './src/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CORS_ORIGIN || false },
});

app.set('trust proxy', 1);
app.use(cors({ origin: process.env.CORS_ORIGIN || false }));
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
    isStarter: true,
    hostUser: owner,
  });
  createRoom({
    title: "Who's the Spy Arena",
    mode: 'spy',
    language: 'Hindi / English',
    tags: ['spy', 'voice', 'party'],
    isStarter: true,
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

  // Keep an active game from hanging forever on a departed player.
  const game = room.game;
  if (game.status === 'active') {
    if (game.spyData) {
      game.spyData.aliveUids = game.spyData.aliveUids.filter((u) => u !== uid);
      delete game.spyData.clues[uid];
      delete game.spyData.votes[uid];
    }
    if (game.werewolfData) {
      game.werewolfData.aliveUids = game.werewolfData.aliveUids.filter((u) => u !== uid);
      delete game.werewolfData.votes[uid];
    }
    if (game.micData && game.micData.holderUid === uid) {
      game.micData.holderUid = null;
      game.micData.votes = {};
      game.phase = 'race';
    }
    if (game.drawData && game.drawData.drawerUid === uid) {
      game.status = 'ended';
      game.phase = 'ended';
      game.winner = 'Drawer room chhod gaye — round khatam.';
    }
    if (game.truthDareData && game.truthDareData.targetUid === uid) {
      game.status = 'ended';
      game.phase = 'ended';
      game.winner = 'Player room chhod gaye — round khatam.';
    }
    for (const key of ['wordChainData', 'ludoData']) {
      const data = game[key];
      if (data && data.turnOrder.includes(uid)) {
        const wasTurn = data.turnUid === uid;
        data.turnOrder = data.turnOrder.filter((u) => u !== uid);
        if (data.turnOrder.length === 0) {
          game.status = 'ended';
          game.phase = 'ended';
          game.winner = 'Sab players chale gaye — round khatam.';
        } else {
          data.turnIndex = Math.min(data.turnIndex, data.turnOrder.length - 1);
          if (wasTurn) data.turnUid = data.turnOrder[data.turnIndex];
        }
      }
    }
  }

  // Clean up empty user-created rooms (starter rooms stay).
  if (!room.isStarter && room.players.size === 0) {
    if (room._botTimer) clearInterval(room._botTimer);
    rooms.delete(room.roomId);
  }
}

function isAuthedAs(socket, uid, token) {
  const decoded = verifySessionToken(token);
  const user = uid && store.users[uid];
  // Only registered accounts (username + password) may play; old guest IDs
  // without an account can no longer join.
  return Boolean(decoded && decoded.uid === uid && user && user.username && user.passwordHash);
}

io.on('connection', (socket) => {
  // Kept on socket.data so a host kick can clear the target's room state.
  socket.data.activeUid = null;
  socket.data.activeRoomId = null;

  const markOnline = (uid) => {
    if (!uid || !store.users[uid]) return;
    socket.data.activeUid = uid;
    if (!onlineUids.has(uid)) onlineUids.set(uid, new Set());
    onlineUids.get(uid).add(socket.id);
  };

  socket.on('auth:online', (payload = {}) => {

    const { uid, token } = payload || {};
    if (!isAuthedAs(socket, uid, token)) return;
    markOnline(uid);
  });

  socket.on('room:join', (payload = {}) => {

    const { roomId, uid, token } = payload || {};
    const room = rooms.get(String(roomId));
    const user = store.users[uid];
    if (!room || !user) {
      socket.emit('error:toast', 'Room ya User nahi mila.');
      return;
    }
    if (!isAuthedAs(socket, uid, token)) {
      socket.emit('error:toast', 'Session expired hai — app refresh karein.');
      return;
    }
    if (!room.players.has(uid) && room.players.size + room.bots.length >= room.maxPlayers) {
      socket.emit('error:toast', 'Room full hai!');
      return;
    }
    markOnline(uid);

    if (socket.data.activeRoomId && socket.data.activeRoomId !== room.roomId) {
      const prevRoom = rooms.get(socket.data.activeRoomId);
      if (prevRoom && socket.data.activeUid) {
        removePlayerFromRoom(prevRoom, socket.data.activeUid);
        socket.leave(socket.data.activeRoomId);
        emitRoomState(prevRoom);
      }
    }

    socket.data.activeUid = uid;
    socket.data.activeRoomId = room.roomId;
    socket.join(room.roomId);

    // If the original host is gone, the joiner becomes host so the room
    // is never stuck without anyone able to start the game.
    if (!room.players.has(room.hostUid)) room.hostUid = uid;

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
    if (!socket.data.activeRoomId || !socket.data.activeUid) return;
    const room = rooms.get(socket.data.activeRoomId);
    if (room) {
      removePlayerFromRoom(room, socket.data.activeUid);
      socket.leave(socket.data.activeRoomId);
      emitRoomState(room);
    }
    socket.data.activeRoomId = null;
  });

  // Voice Seats & WebRTC Signaling
  socket.on('seat:take', (payload = {}) => {
    const { seatIndex } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || !socket.data.activeUid) return;
    const target = room.seats[seatIndex];
    if (!target || target.locked || target.uid) return;

    for (const s of room.seats) {
      if (s.uid === socket.data.activeUid) s.uid = null;
    }
    target.uid = socket.data.activeUid;
    target.muted = false;
    recordDailyAction(store.users[socket.data.activeUid], 'joinedSeat');
    emitRoomState(room);
  });

  socket.on('seat:leave', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || !socket.data.activeUid) return;
    for (const s of room.seats) {
      if (s.uid === socket.data.activeUid) {
        s.uid = null;
        s.muted = false;
      }
    }
    emitRoomState(room);
  });

  socket.on('seat:mute', (payload = {}) => {

    const { muted } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || !socket.data.activeUid) return;
    const seat = room.seats.find((s) => s.uid === socket.data.activeUid);
    if (seat) {
      seat.muted = Boolean(muted);
      emitRoomState(room);
    }
  });

  socket.on('seat:lock', (payload = {}) => {

    const { seatIndex, locked } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || socket.data.activeUid !== room.hostUid) return;
    const seat = room.seats[seatIndex];
    if (seat) {
      seat.locked = Boolean(locked);
      if (seat.locked) seat.uid = null;
      emitRoomState(room);
    }
  });

  socket.on('seat:force-mute', (payload = {}) => {

    const { targetUid } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || socket.data.activeUid !== room.hostUid) return;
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

  socket.on('room:kick', (payload = {}) => {

    const { targetUid } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || socket.data.activeUid !== room.hostUid || targetUid === socket.data.activeUid) return;
    const targetPlayer = room.players.get(targetUid);
    if (targetPlayer) {
      io.to(targetPlayer.socketId).emit('room:kicked', 'Host ne aapko room se remove kar diya.');
      const targetSocket = io.sockets.sockets.get(targetPlayer.socketId);
      if (targetSocket) {
        targetSocket.leave(room.roomId);
        targetSocket.data.activeRoomId = null;
      }
    }
    room.bots = room.bots.filter((b) => b.uid !== targetUid);
    removePlayerFromRoom(room, targetUid);
    addSystemMessage(room, `🚪 ${targetUid} ko room se remove kiya gaya.`);
    emitRoomState(room);
  });

  socket.on('webrtc:offer', (payload = {}) => {

    const { targetSocketId, offer } = payload || {};
    const target = io.sockets.sockets.get(targetSocketId);
    if (!target || !socket.data.activeRoomId || target.data.activeRoomId !== socket.data.activeRoomId) return;
    io.to(targetSocketId).emit('webrtc:offer', { fromSocketId: socket.id, offer });
  });

  socket.on('webrtc:answer', (payload = {}) => {

    const { targetSocketId, answer } = payload || {};
    const target = io.sockets.sockets.get(targetSocketId);
    if (!target || !socket.data.activeRoomId || target.data.activeRoomId !== socket.data.activeRoomId) return;
    io.to(targetSocketId).emit('webrtc:answer', { fromSocketId: socket.id, answer });
  });

  socket.on('webrtc:ice', (payload = {}) => {

    const { targetSocketId, candidate } = payload || {};
    const target = io.sockets.sockets.get(targetSocketId);
    if (!target || !socket.data.activeRoomId || target.data.activeRoomId !== socket.data.activeRoomId) return;
    io.to(targetSocketId).emit('webrtc:ice', { fromSocketId: socket.id, candidate });
  });

  socket.on('voice:speaking', (payload = {}) => {

    const { speaking } = payload || {};
    if (!socket.data.activeRoomId || !socket.data.activeUid) return;
    socket.to(socket.data.activeRoomId).emit('voice:speaking', { uid: socket.data.activeUid, speaking: Boolean(speaking) });
  });

  // Add practice bot for solo testing
  socket.on('room:add-bot', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || socket.data.activeUid !== room.hostUid) return;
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
  socket.on('chat:send', (payload = {}) => {
    const { text } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    const user = store.users[socket.data.activeUid];
    if (!room || !user || !room.players.has(socket.data.activeUid)) return;
    const cleanText = String(text || '').trim().slice(0, 200);
    if (!cleanText) return;

    // Check Draw & Guess auto-match
    if (
      room.game.mode === 'draw' &&
      room.game.status === 'active' &&
      room.game.drawData &&
      socket.data.activeUid !== room.game.drawData.drawerUid
    ) {
      const targetWord = room.game.drawData.word.toLowerCase();
      if (cleanText.toLowerCase().replace(/\s+/g, ' ') === targetWord.replace(/\s+/g, ' ')) {
        if (!room.game.drawData.guessedUids.includes(socket.data.activeUid)) {
          room.game.drawData.guessedUids.push(socket.data.activeUid);
          room.game.drawData.scores[socket.data.activeUid] = (room.game.drawData.scores[socket.data.activeUid] || 0) + 100;
          room.game.drawData.scores[room.game.drawData.drawerUid] =
            (room.game.drawData.scores[room.game.drawData.drawerUid] || 0) + 50;
          const reward = rewardWinners([socket.data.activeUid, room.game.drawData.drawerUid]);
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
      const norm = (t) => String(t).toLowerCase().trim().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ');
      const synonyms = { film: 'movie', gana: 'song', gaana: 'song', pyaar: 'love', pyar: 'love', dost: 'friend', khana: 'food', barsaat: 'rain', barish: 'rain' };
      const guess = norm(cleanText); const answer = norm(room.game.emojiQuizData.answer);
      if (guess === answer || synonyms[guess] === answer || guess.replace(/ /g, '') === answer.replace(/ /g, '')) {
        const reward = rewardWinners([socket.data.activeUid]);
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
  socket.on('sound:effect', ({ soundId } = {}) => {
    const room = rooms.get(socket.data.activeRoomId);
    const user = store.users[socket.data.activeUid];
    if (!room || !user) return;
    const allowed = ['clap', 'laugh', 'drum', 'alert'];
    if (!allowed.includes(soundId)) return;
    io.to(room.roomId).emit('sound:effect', { uid: user.uid, name: user.name, soundId });
  });

  socket.on('room:react', ({ emoji } = {}) => {
    const room = rooms.get(socket.data.activeRoomId);
    const user = store.users[socket.data.activeUid];
    if (!room || !user) return;
    const allowed = ['💖', '🌸', '🔥', '😂', '✨', '👑'];
    if (!allowed.includes(emoji)) return;
    io.to(room.roomId).emit('room:react', { emoji, name: user.name });
  });

  socket.on('room:theme', ({ mood } = {}) => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || socket.data.activeUid !== room.hostUid) return;
    if (['sakura', 'lavender', 'neon', 'starlight'].includes(mood)) {
      room.themeMood = mood;
      emitRoomState(room);
    }
  });

  socket.on('room:raise-hand', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || !socket.data.activeUid) return;
    if (!room.raisedHands.includes(socket.data.activeUid)) {
      room.raisedHands.push(socket.data.activeUid);
      addSystemMessage(room, `✋ ${store.users[socket.data.activeUid]?.name || socket.data.activeUid} mic seat mang rahe hain!`);
    } else {
      room.raisedHands = room.raisedHands.filter((u) => u !== socket.data.activeUid);
    }
    emitRoomState(room);
  });

  // Gift & Reward System (WePlay-style tiered + quantity combo)
  socket.on('gift:send', (payload = {}) => {
    const { targetUid, giftId, qty = 1 } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    const sender = store.users[socket.data.activeUid];
    const gift = store.gifts.find((g) => g.id === giftId);
    if (!room || !sender || !gift || !room.players.has(socket.data.activeUid)) return;
    if (targetUid === socket.data.activeUid) {
      socket.emit('error:toast', 'Khud ko gift nahi bhej sakte.');
      return;
    }
    if (!room.players.has(targetUid) && !room.bots.some((b) => b.uid === targetUid)) {
      socket.emit('error:toast', 'Gift sirf room ke player ko bhej sakte hain.');
      return;
    }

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
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || socket.data.activeUid !== room.hostUid) return;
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

  // Host switches game inside the same room (no room-hopping)
  socket.on('game:switch', (payload = {}) => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || socket.data.activeUid !== room.hostUid) return;
    const result = switchGameMode(room, String(payload?.mode || ''));
    if (!result.ok) { socket.emit('error:toast', result.error); return; }
    emitRoomState(room);
  });

  // Draw & Guess strokes
  socket.on('draw:stroke', (stroke) => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'draw' || room.game.drawData?.drawerUid !== socket.data.activeUid) return;
    if (!stroke || typeof stroke !== 'object') return;
    const clean = {
      x1: Number(stroke.x1) || 0, y1: Number(stroke.y1) || 0,
      x2: Number(stroke.x2) || 0, y2: Number(stroke.y2) || 0,
      color: String(stroke.color || '#111827').slice(0, 16),
      width: Math.max(1, Math.min(20, Number(stroke.width) || 4)),
    };
    socket.to(room.roomId).emit('draw:stroke', clean);
  });

  socket.on('draw:clear', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'draw' || room.game.drawData?.drawerUid !== socket.data.activeUid) return;
    io.to(room.roomId).emit('draw:clear');
  });

  // Who's the Spy actions
  socket.on('game:spy:clue', (payload = {}) => {
    const { clue } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'spy' || room.game.status !== 'active') return;
    const spy = room.game.spyData;
    if (!spy.aliveUids.includes(socket.data.activeUid)) return;
    spy.clues[socket.data.activeUid] = String(clue || '').trim().slice(0, 80);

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

  socket.on('game:spy:vote', (payload = {}) => {

    const { targetUid } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'spy' || room.game.phase !== 'voting') return;
    const spy = room.game.spyData;
    if (!spy.aliveUids.includes(socket.data.activeUid) || !spy.aliveUids.includes(targetUid)) return;

    spy.votes[socket.data.activeUid] = targetUid;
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
        addBotSpyClues(room);
        addSystemMessage(room, `❌ ${nameOf(room, ejectedUid)} Spy nahi tha! Agla round shuru.`);
      }
    }
    emitRoomState(room);
  });

  // Mic Grab actions
  const finishMicGrabIfVoted = (room) => {
    const mic = room.game.micData;
    const votersCount = Math.max(1, room.players.size + room.bots.length - 1);
    if (Object.keys(mic.votes).length < votersCount) return;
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
  };

  socket.on('game:micgrab:buzz', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'micgrab' || room.game.status !== 'active') return;
    if (!room.players.has(socket.data.activeUid)) return;
    const mic = room.game.micData;
    if (mic.holderUid) return;
    mic.holderUid = socket.data.activeUid;
    room.game.phase = 'singing';
    const user = store.users[socket.data.activeUid];
    addSystemMessage(room, `🎤 ${user?.name || socket.data.activeUid} ne Mic Grab kar liya! Ab gaana sunao!`);
    // Bots are audience too — they vote so solo+bot games can finish.
    for (const b of room.bots) mic.votes[b.uid] = true;
    finishMicGrabIfVoted(room);
    emitRoomState(room);
  });

  socket.on('game:micgrab:vote', (payload = {}) => {
    const { like } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'micgrab' || room.game.phase !== 'singing') return;
    const mic = room.game.micData;
    if (!mic.holderUid || socket.data.activeUid === mic.holderUid) return;
    if (!room.players.has(socket.data.activeUid)) return;
    mic.votes[socket.data.activeUid] = Boolean(like);
    finishMicGrabIfVoted(room);
    emitRoomState(room);
  });

  // Space Werewolf actions
  socket.on('game:werewolf:move', (payload = {}) => {
    const { zone } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (!ww.aliveUids.includes(socket.data.activeUid) || !ww.zones.includes(zone)) return;
    ww.playerLocations[socket.data.activeUid] = zone;
    emitRoomState(room);
  });

  socket.on('game:werewolf:task', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (ww.impostorUids.includes(socket.data.activeUid) || !ww.aliveUids.includes(socket.data.activeUid)) return;

    const done = ww.playerTasksDone[socket.data.activeUid] || 0;
    if (done >= 3) return;
    ww.playerTasksDone[socket.data.activeUid] = done + 1;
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

  socket.on('game:werewolf:kill', (payload = {}) => {

    const { targetUid } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (!ww.impostorUids.includes(socket.data.activeUid) || !ww.aliveUids.includes(targetUid)) return;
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
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'tasks') return;
    const ww = room.game.werewolfData;
    if (!ww.aliveUids.includes(socket.data.activeUid)) return;
    room.game.phase = 'voting';
    ww.meetingReason = `${store.users[socket.data.activeUid]?.name || socket.data.activeUid} ne Emergency Meeting bulayi!`;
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

  socket.on('game:werewolf:vote', (payload = {}) => {

    const { targetUid } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'werewolf' || room.game.phase !== 'voting') return;
    const ww = room.game.werewolfData;
    if (!ww.aliveUids.includes(socket.data.activeUid) || !ww.aliveUids.includes(targetUid)) return;

    ww.votes[socket.data.activeUid] = targetUid;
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
        addSystemMessage(room, `🚀 ${nameOf(room, ejectedUid)} eject hua! Game jaari hai.`);
      }
    }
    emitRoomState(room);
  });

  // Truth or Dare actions
  socket.on('game:truthdare:pick', (payload = {}) => {
    const { choice } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'truthdare' || room.game.status !== 'active') return;
    const td = room.game.truthDareData;
    if (td.targetUid !== socket.data.activeUid) return;
    td.choice = choice === 'dare' ? 'dare' : 'truth';
    td.prompt = td.choice === 'dare' ? td.dareSample : td.truthSample;
    room.game.phase = 'performing';
    addSystemMessage(room, `🎯 ${nameOf(room, socket.data.activeUid)} ne ${td.choice.toUpperCase()} chuna: "${td.prompt}"`);
    emitRoomState(room);
  });

  socket.on('game:truthdare:complete', (payload = {}) => {

    const { passed } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'truthdare' || room.game.phase !== 'performing') return;
    if (socket.data.activeUid !== room.hostUid) return;
    const td = room.game.truthDareData;
    if (passed) {
      const reward = rewardWinners([td.targetUid]);
      room.game.winner = `${nameOf(room, td.targetUid)} ne challenge poora kiya! (+${reward} coins)`;
    } else {
      room.game.winner = 'Challenge skip hua — next spin!';
    }
    room.game.status = 'ended';
    room.game.phase = 'ended';
    emitRoomState(room);
  });

  // Word Chain actions
  socket.on('game:wordchain:submit', (payload = {}) => {
    const { word } = payload || {};
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'wordchain' || room.game.status !== 'active') return;
    const wc = room.game.wordChainData;
    if (wc.turnUid !== socket.data.activeUid) return;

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
        room.game.winner = `${nameOf(room, uid)} Word Chain Champion! (+${reward} coins)`;
        addSystemMessage(room, `🔤 ${nameOf(room, uid)} ne 3 words pure karke game jeet liya!`);
        return true;
      }
      wc.turnIndex = (wc.turnIndex + 1) % wc.turnOrder.length;
      wc.turnUid = wc.turnOrder[wc.turnIndex];
      room.game.turnEndsAt = Date.now() + 30000;
      return false;
    };

    const ended = advanceWordChain(socket.data.activeUid, clean);
    addSystemMessage(room, `🔤 ${nameOf(room, socket.data.activeUid)}: "${clean}" → Next letter: "${wc.requiredLetter}"`);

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
      addSystemMessage(room, `🤖 ${nameOf(room, botUid)}: "${pick}"`);
      if (botWon) break;
    }

    emitRoomState(room);
  });

  // Quick Ludo actions
  socket.on('game:ludo:roll', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'ludo' || room.game.status !== 'active') return;
    const ld = room.game.ludoData;
    if (ld.turnUid !== socket.data.activeUid) return;

    const applyRoll = (uid) => {
      const roll = Math.floor(Math.random() * 6) + 1;
      ld.lastRoll = { uid, roll };
      ld.positions[uid] = Math.min(ld.goal, (ld.positions[uid] || 0) + roll);
      addSystemMessage(room, `🎲 ${ld.tokens[uid]} ${nameOf(room, uid)} rolled ${roll} → Step ${ld.positions[uid]}/${ld.goal}`);

      if (ld.positions[uid] >= ld.goal) {
        const reward = rewardWinners([uid]);
        room.game.status = 'ended';
        room.game.phase = 'ended';
        room.game.winner = `${ld.tokens[uid]} ${nameOf(room, uid)} Ludo Jeet Gaya! (+${reward} coins)`;
        return true;
      }
      if (roll !== 6) {
        ld.turnIndex = (ld.turnIndex + 1) % ld.turnOrder.length;
        ld.turnUid = ld.turnOrder[ld.turnIndex];
      } else {
        addSystemMessage(room, `🔥 6 aaya! ${nameOf(room, uid)} ko bonus roll mila!`);
      }
      return false;
    };

    let finished = applyRoll(socket.data.activeUid);
    while (!finished && room.game.status === 'active' && ld.turnUid.startsWith('BOT-')) {
      finished = applyRoll(ld.turnUid);
    }

    emitRoomState(room);
  });

  // Bestie Vibe Match actions
  socket.on('game:bestie:answer', ({ answers } = {}) => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'bestie' || room.game.status !== 'active') return;
    const bd = room.game.bestieData;
    if (!bd.pairUids.includes(socket.data.activeUid) || !Array.isArray(answers)) return;
    bd.answers[socket.data.activeUid] = answers.slice(0, bd.questions.length);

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
      room.game.winner = `💖 ${nameOf(room, u1)} & ${nameOf(room, u2)} Vibe Match: ${pct}%! (+${reward} coins)`;
      addSystemMessage(room, `💖 Bestie Compatibility: ${pct}% match!`);
    }
    emitRoomState(room);
  });

  // Lucky Spin Wheel action
  socket.on('game:wheel:spin', () => {
    const room = rooms.get(socket.data.activeRoomId);
    if (!room || room.game.mode !== 'luckywheel' || room.game.status !== 'active') return;
    const wd = room.game.wheelData;
    const seg = wd.segments[Math.floor(Math.random() * wd.segments.length)];
    const spinner = store.users[socket.data.activeUid];
    let bonus = 0;
    if (seg.includes('+50')) bonus = 50;
    if (seg.includes('+100')) bonus = 100;
    if (seg.includes('+25')) bonus = 25;
    if (spinner && bonus > 0) {
      spinner.coins = (spinner.coins || 0) + bonus;
      persistStore();
      io.to(socket.id).emit('user:updated', getPublicUser(spinner));
    }
    wd.lastSpin = { uid: socket.data.activeUid, name: spinner?.name || socket.data.activeUid, prize: seg };
    room.game.status = 'ended';
    room.game.phase = 'ended';
    room.game.winner = `🎡 ${spinner?.name || socket.data.activeUid} jeete: ${seg}!`;
    addSystemMessage(room, `🎡 Lucky Wheel landed on ${seg} for ${spinner?.name || socket.data.activeUid}!`);
    emitRoomState(room);
  });

  socket.on('disconnect', () => {
    if (socket.data.activeUid && onlineUids.has(socket.data.activeUid)) {
      const set = onlineUids.get(socket.data.activeUid);
      set.delete(socket.id);
      if (set.size === 0) onlineUids.delete(socket.data.activeUid);
    }
    if (socket.data.activeRoomId && socket.data.activeUid) {
      const room = rooms.get(socket.data.activeRoomId);
      if (room) {
        removePlayerFromRoom(room, socket.data.activeUid);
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
