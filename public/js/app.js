import { renderGameBoard, drawIncomingStroke } from './games.js';

const socket = io();
const state = {
  user: null,
  token: localStorage.getItem('anyone_play_token') || '',
  settings: null,
  gifts: [],
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  currentRoom: null,
  secretState: null,
  speakingUids: new Set(),
  micOn: false,
  localStream: null,
  peers: new Map(), // remoteSocketId -> RTCPeerConnection
  offeredPeers: new Set(),
};

const clearCanvasRef = { current: null };

// Helper API wrapper
async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  let res;
  try {
    res = await fetch(`/api${path}`, {
      ...options,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Server se connect nahi ho raha — server jag raha ho sakta hai, 30 second ruk kar dobara try karein.');
  }
  const data = await res.json().catch(() => null);
  if (!data) throw new Error('Server jag raha hai — 30 second ruk kar dobara try karein.');
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function playChime(freq = 660) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    setTimeout(() => ctx.close().catch(() => {}), 350);
  } catch {
    // Ignore autoplay blocks
  }
}

function playSoundEffect(soundId) {
  const map = {
    clap: [520, 640, 760],
    laugh: [440, 587, 494, 659],
    drum: [140, 110, 160],
    alert: [880, 660, 880],
  };
  const notes = map[soundId] || [600];
  notes.forEach((f, idx) => setTimeout(() => playChime(f), idx * 90));
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}


// Growth: share / invite helpers (Web Share API + clipboard fallback)
function inviteText(roomId) {
  const link = roomId ? `${window.location.origin}/?room=${roomId}` : `${window.location.origin}/`;
  const code = state.user?.uid ? `\nMera Invite Code: ${state.user.uid}` : '';
  const roomLine = roomId ? `\nMere room (#${roomId}) me seedha join karo 👇` : '\nAccount banao aur room join karo 👇';
  return { title: 'Anyone Play — Voice Party & 10 Mini-Games',
    text: `🎧 Anyone Play par aao — doston ke saath live voice rooms me 10 mini-games khelo!${roomLine}${code}`,
    url: link };
}
async function shareInvite(roomId) {
  const data = inviteText(roomId);
  if (navigator.share) {
    try { await navigator.share(data); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  await copyText(`${data.text}\n${data.url}`, roomId ? `Invite link copied! Room #${roomId}` : 'Invite message copied! Doston ko bhej do 📤');
}
async function copyText(text, toastMsg) {
  try { await navigator.clipboard.writeText(text); showToast(toastMsg); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); showToast(toastMsg); }
    catch { showToast(text); }
    ta.remove();
  }
}
// PWA install hint
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (!localStorage.getItem('anyone_play_install_dismissed')) {
    document.getElementById('btn-install-app')?.classList.remove('hidden');
  }
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  document.getElementById('btn-install-app')?.classList.add('hidden');
  showToast('🎉 Anyone Play install ho gaya!');
});
function bindGrowth() {
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
  on('btn-share-game', () => shareInvite(state.currentRoom?.roomId));
  on('btn-share-game-gate', () => shareInvite(new URLSearchParams(window.location.search).get('room')));
  on('btn-copy-invite', () => { const d = inviteText(state.currentRoom?.roomId); copyText(`${d.text}\n${d.url}`, 'Invite message copied! 📋'); });
  on('btn-copy-invite-code', () => { if (state.user?.uid) copyText(state.user.uid, `Invite Code copied: ${state.user.uid}`); });
  on('btn-install-app', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice.catch(() => null);
    if (choice && choice.outcome !== 'accepted') localStorage.setItem('anyone_play_install_dismissed', '1');
    deferredInstallPrompt = null;
    document.getElementById('btn-install-app')?.classList.add('hidden');
  });
}

// Login gate: the game opens only for a registered, logged-in account.
let gateMode = 'login';
let gameStarted = false;

function setGateMode(mode) {
  gateMode = mode;
  document.getElementById('gate-tab-login').classList.toggle('active', mode === 'login');
  document.getElementById('gate-tab-register').classList.toggle('active', mode === 'register');
  document.getElementById('gate-name-group').classList.toggle('hidden', mode !== 'register');
  document.getElementById('gate-confirm-group').classList.toggle('hidden', mode !== 'register');
  document.getElementById('gate-password').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  document.getElementById('gate-submit').textContent =
    mode === 'register' ? 'Account Banao aur Game Kholo' : 'Login karke Game Kholo';
  document.getElementById('gate-note').textContent =
    mode === 'register'
      ? 'Username unique rakhein, password kam se kam 8 characters. Account bante hi aapki AP ID mil jayegi.'
      : 'Account hai to login karein. Naye player ho to Create Account se apni ID banayein.';
  document.getElementById('gate-error').classList.add('hidden');
}

function gateError(msg) {
  const el = document.getElementById('gate-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function bindGate() {
  document.getElementById('gate-tab-login').onclick = () => setGateMode('login');
  document.getElementById('gate-tab-register').onclick = () => setGateMode('register');
  document.getElementById('gate-toggle-password').onclick = () => {
    const input = document.getElementById('gate-password');
    input.type = input.type === 'password' ? 'text' : 'password';
  };
  document.getElementById('gate-form').onsubmit = async (e) => {
    e.preventDefault();
    const username = document.getElementById('gate-username').value.trim().toLowerCase().replace(/\s+/g, '');
    const password = document.getElementById('gate-password').value;
    const confirmPassword = document.getElementById('gate-confirm').value;
    const name = document.getElementById('gate-name').value.trim();
    if (!username || !password) return gateError('Username aur password dono likhein.');
    if (gateMode === 'register' && password.length < 8) return gateError('Password kam se kam 8 characters ka rakhein.');
    if (gateMode === 'register' && password !== confirmPassword) return gateError('Password aur confirm password match nahi ho rahe.');
    const btn = document.getElementById('gate-submit');
    btn.disabled = true;
    btn.textContent = 'Ruko, check ho raha hai…';
    try {
      const res = await api(gateMode === 'register' ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: gateMode === 'register' ? { username, password, confirmPassword, name } : { username, password },
      });
      await enterGame(res);
      showToast(gateMode === 'register' ? `Account ban gaya! Aapki ID: ${res.user.uid}` : `Welcome back, ${res.user.name}!`);
    } catch (err) {
      gateError(err.message);
    } finally {
      btn.disabled = false;
      setGateMode(gateMode);
    }
  };
}

async function init() {
  bindGate();
  bindGrowth();
  if (!state.token) return; // login gate stays up
  try {
    const res = await api('/auth/session', { method: 'POST', body: {} });
    await enterGame(res);
  } catch {
    state.token = '';
    localStorage.removeItem('anyone_play_token');
    localStorage.removeItem('anyone_play_uid');
  }
}

