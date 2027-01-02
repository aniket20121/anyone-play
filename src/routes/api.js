import express from 'express';
import {
  store,
  persistStore,
  createUser,
  getPublicUser,
  getPublicSettings,
  getIceServers,
  onlineUids,
  DAILY_STREAK_REWARDS,
  CHALLENGES_CATALOG,
  SHOP_ITEMS,
  ensureDailyProgress,
  recordDailyAction,
} from '../store.js';
import {
  OWNER_USERNAME,
  verifyAdminPassword,
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
} from '../auth.js';
import {
  rooms,
  GAME_MODES,
  createRoom,
  serializeRoomSummary,
} from '../games/engine.js';

function bearerToken(req) {
  const auth = req.headers.authorization || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : null;
}

function requireOwnerAdmin(req, res, next) {
  const adminKey = req.headers['x-admin-key'];
  if (adminKey && verifyAdminPassword(adminKey)) {
    return next();
  }
  const decoded = verifySessionToken(bearerToken(req));
  // Only tokens minted by /admin/login carry the `admin` claim; player
  // session tokens must never satisfy this check.
  if (decoded && decoded.role === 'owner' && decoded.admin) {
    return next();
  }
  return res.status(401).json({ error: 'Owner Admin login zaroori hai.' });
}

// Mutating player endpoints must prove the caller owns the uid they act as.
function isAccountUser(user) {
  return Boolean(user && user.username && user.passwordHash);
}

function requireUser(req, res, uid) {
  const decoded = verifySessionToken(bearerToken(req));
  if (!decoded || decoded.uid !== uid || !isAccountUser(store.users[uid])) {
    res.status(401).json({ error: 'Session expired hai — app refresh karke dobara try karein.' });
    return false;
  }
  return true;
}

// Small in-memory rate limiter for auth-sensitive endpoints.
const rateBuckets = new Map();
function rateLimit(key, max, windowMs) {
  return (req, res, next) => {
    const id = `${key}:${req.ip}`;
    const now = Date.now();
    const bucket = (rateBuckets.get(id) || []).filter((t) => now - t < windowMs);
    if (bucket.length >= max) {
      return res.status(429).json({ error: 'Bahut zyada attempts — thodi der baad try karein.' });
    }
    bucket.push(now);
    rateBuckets.set(id, bucket);
    next();
  };
}
const authRateLimit = rateLimit('auth', 30, 5 * 60 * 1000);
const registerRateLimit = rateLimit('register', 30, 5 * 60 * 1000);
const loginRateLimit = rateLimit('login', 30, 5 * 60 * 1000);
const sessionRateLimit = rateLimit('session', 120, 5 * 60 * 1000);

