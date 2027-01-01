let adminToken = localStorage.getItem('anyone_play_admin_token') || '';
let cachedOverview = null;

function toast(msg) {
  const el = document.getElementById('admin-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 3000);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function adminApi(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function showDashboard(show) {
  document.getElementById('admin-login-view').classList.toggle('hidden', show);
  document.getElementById('admin-dashboard-view').classList.toggle('hidden', !show);
}

async function loadOverview() {
  try {
    const data = await adminApi('/admin/overview');
    cachedOverview = data;
    showDashboard(true);
    renderDashboard(data);
  } catch {
    adminToken = '';
    localStorage.removeItem('anyone_play_admin_token');
    showDashboard(false);
  }
}

function renderDashboard(data) {
  document.getElementById('kpi-users').textContent = data.stats.totalUsers;
  document.getElementById('kpi-online').textContent = data.stats.onlineUsers;
  document.getElementById('kpi-rooms').textContent = data.stats.activeRooms;
  document.getElementById('kpi-gifts').textContent = data.stats.totalGiftsSent;
  document.getElementById('kpi-coins').textContent = data.stats.totalCoins;
  document.getElementById('kpi-diamonds').textContent = data.stats.totalDiamonds;

  const targetSelect = document.getElementById('admin-target-uid');
  const prevTarget = targetSelect.value;
  targetSelect.innerHTML = data.users
    .map((u) => `<option value="${escapeHtml(u.uid)}">${escapeHtml(u.avatar)} ${escapeHtml(u.name)} (${escapeHtml(u.uid)}) — 🪙 ${u.coins}</option>`)
    .join('');
  if (prevTarget && data.users.some((u) => u.uid === prevTarget)) targetSelect.value = prevTarget;

  const giftSelect = document.getElementById('admin-send-gift-id');
  const prevGift = giftSelect.value;
  giftSelect.innerHTML = data.gifts
    .map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.icon)} ${escapeHtml(g.name)} (🪙 ${g.cost})</option>`)
    .join('');
  if (prevGift && data.gifts.some((g) => g.id === prevGift)) giftSelect.value = prevGift;

  renderUsersTable();

  const logBody = document.getElementById('admin-gifts-log-tbody');
  logBody.innerHTML = data.giftHistory.length
    ? data.giftHistory
        .map(
          (g) => `<tr>
            <td class="muted">${new Date(g.ts).toLocaleTimeString()}</td>
            <td>${escapeHtml(g.fromName)} <span class="muted">(${g.fromUid})</span></td>
            <td>${escapeHtml(g.toName)} <span class="muted">(${g.toUid})</span></td>
            <td>${escapeHtml(g.giftIcon)} ${escapeHtml(g.giftName)}</td>
            <td>x${g.qty || 1}</td>
            <td>🪙 ${g.cost}</td>
            <td>#${g.roomId}</td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="7" class="muted">Abhi tak koi gift send nahi hua hai.</td></tr>';

  const catalogEl = document.getElementById('admin-gift-catalog');
  catalogEl.innerHTML = data.gifts
    .map(
      (g) => `<div class="kpi-card row" style="justify-content:space-between;">
        <div>
          <strong>${escapeHtml(g.icon)} ${escapeHtml(g.name)}</strong>
          <div class="muted">${(g.tier || 'normal').toUpperCase()} • 🪙 ${g.cost} → 💎 ${g.diamonds}</div>
        </div>
        <button class="btn tiny danger" data-del-gift="${escapeHtml(g.id)}">Delete</button>
      </div>`
    )
    .join('');

  catalogEl.querySelectorAll('[data-del-gift]').forEach((b) => {
    b.onclick = async () => {
      await adminApi(`/admin/gifts/${b.dataset.delGift}`, { method: 'DELETE' });
      toast('Gift removed');
      loadOverview();
    };
  });

  document.getElementById('set-signup').value = data.settings.signupBonusCoins;
  document.getElementById('set-daily').value = data.settings.dailyRewardCoins;
  document.getElementById('set-win').value = data.settings.gameWinRewardCoins;
  document.getElementById('set-share').value = data.settings.hostDiamondSharePercent;
  document.getElementById('set-stun').value = data.settings.stunUrl || '';
  document.getElementById('set-turn').value = data.settings.turnUrl || '';
  document.getElementById('set-turn-user').value = data.settings.turnUsername || '';
  document.getElementById('set-upi').value = data.settings.upiId || 'owner@upi';
  document.getElementById('set-instant-topup').value = String(Boolean(data.settings.instantDemoTopup));

  const ordersBody = document.getElementById('admin-orders-tbody');
  ordersBody.innerHTML = (data.coinOrders || []).length
    ? data.coinOrders
        .map(
          (o) => `<tr>
            <td><strong>${o.id}</strong></td>
            <td>${escapeHtml(o.userName)} <span class="muted">(${o.uid})</span></td>
            <td>🪙 ${o.coins}</td>
            <td>₹${o.priceInr}</td>
            <td class="muted">${escapeHtml(o.paymentRef)}</td>
            <td><span class="badge ${o.status === 'approved' ? 'online' : 'offline'}">${o.status.toUpperCase()}</span></td>
            <td class="row">
              ${o.status === 'pending'
                ? `<button class="btn tiny primary" data-approve-order="${o.id}">✅ Approve</button>
                   <button class="btn tiny danger" data-reject-order="${o.id}">❌ Reject</button>`
                : '<span class="muted">Done</span>'}
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="7" class="muted">Abhi koi coin purchase order nahi hai.</td></tr>';

  ordersBody.querySelectorAll('[data-approve-order]').forEach((b) => {
    b.onclick = async () => {
      await adminApi(`/admin/orders/${b.dataset.approveOrder}/approve`, { method: 'POST' });
      toast('Order approved & coins credited!');
      loadOverview();
    };
  });
  ordersBody.querySelectorAll('[data-reject-order]').forEach((b) => {
    b.onclick = async () => {
      await adminApi(`/admin/orders/${b.dataset.rejectOrder}/reject`, { method: 'POST' });
      toast('Order rejected.');
      loadOverview();
    };
  });

  const payoutsBody = document.getElementById('admin-payouts-tbody');
  payoutsBody.innerHTML = (data.payoutRequests || []).length
    ? data.payoutRequests
        .map(
          (p) => `<tr>
            <td><strong>${p.id}</strong></td>
            <td>${escapeHtml(p.userName)} <span class="muted">(${p.uid})</span></td>
            <td>💎 ${p.diamonds}</td>
            <td>${escapeHtml(p.upiId)}</td>
            <td><span class="badge ${p.status === 'paid' ? 'online' : 'offline'}">${p.status.toUpperCase()}</span></td>
            <td class="row">
              ${p.status === 'pending'
                ? `<button class="btn tiny primary" data-approve-payout="${p.id}">✅ Mark Paid</button>
                   <button class="btn tiny danger" data-reject-payout="${p.id}">❌ Reject</button>`
                : '<span class="muted">Done</span>'}
            </td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="6" class="muted">Abhi koi payout request nahi hai.</td></tr>';

  payoutsBody.querySelectorAll('[data-approve-payout]').forEach((b) => {
    b.onclick = async () => {
      await adminApi(`/admin/payouts/${b.dataset.approvePayout}/approve`, { method: 'POST' });
      toast('Payout marked paid!');
      loadOverview();
    };
  });
  payoutsBody.querySelectorAll('[data-reject-payout]').forEach((b) => {
    b.onclick = async () => {
      await adminApi(`/admin/payouts/${b.dataset.rejectPayout}/reject`, { method: 'POST' });
      toast('Payout rejected & diamonds refunded.');
      loadOverview();
    };
  });

  const promosEl = document.getElementById('admin-promos-list');
  if (promosEl) {
    promosEl.innerHTML = (data.promoCodes || [])
      .map(
        (p) => `<div class="kpi-card"><strong>🎟️ ${escapeHtml(p.code)}</strong><div class="muted">🪙 ${p.coins} • Used ${p.usedBy?.length || 0}/${p.maxUses}</div></div>`
      )
      .join('');
  }
}