async function enterGame({ user, settings, token }) {
  state.user = user;
  state.settings = settings;
  if (token) {
    state.token = token;
    localStorage.setItem('anyone_play_token', token);
  }
  localStorage.setItem('anyone_play_uid', user.uid);
  document.getElementById('login-gate').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  if (gameStarted) { syncHeader(); return; }
  gameStarted = true;

  const [giftRes, rtcRes] = await Promise.allSettled([api('/gifts'), api('/rtc/config')]);
  if (giftRes.status === 'fulfilled') state.gifts = giftRes.value.gifts;
  if (rtcRes.status === 'fulfilled') state.iceServers = rtcRes.value.iceServers || state.iceServers;

  syncHeader();
  socket.emit('auth:online', { uid: state.user.uid, token: state.token });
  loadRooms();
  loadSocial();
  loadRewardsAndChallenges();
  bindEvents();

  // Apply saved theme & auto-join ?room=XXXX invite link
  if (localStorage.getItem('anyone_play_theme') === 'midnight') {
    document.body.classList.add('theme-midnight');
    document.getElementById('btn-toggle-theme').textContent = '🌙';
  }
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  if (urlRoom) joinRoom(urlRoom);
}

function syncHeader() {
  if (!state.user) return;
  const lvl = state.user.level || 1;
  const titleStr = state.user.titleBadge ? ` • ${state.user.titleBadge}` : '';
  document.getElementById('app-title').textContent = state.settings?.appName || 'Anyone Play';
  const ic=document.getElementById('my-invite-code'); if(ic) ic.textContent=state.user.uid;
  document.getElementById('header-uid').textContent = `${state.user.avatar} ${state.user.name} • Lv.${lvl}${titleStr}`;
  document.getElementById('header-coins').textContent = state.user.coins;
  document.getElementById('header-diamonds').textContent = state.user.diamonds;

  // Profile fields
  document.getElementById('profile-avatar-preview').textContent = state.user.avatar;
  document.getElementById('profile-name-preview').textContent = state.user.name;
  document.getElementById('profile-uid-preview').textContent = `${state.user.uid} • Lv.${lvl}`;
  const authText = document.getElementById('auth-status-text');
  if (authText) authText.textContent = `Logged in as @${state.user.username || ''} (${state.user.uid})`;
  document.getElementById('profile-stats-preview').textContent = `🏅 Lv.${lvl} • ✨ Charm: ${state.user.charm || 0} • ⭐ Points: ${state.user.points || 0}`;

  const floor = state.user.currentLevelFloor || 0;
  const nextT = state.user.nextLevelThreshold || 100;
  const totalGv = state.user.giftValueTotal || 0;
  const pct = Math.min(100, Math.max(0, Math.round(((totalGv - floor) / Math.max(1, nextT - floor)) * 100)));
  document.getElementById('profile-level-label').textContent = `Level ${lvl}`;
  document.getElementById('profile-level-xp').textContent = `${totalGv} / ${nextT} Gift Value`;
  document.getElementById('profile-level-bar').style.width = `${pct}%`;

  document.getElementById('profile-name-input').value = state.user.name;
  document.getElementById('profile-bio-input').value = state.user.bio || '';
  document.getElementById('auth-status-text').textContent = state.user.username
    ? `✅ Registered as @${state.user.username} — aap kisi bhi device par login kar sakte hain.`
    : 'Guest mode active — apna username/password set karke kisi bhi device par coins & UID recover karein.';
}

// Lobby & Search
async function loadRooms() {
  const q = document.getElementById('room-search-input').value.trim();
  const mode = document.getElementById('filter-mode').value;
  const language = document.getElementById('filter-language').value;
  const params = new URLSearchParams({ q, mode, language });
  const { rooms } = await api(`/rooms?${params.toString()}`);

  const container = document.getElementById('rooms-list');
  if (rooms.length === 0) {
    container.innerHTML = `<div class="card muted">Koi room nahi mila. "+ Room" dabakar naya room banayein!</div>`;
    return;
  }

  container.innerHTML = rooms
    .map(
      (r) => `
      <div class="room-item" data-join-room="${r.roomId}">
        <div>
          <div class="room-item-title">${r.modeIcon} ${escapeHtml(r.title)}</div>
          <div class="room-item-sub">ID: ${r.roomId} • ${escapeHtml(r.modeLabel)} • ${escapeHtml(r.language)}</div>
        </div>
        <div class="pill">👥 ${r.playerCount}/${r.maxPlayers}</div>
      </div>`
    )
    .join('');

  container.querySelectorAll('[data-join-room]').forEach((el) => {
    el.onclick = () => joinRoom(el.dataset.joinRoom);
  });
}

function joinRoom(roomId) {
  state.secretState = null;
  socket.emit('room:join', { roomId, uid: state.user.uid, token: state.token });
  document.getElementById('room-view').classList.remove('hidden');
}

async function leaveRoom() {
  stopMic();
  for (const pc of state.peers.values()) pc.close();
  state.peers.clear();
  state.offeredPeers.clear();
  document.getElementById('audio-container').innerHTML = '';
  socket.emit('room:leave');
  state.currentRoom = null;
  state.secretState = null;
  document.getElementById('room-view').classList.add('hidden');
  loadRooms();
}