function todayIST() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function createApiRouter(io) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      appName: store.settings.appName,
      activeRooms: rooms.size,
      totalUsers: Object.keys(store.users).length,
    });
  });

  router.get('/rtc/config', (req, res) => {
    // TURN credentials live in here — only hand them to a signed-in player.
    if (!verifySessionToken(bearerToken(req))) {
      return res.status(401).json({ error: 'Session zaroori hai.' });
    }
    res.json({ iceServers: getIceServers() });
  });

  // Session / Profile / Auth
  // Login gate: this only resumes a registered account session (and saves
  // profile edits). It never creates a guest ID — new players must use
  // /auth/register, existing players /auth/login.
  router.post('/auth/session', sessionRateLimit, (req, res) => {
    const { uid, name, avatar, color, bio } = req.body || {};
    const decoded = verifySessionToken(bearerToken(req));
    const user = decoded && store.users[decoded.uid] ? store.users[decoded.uid] : null;
    if (!user || !isAccountUser(user) || (uid && uid !== user.uid)) {
      return res.status(401).json({ error: 'Login zaroori hai — pehle login ya account create karein.' });
    }
    {
      if (name) user.name = String(name).trim().slice(0, 24);
      if (avatar) user.avatar = String(avatar).slice(0, 8);
      if (color) user.color = String(color).slice(0, 20);
      if (typeof bio === 'string') user.bio = bio.trim().slice(0, 120);
      persistStore();
    }
    const token = createSessionToken({ uid: user.uid, role: 'player' });
    res.json({ user: getPublicUser(user), settings: getPublicSettings(), token });
  });

  router.post('/auth/register', registerRateLimit, (req, res) => {
    const { username, password, confirmPassword, name, avatar } = req.body || {};
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9_.@]{3,32}$/.test(cleanUser)) {
      return res.status(400).json({ error: 'Username 3-32 characters ka ho — letters, numbers, dot, underscore ya email chalega (space nahi).' });
    }
    if (String(password || '').length < 8) {
      return res.status(400).json({ error: 'Password kam se kam 8 characters ka rakhein.' });
    }
    if (confirmPassword !== undefined && String(confirmPassword) !== String(password)) {
      return res.status(400).json({ error: 'Password aur confirm password match nahi ho rahe.' });
    }
    const taken = Object.values(store.users).some((u) => u.username === cleanUser);
    if (taken) {
      return res.status(409).json({ error: 'Ye username pehle se registered hai — upar Login tab se login karein, ya doosra username chunein.' });
    }
    const user = createUser({
      name: name || cleanUser,
      username: cleanUser,
      passwordHash: hashPassword(password),
      avatar: String(avatar || '🎮').slice(0, 8),
    });
    const token = createSessionToken({ uid: user.uid, role: 'player' });
    res.json({ user: getPublicUser(user), settings: getPublicSettings(), token });
  });

  router.post('/auth/login', loginRateLimit, (req, res) => {
    const { username, password } = req.body || {};
    const cleanUser = String(username || '').trim().toLowerCase();
    const user = Object.values(store.users).find((u) => u.username === cleanUser);
    if (!isAccountUser(user) || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Galat username ya password.' });
    }
    const token = createSessionToken({ uid: user.uid, role: 'player' });
    res.json({ user: getPublicUser(user), settings: getPublicSettings(), token });
  });

  // Everything below is game data — registered, logged-in players only.
  // Admin routes keep their separate owner check.
  router.use((req, res, next) => {
    if (req.path.startsWith('/admin')) return next();
    const decoded = verifySessionToken(bearerToken(req));
    const user = decoded && store.users[decoded.uid];
    if (!isAccountUser(user)) {
      return res.status(401).json({ error: 'Login zaroori hai — pehle login ya account create karein.' });
    }
    next();
  });

  router.get('/users/:uid', (req, res) => {
    const user = store.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json({
      user: getPublicUser(user),
      friends: user.friends.map((fid) => getPublicUser(store.users[fid])).filter(Boolean),
      pendingRequests: user.pendingRequests.map((fid) => getPublicUser(store.users[fid])).filter(Boolean),
    });
  });

  // Search & Room Discovery Engine
  router.get('/rooms', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const mode = String(req.query.mode || '').trim();
    const language = String(req.query.language || '').trim().toLowerCase();

    const list = [];
    for (const room of rooms.values()) {
      const exactIdMatch = q && room.roomId.toLowerCase() === q;
      if (room.isPrivate && !exactIdMatch) continue;
      if (mode && mode !== 'all' && room.mode !== mode) continue;
      if (language && language !== 'all' && !room.language.toLowerCase().includes(language)) continue;
      if (q) {
        const haystack = `${room.roomId} ${room.title} ${room.tags.join(' ')} ${room.mode}`.toLowerCase();
        if (!haystack.includes(q)) continue;
      }
      list.push(serializeRoomSummary(room));
    }

    list.sort((a, b) => (b.giftVolume + b.playerCount * 50) - (a.giftVolume + a.playerCount * 50));
    res.json({ rooms: list, modes: Object.values(GAME_MODES) });
  });

  // Live Leaderboards
  router.get('/leaderboards', (_req, res) => {
    const users = Object.values(store.users).map(getPublicUser);
    const topCharm = [...users].sort((a, b) => (b.charm || 0) - (a.charm || 0)).slice(0, 10);
    const topGifters = [...users].sort((a, b) => (b.giftsSentValue || 0) - (a.giftsSentValue || 0)).slice(0, 10);
    const topLevels = [...users]
      .sort((a, b) => (b.giftValueTotal || 0) - (a.giftValueTotal || 0) || (b.points || 0) - (a.points || 0))
      .slice(0, 10);
    const hotRooms = Array.from(rooms.values())
      .filter((r) => !r.isPrivate)
      .map(serializeRoomSummary)
      .sort((a, b) => (b.giftVolume + b.playerCount * 50) - (a.giftVolume + a.playerCount * 50))
      .slice(0, 10);

    res.json({ topCharm, topGifters, topLevels, hotRooms });
  });

  router.post('/rooms', (req, res) => {
    const { uid, title, mode, language, tags, isPrivate } = req.body || {};
    const hostUser = store.users[uid];
    if (!hostUser) return res.status(400).json({ error: 'Valid user UID required' });
    if (!requireUser(req, res, uid)) return;
    const room = createRoom({ title, mode, language, tags, isPrivate, hostUser });
    io.emit('rooms:updated');
    res.json({ room: serializeRoomSummary(room) });
  });

  // Quick Matchmaking Queue
  router.post('/matchmaking/quick', (req, res) => {
    const { uid, mode = 'spy', language = 'Hindi / English' } = req.body || {};
    const user = store.users[uid];
    if (!user) return res.status(400).json({ error: 'Valid user UID required' });
    if (!requireUser(req, res, uid)) return;

    let matchedRoom = null;
    for (const room of rooms.values()) {
      if (room.isPrivate) continue;
      if (room.mode !== mode) continue;
      const total = room.players.size + room.bots.length;
      if (total < room.maxPlayers && room.game.status !== 'ended') {
        matchedRoom = room;
        break;
      }
    }

    if (!matchedRoom) {
      matchedRoom = createRoom({
        title: `${GAME_MODES[mode]?.label || 'Party'} Match`,
        mode,
        language,
        tags: ['quick-match', mode],
        isPrivate: false,
        hostUser: user,
      });
      io.emit('rooms:updated');
    }

    res.json({ room: serializeRoomSummary(matchedRoom) });
  });

  // User UID Search & Friends
  router.get('/users', (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const results = Object.values(store.users)
      .filter((u) => {
        if (!q) return true;
        return u.uid.toLowerCase().includes(q) || u.name.toLowerCase().includes(q);
      })
      .slice(0, 25)
      .map(getPublicUser);
    res.json({ users: results });
  });

  router.post('/friends/add', (req, res) => {
    const { fromUid, targetUid } = req.body || {};
    const from = store.users[fromUid];
    const target = store.users[targetUid];
    if (!from || !target || fromUid === targetUid) {
      return res.status(400).json({ error: 'Invalid friend request' });
    }
    if (!requireUser(req, res, fromUid)) return;
    if (!from.friends.includes(targetUid)) {
      from.friends.push(targetUid);
    }
    if (!target.friends.includes(fromUid) && !target.pendingRequests.includes(fromUid)) {
      target.pendingRequests.push(fromUid);
    }
    persistStore();
    res.json({ ok: true, mutual: target.friends.includes(fromUid) });
  });

  router.post('/friends/accept', (req, res) => {
    const { uid, requesterUid } = req.body || {};
    const user = store.users[uid];
    const requester = store.users[requesterUid];
    if (!user || !requester) return res.status(400).json({ error: 'Invalid request' });
    if (!requireUser(req, res, uid)) return;
    if (!user.pendingRequests.includes(requesterUid)) {
      return res.status(400).json({ error: 'Koi pending request nahi hai.' });
    }
    user.pendingRequests = user.pendingRequests.filter((id) => id !== requesterUid);
    if (!user.friends.includes(requesterUid)) user.friends.push(requesterUid);
    if (!requester.friends.includes(uid)) requester.friends.push(uid);
    persistStore();
    res.json({ ok: true });
  });

  // Moments feed
  router.get('/moments', (_req, res) => {
    res.json({ moments: store.moments.slice().reverse().slice(0, 30) });
  });

  router.post('/moments', (req, res) => {
    const { uid, text } = req.body || {};
    const user = store.users[uid];
    if (!user || !String(text || '').trim()) {
      return res.status(400).json({ error: 'User and moment text required' });
    }
    if (!requireUser(req, res, uid)) return;
    const moment = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      uid: user.uid,
      authorName: user.name,
      authorAvatar: user.avatar,
      text: String(text).trim().slice(0, 240),
      likes: 0,
      createdAt: new Date().toISOString(),
    };
    store.moments.push(moment);
    if (store.moments.length > 200) store.moments.splice(0, store.moments.length - 200);
    recordDailyAction(user, 'postedMoment');
    persistStore();
    res.json({ moment });
  });

  // 7-Day Daily Streak Reward (25, 50, 75, 100, 125, 150, 175)
  router.get('/rewards/status/:uid', (req, res) => {
    const user = store.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    const today = todayIST();
    const yesterday = new Date(Date.now() + 5.5 * 60 * 60 * 1000 - 86400000).toISOString().slice(0, 10);
    const claimedToday = user.lastDailyClaim === today;
    const isConsecutive = user.lastDailyClaim === yesterday || claimedToday;
    const effectiveStreak = isConsecutive ? (user.streakDay || 0) : 0;
    const nextDay = claimedToday ? effectiveStreak : (effectiveStreak % 7) + 1;

    res.json({
      schedule: DAILY_STREAK_REWARDS,
      streakDay: effectiveStreak,
      nextDay,
      claimedToday,
      nextRewardCoins: DAILY_STREAK_REWARDS[(nextDay - 1) % 7],
    });
  });

  router.post('/rewards/daily', (req, res) => {
    const { uid } = req.body || {};
    const user = store.users[uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!requireUser(req, res, uid)) return;

    const today = todayIST();
    if (user.lastDailyClaim === today) {
      return res.status(400).json({ error: 'Aaj ka daily reward pehle hi claim ho chuka hai!' });
    }
    const yesterday = new Date(Date.now() + 5.5 * 60 * 60 * 1000 - 86400000).toISOString().slice(0, 10);
    const nextDay = user.lastDailyClaim === yesterday ? ((user.streakDay || 0) % 7) + 1 : 1;
    const bonus = DAILY_STREAK_REWARDS[nextDay - 1];

    user.coins = (user.coins || 0) + bonus;
    user.streakDay = nextDay;
    user.lastDailyClaim = today;
    persistStore();
    res.json({ ok: true, bonus, day: nextDay, coins: user.coins, user: getPublicUser(user) });
  });

  // Daily Challenges (earn Points + small Coins)
  router.get('/challenges/:uid', (req, res) => {
    const user = store.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    const prog = ensureDailyProgress(user);
    const list = CHALLENGES_CATALOG.map((c) => ({
      ...c,
      completed: Boolean(prog[c.actionKey]),
      claimed: prog.claimedIds.includes(c.id),
    }));
    res.json({ challenges: list });
  });

  router.post('/challenges/claim', (req, res) => {
    const { uid, challengeId } = req.body || {};
    const user = store.users[uid];
    const ch = CHALLENGES_CATALOG.find((c) => c.id === challengeId);
    if (!user || !ch) return res.status(400).json({ error: 'Invalid challenge request' });
    if (!requireUser(req, res, uid)) return;
    const prog = ensureDailyProgress(user);
    if (!prog[ch.actionKey]) {
      return res.status(400).json({ error: 'Pehle ye challenge complete karein!' });
    }
    if (prog.claimedIds.includes(ch.id)) {
      return res.status(400).json({ error: 'Aaj ye challenge pehle hi claim ho chuka hai!' });
    }
    prog.claimedIds.push(ch.id);
    user.points = (user.points || 0) + ch.rewardPoints;
    user.coins = (user.coins || 0) + ch.rewardCoins;
    persistStore();
    res.json({ ok: true, user: getPublicUser(user), rewardPoints: ch.rewardPoints, rewardCoins: ch.rewardCoins });
  });

  // Coin Buying Store
  router.get('/shop/packs', (req, res) => {
    const uid = String(req.query.uid || '');
    const orders = uid
      ? store.coinOrders.filter((o) => o.uid === uid).slice(-10).reverse()
      : [];
    res.json({
      packs: store.coinPacks,
      upiId: store.settings.upiId || 'owner@upi',
      instantDemoTopup: Boolean(store.settings.instantDemoTopup),
      orders,
    });
  });

  router.post('/shop/buy', (req, res) => {
    const { uid, packId, paymentRef = '' } = req.body || {};
    const user = store.users[uid];
    const pack = store.coinPacks.find((p) => p.id === packId);
    if (!user || !pack) return res.status(400).json({ error: 'Valid player aur coin pack select karein.' });
    if (!requireUser(req, res, uid)) return;

    const autoApprove = Boolean(store.settings.instantDemoTopup);
    const order = {
      id: `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      uid: user.uid,
      userName: user.name,
      packId: pack.id,
      packName: pack.name,
      coins: pack.coins,
      priceInr: pack.priceInr,
      paymentRef: String(paymentRef || (autoApprove ? 'INSTANT-DEMO' : 'UPI-PENDING')).trim().slice(0, 60),
      status: autoApprove ? 'approved' : 'pending',
      createdAt: new Date().toISOString(),
    };
    store.coinOrders.push(order);
    if (store.coinOrders.length > 300) store.coinOrders.shift();

    if (autoApprove) {
      user.coins = (user.coins || 0) + pack.coins;
    }
    persistStore();

    res.json({
      ok: true,
      order,
      user: getPublicUser(user),
      message: autoApprove
        ? `🪙 +${pack.coins} coins turant credit ho gaye!`
        : `Order ${order.id} submit ho gaya! Admin approval ke baad coins add honge.`,
    });
  });

  router.get('/gifts', (_req, res) => {
    res.json({ gifts: store.gifts });
  });

  // Diamond-to-Coin Exchange & Host Payout Requests
  router.post('/wallet/convert-diamonds', (req, res) => {
    const { uid, diamonds } = req.body || {};
    if (!requireUser(req, res, uid)) return;
    const user = store.users[uid];
    const amt = Math.floor(Number(diamonds || 0));
    if (!user || amt < 10) {
      return res.status(400).json({ error: 'Kam se kam 10 Diamonds convert karne honge.' });
    }
    if ((user.diamonds || 0) < amt) {
      return res.status(400).json({ error: 'Insufficient Diamonds balance!' });
    }
    user.diamonds -= amt;
    user.coins = (user.coins || 0) + amt;
    persistStore();
    res.json({ ok: true, user: getPublicUser(user), converted: amt });
  });

  router.post('/wallet/payout', (req, res) => {
    const { uid, diamonds, upiId } = req.body || {};
    if (!requireUser(req, res, uid)) return;
    const user = store.users[uid];
    const amt = Math.floor(Number(diamonds || 0));
    const cleanUpi = String(upiId || '').trim().slice(0, 60);
    if (!user || amt < 100 || !cleanUpi.includes('@')) {
      return res.status(400).json({ error: 'Kam se kam 100 Diamonds aur valid UPI ID daalein.' });
    }
    if ((user.diamonds || 0) < amt) {
      return res.status(400).json({ error: 'Insufficient Diamonds balance!' });
    }
    user.diamonds -= amt;
    const reqObj = {
      id: `PAY-${Date.now()}`,
      uid: user.uid,
      userName: user.name,
      diamonds: amt,
      upiId: cleanUpi,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    store.payoutRequests.push(reqObj);
    if (store.payoutRequests.length > 300) store.payoutRequests.shift();
    persistStore();
    res.json({ ok: true, payout: reqObj, user: getPublicUser(user) });
  });

  router.get('/wallet/payouts/:uid', (req, res) => {
    if (!requireUser(req, res, req.params.uid)) return;
    const list = store.payoutRequests.filter((p) => p.uid === req.params.uid).slice(-10).reverse();
    res.json({ payouts: list });
  });

  // VIP / Frames / Chat Bubbles Shop
  router.get('/shop/items', (_req, res) => {
    res.json({ items: SHOP_ITEMS });
  });

  router.post('/shop/unlock-item', (req, res) => {
    const { uid, itemId } = req.body || {};
    if (!requireUser(req, res, uid)) return;
    const user = store.users[uid];
    const item = SHOP_ITEMS.find((i) => i.id === itemId);
    if (!user || !item) return res.status(400).json({ error: 'Invalid item' });
    user.unlockedItems = user.unlockedItems || [];

    if (!user.unlockedItems.includes(item.id)) {
      if ((user.coins || 0) < item.cost) {
        return res.status(400).json({ error: `${item.name} ke liye ${item.cost} coins chahiye!` });
      }
      user.coins -= item.cost;
      user.unlockedItems.push(item.id);
    }

    if (item.type === 'frame') user.activeFrame = item.style;
    if (item.type === 'bubble') user.activeBubble = item.style;
    if (item.type === 'title') user.titleBadge = item.style;
    if (item.type === 'vip') user.hasVipEntry = true;
    persistStore();
    res.json({ ok: true, user: getPublicUser(user), item });
  });

  // Promo Code Redeem
  router.post('/rewards/redeem', (req, res) => {
    const { uid, code } = req.body || {};
    if (!requireUser(req, res, uid)) return;
    const user = store.users[uid];
    const clean = String(code || '').trim().toUpperCase();
    const promo = store.promoCodes?.[clean];
    if (!user || !promo) {
      return res.status(400).json({ error: 'Invalid ya expired promo code!' });
    }
    if (promo.usedBy.includes(uid)) {
      return res.status(400).json({ error: 'Aap ye promo code pehle hi use kar chuke hain!' });
    }
    if (promo.usedBy.length >= promo.maxUses) {
      return res.status(400).json({ error: 'Promo code ki limit khatam ho gayi hai!' });
    }
    promo.usedBy.push(uid);
    user.coins = (user.coins || 0) + promo.coins;
    persistStore();
    res.json({ ok: true, coinsAdded: promo.coins, user: getPublicUser(user) });
  });

  // 1-on-1 Direct Messaging & Room Invites
  router.get('/dm/:uid/:peerUid', (req, res) => {
    if (!requireUser(req, res, req.params.uid)) return;
    const key = [req.params.uid, req.params.peerUid].sort().join('__');
    const messages = (store.directMessages[key] || []).slice(-40);
    res.json({ messages });
  });

  router.post('/dm/send', (req, res) => {
    const { fromUid, toUid, text, roomInviteId = null } = req.body || {};
    if (!requireUser(req, res, fromUid)) return;
    const from = store.users[fromUid];
    const to = store.users[toUid];
    const cleanText = String(text || '').trim().slice(0, 240);
    if (!from || !to || (!cleanText && !roomInviteId)) {
      return res.status(400).json({ error: 'Valid sender, recipient aur message zaroori hai.' });
    }
    const key = [fromUid, toUid].sort().join('__');
    if (!store.directMessages[key]) store.directMessages[key] = [];
    const msg = {
      id: `dm-${Date.now()}`,
      fromUid: from.uid,
      fromName: from.name,
      fromAvatar: from.avatar,
      toUid: to.uid,
      text: cleanText || `🎙️ Room #${roomInviteId} me aao!`,
      roomInviteId: roomInviteId ? String(roomInviteId) : null,
      ts: Date.now(),
    };
    store.directMessages[key].push(msg);
    if (store.directMessages[key].length > 100) store.directMessages[key].shift();
    persistStore();

    if (onlineUids.has(toUid)) {
      for (const sid of onlineUids.get(toUid)) {
        io.to(sid).emit('dm:message', msg);
        io.to(sid).emit('error:toast', roomInviteId
          ? `🎙️ ${from.name} ne Room #${roomInviteId} me invite bheja!`
          : `💬 ${from.name}: ${msg.text}`);
      }
    }
    res.json({ ok: true, message: msg });
  });

  // Owner-Only Admin Login & Control Panel APIs
  router.post('/admin/login', authRateLimit, (req, res) => {
    const { username, password } = req.body || {};
    const validUser = String(username || '').trim().toLowerCase() === OWNER_USERNAME.toLowerCase();
    const validPass = verifyAdminPassword(password);
    if (!validUser || !validPass) {
      return res.status(401).json({ error: 'Galat Admin Username ya Password!' });
    }
    const token = createSessionToken({ admin: OWNER_USERNAME, role: 'owner' }, 12 * 60 * 60 * 1000);
    res.json({ ok: true, token, admin: { username: OWNER_USERNAME } });
  });

  router.get('/admin/overview', requireOwnerAdmin, (_req, res) => {
    const allUsers = Object.values(store.users).map(getPublicUser);
    const onlineCount = allUsers.filter((u) => u.isOnline).length;
    const totalCoins = allUsers.reduce((acc, u) => acc + (u.coins || 0), 0);
    const totalDiamonds = allUsers.reduce((acc, u) => acc + (u.diamonds || 0), 0);
    res.json({
      stats: {
        totalUsers: allUsers.length,
        onlineUsers: onlineCount,
        activeRooms: rooms.size,
        totalGiftsSent: store.giftHistory.length,
        totalCoins,
        totalDiamonds,
        pendingOrders: store.coinOrders.filter((o) => o.status === 'pending').length,
        pendingPayouts: store.payoutRequests.filter((p) => p.status === 'pending').length,
      },
      settings: getPublicSettings(),
      gifts: store.gifts,
      coinPacks: store.coinPacks,
      coinOrders: store.coinOrders.slice(-40).reverse(),
      payoutRequests: store.payoutRequests.slice(-40).reverse(),
      promoCodes: Object.values(store.promoCodes || {}),
      users: allUsers,
      rooms: Array.from(rooms.values()).map(serializeRoomSummary),
      giftHistory: store.giftHistory.slice(-50).reverse(),
    });
  });

  router.post('/admin/promos', requireOwnerAdmin, (req, res) => {
    const { code, coins, maxUses = 100 } = req.body || {};
    const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 3 || !Number.isFinite(Number(coins)) || Math.floor(Number(coins)) < 1) {
      return res.status(400).json({ error: 'Valid promo code aur coin amount daalein.' });
    }
    store.promoCodes[clean] = { code: clean, coins: Math.floor(Number(coins)), maxUses: Math.max(1, Math.floor(Number(maxUses)) || 100), usedBy: [] };
    persistStore();
    res.json({ ok: true, promo: store.promoCodes[clean] });
  });

  router.post('/admin/payouts/:id/approve', requireOwnerAdmin, (req, res) => {
    const payout = store.payoutRequests.find((p) => p.id === req.params.id);
    if (!payout || payout.status !== 'pending') {
      return res.status(400).json({ error: 'Pending payout request nahi mila.' });
    }
    payout.status = 'paid';
    persistStore();
    if (onlineUids.has(payout.uid)) {
      for (const sid of onlineUids.get(payout.uid)) {
        io.to(sid).emit('error:toast', `💸 Payout ${payout.id} (${payout.diamonds} 💎) paid!`);
      }
    }
    res.json({ ok: true, payout });
  });

  router.post('/admin/payouts/:id/reject', requireOwnerAdmin, (req, res) => {
    const payout = store.payoutRequests.find((p) => p.id === req.params.id);
    if (!payout || payout.status !== 'pending') {
      return res.status(400).json({ error: 'Pending payout request nahi mila.' });
    }
    payout.status = 'rejected';
    const user = store.users[payout.uid];
    if (user) {
      user.diamonds = (user.diamonds || 0) + payout.diamonds;
      const pub = getPublicUser(user);
      if (onlineUids.has(user.uid)) {
        for (const sid of onlineUids.get(user.uid)) {
          io.to(sid).emit('user:updated', pub);
          io.to(sid).emit('error:toast', `Payout ${payout.id} reject hua — ${payout.diamonds} 💎 refund ho gaye.`);
        }
      }
    }
    persistStore();
    res.json({ ok: true, payout });
  });

  router.post('/admin/orders/:orderId/approve', requireOwnerAdmin, (req, res) => {
    const order = store.coinOrders.find((o) => o.id === req.params.orderId);
    if (!order || order.status !== 'pending') {
      return res.status(400).json({ error: 'Pending order nahi mila.' });
    }
    const user = store.users[order.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });

    order.status = 'approved';
    user.coins = (user.coins || 0) + order.coins;
    persistStore();
    const pub = getPublicUser(user);
    if (onlineUids.has(user.uid)) {
      for (const sid of onlineUids.get(user.uid)) {
        io.to(sid).emit('user:updated', pub);
        io.to(sid).emit('error:toast', `✅ Coin purchase approved! +${order.coins} 🪙 credited!`);
      }
    }
    res.json({ ok: true, order, user: pub });
  });

  router.post('/admin/orders/:orderId/reject', requireOwnerAdmin, (req, res) => {
    const order = store.coinOrders.find((o) => o.id === req.params.orderId);
    if (!order || order.status !== 'pending') {
      return res.status(400).json({ error: 'Pending order nahi mila.' });
    }
    order.status = 'rejected';
    persistStore();
    res.json({ ok: true, order });
  });

  router.post('/admin/settings', requireOwnerAdmin, (req, res) => {
    const updates = req.body || {};
    const allowed = [
      'appName',
      'signupBonusCoins',
      'dailyRewardCoins',
      'gameWinRewardCoins',
      'hostDiamondSharePercent',
      'allowGuestRooms',
      'maintenanceMode',
      'instantDemoTopup',
      'upiId',
      'stunUrl',
      'turnUrl',
      'turnUsername',
      'turnCredential',
    ];
    const numericKeys = ['signupBonusCoins', 'dailyRewardCoins', 'gameWinRewardCoins', 'hostDiamondSharePercent'];
    const booleanKeys = ['allowGuestRooms', 'maintenanceMode', 'instantDemoTopup'];
    for (const key of allowed) {
      if (updates[key] === undefined) continue;
      if (numericKeys.includes(key)) {
        const value = Number(updates[key]);
        if (!Number.isFinite(value) || value < 0) {
          return res.status(400).json({ error: `${key} ek valid non-negative number hona chahiye.` });
        }
        store.settings[key] = key === 'hostDiamondSharePercent' ? Math.min(100, value) : value;
      } else if (booleanKeys.includes(key)) {
        store.settings[key] = Boolean(updates[key]);
      } else {
        store.settings[key] = String(updates[key]).slice(0, 200);
      }
    }
    persistStore();
    io.emit('settings:updated', getPublicSettings());
    res.json({ ok: true, settings: getPublicSettings() });
  });

  router.post('/admin/gifts', requireOwnerAdmin, (req, res) => {
    const { id, name, icon, cost, diamonds, tier } = req.body || {};
    if (!name || !Number.isFinite(Number(cost)) || Number(cost) <= 0) {
      return res.status(400).json({ error: 'Gift name aur positive cost zaroori hai.' });
    }
    if (diamonds !== undefined && (!Number.isFinite(Number(diamonds)) || Number(diamonds) < 0)) {
      return res.status(400).json({ error: 'Diamonds valid non-negative number hona chahiye.' });
    }
    const validTier = ['normal', 'mid', 'luxury'].includes(tier) ? tier : Number(cost) >= 5000 ? 'luxury' : Number(cost) >= 250 ? 'mid' : 'normal';
    const existing = store.gifts.find((g) => g.id === id);
    if (existing) {
      existing.name = String(name).slice(0, 24);
      existing.icon = String(icon || existing.icon).slice(0, 8);
      existing.cost = Number(cost);
      existing.diamonds = Number(diamonds ?? Math.round(Number(cost) * 0.8));
      existing.tier = validTier;
    } else {
      store.gifts.push({
        id: id || `gift-${Date.now()}`,
        name: String(name).slice(0, 24),
        icon: String(icon || '🎁').slice(0, 8),
        cost: Number(cost),
        diamonds: Number(diamonds ?? Math.round(Number(cost) * 0.8)),
        tier: validTier,
      });
    }
    persistStore();
    io.emit('gifts:updated', store.gifts);
    res.json({ ok: true, gifts: store.gifts });
  });

  router.delete('/admin/gifts/:id', requireOwnerAdmin, (req, res) => {
    store.gifts = store.gifts.filter((g) => g.id !== req.params.id);
    persistStore();
    io.emit('gifts:updated', store.gifts);
    res.json({ ok: true, gifts: store.gifts });
  });

  router.post('/admin/users', requireOwnerAdmin, (req, res) => {
    const { name, username, password, avatar = '🎮', coins } = req.body || {};
    const cleanUsername = username ? String(username).trim().toLowerCase().slice(0, 24) : null;
    if (cleanUsername) {
      if (cleanUsername.length < 3) {
        return res.status(400).json({ error: 'Username kam se kam 3 characters ka hona chahiye.' });
      }
      const taken = Object.values(store.users).some((u) => u.username === cleanUsername);
      if (taken) return res.status(409).json({ error: 'Ye username pehle se maujood hai.' });
    }
    const user = createUser({
      name: name || cleanUsername || undefined,
      username: cleanUsername,
      passwordHash: password ? hashPassword(password) : null,
      avatar: String(avatar || '🎮').slice(0, 8),
    });
    if (coins !== undefined && Number(coins) >= 0) {
      user.coins = Number(coins);
      persistStore();
    }
    res.json({ ok: true, user: getPublicUser(user) });
  });

  router.post('/admin/users/:uid/coins', requireOwnerAdmin, (req, res) => {
    const user = store.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    const delta = Number(req.body?.delta);
    if (!Number.isFinite(delta)) return res.status(400).json({ error: 'Valid amount zaroori hai.' });
    user.coins = Math.max(0, (user.coins || 0) + delta);
    persistStore();
    const pub = getPublicUser(user);
    if (onlineUids.has(user.uid)) {
      for (const sid of onlineUids.get(user.uid)) {
        io.to(sid).emit('user:updated', pub);
        if (delta > 0) io.to(sid).emit('error:toast', `🪙 Admin ne aapko +${delta} coins bheje!`);
      }
    }
    res.json({ ok: true, user: pub });
  });

  router.post('/admin/users/:uid/send-gift', requireOwnerAdmin, (req, res) => {
    const receiver = store.users[req.params.uid];
    const { giftId, qty = 1 } = req.body || {};
    const gift = store.gifts.find((g) => g.id === giftId);
    if (!receiver || !gift) {
      return res.status(400).json({ error: 'Valid player UID aur gift zaroori hai.' });
    }
    const cleanQty = Math.max(1, Math.min(99, Number(qty) || 1));
    const totalCost = gift.cost * cleanQty;
    const sharePct = Number(store.settings.hostDiamondSharePercent || 80) / 100;
    const receiverDiamonds = Math.max(1, Math.round(totalCost * sharePct));

    receiver.diamonds = (receiver.diamonds || 0) + receiverDiamonds;
    receiver.charm = (receiver.charm || 0) + totalCost;

    store.giftHistory.push({
      id: `gh-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      roomId: 'ADMIN',
      fromUid: 'ADMIN',
      fromName: '👑 Official Admin',
      toUid: receiver.uid,
      toName: receiver.name,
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

    const pub = getPublicUser(receiver);
    if (onlineUids.has(receiver.uid)) {
      for (const sid of onlineUids.get(receiver.uid)) {
        io.to(sid).emit('user:updated', pub);
        io.to(sid).emit('gift:effect', {
          fromName: '👑 Official Admin',
          fromAvatar: '👑',
          toName: receiver.name,
          toAvatar: receiver.avatar,
          gift,
          qty: cleanQty,
          totalCost,
        });
      }
    }

    // Also broadcast if receiver is currently inside any active room
    for (const room of rooms.values()) {
      if (room.players.has(receiver.uid)) {
        io.to(room.roomId).emit('gift:effect', {
          fromName: '👑 Official Admin',
          fromAvatar: '👑',
          toName: receiver.name,
          toAvatar: receiver.avatar,
          gift,
          qty: cleanQty,
          totalCost,
        });
      }
    }

    res.json({ ok: true, user: pub, totalCost, diamondsEarned: receiverDiamonds });
  });

  router.post('/admin/users/:uid/points', requireOwnerAdmin, (req, res) => {
    const user = store.users[req.params.uid];
    if (!user) return res.status(404).json({ error: 'User not found' });
    const delta = Number(req.body?.delta);
    if (!Number.isFinite(delta)) return res.status(400).json({ error: 'Valid amount zaroori hai.' });
    user.points = Math.max(0, (user.points || 0) + delta);
    persistStore();
    const pub = getPublicUser(user);
    if (onlineUids.has(user.uid)) {
      for (const sid of onlineUids.get(user.uid)) {
        io.to(sid).emit('user:updated', pub);
      }
    }
    res.json({ ok: true, user: pub });
  });

  return router;
}
