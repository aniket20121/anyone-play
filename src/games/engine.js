import {
  store,
  persistStore,
  computeUserLevel,
  SPY_WORD_PAIRS,
  DRAW_WORDS,
  MIC_GRAB_PROMPTS,
  TRUTH_PROMPTS,
  DARE_PROMPTS,
  EMOJI_QUIZ_BANK,
  BESTIE_QUESTIONS,
} from '../store.js';

export const GAME_MODES = {
  voice: { id: 'voice', label: 'Voice Lounge', icon: '🎙️', minPlayers: 1, maxPlayers: 12 },
  spy: { id: 'spy', label: "Who's the Spy", icon: '🕵️', minPlayers: 3, maxPlayers: 10 },
  draw: { id: 'draw', label: 'Draw & Guess', icon: '🎨', minPlayers: 2, maxPlayers: 10 },
  micgrab: { id: 'micgrab', label: 'Mic Grab', icon: '🎤', minPlayers: 2, maxPlayers: 12 },
  werewolf: { id: 'werewolf', label: 'Space Werewolf', icon: '🛸', minPlayers: 4, maxPlayers: 12 },
  truthdare: { id: 'truthdare', label: 'Truth or Dare', icon: '🎯', minPlayers: 2, maxPlayers: 12 },
  wordchain: { id: 'wordchain', label: 'Word Chain', icon: '🔤', minPlayers: 2, maxPlayers: 10 },
  ludo: { id: 'ludo', label: 'Quick Ludo', icon: '🎲', minPlayers: 2, maxPlayers: 4 },
  emojiquiz: { id: 'emojiquiz', label: 'Emoji Quiz', icon: '🎬', minPlayers: 1, maxPlayers: 12 },
  bestie: { id: 'bestie', label: 'Bestie Match', icon: '💖', minPlayers: 2, maxPlayers: 12 },
  luckywheel: { id: 'luckywheel', label: 'Lucky Spin', icon: '🎡', minPlayers: 1, maxPlayers: 12 },
};

export const rooms = new Map();

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function createRoom({
  title,
  mode = 'voice',
  language = 'Hindi / English',
  tags = ['party', 'voice'],
  isPrivate = false,
  isStarter = false,
  hostUser,
}) {
  const roomId = String(store.nextRoomNumber++);
  persistStore();

  const validMode = GAME_MODES[mode] ? mode : 'voice';
  const room = {
    roomId,
    title: String(title || `${GAME_MODES[validMode].label} #${roomId}`).trim().slice(0, 40),
    mode: validMode,
    language: String(language || 'Hindi / English').slice(0, 40),
    tags: Array.isArray(tags) ? tags.slice(0, 5).map((t) => String(t).slice(0, 24)) : ['party'],
    isPrivate: Boolean(isPrivate),
    isStarter: Boolean(isStarter),
    hostUid: hostUser.uid,
    maxPlayers: 12, // room capacity; game-specific caps (e.g. Ludo 4) handled by spectator logic
    seats: Array.from({ length: 8 }, (_, index) => ({
      index,
      uid: null,
      muted: false,
      locked: false,
    })),
    players: new Map(),
    bots: [],
    chat: [],
    raisedHands: [],
    themeMood: 'sakura',
    giftVolume: 0,
    game: createInitialGameState(validMode),
    createdAt: Date.now(),
  };

  rooms.set(roomId, room);
  return room;
}

export function createInitialGameState(mode) {
  return {
    mode,
    status: 'lobby', // lobby | active | ended
    round: 0,
    phase: 'waiting',
    winner: null,
    turnEndsAt: null,
    // Spy
    spyData: null,
    // Draw
    drawData: null,
    // Mic Grab
    micData: null,
    // Space Werewolf
    werewolfData: null,
  };
}

export function serializeRoomSummary(room) {
  const occupiedSeats = room.seats.filter((s) => s.uid).length;
  return {
    roomId: room.roomId,
    title: room.title,
    mode: room.mode,
    modeLabel: GAME_MODES[room.mode]?.label || room.mode,
    modeIcon: GAME_MODES[room.mode]?.icon || '🎮',
    language: room.language,
    tags: room.tags,
    isPrivate: room.isPrivate,
    hostUid: room.hostUid,
    playerCount: room.players.size + room.bots.length,
    occupiedSeats,
    maxPlayers: room.maxPlayers,
    giftVolume: room.giftVolume || 0,
    status: room.game.status,
  };
}