function renderUsersTable() {
  if (!cachedOverview) return;
  const q = document.getElementById('admin-user-search').value.trim().toLowerCase();
  const tbody = document.getElementById('admin-users-tbody');
  const filtered = cachedOverview.users.filter(
    (u) => !q || u.uid.toLowerCase().includes(q) || u.name.toLowerCase().includes(q) || (u.username || '').toLowerCase().includes(q)
  );

  tbody.innerHTML = filtered
    .map(
      (u) => `<tr>
        <td><strong>${u.uid}</strong></td>
        <td>${escapeHtml(u.avatar)} ${escapeHtml(u.name)}${u.username ? `<div class="muted">@${escapeHtml(u.username)}</div>` : ''}</td>
        <td><strong>Lv.${u.level || 1}</strong></td>
        <td><span class="badge ${u.isOnline ? 'online' : 'offline'}">${u.isOnline ? '● Online' : 'Offline'}</span></td>
        <td>🪙 ${u.coins}</td>
        <td>💎 ${u.diamonds}</td>
        <td>✨ ${u.charm || 0}</td>
        <td>⭐ ${u.points || 0}</td>
        <td class="row">
          <button class="btn tiny primary" data-coins="${u.uid}" data-delta="500">+500 🪙</button>
          <button class="btn tiny primary" data-coins="${u.uid}" data-delta="5000">+5K 🪙</button>
          <button class="btn tiny danger" data-coins="${u.uid}" data-delta="-500">-500 🪙</button>
          <button class="btn tiny" data-points="${u.uid}" data-delta="100">+100 ⭐</button>
        </td>
      </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-coins]').forEach((b) => {
    b.onclick = async () => {
      const delta = Number(b.dataset.delta);
      await adminApi(`/admin/users/${b.dataset.coins}/coins`, { method: 'POST', body: { delta } });
      toast(`Coins updated (${delta > 0 ? '+' : ''}${delta})`);
      loadOverview();
    };
  });

  tbody.querySelectorAll('[data-points]').forEach((b) => {
    b.onclick = async () => {
      const delta = Number(b.dataset.delta);
      await adminApi(`/admin/users/${b.dataset.points}/points`, { method: 'POST', body: { delta } });
      toast(`Points updated (+${delta})`);
      loadOverview();
    };
  });
}

document.getElementById('admin-login-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const res = await adminApi('/admin/login', { method: 'POST', body: { username, password } });
    adminToken = res.token;
    localStorage.setItem('anyone_play_admin_token', adminToken);
    await loadOverview();
    toast('Welcome Owner!');
  } catch (err) {
    toast(err.message);
  }
};

document.getElementById('btn-logout-admin').onclick = () => {
  adminToken = '';
  localStorage.removeItem('anyone_play_admin_token');
  showDashboard(false);
};

document.getElementById('btn-refresh-admin').onclick = loadOverview;
document.getElementById('admin-user-search').oninput = renderUsersTable;

document.getElementById('btn-create-promo').onclick = async () => {
  const code = document.getElementById('promo-code-new').value.trim();
  const coins = Number(document.getElementById('promo-coins-new').value);
  const maxUses = Number(document.getElementById('promo-uses-new').value) || 100;
  if (!code || !coins) return toast('Code aur coins daalein.');
  await adminApi('/admin/promos', { method: 'POST', body: { code, coins, maxUses } });
  document.getElementById('promo-code-new').value = '';
  document.getElementById('promo-coins-new').value = '';
  toast('Promo code created!');
  loadOverview();
};

document.getElementById('btn-create-player').onclick = async () => {
  try {
    const res = await adminApi('/admin/users', {
      method: 'POST',
      body: {
        name: document.getElementById('new-player-name').value.trim(),
        username: document.getElementById('new-player-username').value.trim() || undefined,
        password: document.getElementById('new-player-password').value || undefined,
        avatar: document.getElementById('new-player-avatar').value,
        coins: Number(document.getElementById('new-player-coins').value),
      },
    });
    document.getElementById('new-player-name').value = '';
    document.getElementById('new-player-username').value = '';
    document.getElementById('new-player-password').value = '';
    toast(`Created ID: ${res.user.uid} (${res.user.name})`);
    loadOverview();
  } catch (err) {
    toast(err.message);
  }
};

document.getElementById('btn-send-custom-coins').onclick = async () => {
  const uid = document.getElementById('admin-target-uid').value;
  const delta = Number(document.getElementById('admin-custom-coins').value);
  if (!uid || !delta) return toast('Player aur coin amount select karein.');
  await adminApi(`/admin/users/${uid}/coins`, { method: 'POST', body: { delta } });
  document.getElementById('admin-custom-coins').value = '';
  toast(`Sent ${delta} coins to ${uid}!`);
  loadOverview();
};

document.getElementById('btn-admin-send-gift').onclick = async () => {
  const uid = document.getElementById('admin-target-uid').value;
  const giftId = document.getElementById('admin-send-gift-id').value;
  const qty = Number(document.getElementById('admin-send-gift-qty').value) || 1;
  if (!uid || !giftId) return toast('Player aur gift select karein.');
  const res = await adminApi(`/admin/users/${uid}/send-gift`, { method: 'POST', body: { giftId, qty } });
  toast(`Sent ${qty}x gift to ${res.user.name}! (+${res.diamondsEarned} 💎)`);
  loadOverview();
};

document.getElementById('btn-add-gift').onclick = async () => {
  const icon = document.getElementById('gift-icon').value.trim() || '🎁';
  const name = document.getElementById('gift-name').value.trim();
  const cost = Number(document.getElementById('gift-cost').value);
  const tier = document.getElementById('gift-tier').value;
  if (!name || !cost) return toast('Gift name aur cost daalein.');
  await adminApi('/admin/gifts', { method: 'POST', body: { icon, name, cost, tier } });
  document.getElementById('gift-name').value = '';
  document.getElementById('gift-cost').value = '';
  toast('Gift saved!');
  loadOverview();
};

document.getElementById('btn-save-admin-settings').onclick = async () => {
  const body = {
    signupBonusCoins: Number(document.getElementById('set-signup').value),
    dailyRewardCoins: Number(document.getElementById('set-daily').value),
    gameWinRewardCoins: Number(document.getElementById('set-win').value),
    hostDiamondSharePercent: Number(document.getElementById('set-share').value),
    stunUrl: document.getElementById('set-stun').value.trim(),
    turnUrl: document.getElementById('set-turn').value.trim(),
    turnUsername: document.getElementById('set-turn-user').value.trim(),
    upiId: document.getElementById('set-upi').value.trim() || 'owner@upi',
    instantDemoTopup: document.getElementById('set-instant-topup').value === 'true',
  };
  const pass = document.getElementById('set-turn-pass').value;
  if (pass) body.turnCredential = pass;
  await adminApi('/admin/settings', { method: 'POST', body });
  toast('Settings saved!');
  loadOverview();
};

if (adminToken) loadOverview();
setInterval(() => {
  const el = document.activeElement;
  const typing = el && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
  if (adminToken && !typing) loadOverview();
}, 5000);