// Render Live Room
function renderRoom() {
  const room = state.currentRoom;
  if (!room) return;
  const isHost = room.hostUid === state.user.uid;

  const roomView = document.getElementById('room-view');
  roomView.className = `room-view room-mood-${room.themeMood || 'sakura'}`;
  document.getElementById('room-title').textContent = `${room.modeIcon} ${room.title}`;
  document.getElementById('room-meta').textContent = `ID: ${room.roomId} • ${room.participants.length} online${room.raisedHands?.length ? ` • ✋ ${room.raisedHands.length}` : ''}`;

  document.getElementById('btn-start-game').classList.toggle('hidden', !isHost);
  document.getElementById('game-switch-select').classList.toggle('hidden', !isHost);
  document.getElementById('btn-add-bot').classList.toggle('hidden', !isHost);
  const moodSel = document.getElementById('room-mood-select');
  moodSel.classList.toggle('hidden', !isHost);
  moodSel.value = room.themeMood || 'sakura';

  // 8-Seat Voice Stage
  const stage = document.getElementById('voice-stage');
  stage.innerHTML = room.seats
    .map((seat) => {
      if (seat.locked) {
        return `<div class="seat-box" data-seat="${seat.index}"><div class="seat-avatar">🔒</div><div class="seat-name">Locked</div></div>`;
      }
      if (!seat.occupant) {
        return `<div class="seat-box" data-seat="${seat.index}"><div class="seat-avatar">+</div><div class="seat-name">Seat ${seat.index + 1}</div></div>`;
      }
      const occ = seat.occupant;
      const isSpeaking = state.speakingUids.has(occ.uid) && !seat.muted;
      const frameClass = occ.activeFrame ? `frame-${occ.activeFrame}` : '';
      return `
        <div class="seat-box ${isSpeaking ? 'speaking' : ''}" data-seat="${seat.index}" data-uid="${escapeHtml(occ.uid)}">
          <span class="seat-badge">${isSpeaking ? '<span class="eq-bars"><i></i><i></i><i></i></span>' : seat.muted ? '🔇' : '🎙️'}</span>
          <div class="seat-avatar ${frameClass}">${escapeHtml(occ.avatar)}</div>
          <div class="seat-name">${occ.isHost ? '👑 ' : ''}${escapeHtml(occ.name)}</div>
          <div class="muted" style="font-size:0.62rem;">Lv.${occ.level || 1}${occ.titleBadge ? ` ${escapeHtml(occ.titleBadge)}` : ''}</div>
        </div>
      `;
    })
    .join('');

  stage.querySelectorAll('.seat-box').forEach((box) => {
    box.onclick = () => {
      const idx = Number(box.dataset.seat);
      const seat = room.seats[idx];
      if (isHost && seat.uid !== state.user.uid) {
        openSeatActionMenu(seat);
        return;
      }
      if (!seat.occupant && !seat.locked) {
        socket.emit('seat:take', { seatIndex: idx });
      } else if (seat.uid === state.user.uid) {
        socket.emit('seat:leave');
      } else if (seat.uid) {
        openGiftModal(seat.uid);
      }
    };
  });

  // Game Board + Turn Timer
  const timerBar = document.getElementById('game-timer-bar');
  if (room.game.status === 'active' && room.game.turnEndsAt) {
    const sec = Math.max(0, Math.ceil((room.game.turnEndsAt - Date.now()) / 1000));
    document.getElementById('game-timer-sec').textContent = `${sec}s`;
    timerBar.classList.remove('hidden');
  } else {
    timerBar.classList.add('hidden');
  }

  renderGameBoard({
    container: document.getElementById('game-board'),
    room,
    currentUser: state.user,
    secretState: state.secretState,
    socket,
    onClearCanvasRef: clearCanvasRef,
  });

  // Chat
  const chatBox = document.getElementById('room-chat');
  chatBox.innerHTML = room.chat
    .map((m) =>
      m.type === 'system'
        ? `<div class="chat-msg system">${escapeHtml(m.text)}</div>`
        : `<div class="chat-msg ${m.bubble ? `bubble-${escapeHtml(m.bubble)}` : ''}"><strong>${escapeHtml(m.avatar)} ${escapeHtml(m.name)}:</strong> ${escapeHtml(m.text)}</div>`
    )
    .join('');
  chatBox.scrollTop = chatBox.scrollHeight;
}

// WebRTC Voice Engine
async function toggleMic() {
  if (state.micOn) {
    stopMic();
    socket.emit('seat:mute', { muted: true });
    return;
  }
  try {
    state.localStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    state.micOn = true;
    const btn = document.getElementById('btn-mic-toggle');
    btn.textContent = '🎙️';
    btn.classList.remove('mic-off');
    btn.classList.add('mic-on');
    socket.emit('seat:mute', { muted: false });
    setupSpeakingDetector(state.localStream);
    // Peers created while mic was off have no local track — add + renegotiate.
    for (const [remoteId, pc] of state.peers) {
      if (pc.getSenders().length === 0) {
        state.localStream.getTracks().forEach((track) => pc.addTrack(track, state.localStream));
        state.offeredPeers.delete(remoteId);
      }
    }
    connectVoicePeers();
  } catch {
    showToast('Mic permission nahi mili ya mic unavailable hai.');
  }
}

function stopMic() {
  state.micOn = false;
  if (state.localStream) {
    state.localStream.getTracks().forEach((t) => t.stop());
    state.localStream = null;
  }
  const btn = document.getElementById('btn-mic-toggle');
  btn.textContent = '🔇';
  btn.classList.remove('mic-on');
  btn.classList.add('mic-off');
  socket.emit('voice:speaking', { speaking: false });
}

function setupSpeakingDetector(stream) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  const src = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  src.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  let lastSpeaking = false;

  const tick = () => {
    if (!state.micOn) {
      ctx.close().catch(() => {});
      return;
    }
    analyser.getByteFrequencyData(data);
    const avg = data.reduce((a, b) => a + b, 0) / data.length;
    const speaking = avg > 16;
    if (speaking !== lastSpeaking) {
      lastSpeaking = speaking;
      socket.emit('voice:speaking', { speaking });
      if (speaking) state.speakingUids.add(state.user.uid);
      else state.speakingUids.delete(state.user.uid);
      renderRoom();
    }
    requestAnimationFrame(tick);
  };
  tick();
}

function getOrCreatePeer(remoteSocketId) {
  if (state.peers.has(remoteSocketId)) return state.peers.get(remoteSocketId);
  const pc = new RTCPeerConnection({
    iceServers: state.iceServers,
  });
  if (state.localStream) {
    state.localStream.getTracks().forEach((track) => pc.addTrack(track, state.localStream));
  }
  pc.onicecandidate = (e) => {
    if (e.candidate) {
      socket.emit('webrtc:ice', { targetSocketId: remoteSocketId, candidate: e.candidate });
    }
  };
  pc.ontrack = (e) => {
    let audio = document.getElementById(`audio-${remoteSocketId}`);
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = `audio-${remoteSocketId}`;
      audio.autoplay = true;
      document.getElementById('audio-container').appendChild(audio);
    }
    audio.srcObject = e.streams[0];
  };
  state.peers.set(remoteSocketId, pc);
  return pc;
}

