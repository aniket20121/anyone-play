import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const LEGACY_STORE_PATH = path.join(DATA_DIR, 'store.json');
const DB_PATH = path.join(DATA_DIR, 'anyone-play.db');

export const onlineUids = new Map(); // uid -> Set(socketIds)

export const DEFAULT_GIFTS = [
  { id: 'rose', name: 'Sakura Rose', icon: '🌹', cost: 20, diamonds: 16, tier: 'normal' },
  { id: 'bouquet', name: 'Pink Bouquet', icon: '💐', cost: 50, diamonds: 40, tier: 'normal' },
  { id: 'butterfly', name: 'Crystal Butterfly', icon: '🦋', cost: 75, diamonds: 60, tier: 'normal' },
  { id: 'bird', name: 'Love Bird', icon: '🕊️', cost: 100, diamonds: 80, tier: 'normal' },
  { id: 'teddy', name: 'Plush Teddy', icon: '🧸', cost: 150, diamonds: 120, tier: 'mid' },
  { id: 'mic', name: 'Gold Mic', icon: '🎤', cost: 250, diamonds: 200, tier: 'mid' },
  { id: 'crown', name: 'Queen Crown', icon: '👑', cost: 500, diamonds: 400, tier: 'mid' },
  { id: 'car', name: 'Pink Roadster', icon: '🏎️', cost: 1000, diamonds: 800, tier: 'mid' },
  { id: 'ring', name: 'Diamond Ring', icon: '💍', cost: 2000, diamonds: 1600, tier: 'luxury' },
  { id: 'unicorn', name: 'Rainbow Unicorn', icon: '🦄', cost: 3500, diamonds: 2800, tier: 'luxury' },
  { id: 'plane', name: 'Private Jet', icon: '✈️', cost: 5000, diamonds: 4000, tier: 'luxury' },
  { id: 'castle', name: 'Sakura Castle', icon: '🏰', cost: 10000, diamonds: 8000, tier: 'luxury' },
];

export const EMOJI_QUIZ_BANK = [
  { emojis: '🦁👑', answer: 'lion king', hint: 'Famous movie' },
  { emojis: '☕🌧️🎶', answer: 'monsoon', hint: 'Rainy vibe' },
  { emojis: '🍕🧀🔥', answer: 'pizza', hint: 'Cheesy food' },
  { emojis: '🚀🌕👨‍🚀', answer: 'space', hint: 'Galaxy' },
  { emojis: '💃🕺🎉', answer: 'party', hint: 'Celebration' },
  { emojis: '🍦🍓☀️', answer: 'ice cream', hint: 'Sweet treat' },
  { emojis: '🎧🎤🎶', answer: 'music', hint: 'Singing' },
  { emojis: '🦋🌸✨', answer: 'spring', hint: 'Season of flowers' },
];

export const BESTIE_QUESTIONS = [
  { q: 'Perfect hangout drink?', a: '☕ Coffee', b: '🍵 Masala Chai' },
  { q: 'Weekend mood?', a: '💃 Party Night', b: '🎬 Cozy Movie' },
  { q: 'Dream trip?', a: '🏔️ Mountains', b: '🏖️ Beach' },
];

export const SPY_WORD_PAIRS = [
  ['Coffee', 'Tea'],
  ['Cricket', 'Football'],
  ['Instagram', 'TikTok'],
  ['Pizza', 'Burger'],
  ['Guitar', 'Piano'],
  ['iPhone', 'Android'],
  ['Mango', 'Pineapple'],
  ['Bus', 'Train'],
  ['Sun', 'Moon'],
  ['Doctor', 'Nurse'],
];

export const DRAW_WORDS = [
  'Spaceship',
  'Guitar',
  'Pizza',
  'Rainbow',
  'Microphone',
  'Elephant',
  'Crown',
  'Football',
  'Ice Cream',
  'Castle',
  'Butterfly',
  'Sunglasses',
];

export const MIC_GRAB_PROMPTS = [
  'Dil',
  'Pyar',
  'Raat',
  'Chand',
  'Barish',
  'Dost',
  'Party',
  'Dream',
  'Fire',
  'Dance',
];

export const TRUTH_PROMPTS = [
  'Sabse embarrassing moment kaunsa tha?',
  'Is room me sabse funny person kaun lagta hai aur kyun?',
  'Aapne last time jhooth kab aur kyun bola tha?',
  'Apna sabse weird talent batao!',
  'Kisi ek dream destination ka naam batao jahan aap jaana chahte ho.',
];

