// Strokes survive board re-renders (chat/speaking updates re-render the room).
let drawStrokes = [];
let drawRoundKey = '';


const HOW_TO_PLAY = {
  voice: 'Mic seat lo, baatein karo, gift bhejo. Host upar 🔀 se kabhi bhi game badal sakta hai.',
  spy: 'Sabko secret word milega, ek Spy ko alag word. Clue do, phir vote karke Spy pakdo!',
  draw: 'Drawer canvas par word banayega, baaki chat me guess karein. Har round drawer badalta hai.',
  micgrab: 'Prompt word dekh kar sabse pehle Mic Grab dabao aur gaana sunao, audience vote karegi.',
  werewolf: 'Crewmates tasks pure karein, Impostor chhup kar eliminate kare. Meeting me vote karke eject karo.',
  truthdare: 'Wheel jispar ruke wo Truth ya Dare chune, host pass/fail decide karega.',
  wordchain: 'Pichhle word ke last letter se naya English word likho. 3 words = champion!',
  ludo: 'Dice roll karke 20 steps pehle pure karo. 6 aane par bonus roll. 4 se zyada players spectator rahenge.',
  emojiquiz: 'Emoji dekh kar chat me sahi word likho — spelling thodi idhar-udhar chalegi!',
  bestie: 'Pair ke dono players 3 sawalon ke jawab dein, match % niklega. Har round pair badalta hai.',
  luckywheel: 'Spin dabao, jo prize aaye wo tumhara!',
};
const helpHtml = (mode) => `<details style="margin-top:8px;"><summary class="muted" style="cursor:pointer;">❓ Kaise khelein?</summary><div class="muted" style="margin-top:4px;">${HOW_TO_PLAY[mode] || ''}</div></details>`;