export function serializeRoomPublic(room) {
  const participants = [
    ...Array.from(room.players.values()).map((p) => {
      const u = store.users[p.uid];
      return {
        uid: p.uid,
        name: p.name,
        avatar: p.avatar,
        color: p.color,
        level: u ? computeUserLevel(u).level : 1,
        activeFrame: u?.activeFrame || null,
        activeBubble: u?.activeBubble || null,
        titleBadge: u?.titleBadge || null,
        hasVipEntry: Boolean(u?.hasVipEntry),
        isBot: false,
        isHost: p.uid === room.hostUid,
        socketId: p.socketId,
      };
    }),
    ...room.bots.map((b) => ({
      uid: b.uid,
      name: b.name,
      avatar: b.avatar,
      color: b.color,
      isBot: true,
      isHost: false,
      socketId: null,
    })),
  ];

  const participantByUid = Object.fromEntries(participants.map((p) => [p.uid, p]));

  const publicGame = {
    mode: room.game.mode,
    status: room.game.status,
    round: room.game.round,
    phase: room.game.phase,
    winner: room.game.winner,
    turnEndsAt: room.game.turnEndsAt || null,
  };

  if (room.game.mode === 'spy' && room.game.spyData) {
    publicGame.spy = {
      aliveUids: room.game.spyData.aliveUids,
      eliminated: room.game.spyData.eliminated,
      votes: room.game.spyData.votes,
      clues: room.game.spyData.clues,
      revealedSpyUid: room.game.status === 'ended' ? room.game.spyData.spyUid : null,
      words: room.game.status === 'ended' ? room.game.spyData.words : null,
    };
  }

  if (room.game.mode === 'draw' && room.game.drawData) {
    publicGame.draw = {
      drawerUid: room.game.drawData.drawerUid,
      wordLength: room.game.drawData.word.length,
      guessedUids: room.game.drawData.guessedUids,
      scores: room.game.drawData.scores,
      revealedWord: room.game.status === 'ended' ? room.game.drawData.word : null,
    };
  }

  if (room.game.mode === 'micgrab' && room.game.micData) {
    publicGame.micgrab = {
      prompt: room.game.micData.prompt,
      holderUid: room.game.micData.holderUid,
      votes: room.game.micData.votes,
      scores: room.game.micData.scores,
    };
  }

  if (room.game.mode === 'werewolf' && room.game.werewolfData) {
    const ww = room.game.werewolfData;
    publicGame.werewolf = {
      aliveUids: ww.aliveUids,
      eliminated: ww.eliminated,
      tasksDone: ww.tasksDone,
      totalTasks: ww.totalTasks,
      zones: ww.zones,
      playerLocations: ww.playerLocations,
      sabotage: ww.sabotage,
      meetingReason: ww.meetingReason,
      votes: ww.votes,
      impostorUids: room.game.status === 'ended' ? ww.impostorUids : null,
    };
  }

  if (room.game.mode === 'truthdare' && room.game.truthDareData) {
    publicGame.truthdare = room.game.truthDareData;
  }

  if (room.game.mode === 'wordchain' && room.game.wordChainData) {
    publicGame.wordchain = room.game.wordChainData;
  }

  if (room.game.mode === 'ludo' && room.game.ludoData) {
    publicGame.ludo = room.game.ludoData;
  }

  if (room.game.mode === 'emojiquiz' && room.game.emojiQuizData) {
    publicGame.emojiquiz = {
      emojis: room.game.emojiQuizData.emojis,
      hint: room.game.emojiQuizData.hint,
      revealedAnswer: room.game.status === 'ended' ? room.game.emojiQuizData.answer : null,
    };
  }

  if (room.game.mode === 'bestie' && room.game.bestieData) {
    publicGame.bestie = room.game.bestieData;
  }

  if (room.game.mode === 'luckywheel' && room.game.wheelData) {
    publicGame.luckywheel = room.game.wheelData;
  }

  return {
    ...serializeRoomSummary(room),
    themeMood: room.themeMood || 'sakura',
    raisedHands: room.raisedHands || [],
    seats: room.seats.map((seat) => ({
      ...seat,
      occupant: seat.uid ? participantByUid[seat.uid] || null : null,
    })),
    participants,
    chat: room.chat.slice(-40),
    game: publicGame,
  };
}

export function addSystemMessage(room, text) {
  const msg = {
    id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'system',
    text,
    ts: Date.now(),
  };
  room.chat.push(msg);
  if (room.chat.length > 80) room.chat.shift();
  return msg;
}

export function rewardWinners(winnerUids) {
  const reward = Number(store.settings.gameWinRewardCoins || 150);
  for (const uid of winnerUids) {
    const u = store.users[uid];
    if (u) {
      u.coins += reward;
    }
  }
  if (winnerUids.length > 0) persistStore();
  return reward;
}