export const DARE_PROMPTS = [
  'Mic on karke 10 second tak apna favorite gaana gao!',
  'Kisi bhi actor ki 1 line mimicry karke sunao.',
  '15 second bina "Haan" ya "Na" bole room ke 2 sawalon ka jawab do!',
  'Apni aawaz robot style me karke sabko hello bolo.',
  'Kisi ek player ki tareef me 2 shayari lines banao!',
];

export const DAILY_STREAK_REWARDS = [25, 50, 75, 100, 125, 150, 175];

export const DEFAULT_COIN_PACKS = [
  { id: 'pack-500', name: 'Starter Pack', coins: 500, priceInr: 49, badge: 'Popular' },
  { id: 'pack-1500', name: 'Party Pack', coins: 1500, priceInr: 129, badge: '+15% Bonus' },
  { id: 'pack-5000', name: 'VIP Pack', coins: 5000, priceInr: 399, badge: 'Best Value' },
  { id: 'pack-12000', name: 'Royal Pack', coins: 12000, priceInr: 899, badge: 'Mega' },
];

export const CHALLENGES_CATALOG = [
  { id: 'seat', title: 'Take a Mic Seat in any Voice Room', actionKey: 'joinedSeat', rewardPoints: 25, rewardCoins: 15 },
  { id: 'game', title: 'Play 1 Mini-Game Round', actionKey: 'playedGame', rewardPoints: 40, rewardCoins: 25 },
  { id: 'gift', title: 'Send a Gift to any Player', actionKey: 'sentGift', rewardPoints: 50, rewardCoins: 30 },
  { id: 'moment', title: 'Post a Moment in Social Feed', actionKey: 'postedMoment', rewardPoints: 20, rewardCoins: 10 },
];

export const SHOP_ITEMS = [
  { id: 'frame-sakura', type: 'frame', name: 'Sakura Blossom Frame', icon: '🌸', cost: 150, style: 'sakura' },
  { id: 'frame-gold', type: 'frame', name: 'Gold Crown Frame', icon: '👑', cost: 200, style: 'gold' },
  { id: 'frame-neon', type: 'frame', name: 'Cyber Neon Frame', icon: '⚡', cost: 500, style: 'neon' },
  { id: 'vip-entry', type: 'vip', name: 'VIP Room Entry Banner', icon: '🌟', cost: 800, style: 'vip' },
  { id: 'bubble-pink', type: 'bubble', name: 'Sakura Pink Chat Bubble', icon: '💬', cost: 250, style: 'pink' },
  { id: 'bubble-lavender', type: 'bubble', name: 'Lavender Dream Bubble', icon: '💜', cost: 350, style: 'lavender' },
  { id: 'bubble-gold', type: 'bubble', name: 'Royal Gold Chat Bubble', icon: '✨', cost: 450, style: 'gold' },
  { id: 'title-queen', type: 'title', name: '🌸 Rose Queen Title', icon: '🎀', cost: 300, style: '🌸 Rose Queen' },
  { id: 'title-butterfly', type: 'title', name: '🦋 Social Butterfly Title', icon: '🦋', cost: 400, style: '🦋 Butterfly' },
];