async function connectVoicePeers() {
  if (!state.currentRoom) return;
  for (const p of state.currentRoom.participants) {
    if (!p.socketId || p.socketId === socket.id || p.isBot) continue;
    if (state.offeredPeers.has(p.socketId)) continue;
    const pc = getOrCreatePeer(p.socketId);
    if (pc.signalingState !== 'stable') continue;
    state.offeredPeers.add(p.socketId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('webrtc:offer', { targetSocketId: p.socketId, offer });
  }
}

function openSeatActionMenu(seat) {
  const modal = document.getElementById('modal-seat-action');
  const title = document.getElementById('seat-action-title');
  const list = document.getElementById('seat-action-buttons');
  const occ = seat.occupant;

  title.textContent = occ ? `${occ.avatar} ${occ.name} (Seat ${seat.index + 1})` : `Seat ${seat.index + 1} Controls`;
  const actions = [];

  if (occ) {
    actions.push({ label: '🎁 Send Gift', cls: 'primary', fn: () => openGiftModal(occ.uid) });
    if (!occ.isBot) {
      actions.push({ label: '🔇 Force Mute Mic', cls: 'secondary', fn: () => socket.emit('seat:force-mute', { targetUid: occ.uid }) });
    }
    actions.push({ label: '🚪 Kick from Room', cls: 'danger', fn: () => socket.emit('room:kick', { targetUid: occ.uid }) });
  } else if (!seat.locked) {
    actions.push({ label: '🎙️ Take This Seat', cls: 'primary', fn: () => socket.emit('seat:take', { seatIndex: seat.index }) });
  }
  actions.push({
    label: seat.locked ? '🔓 Unlock Seat' : '🔒 Lock Seat',
    cls: 'secondary',
    fn: () => socket.emit('seat:lock', { seatIndex: seat.index, locked: !seat.locked }),
  });

  list.innerHTML = '';
  for (const act of actions) {
    const btn = document.createElement('button');
    btn.className = `btn ${act.cls} full-width`;
    btn.textContent = act.label;
    btn.onclick = () => {
      modal.classList.add('hidden');
      act.fn();
    };
    list.appendChild(btn);
  }
  modal.classList.remove('hidden');
}

// Gifts (WePlay Tiered + Quantity Combo)
let selectedGiftTier = 'all';
let selectedGiftQty = 1;

function renderGiftGrid() {
  const select = document.getElementById('gift-recipient-select');
  const grid = document.getElementById('gift-catalog-grid');
  const filtered = state.gifts.filter((g) => selectedGiftTier === 'all' || (g.tier || 'normal') === selectedGiftTier);
  grid.innerHTML = filtered
    .map(
      (g) => `
      <button class="gift-item ${(g.tier || 'normal') === 'luxury' ? 'luxury' : ''}" data-gift-id="${escapeHtml(g.id)}">
        <div style="font-size:1.5rem;">${escapeHtml(g.icon)}</div>
        <div style="font-size:0.78rem;font-weight:700;">${escapeHtml(g.name)}</div>
        <div class="muted">🪙 ${g.cost * selectedGiftQty}</div>
      </button>
    `
    )
    .join('');

  grid.querySelectorAll('[data-gift-id]').forEach((btn) => {
    btn.onclick = () => {
      socket.emit('gift:send', {
        targetUid: select.value,
        giftId: btn.dataset.giftId,
        qty: selectedGiftQty,
      });
      document.getElementById('modal-gift').classList.add('hidden');
    };
  });
}

function openGiftModal(preselectUid) {
  if (!state.currentRoom) return;
  const select = document.getElementById('gift-recipient-select');
  const recipients = state.currentRoom.participants.filter((p) => p.uid !== state.user.uid);
  if (recipients.length === 0) {
    showToast('Room me gift bhejne ke liye koi doosra player nahi hai.');
    return;
  }
  select.innerHTML = recipients
    .map((p) => `<option value="${escapeHtml(p.uid)}">${escapeHtml(p.avatar)} ${escapeHtml(p.name)} (${escapeHtml(p.uid)})</option>`)
    .join('');
  if (preselectUid) select.value = preselectUid;

  document.querySelectorAll('#gift-tier-tabs [data-gift-tier]').forEach((tBtn) => {
    tBtn.onclick = () => {
      selectedGiftTier = tBtn.dataset.giftTier;
      document.querySelectorAll('#gift-tier-tabs [data-gift-tier]').forEach((b) => {
        b.classList.toggle('primary', b === tBtn);
        b.classList.toggle('secondary', b !== tBtn);
      });
      renderGiftGrid();
    };
  });

  document.querySelectorAll('#gift-qty-row [data-gift-qty]').forEach((qBtn) => {
    qBtn.onclick = () => {
      selectedGiftQty = Number(qBtn.dataset.giftQty);
      document.querySelectorAll('#gift-qty-row [data-gift-qty]').forEach((b) => {
        b.classList.toggle('primary', b === qBtn);
        b.classList.toggle('secondary', b !== qBtn);
      });
      renderGiftGrid();
    };
  });

  renderGiftGrid();
  document.getElementById('modal-gift').classList.remove('hidden');
}

// Social & Friends
async function loadSocial() {
  const [{ user, friends, pendingRequests }, { moments }] = await Promise.all([
    api(`/users/${state.user.uid}`),
    api('/moments'),
  ]);
  state.user = user;
  syncHeader();

  const friendsEl = document.getElementById('friends-section');
  const reqHtml = pendingRequests
    .map(
      (u) => `<div class="card" style="display:flex;justify-content:space-between;align-items:center;">
        <span>${escapeHtml(u.avatar)} ${escapeHtml(u.name)} (${escapeHtml(u.uid)})</span>
        <button class="btn tiny primary" data-accept-uid="${u.uid}">Accept</button>
      </div>`
    )
    .join('');
  const frHtml = friends
    .map(
      (u) => `<div class="card" style="display:flex;justify-content:space-between;align-items:center;">
        <span>${escapeHtml(u.avatar)} <strong>${escapeHtml(u.name)}</strong> <span class="muted">(${escapeHtml(u.uid)} • Lv.${u.level || 1})</span></span>
        <button class="btn tiny primary" data-dm-uid="${escapeHtml(u.uid)}" data-dm-name="${escapeHtml(u.name)}">💬 Chat</button>
      </div>`
    )
    .join('');
  friendsEl.innerHTML = reqHtml + (frHtml || '<div class="muted">Abhi koi friend nahi hai. UID search karke add karein.</div>');

  friendsEl.querySelectorAll('[data-dm-uid]').forEach((btn) => {
    btn.onclick = () => openDmModal({ uid: btn.dataset.dmUid, name: btn.dataset.dmName });
  });

  friendsEl.querySelectorAll('[data-accept-uid]').forEach((btn) => {
    btn.onclick = async () => {
      await api('/friends/accept', { method: 'POST', body: { uid: state.user.uid, requesterUid: btn.dataset.acceptUid } });
      showToast('Friend request accepted!');
      loadSocial();
    };
  });

  document.getElementById('moments-list').innerHTML = moments
    .map(
      (m) => `<div class="card">
        <div><strong>${escapeHtml(m.authorAvatar)} ${escapeHtml(m.authorName)}</strong> <span class="muted">${escapeHtml(m.uid)}</span></div>
        <div style="margin-top:6px;">${escapeHtml(m.text)}</div>
      </div>`
    )
    .join('');
}

async function searchUsers() {
  const q = document.getElementById('user-search-input').value.trim();
  const { users } = await api(`/users?q=${encodeURIComponent(q)}`);
  const box = document.getElementById('user-search-results');
  box.innerHTML = users
    .filter((u) => u.uid !== state.user.uid)
    .map(
      (u) => `<div class="card" style="display:flex;justify-content:space-between;align-items:center;">
        <span>${escapeHtml(u.avatar)} <strong>${escapeHtml(u.name)}</strong> <span class="muted">${escapeHtml(u.uid)}</span></span>
        <button class="btn tiny primary" data-add-uid="${u.uid}">+ Add</button>
      </div>`
    )
    .join('');
  box.querySelectorAll('[data-add-uid]').forEach((b) => {
    b.onclick = async () => {
      await api('/friends/add', { method: 'POST', body: { fromUid: state.user.uid, targetUid: b.dataset.addUid } });
      showToast('Friend added!');
      loadSocial();
    };
  });
}

async function loadRewardsAndChallenges() {
  if (!state.user) return;
  const [streakRes, chRes] = await Promise.all([
    api(`/rewards/status/${state.user.uid}`),
    api(`/challenges/${state.user.uid}`),
  ]);

  const grid = document.getElementById('streak-grid');
  grid.innerHTML = streakRes.schedule
    .map((amt, idx) => {
      const day = idx + 1;
      const isClaimed = day <= streakRes.streakDay && (streakRes.claimedToday || day < streakRes.nextDay);
      const isToday = !streakRes.claimedToday && day === streakRes.nextDay;
      return `<div class="streak-day ${isClaimed ? 'claimed' : ''} ${isToday ? 'today' : ''}">
        <div><strong>Day ${day}</strong></div>
        <div>🪙 ${amt}</div>
        <div class="muted">${isClaimed ? '✅' : isToday ? 'Today' : '🔒'}</div>
      </div>`;
    })
    .join('');

  const claimBtn = document.getElementById('btn-claim-daily');
  claimBtn.textContent = streakRes.claimedToday
    ? '✅ Claimed Today (Kal wapas aayein)'
    : `🎁 Claim Day ${streakRes.nextDay} (+${streakRes.nextRewardCoins} 🪙)`;
  claimBtn.disabled = streakRes.claimedToday;

  const chBox = document.getElementById('challenges-list');
  chBox.innerHTML = chRes.challenges
    .map(
      (c) => `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px;">
        <div>
          <div style="font-size:0.84rem;font-weight:600;">${escapeHtml(c.title)}</div>
          <div class="muted">+${c.rewardPoints} ⭐ • +${c.rewardCoins} 🪙</div>
        </div>
        ${c.claimed
          ? '<span class="pill">✅ Claimed</span>'
          : c.completed
            ? `<button class="btn tiny primary" data-claim-ch="${c.id}">Claim</button>`
            : '<span class="muted">In Progress</span>'}
      </div>`
    )
    .join('');

  chBox.querySelectorAll('[data-claim-ch]').forEach((b) => {
    b.onclick = async () => {
      try {
        const res = await api('/challenges/claim', {
          method: 'POST',
          body: { uid: state.user.uid, challengeId: b.dataset.claimCh },
        });
        state.user = res.user;
        syncHeader();
        showToast(`🎯 +${res.rewardPoints} ⭐ Points & +${res.rewardCoins} 🪙 Coins!`);
        loadRewardsAndChallenges();
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

async function openCoinShop() {
  const data = await api(`/shop/packs?uid=${encodeURIComponent(state.user.uid)}`);
  document.getElementById('shop-payment-info').textContent = data.instantDemoTopup
    ? '⚡ Instant Demo Mode active hai — pack select karte hi coins turant milenge!'
    : `UPI ID: ${data.upiId} par pay karke Transaction ID daalein; Admin approve karte hi coins milenge.`;

  const grid = document.getElementById('shop-packs-grid');
  grid.innerHTML = data.packs
    .map(
      (p) => `<button type="button" class="game-card voice" data-buy-pack="${p.id}">
        <span class="game-sub">${escapeHtml(p.badge || 'Coin Pack')}</span>
        <span class="game-name">🪙 ${p.coins} Coins</span>
        <span class="game-sub">₹${p.priceInr} • ${escapeHtml(p.name)}</span>
      </button>`
    )
    .join('');

  grid.querySelectorAll('[data-buy-pack]').forEach((btn) => {
    btn.onclick = async () => {
      const paymentRef = document.getElementById('shop-payment-ref').value.trim();
      try {
        const res = await api('/shop/buy', {
          method: 'POST',
          body: { uid: state.user.uid, packId: btn.dataset.buyPack, paymentRef },
        });
        state.user = res.user;
        syncHeader();
        showToast(res.message);
        openCoinShop();
      } catch (err) {
        showToast(err.message);
      }
    };
  });

  const ordersEl = document.getElementById('shop-orders-list');
  ordersEl.innerHTML = data.orders.length
    ? data.orders
        .map(
          (o) => `<div class="muted">${o.id} • 🪙 ${o.coins} (₹${o.priceInr}) — <strong>${o.status.toUpperCase()}</strong></div>`
        )
        .join('')
    : '<div class="muted">Abhi koi order nahi hai.</div>';

  document.getElementById('modal-buy-coins').classList.remove('hidden');
}

// Leaderboards, Diamond Payouts, VIP/Frames Shop & 1-on-1 DM
let activeLbTab = 'topCharm';
let cachedLbData = null;
async function openLeaderboards() {
  cachedLbData = await api('/leaderboards');
  renderLeaderboardList();
  document.getElementById('modal-leaderboards').classList.remove('hidden');
}

function renderLeaderboardList() {
  if (!cachedLbData) return;
  const list = cachedLbData[activeLbTab] || [];
  const box = document.getElementById('lb-list');
  if (activeLbTab === 'hotRooms') {
    box.innerHTML = list.length
      ? list
          .map(
            (r, i) => `<div class="card" style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;" data-lb-room="${r.roomId}">
              <span>#${i + 1} ${r.modeIcon} <strong>${escapeHtml(r.title)}</strong></span>
              <span class="pill">🔥 ${r.giftVolume || 0} • 👥 ${r.playerCount}</span>
            </div>`
          )
          .join('')
      : '<div class="muted">No active rooms</div>';
    box.querySelectorAll('[data-lb-room]').forEach((el) => {
      el.onclick = () => {
        document.getElementById('modal-leaderboards').classList.add('hidden');
        joinRoom(el.dataset.lbRoom);
      };
    });
    return;
  }

  box.innerHTML = list
    .map((u, i) => {
      const metric = activeLbTab === 'topCharm'
        ? `✨ ${u.charm || 0}`
        : activeLbTab === 'topGifters'
          ? `🎁 ${u.giftsSentValue || 0}`
          : `🏅 Lv.${u.level || 1} (${u.points || 0} ⭐)`;
      return `<div class="card" style="display:flex;justify-content:space-between;align-items:center;">
        <span>#${i + 1} ${escapeHtml(u.avatar)} <strong>${escapeHtml(u.name)}</strong> <span class="muted">Lv.${u.level || 1}</span></span>
        <span class="pill">${metric}</span>
      </div>`;
    })
    .join('');
}

async function loadPayoutsAndShopItems() {
  if (!state.user) return;
  const [payoutRes, itemsRes] = await Promise.all([
    api(`/wallet/payouts/${state.user.uid}`),
    api('/shop/items'),
  ]);
  const pBox = document.getElementById('payouts-history');
  pBox.innerHTML = payoutRes.payouts.length
    ? payoutRes.payouts.map((p) => `<div class="muted">${p.id} • 💎 ${p.diamonds} (${escapeHtml(p.upiId)}) — <strong>${p.status.toUpperCase()}</strong></div>`).join('')
    : '<div class="muted">Abhi koi payout request nahi hai.</div>';

  const sBox = document.getElementById('shop-items-grid');
  const unlocked = state.user.unlockedItems || [];
  sBox.innerHTML = itemsRes.items
    .map((it) => {
      const own = unlocked.includes(it.id);
      const equipped = state.user.activeFrame === it.style || state.user.activeBubble === it.style || (it.type === 'vip' && state.user.hasVipEntry);
      return `<div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px;">
        <div><strong>${it.icon} ${escapeHtml(it.name)}</strong><div class="muted">${own ? 'Unlocked' : `🪙 ${it.cost} Coins`}</div></div>
        <button class="btn tiny ${equipped ? 'secondary' : 'primary'}" data-unlock-item="${it.id}">${equipped ? 'Equipped' : own ? 'Equip' : 'Unlock'}</button>
      </div>`;
    })
    .join('');

  sBox.querySelectorAll('[data-unlock-item]').forEach((b) => {
    b.onclick = async () => {
      try {
        const res = await api('/shop/unlock-item', { method: 'POST', body: { uid: state.user.uid, itemId: b.dataset.unlockItem } });
        state.user = res.user;
        syncHeader();
        showToast(`${res.item.icon} ${res.item.name} equipped!`);
        loadPayoutsAndShopItems();
      } catch (err) {
        showToast(err.message);
      }
    };
  });
}

let activeDmPeer = null;
async function openDmModal(peer) {
  activeDmPeer = peer;
  document.getElementById('dm-peer-title').textContent = `💬 ${peer.name} (${peer.uid})`;
  document.getElementById('btn-dm-invite-room').classList.toggle('hidden', !state.currentRoom);
  await refreshDmMessages();
  document.getElementById('modal-dm').classList.remove('hidden');
}

async function refreshDmMessages() {
  if (!activeDmPeer) return;
  const { messages } = await api(`/dm/${state.user.uid}/${activeDmPeer.uid}`);
  const box = document.getElementById('dm-messages-box');
  box.innerHTML = messages.length
    ? messages
        .map(
          (m) => `<div class="card" style="padding:8px 10px;">
            <div><strong>${m.fromAvatar} ${escapeHtml(m.fromName)}:</strong> ${escapeHtml(m.text)}</div>
            ${m.roomInviteId ? `<button class="btn tiny primary" style="margin-top:6px;" data-join-invite="${m.roomInviteId}">Join Room #${m.roomInviteId}</button>` : ''}
          </div>`
        )
        .join('')
    : '<div class="muted">Abhi koi message nahi hai — say hi!</div>';
  box.querySelectorAll('[data-join-invite]').forEach((b) => {
    b.onclick = () => {
      document.getElementById('modal-dm').classList.add('hidden');
      joinRoom(b.dataset.joinInvite);
    };
  });
  box.scrollTop = box.scrollHeight;
}

// DOM & Socket Events
function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      if (btn.dataset.tab === 'social') loadSocial();
      if (btn.dataset.tab === 'profile') {
        loadRewardsAndChallenges();
        loadPayoutsAndShopItems();
      }
    };
  });

  document.getElementById('btn-open-leaderboards').onclick = openLeaderboards;
  document.getElementById('btn-close-lb').onclick = () =>
    document.getElementById('modal-leaderboards').classList.add('hidden');
  document.querySelectorAll('#lb-tabs [data-lb]').forEach((t) => {
    t.onclick = () => {
      activeLbTab = t.dataset.lb;
      document.querySelectorAll('#lb-tabs [data-lb]').forEach((b) => {
        b.classList.toggle('primary', b === t);
        b.classList.toggle('secondary', b !== t);
      });
      renderLeaderboardList();
    };
  });

  document.getElementById('btn-convert-diamonds').onclick = async () => {
    const diamonds = Number(document.getElementById('convert-diamonds-amt').value);
    try {
      const res = await api('/wallet/convert-diamonds', { method: 'POST', body: { uid: state.user.uid, diamonds } });
      state.user = res.user;
      syncHeader();
      document.getElementById('convert-diamonds-amt').value = '';
      showToast(`💎 ${res.converted} converted to 🪙 ${res.converted} Coins!`);
    } catch (err) {
      showToast(err.message);
    }
  };

  document.getElementById('btn-request-payout').onclick = async () => {
    const diamonds = Number(document.getElementById('payout-diamonds-amt').value);
    const upiId = document.getElementById('payout-upi-id').value.trim();
    try {
      const res = await api('/wallet/payout', { method: 'POST', body: { uid: state.user.uid, diamonds, upiId } });
      state.user = res.user;
      syncHeader();
      document.getElementById('payout-diamonds-amt').value = '';
      showToast(`💸 Payout request ${res.payout.id} submitted!`);
      loadPayoutsAndShopItems();
    } catch (err) {
      showToast(err.message);
    }
  };

  document.querySelectorAll('[data-sound]').forEach((sBtn) => {
    sBtn.onclick = () => socket.emit('sound:effect', { soundId: sBtn.dataset.sound });
  });
  document.querySelectorAll('[data-react]').forEach((rBtn) => {
    rBtn.onclick = () => socket.emit('room:react', { emoji: rBtn.dataset.react });
  });

  document.getElementById('btn-toggle-theme').onclick = () => {
    const isMid = document.body.classList.toggle('theme-midnight');
    localStorage.setItem('anyone_play_theme', isMid ? 'midnight' : 'sakura');
    document.getElementById('btn-toggle-theme').textContent = isMid ? '🌙' : '🌸';
  };

  document.getElementById('btn-share-room').onclick = () => {
    if (!state.currentRoom) return;
    shareInvite(state.currentRoom.roomId);
  };
  document.getElementById('btn-raise-hand').onclick = () => socket.emit('room:raise-hand');
  document.getElementById('room-mood-select').onchange = (e) => socket.emit('room:theme', { mood: e.target.value });

  document.getElementById('btn-redeem-promo').onclick = async () => {
    const code = document.getElementById('promo-code-input').value.trim();
    if (!code) return;
    try {
      const res = await api('/rewards/redeem', { method: 'POST', body: { uid: state.user.uid, code } });
      state.user = res.user;
      syncHeader();
      document.getElementById('promo-code-input').value = '';
      showToast(`🎉 Promo redeemed! +${res.coinsAdded} 🪙 Coins!`);
    } catch (err) {
      showToast(err.message);
    }
  };

  document.getElementById('btn-close-dm').onclick = () => {
    activeDmPeer = null;
    document.getElementById('modal-dm').classList.add('hidden');
  };
  document.getElementById('btn-send-dm').onclick = async () => {
    if (!activeDmPeer) return;
    const input = document.getElementById('dm-input');
    const text = input.value.trim();
    if (!text) return;
    await api('/dm/send', { method: 'POST', body: { fromUid: state.user.uid, toUid: activeDmPeer.uid, text } });
    input.value = '';
    refreshDmMessages();
  };
  document.getElementById('btn-dm-invite-room').onclick = async () => {
    if (!activeDmPeer || !state.currentRoom) return;
    await api('/dm/send', {
      method: 'POST',
      body: { fromUid: state.user.uid, toUid: activeDmPeer.uid, roomInviteId: state.currentRoom.roomId },
    });
    showToast(`Room #${state.currentRoom.roomId} invite sent!`);
    refreshDmMessages();
  };

  document.getElementById('btn-open-shop-top').onclick = openCoinShop;
  document.getElementById('btn-open-shop-profile').onclick = openCoinShop;
  document.getElementById('btn-close-shop').onclick = () =>
    document.getElementById('modal-buy-coins').classList.add('hidden');

  document.getElementById('room-search-input').oninput = loadRooms;
  document.getElementById('filter-mode').onchange = loadRooms;
  document.getElementById('filter-language').onchange = loadRooms;

  document.querySelectorAll('[data-quick-mode]').forEach((card) => {
    card.onclick = async () => {
      const { room } = await api('/matchmaking/quick', {
        method: 'POST',
        body: { uid: state.user.uid, mode: card.dataset.quickMode },
      });
      joinRoom(room.roomId);
    };
  });

  document.getElementById('btn-open-create-room').onclick = () =>
    document.getElementById('modal-create-room').classList.remove('hidden');
  document.getElementById('btn-cancel-create-room').onclick = () =>
    document.getElementById('modal-create-room').classList.add('hidden');
  document.getElementById('btn-confirm-create-room').onclick = async () => {
    const title = document.getElementById('create-room-title').value.trim();
    const mode = document.getElementById('create-room-mode').value;
    const language = document.getElementById('create-room-lang').value;
    const isPrivate = document.getElementById('create-room-private').checked;
    const { room } = await api('/rooms', {
      method: 'POST',
      body: { uid: state.user.uid, title, mode, language, isPrivate },
    });
    document.getElementById('modal-create-room').classList.add('hidden');
    joinRoom(room.roomId);
  };

  document.getElementById('btn-leave-room').onclick = leaveRoom;
  document.getElementById('btn-start-game').onclick = () => socket.emit('game:start');
  document.getElementById('game-switch-select').onchange = (ev) => {
    if (ev.target.value) socket.emit('game:switch', { mode: ev.target.value });
    ev.target.value = '';
  };
  document.getElementById('btn-add-bot').onclick = () => socket.emit('room:add-bot');
  document.getElementById('btn-mic-toggle').onclick = toggleMic;
  const pttBtn = document.getElementById('btn-ptt');
  let pttHeld = false;
  pttBtn.onpointerdown = async () => {
    pttHeld = true;
    if (!state.micOn) await toggleMic();
    if (!pttHeld && state.micOn) toggleMic();
  };
  const pttRelease = () => { pttHeld = false; if (state.micOn) toggleMic(); };
  pttBtn.onpointerup = pttRelease;
  pttBtn.onpointerleave = pttRelease;
  document.getElementById('btn-open-gift').onclick = () => openGiftModal();
  document.getElementById('btn-close-gift').onclick = () =>
    document.getElementById('modal-gift').classList.add('hidden');

  const sendChat = () => {
    const input = document.getElementById('room-chat-input');
    const text = input.value.trim();
    if (!text) return;
    socket.emit('chat:send', { text });
    input.value = '';
  };
  document.getElementById('btn-send-chat').onclick = sendChat;
  document.getElementById('room-chat-input').onkeydown = (e) => {
    if (e.key === 'Enter') sendChat();
  };

  // Social
  document.getElementById('btn-search-users').onclick = searchUsers;
  document.getElementById('btn-post-moment').onclick = async () => {
    const input = document.getElementById('moment-input');
    const text = input.value.trim();
    if (!text) return;
    await api('/moments', { method: 'POST', body: { uid: state.user.uid, text } });
    input.value = '';
    loadSocial();
  };

  // Profile
  document.querySelectorAll('#avatar-picker .emoji-btn').forEach((btn) => {
    btn.onclick = () => {
      state.user.avatar = btn.textContent;
      document.getElementById('profile-avatar-preview').textContent = btn.textContent;
    };
  });

  document.getElementById('btn-save-profile').onclick = async () => {
    const name = document.getElementById('profile-name-input').value.trim();
    const bio = document.getElementById('profile-bio-input').value.trim();
    const { user } = await api('/auth/session', {
      method: 'POST',
      body: { uid: state.user.uid, name, avatar: state.user.avatar, bio },
    });
    state.user = user;
    syncHeader();
    showToast('Profile saved!');
  };

  document.getElementById('btn-claim-daily').onclick = async () => {
    try {
      const res = await api('/rewards/daily', { method: 'POST', body: { uid: state.user.uid } });
      state.user = res.user;
      syncHeader();
      loadRewardsAndChallenges();
      showToast(`🎁 Day ${res.day}: +${res.bonus} coins mil gaye!`);
    } catch (err) {
      showToast(err.message);
    }
  };

  // Auth Modal (Login / Register) & Host Seat Menu
  let authMode = 'login';
  const openAuthModal = (mode) => {
    authMode = mode;
    document.getElementById('auth-modal-title').textContent = mode === 'register' ? 'Register Account' : 'Login Account';
    document.getElementById('auth-nickname-group').classList.toggle('hidden', mode !== 'register');
    document.getElementById('modal-auth').classList.remove('hidden');
  };
  document.getElementById('btn-logout').onclick = () => {
    localStorage.removeItem('anyone_play_token');
    localStorage.removeItem('anyone_play_uid');
    window.location.reload();
  };
  document.getElementById('btn-cancel-auth').onclick = () =>
    document.getElementById('modal-auth').classList.add('hidden');
  document.getElementById('btn-close-seat-action').onclick = () =>
    document.getElementById('modal-seat-action').classList.add('hidden');

  document.getElementById('btn-submit-auth').onclick = async () => {
    const username = document.getElementById('auth-username').value.trim();
    const password = document.getElementById('auth-password').value;
    const name = document.getElementById('auth-nickname').value.trim();
    try {
      const endpoint = authMode === 'register' ? '/auth/register' : '/auth/login';
      const res = await api(endpoint, {
        method: 'POST',
        body: authMode === 'register' ? { username, password, name } : { username, password },
      });
      state.user = res.user;
      state.token = res.token;
      localStorage.setItem('anyone_play_uid', res.user.uid);
      localStorage.setItem('anyone_play_token', res.token);
      socket.emit('auth:online', { uid: res.user.uid, token: res.token });
      syncHeader();
      loadSocial();
      document.getElementById('modal-auth').classList.add('hidden');
      showToast(authMode === 'register' ? `Account created! UID: ${res.user.uid}` : `Welcome back, ${res.user.name}!`);
    } catch (err) {
      showToast(err.message);
    }
  };

  // Socket Listeners
  socket.on('connect', () => {
    if (state.user?.uid) socket.emit('auth:online', { uid: state.user.uid, token: state.token });
    if (state.currentRoom && state.user?.uid) {
      socket.emit('room:join', { roomId: state.currentRoom.roomId, uid: state.user.uid, token: state.token });
    }
  });
  socket.on('rooms:updated', loadRooms);
  socket.on('room:state', (room) => {
    state.currentRoom = room;
    const liveSocketIds = new Set(room.participants.map((p) => p.socketId).filter(Boolean));
    for (const [remoteId, pc] of state.peers) {
      if (!liveSocketIds.has(remoteId)) {
        pc.close();
        state.peers.delete(remoteId);
        state.offeredPeers.delete(remoteId);
        document.getElementById(`audio-${remoteId}`)?.remove();
      }
    }
    renderRoom();
    if (state.micOn) connectVoicePeers();
  });
  socket.on('game:secret', (secret) => {
    state.secretState = secret;
    renderRoom();
  });
  socket.on('chat:message', (msg) => {
    if (!state.currentRoom) return;
    state.currentRoom.chat.push(msg);
    renderRoom();
  });
  socket.on('draw:stroke', (stroke) => {
    drawIncomingStroke(document.getElementById('game-board'), stroke);
  });
  socket.on('draw:clear', () => {
    clearCanvasRef.current?.();
  });
  socket.on('gift:effect', ({ fromName, toName, gift, qty = 1, totalCost }) => {
    const isLuxury = gift.tier === 'luxury' || (totalCost || gift.cost) >= 1000;
    playChime(isLuxury ? 988 : 784);

    if (isLuxury) {
      const overlay = document.getElementById('luxury-gift-overlay');
      overlay.innerHTML = `
        <div class="luxury-icon">${escapeHtml(gift.icon)}</div>
        <div class="luxury-title">${escapeHtml(fromName)} sent ${qty}x ${escapeHtml(gift.name)}!</div>
        <div class="luxury-sub">To ${escapeHtml(toName)} • 🪙 ${totalCost || gift.cost} Coins</div>
      `;
      overlay.classList.remove('hidden');
      clearTimeout(overlay._t);
      overlay._t = setTimeout(() => overlay.classList.add('hidden'), 3400);
      return;
    }

    const banner = document.getElementById('gift-banner');
    banner.textContent = `${gift.icon} ${fromName} sent ${qty}x ${gift.name} to ${toName}!`;
    banner.classList.remove('hidden');
    clearTimeout(banner._t);
    banner._t = setTimeout(() => banner.classList.add('hidden'), 3000);
  });
  socket.on('voice:force-muted', () => {
    stopMic();
    showToast('Host ne aapka mic mute kar diya hai.');
  });
  socket.on('vip:entry', ({ name, avatar }) => {
    playChime(1046);
    const banner = document.getElementById('gift-banner');
    banner.textContent = `🌟 VIP ${avatar} ${name} entered the room!`;
    banner.classList.remove('hidden');
    clearTimeout(banner._t);
    banner._t = setTimeout(() => banner.classList.add('hidden'), 3000);
  });
  socket.on('sound:effect', ({ name, soundId }) => {
    playSoundEffect(soundId);
    const icons = { clap: '👏', laugh: '😂', drum: '🥁', alert: '🚨' };
    showToast(`${icons[soundId] || '🔊'} ${name} played ${soundId}!`);
  });
  socket.on('room:react', ({ emoji }) => {
    const rv = document.getElementById('room-view');
    const el = document.createElement('div');
    el.className = 'floating-react';
    el.style.right = `${18 + Math.floor(Math.random() * 65)}px`;
    el.textContent = emoji;
    rv.appendChild(el);
    setTimeout(() => el.remove(), 1750);
  });
  socket.on('global:marquee', ({ text }) => {
    const m = document.getElementById('global-marquee');
    m.textContent = text;
    m.classList.remove('hidden');
    clearTimeout(m._t);
    m._t = setTimeout(() => m.classList.add('hidden'), 6000);
  });
  socket.on('dm:message', () => {
    if (activeDmPeer) refreshDmMessages();
  });
  socket.on('room:kicked', (msg) => {
    leaveRoom();
    showToast(msg || 'Room se remove kiya gaya.');
  });
  socket.on('user:updated', (u) => {
    state.user = u;
    syncHeader();
  });
  socket.on('gifts:updated', (gifts) => {
    state.gifts = gifts;
  });
  socket.on('settings:updated', (s) => {
    state.settings = s;
    syncHeader();
  });
  socket.on('voice:speaking', ({ uid, speaking }) => {
    if (speaking) state.speakingUids.add(uid);
    else state.speakingUids.delete(uid);
    renderRoom();
  });
  socket.on('webrtc:offer', async ({ fromSocketId, offer }) => {
    const pc = getOrCreatePeer(fromSocketId);
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit('webrtc:answer', { targetSocketId: fromSocketId, answer });
  });
  socket.on('webrtc:answer', async ({ fromSocketId, answer }) => {
    const pc = state.peers.get(fromSocketId);
    if (pc) await pc.setRemoteDescription(new RTCSessionDescription(answer));
  });
  socket.on('webrtc:ice', async ({ fromSocketId, candidate }) => {
    const pc = getOrCreatePeer(fromSocketId);
    if (candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
  });
  socket.on('error:toast', showToast);
}

init().catch(() => showToast('Server se connect nahi ho paaya — page refresh karein.'));

setInterval(() => {
  const g = state.currentRoom?.game;
  if (g?.status === 'active' && g?.turnEndsAt) {
    const sec = Math.max(0, Math.ceil((g.turnEndsAt - Date.now()) / 1000));
    const el = document.getElementById('game-timer-sec');
    if (el) el.textContent = `${sec}s`;
  }
}, 1000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