export function getAllParticipantUids(room) {
  return [
    ...Array.from(room.players.keys()),
    ...room.bots.map((b) => b.uid),
  ];
}

export function nameOf(room, uid) {
  return room.players.get(uid)?.name || room.bots.find((b) => b.uid === uid)?.name || store.users[uid]?.name || uid;
}

// Host switches the game inside the same room: everyone stays, game state resets cleanly.
export function switchGameMode(room, mode) {
  if (!GAME_MODES[mode]) return { ok: false, error: 'Ye game maujood nahi hai.' };
  if (room._botTimer) { clearInterval(room._botTimer); room._botTimer = null; }
  room.mode = mode;
  room.maxPlayers = 12; // keep room capacity so spectators stay in room
  room.game = createInitialGameState(mode);
  addSystemMessage(room, `🔀 Host ne game badal diya: ${GAME_MODES[mode].icon} ${GAME_MODES[mode].label} — sab isi room me rahenge, "Start Game" dabao!`);
  return { ok: true };
}

export function addBotSpyClues(room) {
  const spy = room.game.spyData;
  if (!spy) return;
  for (const b of room.bots) {
    if (!spy.aliveUids.includes(b.uid) || spy.clues[b.uid]) continue;
    const isSpy = b.uid === spy.spyUid;
    spy.clues[b.uid] = isSpy
      ? 'Ye cheez roz ke kaam ki hai, sabne dekhi hogi.'
      : 'Ye cheez sabko pasand aati hai aur kaafi popular hai.';
  }
}