const INITIAL_STORE = {
  nextUidNumber: 1002,
  nextRoomNumber: 8801,
  settings: {
    appName: 'Anyone Play',
    signupBonusCoins: 25,
    dailyRewardCoins: 25,
    gameWinRewardCoins: 150,
    hostDiamondSharePercent: 80,
    allowGuestRooms: true,
    maintenanceMode: false,
    instantDemoTopup: false,
    upiId: 'owner@upi',
    stunUrl: process.env.STUN_URL || 'stun:stun.l.google.com:19302',
    turnUrl: process.env.TURN_URL || '',
    turnUsername: process.env.TURN_USERNAME || '',
    turnCredential: process.env.TURN_CREDENTIAL || '',
  },
  gifts: DEFAULT_GIFTS,
  coinPacks: DEFAULT_COIN_PACKS,
  coinOrders: [],
  payoutRequests: [],
  directMessages: {},
  promoCodes: {
    ANYONE50: { code: 'ANYONE50', coins: 50, maxUses: 500, usedBy: [] },
    QUEEN100: { code: 'QUEEN100', coins: 100, maxUses: 200, usedBy: [] },
  },
  users: {
    'AP-1001': {
      uid: 'AP-1001',
      name: 'Owner Host',
      avatar: '👑',
      color: '#7c3aed',
      bio: 'Founder of Anyone Play',
      coins: 50000,
      diamonds: 1200,
      charm: 500,
      giftsSentValue: 400,
      points: 1000,
      unlockedItems: ['frame-gold', 'vip-entry'],
      activeFrame: 'gold',
      activeBubble: null,
      hasVipEntry: true,
      role: 'owner',
      friends: [],
      pendingRequests: [],
      streakDay: 0,
      lastDailyClaim: null,
      dailyProgress: null,
      createdAt: new Date().toISOString(),
    },
  },
  moments: [
    {
      id: 'm-1',
      uid: 'AP-1001',
      authorName: 'Owner Host',
      authorAvatar: '👑',
      text: 'Welcome to Anyone Play! Voice room join karo ya Who’s the Spy / Mic Grab start karo.',
      likes: 1,
      createdAt: new Date().toISOString(),
    },
  ],
  giftHistory: [],
};

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS kv_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    username TEXT UNIQUE,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS moments (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS gift_history (
    id TEXT PRIMARY KEY,
    ts INTEGER NOT NULL,
    data TEXT NOT NULL
  );
`);

function writeStoreToDb(targetStore) {
  db.exec('BEGIN');
  try {
    const upsertKv = db.prepare('INSERT OR REPLACE INTO kv_state (key, value) VALUES (?, ?)');
    upsertKv.run('nextUidNumber', JSON.stringify(targetStore.nextUidNumber));
    upsertKv.run('nextRoomNumber', JSON.stringify(targetStore.nextRoomNumber));
    upsertKv.run('settings', JSON.stringify(targetStore.settings));
    upsertKv.run('gifts', JSON.stringify(targetStore.gifts));
    upsertKv.run('coinPacks', JSON.stringify(targetStore.coinPacks || DEFAULT_COIN_PACKS));
    upsertKv.run('coinOrders', JSON.stringify(targetStore.coinOrders || []));
    upsertKv.run('payoutRequests', JSON.stringify(targetStore.payoutRequests || []));
    upsertKv.run('directMessages', JSON.stringify(targetStore.directMessages || {}));
    upsertKv.run('promoCodes', JSON.stringify(targetStore.promoCodes || INITIAL_STORE.promoCodes));

    db.exec('DELETE FROM users');
    const upsertUser = db.prepare('INSERT OR REPLACE INTO users (uid, username, data) VALUES (?, ?, ?)');
    for (const user of Object.values(targetStore.users)) {
      upsertUser.run(user.uid, user.username || null, JSON.stringify(user));
    }

    // Full replace so capped/trimmed lists don't resurrect on reload.
    db.exec('DELETE FROM moments');
    const upsertMoment = db.prepare('INSERT OR REPLACE INTO moments (id, created_at, data) VALUES (?, ?, ?)');
    for (const m of targetStore.moments) {
      upsertMoment.run(m.id, m.createdAt || '', JSON.stringify(m));
    }

    db.exec('DELETE FROM gift_history');
    const upsertGift = db.prepare('INSERT OR REPLACE INTO gift_history (id, ts, data) VALUES (?, ?, ?)');
    for (const g of targetStore.giftHistory) {
      upsertGift.run(g.id, Number(g.ts || 0), JSON.stringify(g));
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function loadStore() {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (userCount === 0) {
    let seed = structuredClone(INITIAL_STORE);
    if (fs.existsSync(LEGACY_STORE_PATH)) {
      try {
        const legacy = JSON.parse(fs.readFileSync(LEGACY_STORE_PATH, 'utf8'));
        seed = {
          ...seed,
          ...legacy,
          settings: { ...INITIAL_STORE.settings, ...(legacy.settings || {}) },
        };
      } catch {
        // Fall back to default seed
      }
    }
    writeStoreToDb(seed);
    return seed;
  }

  const kvRows = db.prepare('SELECT key, value FROM kv_state').all();
  const kv = Object.fromEntries(kvRows.map((r) => [r.key, JSON.parse(r.value)]));
  const users = Object.fromEntries(
    db.prepare('SELECT uid, data FROM users').all().map((r) => [r.uid, JSON.parse(r.data)])
  );
  const moments = db.prepare('SELECT data FROM moments ORDER BY created_at ASC').all().map((r) => JSON.parse(r.data));
  const giftHistory = db.prepare('SELECT data FROM gift_history ORDER BY ts ASC').all().map((r) => JSON.parse(r.data));

  return {
    nextUidNumber: kv.nextUidNumber ?? INITIAL_STORE.nextUidNumber,
    nextRoomNumber: kv.nextRoomNumber ?? INITIAL_STORE.nextRoomNumber,
    settings: { ...INITIAL_STORE.settings, ...(kv.settings || {}) },
    gifts: kv.gifts || INITIAL_STORE.gifts,
    coinPacks: kv.coinPacks || DEFAULT_COIN_PACKS,
    coinOrders: kv.coinOrders || [],
    payoutRequests: kv.payoutRequests || [],
    directMessages: kv.directMessages || {},
    promoCodes: kv.promoCodes || INITIAL_STORE.promoCodes,
    users,
    moments,
    giftHistory,
  };
}

export const store = loadStore();

export function persistStore() {
  try {
    writeStoreToDb(store);
  } catch (err) {
    console.error('Failed to persist SQLite store:', err.message);
  }
}

export function computeUserLevel(user) {
  const giftValueTotal = (user.charm || 0) + (user.giftsSentValue || 0);
  const level = 1 + Math.floor(Math.sqrt(giftValueTotal / 100));
  const currentLevelFloor = ((level - 1) ** 2) * 100;
  const nextLevelThreshold = (level ** 2) * 100;
  return {
    level,
    giftValueTotal,
    currentLevelFloor,
    nextLevelThreshold,
  };
}

export function ensureDailyProgress(user) {
  const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10); // IST
  if (!user.dailyProgress || user.dailyProgress.date !== today) {
    user.dailyProgress = {
      date: today,
      joinedSeat: false,
      playedGame: false,
      sentGift: false,
      postedMoment: false,
      claimedIds: [],
    };
  }
  return user.dailyProgress;
}

export function recordDailyAction(user, actionKey) {
  if (!user) return;
  const prog = ensureDailyProgress(user);
  if (!prog[actionKey]) {
    prog[actionKey] = true;
    persistStore();
  }
}

export function createUser({ name, username = null, passwordHash = null, avatar = '🎮', color = '#6366f1' }) {
  const uid = `AP-${store.nextUidNumber++}`;
  const user = {
    uid,
    username: username ? String(username).trim().toLowerCase().slice(0, 24) : null,
    passwordHash,
    name: String(name || `Player ${uid}`).trim().slice(0, 24),
    avatar: String(avatar || '🎮').slice(0, 8),
    color: String(color || '#6366f1').slice(0, 20),
    bio: 'Ready to play & chat!',
    coins: store.settings.signupBonusCoins,
    diamonds: 0,
    charm: 0,
    giftsSentValue: 0,
    points: 0,
    unlockedItems: [],
    activeFrame: null,
    activeBubble: null,
    titleBadge: null,
    hasVipEntry: false,
    role: 'player',
    friends: [],
    pendingRequests: [],
    streakDay: 0,
    lastDailyClaim: null,
    dailyProgress: null,
    createdAt: new Date().toISOString(),
  };
  store.users[uid] = user;
  persistStore();
  return user;
}

export function getPublicUser(user) {
  if (!user) return null;
  const isOnline = onlineUids.has(user.uid) && onlineUids.get(user.uid).size > 0;
  const lvl = computeUserLevel(user);
  return {
    uid: user.uid,
    username: user.username || null,
    name: user.name,
    avatar: user.avatar,
    color: user.color,
    bio: user.bio,
    role: user.role,
    coins: user.coins || 0,
    diamonds: user.diamonds || 0,
    charm: user.charm || 0,
    giftsSentValue: user.giftsSentValue || 0,
    points: user.points || 0,
    unlockedItems: user.unlockedItems || [],
    activeFrame: user.activeFrame || null,
    activeBubble: user.activeBubble || null,
    titleBadge: user.titleBadge || null,
    hasVipEntry: Boolean(user.hasVipEntry),
    level: lvl.level,
    giftValueTotal: lvl.giftValueTotal,
    nextLevelThreshold: lvl.nextLevelThreshold,
    currentLevelFloor: lvl.currentLevelFloor,
    streakDay: user.streakDay || 0,
    lastDailyClaim: user.lastDailyClaim || null,
    isOnline,
    createdAt: user.createdAt,
  };
}

export function getPublicSettings() {
  const { turnCredential, ...safe } = store.settings;
  return {
    ...safe,
    hasTurnConfigured: Boolean(store.settings.turnUrl),
  };
}

export function getIceServers() {
  const servers = [
    { urls: store.settings.stunUrl || 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];
  if (store.settings.turnUrl) {
    servers.push({
      urls: store.settings.turnUrl,
      username: store.settings.turnUsername || undefined,
      credential: store.settings.turnCredential || undefined,
    });
  }
  return servers;
}