export function renderGameBoard({
  container,
  room,
  currentUser,
  secretState,
  socket,
  onClearCanvasRef,
}) {
  const game = room.game;
  const savedInputs = {};
  container.querySelectorAll('input[id]').forEach((el) => { savedInputs[el.id] = el.value; });
  const restoreInputs = () => {
    container.querySelectorAll('input[id]').forEach((el) => {
      if (savedInputs[el.id]) el.value = savedInputs[el.id];
    });
  };
  const participantMap = Object.fromEntries(room.participants.map((p) => [p.uid, p]));
  const nameOf = (uid) => participantMap[uid]?.name || uid;

  if (game.status === 'lobby') {
    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <div>
          <strong>${room.modeIcon} ${room.modeLabel}</strong>
          <div class="muted">${room.participants.length} player(s) in room • Host start kar sakte hain</div>
        </div>
      </div>
      ${helpHtml(game.mode)}
    `;
    return;
  }

  if (game.status === 'ended' && game.winner) {
    container.innerHTML = `
      <div class="secret-pill">
        <strong>🏆 ${escapeHtml(game.winner)}</strong>
        <div class="muted" style="margin-top:4px;">Host "Start Game" dabakar naya round, ya 🔀 Game badlo se dusra game isi room me shuru kar sakte hain.</div>
      </div>
      ${helpHtml(game.mode)}
    `;
    return;
  }

  if (game.mode === 'voice') {
    container.innerHTML = `
      <div>
        <strong>🎙️ Live Voice Lounge</strong>
        <div class="muted">Mic seat lekar baat karein ya gift bhejein.</div>
      </div>
    `;
    return;
  }

  // 1. WHO'S THE SPY
  if (game.mode === 'spy' && game.spy) {
    const spy = game.spy;
    const isAlive = spy.aliveUids.includes(currentUser.uid);
    const hasClue = Boolean(spy.clues[currentUser.uid]);
    const secretHtml = secretState?.word
      ? `<div class="secret-pill">🔐 Aapka Secret Word: <strong>${escapeHtml(secretState.word)}</strong></div>`
      : '';

    const cluesHtml = Object.entries(spy.clues)
      .map(([uid, clue]) => `<div class="muted">• <strong>${escapeHtml(nameOf(uid))}:</strong> ${escapeHtml(clue)}</div>`)
      .join('');

    let actionHtml = '';
    if (game.phase === 'clues' && isAlive && !hasClue) {
      actionHtml = `
        <div class="search-row" style="margin-top:8px;">
          <input id="spy-clue-input" type="text" placeholder="Apne word ka clue likho..." maxlength="80" />
          <button id="btn-spy-clue" class="btn tiny primary">Send Clue</button>
        </div>
      `;
    } else if (game.phase === 'voting' && isAlive) {
      const hasVoted = Boolean(spy.votes[currentUser.uid]);
      actionHtml = hasVoted
        ? `<div class="muted" style="margin-top:6px;">Vote submitted! Baaki players ka wait ho raha hai...</div>`
        : `<div class="vote-grid">${spy.aliveUids
            .filter((uid) => uid !== currentUser.uid)
            .map((uid) => `<button class="btn tiny danger" data-spy-vote="${uid}">Vote ${escapeHtml(nameOf(uid))}</button>`)
            .join('')}</div>`;
    }

    container.innerHTML = `${secretHtml}<div><strong>Phase: ${game.phase.toUpperCase()}</strong></div>${cluesHtml}${actionHtml}`;

    const btnClue = container.querySelector('#btn-spy-clue');
    if (btnClue) {
      btnClue.onclick = () => {
        const val = container.querySelector('#spy-clue-input').value.trim();
        if (val) socket.emit('game:spy:clue', { clue: val });
      };
    }
    container.querySelectorAll('[data-spy-vote]').forEach((btn) => {
      btn.onclick = () => socket.emit('game:spy:vote', { targetUid: btn.dataset.spyVote });
    });
    restoreInputs();
    return;
  }

  // 2. DRAW & GUESS
  if (game.mode === 'draw' && game.draw) {
    const isDrawer = game.draw.drawerUid === currentUser.uid;
    const header = isDrawer
      ? `<div class="secret-pill">🎨 Aapko Draw Karna Hai: <strong>${escapeHtml(secretState?.word || '...')}</strong></div>`
      : `<div class="secret-pill">🎨 <strong>${escapeHtml(nameOf(game.draw.drawerUid))}</strong> draw kar rahe hain (${game.draw.wordLength} letters) — Chat me guess likho!</div>`;

    const palette = isDrawer
      ? `<div class="draw-tools">
          <div class="color-dots">
            ${['#111827', '#ef4444', '#3b82f6', '#10b981', '#f59e0b']
              .map((c) => `<button type="button" class="color-dot" data-draw-color="${c}" style="background:${c};"></button>`)
              .join('')}
          </div>
          <button id="btn-draw-clear" class="btn tiny secondary">Clear</button>
        </div>`
      : '';

    container.innerHTML = `
      ${header}
      <canvas id="draw-canvas" class="draw-canvas" width="420" height="165"></canvas>
      ${palette}
    `;

    const canvas = container.querySelector('#draw-canvas');
    const ctx = canvas.getContext('2d');
    ctx.lineCap = 'round';
    let strokeColor = '#111827';
    let strokeWidth = 4;

    const roundKey = `${room.roomId}:${game.round}:${game.draw.drawerUid}`;
    if (drawRoundKey !== roundKey) { drawRoundKey = roundKey; drawStrokes = []; }
    for (const st of drawStrokes) {
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width;
      ctx.beginPath();
      ctx.moveTo(st.x1, st.y1);
      ctx.lineTo(st.x2, st.y2);
      ctx.stroke();
    }

    onClearCanvasRef.current = () => {
      drawStrokes = [];
      const c = container.querySelector('#draw-canvas');
      if (c) c.getContext('2d').clearRect(0, 0, c.width, c.height);
    };

    if (isDrawer) {
      container.querySelectorAll('[data-draw-color]').forEach((dot) => {
        dot.onclick = () => {
          strokeColor = dot.dataset.drawColor;
        };
      });

      let drawing = false;
      let lastX = 0;
      let lastY = 0;

      const getPos = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: ((e.clientX - rect.left) / rect.width) * canvas.width,
          y: ((e.clientY - rect.top) / rect.height) * canvas.height,
        };
      };

      canvas.onpointerdown = (e) => {
        drawing = true;
        const pos = getPos(e);
        lastX = pos.x;
        lastY = pos.y;
      };
      canvas.onpointermove = (e) => {
        if (!drawing) return;
        const pos = getPos(e);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = strokeWidth;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
        const stroke = {
          x1: lastX,
          y1: lastY,
          x2: pos.x,
          y2: pos.y,
          color: strokeColor,
          width: strokeWidth,
        };
        drawStrokes.push(stroke);
        socket.emit('draw:stroke', stroke);
        lastX = pos.x;
        lastY = pos.y;
      };
      canvas.onpointerup = () => { drawing = false; };
      canvas.onpointerleave = () => { drawing = false; };

      const clearBtn = container.querySelector('#btn-draw-clear');
      if (clearBtn) clearBtn.onclick = () => socket.emit('draw:clear');
    }
    return;
  }

  // 3. MIC GRAB
  if (game.mode === 'micgrab' && game.micgrab) {
    const mg = game.micgrab;
    if (!mg.holderUid) {
      container.innerHTML = `
        <div class="secret-pill">🎤 Prompt Word: <strong>"${escapeHtml(mg.prompt)}"</strong></div>
        <button id="btn-mic-buzz" class="btn accent full-width">✋ GRAB MIC &amp; SING!</button>
      `;
      container.querySelector('#btn-mic-buzz').onclick = () => socket.emit('game:micgrab:buzz');
    } else {
      const isHolder = mg.holderUid === currentUser.uid;
      container.innerHTML = `
        <div class="secret-pill">🎤 <strong>${escapeHtml(nameOf(mg.holderUid))}</strong> gaana gaa rahe hain (Word: "${escapeHtml(mg.prompt)}")!</div>
        ${isHolder
          ? '<div class="muted">Mic on karke gaana sunayein! Audience vote karegi.</div>'
          : `<div class="btn-row">
              <button id="btn-mic-like" class="btn tiny primary">👍 Mast Gaaya!</button>
              <button id="btn-mic-pass" class="btn tiny danger">👎 Next</button>
            </div>`}
      `;
      const likeBtn = container.querySelector('#btn-mic-like');
      const passBtn = container.querySelector('#btn-mic-pass');
      if (likeBtn) likeBtn.onclick = () => socket.emit('game:micgrab:vote', { like: true });
      if (passBtn) passBtn.onclick = () => socket.emit('game:micgrab:vote', { like: false });
    }
    return;
  }

  // 4. SPACE WEREWOLF (Interactive 2D Ship Map)
  if (game.mode === 'werewolf' && game.werewolf) {
    const ww = game.werewolf;
    const isImpostor = secretState?.role === 'Impostor';
    const isAlive = ww.aliveUids.includes(currentUser.uid);
    const myZone = ww.playerLocations?.[currentUser.uid] || 'Cafeteria';
    const zones = ww.zones || ['Cafeteria', 'Reactor', 'MedBay', 'Navigation', 'Comms'];

    const rolePill = secretState?.role
      ? `<div class="secret-pill">🛸 Role: <strong>${secretState.role}</strong> (${escapeHtml(myZone)}) — ${escapeHtml(secretState.hint || '')}</div>`
      : '';

    const mapHtml = `
      <div class="ship-map">
        ${zones
          .map((z) => {
            const occupants = ww.aliveUids
              .filter((uid) => ww.playerLocations?.[uid] === z)
              .map((uid) => escapeHtml(participantMap[uid]?.avatar || '🧑'))
              .join(' ');
            return `<button type="button" class="ship-zone ${z === myZone ? 'active' : ''}" data-ww-zone="${z}">
              <span class="zone-name">${z}</span>
              <span class="zone-players">${occupants || '·'}</span>
            </button>`;
          })
          .join('')}
      </div>
    `;

    const progress = `<div style="margin-top:6px;"><strong>Ship Tasks:</strong> ${ww.tasksDone} / ${ww.totalTasks}</div>`;
    let controls = '';

    if (game.phase === 'tasks' && isAlive) {
      if (isImpostor) {
        const targets = ww.aliveUids
          .filter((uid) => uid !== currentUser.uid && !(secretState.teammates || []).includes(uid))
          .map((uid) => `<button class="btn tiny danger" data-ww-kill="${uid}">💀 Eliminate ${escapeHtml(nameOf(uid))}</button>`)
          .join('');
        controls = `<div class="vote-grid">${targets}</div>`;
      } else {
        controls = `<div class="btn-row" style="margin-top:8px;">
          <button id="btn-ww-task" class="btn tiny primary">🔧 Do Task in ${escapeHtml(myZone)}</button>
          <button id="btn-ww-meeting" class="btn tiny accent">🚨 Emergency Meeting</button>
        </div>`;
      }
    } else if (game.phase === 'voting' && isAlive) {
      const voted = Boolean(ww.votes[currentUser.uid]);
      controls = voted
        ? '<div class="muted">Vote recorded!</div>'
        : `<div class="vote-grid">${ww.aliveUids
            .filter((uid) => uid !== currentUser.uid)
            .map((uid) => `<button class="btn tiny danger" data-ww-vote="${uid}">Eject ${escapeHtml(nameOf(uid))}</button>`)
            .join('')}</div>`;
    }

    container.innerHTML = `${rolePill}${mapHtml}${progress}${controls}`;
    container.querySelectorAll('[data-ww-zone]').forEach((zBtn) => {
      zBtn.onclick = () => socket.emit('game:werewolf:move', { zone: zBtn.dataset.wwZone });
    });
    const taskBtn = container.querySelector('#btn-ww-task');
    if (taskBtn) taskBtn.onclick = () => socket.emit('game:werewolf:task');
    const meetBtn = container.querySelector('#btn-ww-meeting');
    if (meetBtn) meetBtn.onclick = () => socket.emit('game:werewolf:meeting');
    container.querySelectorAll('[data-ww-kill]').forEach((b) => {
      b.onclick = () => socket.emit('game:werewolf:kill', { targetUid: b.dataset.wwKill });
    });
    container.querySelectorAll('[data-ww-vote]').forEach((b) => {
      b.onclick = () => socket.emit('game:werewolf:vote', { targetUid: b.dataset.wwVote });
    });
    return;
  }

  // 5. TRUTH OR DARE
  if (game.mode === 'truthdare' && game.truthdare) {
    const td = game.truthdare;
    const isTarget = td.targetUid === currentUser.uid;
    const isHost = room.hostUid === currentUser.uid;

    if (game.phase === 'choose') {
      container.innerHTML = `
        <div class="secret-pill">🎯 Spin Wheel: <strong>${escapeHtml(nameOf(td.targetUid))}</strong> ki baari hai!</div>
        ${isTarget
          ? `<div class="btn-row">
              <button id="btn-td-truth" class="btn primary full-width">💬 Truth</button>
              <button id="btn-td-dare" class="btn accent full-width">🔥 Dare</button>
            </div>`
          : '<div class="muted">Player Truth ya Dare choose kar rahe hain...</div>'}
      `;
      const tBtn = container.querySelector('#btn-td-truth');
      const dBtn = container.querySelector('#btn-td-dare');
      if (tBtn) tBtn.onclick = () => socket.emit('game:truthdare:pick', { choice: 'truth' });
      if (dBtn) dBtn.onclick = () => socket.emit('game:truthdare:pick', { choice: 'dare' });
    } else if (game.phase === 'performing') {
      container.innerHTML = `
        <div class="secret-pill">🎯 <strong>${escapeHtml(nameOf(td.targetUid))}</strong> (${td.choice.toUpperCase()}):<br/>"${escapeHtml(td.prompt)}"</div>
        ${isHost
          ? `<div class="btn-row">
              <button id="btn-td-pass" class="btn tiny primary">✅ Pass (+Reward)</button>
              <button id="btn-td-skip" class="btn tiny danger">⏭️ Skip</button>
            </div>`
          : '<div class="muted">Mic par perform karein! Host pass/skip mark karenge.</div>'}
      `;
      const pBtn = container.querySelector('#btn-td-pass');
      const sBtn = container.querySelector('#btn-td-skip');
      if (pBtn) pBtn.onclick = () => socket.emit('game:truthdare:complete', { passed: true });
      if (sBtn) sBtn.onclick = () => socket.emit('game:truthdare:complete', { passed: false });
    }
    return;
  }

  // 6. WORD CHAIN
  if (game.mode === 'wordchain' && game.wordchain) {
    const wc = game.wordchain;
    const isMyTurn = wc.turnUid === currentUser.uid;
    const scoresHtml = Object.entries(wc.scores)
      .map(([uid, sc]) => `<span class="pill">${escapeHtml(nameOf(uid))}: ${sc}/3</span>`)
      .join(' ');

    container.innerHTML = `
      <div class="secret-pill">🔤 Current Word: <strong>${escapeHtml(wc.currentWord)}</strong> • Next Letter: <strong>"${escapeHtml(wc.requiredLetter)}"</strong></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">${scoresHtml}</div>
      ${isMyTurn
        ? `<div class="search-row">
            <input id="wc-word-input" type="text" placeholder="Word starting with ${wc.requiredLetter}..." maxlength="24" />
            <button id="btn-wc-submit" class="btn tiny primary">Submit</button>
          </div>`
        : `<div class="muted">Baari: <strong>${escapeHtml(nameOf(wc.turnUid))}</strong></div>`}
    `;
    const btn = container.querySelector('#btn-wc-submit');
    if (btn) {
      btn.onclick = () => {
        const val = container.querySelector('#wc-word-input').value.trim();
        if (val) socket.emit('game:wordchain:submit', { word: val });
      };
    }
    restoreInputs();
    return;
  }

  // 7. QUICK LUDO
  if (game.mode === 'ludo' && game.ludo) {
    const ld = game.ludo;
    const isMyTurn = ld.turnUid === currentUser.uid;
    const tracksHtml = ld.turnOrder
      .map((uid) => {
        const pos = ld.positions[uid] || 0;
        const pct = Math.round((pos / ld.goal) * 100);
        return `<div style="margin-bottom:6px;">
          <div style="display:flex;justify-content:space-between;font-size:0.78rem;">
            <span>${ld.tokens[uid]} <strong>${escapeHtml(nameOf(uid))}</strong></span>
            <span>${pos} / ${ld.goal}</span>
          </div>
          <div style="height:8px;background:var(--surface-2);border-radius:999px;overflow:hidden;margin-top:2px;">
            <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#7c3aed,#10b981);"></div>
          </div>
        </div>`;
      })
      .join('');

    container.innerHTML = `
      <div class="secret-pill">🎲 Turn: <strong>${ld.tokens[ld.turnUid]} ${escapeHtml(nameOf(ld.turnUid))}</strong>${ld.lastRoll ? ` • Last Roll: <strong>${ld.lastRoll.roll}</strong>` : ''}</div>
      ${tracksHtml}
      ${(ld.spectatorUids || []).includes(currentUser.uid)
        ? '<div class="secret-pill">👀 Aap spectator hain — Ludo 4 players ka hai. Match dekho, agle round me chance milega!</div>'
        : isMyTurn
        ? `<button id="btn-ludo-roll" class="btn accent full-width" style="margin-top:6px;">🎲 Roll Dice</button>`
        : '<div class="muted">Doosre player ke dice roll ka wait karein...</div>'}
      ${(ld.spectatorUids || []).length ? `<div class="muted">👀 Spectators: ${ld.spectatorUids.map((u) => escapeHtml(nameOf(u))).join(', ')}</div>` : ''}
    `;
    const rollBtn = container.querySelector('#btn-ludo-roll');
    if (rollBtn) rollBtn.onclick = () => socket.emit('game:ludo:roll');
    return;
  }

  // 8. EMOJI QUIZ
  if (game.mode === 'emojiquiz' && game.emojiquiz) {
    const eq = game.emojiquiz;
    container.innerHTML = `
      <div class="secret-pill" style="text-align:center;">
        <div style="font-size:2.1rem;letter-spacing:4px;">${escapeHtml(eq.emojis)}</div>
        <div class="muted">Hint: ${escapeHtml(eq.hint)} — Chat me sahi word likh kar jeeto!</div>
      </div>
    `;
    return;
  }

  // 9. BESTIE MATCH
  if (game.mode === 'bestie' && game.bestie) {
    const bd = game.bestie;
    const isPair = bd.pairUids.includes(currentUser.uid);
    const answered = (bd.answers[currentUser.uid] || []).length === bd.questions.length;

    if (!isPair || answered) {
      container.innerHTML = `
        <div class="secret-pill">💖 Bestie Match: <strong>${bd.pairUids.map((u) => escapeHtml(nameOf(u))).join(' & ')}</strong></div>
        <div class="muted">${answered ? 'Aapne jawab de diye! Doosre player ka wait ho raha hai...' : '⏳ Aap is round me wait kar rahe hain — agle round me pair badlega, aapki baari aayegi!'}</div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="secret-pill">💖 Pick Your Vibe (${bd.pairUids.map(nameOf).join(' & ')})</div>
      <div class="stack-list">
        ${bd.questions
          .map(
            (item, idx) => `<div>
              <div style="font-size:0.78rem;font-weight:700;">${idx + 1}. ${escapeHtml(item.q)}</div>
              <div class="btn-row" style="justify-content:flex-start;margin-top:4px;">
                <button type="button" class="btn tiny secondary" data-bq="${idx}" data-ba="a">${escapeHtml(item.a)}</button>
                <button type="button" class="btn tiny secondary" data-bq="${idx}" data-ba="b">${escapeHtml(item.b)}</button>
              </div>
            </div>`
          )
          .join('')}
      </div>
      <button id="btn-bestie-submit" class="btn primary full-width" style="margin-top:8px;">💖 Calculate Match %</button>
    `;
    const picks = [];
    container.querySelectorAll('[data-bq]').forEach((b) => {
      b.onclick = () => {
        const qi = Number(b.dataset.bq);
        picks[qi] = b.dataset.ba;
        container.querySelectorAll(`[data-bq="${qi}"]`).forEach((x) => {
          x.classList.toggle('primary', x === b);
          x.classList.toggle('secondary', x !== b);
        });
      };
    });
    container.querySelector('#btn-bestie-submit').onclick = () => {
      if (picks.filter(Boolean).length < bd.questions.length) return;
      socket.emit('game:bestie:answer', { answers: picks });
    };
    return;
  }

  // 10. LUCKY SPIN WHEEL
  if (game.mode === 'luckywheel' && game.luckywheel) {
    const wd = game.luckywheel;
    container.innerHTML = `
      <div class="secret-pill">🎡 Lucky Prizes: ${wd.segments.join(' • ')}</div>
      <button id="btn-wheel-spin" class="btn accent full-width">🎡 SPIN THE LUCKY WHEEL!</button>
    `;
    container.querySelector('#btn-wheel-spin').onclick = () => socket.emit('game:wheel:spin');
  }
}

export function drawIncomingStroke(container, stroke) {
  drawStrokes.push(stroke);
  const canvas = container.querySelector('#draw-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.lineCap = 'round';
  ctx.lineWidth = stroke.width || 4;
  ctx.strokeStyle = stroke.color || '#111827';
  ctx.beginPath();
  ctx.moveTo(stroke.x1, stroke.y1);
  ctx.lineTo(stroke.x2, stroke.y2);
  ctx.stroke();
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