export function startGame(room, io) {
  const uids = getAllParticipantUids(room);
  const modeCfg = GAME_MODES[room.mode];
  if (uids.length < modeCfg.minPlayers) {
    return {
      ok: false,
      error: `${modeCfg.label} ke liye kam se kam ${modeCfg.minPlayers} players chahiye (abhi ${uids.length} hain). Testing ke liye "Add Bot" button use kar sakte hain.`,
    };
  }

  if (room._botTimer) { clearInterval(room._botTimer); room._botTimer = null; }
  room.game = createInitialGameState(room.mode);
  room.game.status = 'active';
  room.game.round = 1;
  room.game.turnEndsAt = room.mode === 'voice' ? null : Date.now() + 45000;

  if (room.mode === 'spy') {
    const [civilianWord, spyWord] = pickRandom(SPY_WORD_PAIRS);
    const spyUid = pickRandom(uids);
    room.game.phase = 'clues';
    room.game.spyData = {
      spyUid,
      words: { civilianWord, spyWord },
      aliveUids: [...uids],
      eliminated: [],
      clues: {},
      votes: {},
    };

    for (const p of room.players.values()) {
      const secret = p.uid === spyUid ? spyWord : civilianWord;
      io.to(p.socketId).emit('game:secret', {
        mode: 'spy',
        word: secret,
        hint: 'Apne word ka clue do bina exact word bole!',
      });
    }

    // Bots automatically post subtle clues
    addBotSpyClues(room);

    addSystemMessage(room, `🕵️ Who's the Spy shuru hua! Sab players apne secret word par clue dein.`);
  } else if (room.mode === 'draw') {
    const lastIdx = uids.indexOf(room._lastDrawerUid);
    const drawerUid = uids[(lastIdx + 1) % uids.length];
    room._lastDrawerUid = drawerUid;
    const word = pickRandom(DRAW_WORDS);
    room.game.phase = 'drawing';
    room.game.drawData = {
      drawerUid,
      word,
      guessedUids: [],
      scores: Object.fromEntries(uids.map((u) => [u, 0])),
    };

    const drawer = room.players.get(drawerUid);
    if (drawer) {
      io.to(drawer.socketId).emit('game:secret', {
        mode: 'draw',
        word,
        hint: 'Canvas par ye word draw karo!',
      });
    }
    addSystemMessage(room, `🎨 Draw & Guess shuru hua! Drawer: ${nameOf(room, drawerUid)} — drawing guess karo.`);
  } else if (room.mode === 'micgrab') {
    const prompt = pickRandom(MIC_GRAB_PROMPTS);
    room.game.phase = 'race';
    room.game.micData = {
      prompt,
      holderUid: null,
      votes: {},
      scores: Object.fromEntries(uids.map((u) => [u, 0])),
    };
    addSystemMessage(room, `🎤 Mic Grab! Prompt word: "${prompt}" — sabse pehle Grab Mic dabao aur gaana sunao!`);
  } else if (room.mode === 'werewolf') {
    const impostorCount = uids.length >= 7 ? 2 : 1;
    const shuffled = [...uids].sort(() => Math.random() - 0.5);
    const impostorUids = shuffled.slice(0, impostorCount);
    const zones = ['Cafeteria', 'Reactor', 'MedBay', 'Navigation', 'Comms'];
    const playerLocations = Object.fromEntries(
      uids.map((u, i) => [u, room.bots.some((b) => b.uid === u) ? zones[i % zones.length] : 'Cafeteria'])
    );
    room.game.phase = 'tasks';
    room.game.werewolfData = {
      impostorUids,
      aliveUids: [...uids],
      eliminated: [],
      tasksDone: 0,
      totalTasks: (uids.length - impostorCount) * 3,
      playerTasksDone: {},
      zones,
      playerLocations,
      sabotage: null,
      meetingReason: null,
      votes: {},
    };

    for (const p of room.players.values()) {
      const isImpostor = impostorUids.includes(p.uid);
      io.to(p.socketId).emit('game:secret', {
        mode: 'werewolf',
        role: isImpostor ? 'Impostor' : 'Crewmate',
        teammates: isImpostor ? impostorUids : [],
        hint: isImpostor
          ? 'Crewmates ko eliminate karo bina pakde jaaye!'
          : 'Ship tasks complete karo aur Impostor ko vote out karo!',
      });
    }
    addSystemMessage(room, `🛸 Space Werewolf shuru! Crewmates tasks complete karein, Impostors chhup kar vaar karein.`);

    // Bots play too: bot crewmates do tasks, a bot impostor occasionally
    // eliminates someone — otherwise bot games can never finish.
    if (room.bots.length > 0) {
      let tick = 0;
      room._botTimer = setInterval(() => {
        const ww = room.game.werewolfData;
        if (room.game.mode !== 'werewolf' || room.game.status !== 'active' || !ww) {
          clearInterval(room._botTimer); room._botTimer = null; return;
        }
        if (room.game.phase !== 'tasks') return;
        tick += 1;
        const botCrew = room.bots.filter(
          (b) => ww.aliveUids.includes(b.uid) && !ww.impostorUids.includes(b.uid) && (ww.playerTasksDone[b.uid] || 0) < 3
        );
        if (botCrew.length > 0) {
          const bot = botCrew[0];
          ww.playerTasksDone[bot.uid] = (ww.playerTasksDone[bot.uid] || 0) + 1;
          ww.tasksDone += 1;
          if (ww.tasksDone >= ww.totalTasks) {
            const crew = getAllParticipantUids(room).filter((u) => !ww.impostorUids.includes(u));
            const reward = rewardWinners(crew);
            room.game.status = 'ended';
            room.game.phase = 'ended';
            room.game.winner = `Crewmates ne saare tasks pure kiye! (+${reward} coins)`;
            addSystemMessage(room, `🛸 Crewmates Jeet Gaye! Sabhi ship tasks complete!`);
          }
        }
        const botImpostor = room.bots.find((b) => ww.aliveUids.includes(b.uid) && ww.impostorUids.includes(b.uid));
        if (botImpostor && tick % 4 === 0 && room.game.status === 'active') {
          const targets = ww.aliveUids.filter((u) => !ww.impostorUids.includes(u));
          if (targets.length > 0) {
            const victim = targets[Math.floor(Math.random() * targets.length)];
            ww.aliveUids = ww.aliveUids.filter((u) => u !== victim);
            ww.eliminated.push(victim);
            addSystemMessage(room, `💀 Ek player ship me eliminate ho gaya! Emergency Meeting bulao!`);
            const aliveImpostors = ww.aliveUids.filter((u) => ww.impostorUids.includes(u));
            const aliveCrew = ww.aliveUids.filter((u) => !ww.impostorUids.includes(u));
            if (aliveImpostors.length >= aliveCrew.length) {
              const reward = rewardWinners(ww.impostorUids);
              room.game.status = 'ended';
              room.game.phase = 'ended';
              room.game.winner = `Impostors Jeet Gaye! (+${reward} coins)`;
            }
          }
        }
        io.to(room.roomId).emit('room:state', serializeRoomPublic(room));
      }, 4000);
      if (room._botTimer.unref) room._botTimer.unref();
    }
  } else if (room.mode === 'truthdare') {
    const targetUid = pickRandom(uids);
    room.game.phase = 'choose';
    room.game.truthDareData = {
      targetUid,
      choice: null,
      prompt: null,
      truthSample: pickRandom(TRUTH_PROMPTS),
      dareSample: pickRandom(DARE_PROMPTS),
    };
    addSystemMessage(room, `🎯 Spin Wheel ruka ${nameOf(room, targetUid)} par! Truth ya Dare choose karo!`);
    if (room.bots.some((b) => b.uid === targetUid)) {
      // A bot cannot tap Truth/Dare — auto-pick so the game never hangs.
      const td = room.game.truthDareData;
      td.choice = Math.random() < 0.5 ? 'truth' : 'dare';
      td.prompt = td.choice === 'dare' ? td.dareSample : td.truthSample;
      room.game.phase = 'performing';
      addSystemMessage(room, `🎯 ${nameOf(room, targetUid)} ne ${td.choice.toUpperCase()} chuna: "${td.prompt}"`);
    }
  } else if (room.mode === 'wordchain') {
    const startWord = pickRandom(['PARTY', 'MUSIC', 'GAMES', 'FRIEND', 'ROCKET']);
    room.game.phase = 'playing';
    room.game.wordChainData = {
      currentWord: startWord,
      requiredLetter: startWord.slice(-1),
      usedWords: [startWord],
      turnIndex: 0,
      turnOrder: [...uids],
      turnUid: uids[0],
      scores: Object.fromEntries(uids.map((u) => [u, 0])),
    };
    addSystemMessage(room, `🔤 Word Chain shuru! Starter word: "${startWord}" — "${startWord.slice(-1)}" se naya word likho!`);
  } else if (room.mode === 'ludo') {
    const activeUids = uids.slice(0, 4);
    const tokens = ['🔴', '🔵', '🟢', '🟡'];
    room.game.phase = 'rolling';
    room.game.ludoData = {
      spectatorUids: uids.slice(4),
      turnOrder: activeUids,
      turnIndex: 0,
      turnUid: activeUids[0],
      positions: Object.fromEntries(activeUids.map((u) => [u, 0])),
      tokens: Object.fromEntries(activeUids.map((u, idx) => [u, tokens[idx]])),
      goal: 20,
      lastRoll: null,
    };
    addSystemMessage(room, `🎲 Quick Ludo shuru! ${nameOf(room, activeUids[0])} ki baari hai — Dice roll karein (Goal: 20)!`);
    if (uids.length > 4) addSystemMessage(room, `👀 ${uids.slice(4).map((u) => nameOf(room, u)).join(', ')} spectator hain — Ludo 4 players ka hai, aap dekh sakte hain, agle round me chance milega!`);
  } else if (room.mode === 'emojiquiz') {
    const q = pickRandom(EMOJI_QUIZ_BANK);
    room.game.phase = 'guessing';
    room.game.emojiQuizData = { emojis: q.emojis, answer: q.answer, hint: q.hint };
    addSystemMessage(room, `🎬 Emoji Quiz: ${q.emojis} (Hint: ${q.hint}) — Chat me sahi jawab likho!`);
  } else if (room.mode === 'bestie') {
    const offset = (room._bestieOffset || 0) % uids.length;
    const pair = [uids[offset], uids[(offset + 1) % uids.length]];
    room._bestieOffset = offset + 2;
    room.game.phase = 'answering';
    room.game.bestieData = {
      pairUids: pair,
      questions: BESTIE_QUESTIONS,
      answers: Object.fromEntries(pair.map((u) => [u, []])),
      scorePercent: null,
    };
    if (room.bots.some((b) => pair.includes(b.uid))) {
      for (const b of room.bots) {
        if (pair.includes(b.uid)) {
          room.game.bestieData.answers[b.uid] = BESTIE_QUESTIONS.map(() => (Math.random() > 0.5 ? 'a' : 'b'));
        }
      }
    }
    addSystemMessage(room, `💖 Bestie Vibe Match shuru! ${pair.map((u) => nameOf(room, u)).join(' & ')} 3 fun sawalon ke jawab dein!`);
    if (uids.length > 2) addSystemMessage(room, `⏳ Baaki players wait karein — agle round me pair badal jayega, sabko chance milega!`);
  } else if (room.mode === 'luckywheel') {
    room.game.phase = 'ready';
    room.game.wheelData = {
      segments: ['+50 🪙', '+100 🪙', 'Rose Gift 🌹', 'Truth/Dare 🎯', '2x Luck ⭐', '+25 🪙'],
      lastSpin: null,
    };
    addSystemMessage(room, `🎡 Lucky Spin Wheel ready hai — Spin dabao aur prize jeeto!`);
  } else {
    room.game.phase = 'hangout';
    addSystemMessage(room, `🎙️ Voice Lounge active hai! Mic seat lekar baat shuru karein.`);
  }

  return { ok: true };
}
