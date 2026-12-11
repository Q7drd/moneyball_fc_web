const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// Load all 10,762 FC 27 players on server startup
const playersPath = path.join(__dirname, 'data', 'players.json');
const ALL_PLAYERS = JSON.parse(fs.readFileSync(playersPath, 'utf-8'));
console.log(`Loaded ${ALL_PLAYERS.length} FC 27 players.`);

const SUPER_LIG_CLUBS = new Set([
  'Alanyaspor', 'Başakşehir', 'Beşiktaş', 'Eyüpspor', 'Fenerbahçe',
  'Galatasaray', 'Gaziantep', 'Gençlerbirliği', 'Göztepe', 'Kasımpaşa',
  'Kocaelispor', 'Konyaspor', 'Samsunspor', 'Trabzonspor', 'Çaykur Rizespor',
  'Fatih Karagümrük', 'Antalyaspor', 'Kayserispor', 'Sivasspor', 'Bodrum FK'
]);

const PREMIER_LEAGUE_CLUBS = new Set([
  'Arsenal', 'Aston Villa', 'AFC Bournemouth', 'Brentford', 'Brighton',
  'Burnley', 'Chelsea', 'Crystal Palace', 'Everton', 'Fulham',
  'Leeds United', 'Leicester City', 'Liverpool', 'Luton Town', 'Manchester City',
  'Man Utd', 'Newcastle Utd', "Nott'm Forest", 'Southampton', 'Spurs',
  'Sunderland', 'West Ham', 'Wolves', 'Sheffield Utd'
]);

const LEAGUE_LABELS = {
  all: 'Tüm Dünya (10.762 Oyuncu)',
  superlig: 'Trendyol Süper Lig',
  premier: 'Premier League',
  elite: 'Elit Yıldızlar (80+ OVR)',
  elite85: '85+ Süperstarlar (388 Oyuncu)',
  icon: 'Sadece ICON Efsaneler (135 Oyuncu)'
};

function getPlayersForLeague(leagueMode) {
  if (leagueMode === 'superlig') return ALL_PLAYERS.filter(p => SUPER_LIG_CLUBS.has(p.club));
  if (leagueMode === 'premier') return ALL_PLAYERS.filter(p => PREMIER_LEAGUE_CLUBS.has(p.club));
  if (leagueMode === 'elite') return ALL_PLAYERS.filter(p => p.rating >= 80);
  if (leagueMode === 'elite85') return ALL_PLAYERS.filter(p => p.rating >= 85);
  if (leagueMode === 'icon') return ALL_PLAYERS.filter(p => p.club === 'ICON');
  return ALL_PLAYERS;
}

const REQUIRED_SLOTS = { GK: 1, DEF: 4, MID: 3, FWD: 3 };
const rooms = new Map();

function fairValue(rating) {
  if (rating >= 90) return 30;
  if (rating >= 86) return 22;
  if (rating >= 82) return 15;
  if (rating >= 78) return 10;
  if (rating >= 74) return 6;
  if (rating >= 70) return 3;
  return 1;
}

function ratingBand(rating) {
  if (rating >= 85) return '85+ Elit';
  if (rating >= 78) return '78–84 İlk 11';
  if (rating >= 72) return '72–77 Rotasyon';
  return '71 ve altı';
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildBalancedPool(leagueMode = 'all') {
  const source = getPlayersForLeague(leagueMode);
  const targets = { GK: 6, DEF: 16, MID: 13, FWD: 13 };
  const out = [];
  for (const [grp, cnt] of Object.entries(targets)) {
    const gp = source.filter(p => p.group === grp).sort((a, b) => b.rating - a.rating);
    if (gp.length <= cnt) {
      out.push(...gp);
      continue;
    }
    const cut1 = Math.max(1, Math.floor(gp.length * 0.30));
    const cut2 = Math.max(cut1 + 1, Math.floor(gp.length * 0.75));
    const elite = shuffle(gp.slice(0, cut1));
    const mid = shuffle(gp.slice(cut1, cut2));
    const gem = shuffle(gp.slice(cut2));
    const ne = Math.round(cnt * 0.25);
    const nm = Math.round(cnt * 0.45);
    const ng = cnt - ne - nm;
    const picked = [...elite.slice(0, ne), ...mid.slice(0, nm), ...gem.slice(0, ng)];
    if (picked.length < cnt) {
      const pickedIds = new Set(picked.map(p => p.id));
      const extra = shuffle(gp.filter(p => !pickedIds.has(p.id))).slice(0, cnt - picked.length);
      picked.push(...extra);
    }
    out.push(...picked);
  }
  return shuffle(out);
}

function countInGroup(m, group) {
  return m.squad.filter(s => s.player.group === group).length;
}

function needsGroup(m, group) {
  return countInGroup(m, group) < REQUIRED_SLOTS[group];
}

function remainingSlots(m) {
  return 11 - m.squad.length;
}

function maxSafeBid(m) {
  const rem = remainingSlots(m);
  if (rem <= 0 || m.budget <= 0) return 0;
  const val = m.budget - (rem - 1);
  return val < 1 ? 0 : val;
}

function avgRating(m) {
  if (!m.squad.length) return 0;
  return m.squad.reduce((acc, s) => acc + s.player.rating, 0) / m.squad.length;
}

function totalROI(m) {
  return m.squad.reduce((acc, s) => acc + (fairValue(s.player.rating) - s.pricePaid), 0);
}

function generateRoomCode() {
  let code;
  do {
    code = String(Math.floor(100000 + Math.random() * 900000));
  } while (rooms.has(code));
  return code;
}

function publicManagersState(room) {
  return room.managers.map(m => ({
    id: m.id,
    name: m.name,
    isHuman: m.isHuman,
    isHost: m.id === room.hostId,
    budget: m.budget,
    scoutPoints: m.scoutPoints,
    remainingSlots: remainingSlots(m),
    maxSafeBid: maxSafeBid(m),
    avgRating: Number(avgRating(m).toFixed(1)),
    totalROI: totalROI(m),
    squad: m.squad.map(s => ({
      name: s.player.name,
      club: s.player.club,
      nation: s.player.nation,
      pos: s.player.pos,
      group: s.player.group,
      rating: s.player.rating,
      pricePaid: s.pricePaid,
      roi: fairValue(s.player.rating) - s.pricePaid
    }))
  }));
}

function sanitizeCard(player, visibleKeys) {
  const stats = {};
  visibleKeys.forEach(k => {
    stats[k] = player.stats[k] ?? 50;
  });
  return {
    pos: player.pos,
    group: player.group,
    height: player.height,
    foot: player.foot,
    visibleStats: stats
  };
}

function broadcastLobby(room) {
  io.to(room.code).emit('lobby_update', {
    code: room.code,
    hostId: room.hostId,
    startingBudget: room.startingBudget,
    fillWithAi: room.fillWithAi,
    leagueLabel: LEAGUE_LABELS[room.leagueMode] || LEAGUE_LABELS.all,
    players: room.managers.filter(m => m.isHuman).map(m => ({
      id: m.id,
      name: m.name,
      isHost: m.id === room.hostId
    }))
  });
}

function startRound(room) {
  if (room.currentIndex >= room.pool.length || room.managers.every(m => m.squad.length >= 11)) {
    finishSeason(room);
    return;
  }

  // Skip players nobody needs or can afford
  while (room.currentIndex < room.pool.length) {
    const p = room.pool[room.currentIndex];
    const anyoneNeeds = room.managers.some(m => needsGroup(m, p.group) && maxSafeBid(m) > 0);
    if (anyoneNeeds) break;
    room.currentIndex++;
  }

  if (room.currentIndex >= room.pool.length) {
    finishSeason(room);
    return;
  }

  const player = room.pool[room.currentIndex];
  room.visibleStatKeys = shuffle(Object.keys(player.stats)).slice(0, 3);
  room.roundBids = new Map();
  room.isRevealed = false;
  room.unlockedHints = new Map();

  io.to(room.code).emit('round_started', {
    round: room.currentIndex + 1,
    totalRounds: room.pool.length,
    card: sanitizeCard(player, room.visibleStatKeys),
    managers: publicManagersState(room),
    submittedCount: 0,
    humanCount: room.managers.filter(m => m.isHuman).length
  });
}

function computeAiBid(ai, player, visibleKeys) {
  if (!needsGroup(ai, player.group) || maxSafeBid(ai) <= 0) return 0;
  const avgVis = visibleKeys.reduce((acc, k) => acc + (player.stats[k] ?? 65), 0) / visibleKeys.length;
  let desire = (avgVis - 55) / 35.0;
  if (desire <= 0.1) return 0;
  if (ai.personality === 'aggressive' && (player.group === 'FWD' || player.group === 'MID')) desire *= 1.25;
  if (ai.personality === 'moneyball') desire *= 0.85;
  const perSlot = ai.budget / remainingSlots(ai);
  const raw = Math.round(perSlot * desire * (0.8 + Math.random() * 0.45));
  if (raw < 1) return 0;
  return Math.min(raw, maxSafeBid(ai));
}

function resolveRound(room) {
  if (room.isRevealed) return;
  const player = room.pool[room.currentIndex];

  // Add AI bids
  room.managers.filter(m => !m.isHuman).forEach(ai => {
    room.roundBids.set(ai.id, computeAiBid(ai, player, room.visibleStatKeys));
  });

  let topBid = 0;
  let tied = [];
  room.managers.forEach(m => {
    const b = room.roundBids.get(m.id) ?? 0;
    if (b > topBid) {
      topBid = b;
      tied = [m];
    } else if (b > 0 && b === topBid) {
      tied.push(m);
    }
  });

  let winner = null;
  if (tied.length > 0) {
    winner = tied[Math.floor(Math.random() * tied.length)];
    winner.budget -= topBid;
    winner.squad.push({ player, pricePaid: topBid });
  }

  room.isRevealed = true;
  const bidsSummary = room.managers.map(m => ({
    id: m.id,
    name: m.name,
    bid: room.roundBids.get(m.id) ?? 0
  }));

  io.to(room.code).emit('round_resolved', {
    revealedPlayer: {
      name: player.name,
      club: player.club,
      nation: player.nation,
      pos: player.pos,
      group: player.group,
      rating: player.rating,
      fairValue: fairValue(player.rating)
    },
    winnerId: winner ? winner.id : null,
    winnerName: winner ? winner.name : null,
    winningBid: topBid,
    roiDiff: winner ? fairValue(player.rating) - topBid : 0,
    bids: bidsSummary,
    managers: publicManagersState(room)
  });
}

function pickWeighted(items, weightFn) {
  if (!items.length) return null;
  const weights = items.map(item => Math.max(1, weightFn(item)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function generateGoalEvents(manager, count, side, goalStats, assistStats) {
  const outfield = manager.squad.filter(s => s.player.group !== 'GK');
  const candidates = outfield.length ? outfield : manager.squad;
  const events = [];

  for (let i = 0; i < count; i++) {
    const scorerEntry = pickWeighted(candidates, s => {
      const p = s.player;
      const fin = p.stats.finishing ?? p.stats.sho ?? 60;
      const mult = p.group === 'FWD' ? 2.4 : (p.group === 'MID' ? 1.2 : 0.25);
      return Math.pow(fin, 2) * mult;
    });
    if (!scorerEntry) continue;

    let assistEntry = null;
    const assistPool = candidates.filter(s => s.player.id !== scorerEntry.player.id);
    if (assistPool.length && Math.random() < 0.85) {
      assistEntry = pickWeighted(assistPool, s => {
        const p = s.player;
        const vis = p.stats.vision ?? p.stats.pas ?? 60;
        const mult = p.group === 'MID' ? 1.9 : (p.group === 'FWD' ? 1.3 : 0.7);
        return Math.pow(vis, 2) * mult;
      });
    }

    const sId = `${manager.id}_${scorerEntry.player.id}`;
    if (!goalStats.has(sId)) {
      goalStats.set(sId, {
        name: scorerEntry.player.name,
        pos: scorerEntry.player.pos,
        club: scorerEntry.player.club,
        managerName: manager.name.split(' ')[0],
        count: 0
      });
    }
    goalStats.get(sId).count += 1;

    if (assistEntry) {
      const aId = `${manager.id}_${assistEntry.player.id}`;
      if (!assistStats.has(aId)) {
        assistStats.set(aId, {
          name: assistEntry.player.name,
          pos: assistEntry.player.pos,
          club: assistEntry.player.club,
          managerName: manager.name.split(' ')[0],
          count: 0
        });
      }
      assistStats.get(aId).count += 1;
    }

    events.push({
      minute: Math.floor(Math.random() * 90) + 1,
      side,
      teamName: manager.name.split(' ')[0],
      scorerName: scorerEntry.player.name,
      scorerPos: scorerEntry.player.pos,
      assistName: assistEntry ? assistEntry.player.name : null
    });
  }
  return events;
}

function finishSeason(room) {
  const usedIds = new Set(room.managers.flatMap(m => m.squad.map(s => s.player.id)));
  room.managers.forEach(m => {
    for (const [grp, req] of Object.entries(REQUIRED_SLOTS)) {
      while (countInGroup(m, grp) < req) {
        const leagueSource = getPlayersForLeague(room.leagueMode);
        const candidate = leagueSource.find(p => p.group === grp && !usedIds.has(p.id) && p.rating <= 68)
          || leagueSource.find(p => p.group === grp && !usedIds.has(p.id))
          || ALL_PLAYERS.find(p => p.group === grp && !usedIds.has(p.id));
        if (!candidate) break;
        usedIds.add(candidate.id);
        m.squad.push({ player: candidate, pricePaid: 0 });
      }
    }
  });

  const standings = room.managers.map(m => ({ manager: m, p: 0, gf: 0, ga: 0 }));
  const matches = [];
  const goalStats = new Map();
  const assistStats = new Map();

  for (let i = 0; i < standings.length; i++) {
    for (let j = i + 1; j < standings.length; j++) {
      playMatch(standings[i], standings[j], matches, goalStats, assistStats);
      playMatch(standings[j], standings[i], matches, goalStats, assistStats);
    }
  }

  standings.sort((a, b) => {
    if (b.p !== a.p) return b.p - a.p;
    const gdDiff = (b.gf - b.ga) - (a.gf - a.ga);
    if (gdDiff !== 0) return gdDiff;
    return totalROI(b.manager) - totalROI(a.manager);
  });

  const roiSorted = [...standings].sort((a, b) => totalROI(b.manager) - totalROI(a.manager));
  const topScorers = [...goalStats.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  const topAssists = [...assistStats.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  room.status = 'finished';

  io.to(room.code).emit('season_finished', {
    championName: standings[0].manager.name,
    moneyballWinnerName: roiSorted[0].manager.name,
    moneyballWinnerROI: totalROI(roiSorted[0].manager),
    standings: standings.map(s => ({
      id: s.manager.id,
      name: s.manager.name,
      points: s.p,
      gd: s.gf - s.ga,
      avgRating: Number(avgRating(s.manager).toFixed(1)),
      roi: totalROI(s.manager)
    })),
    matches,
    topScorers,
    topAssists,
    managers: publicManagersState(room)
  });
}

function playMatch(home, away, matches, goalStats, assistStats) {
  const diff = (avgRating(home.manager) - avgRating(away.manager)) / 6.0;
  const hg = Math.max(0, Math.min(5, Math.round(1.3 + diff + Math.random() * 1.4)));
  const ag = Math.max(0, Math.min(5, Math.round(1.2 - diff + Math.random() * 1.4)));
  home.gf += hg; home.ga += ag;
  away.gf += ag; away.ga += hg;
  if (hg > ag) home.p += 3;
  else if (ag > hg) away.p += 3;
  else { home.p += 1; away.p += 1; }

  const events = [
    ...generateGoalEvents(home.manager, hg, 'home', goalStats, assistStats),
    ...generateGoalEvents(away.manager, ag, 'away', goalStats, assistStats)
  ].sort((a, b) => a.minute - b.minute);

  matches.push({
    h: home.manager.name.split(' ')[0],
    a: away.manager.name.split(' ')[0],
    hg,
    ag,
    events
  });
}

io.on('connection', socket => {
  socket.on('create_room', ({ playerName, startingBudget, fillWithAi, leagueMode }) => {
    const name = (playerName || 'Oyuncu 1').trim().slice(0, 18) || 'Oyuncu 1';
    const budget = [80, 100, 120].includes(Number(startingBudget)) ? Number(startingBudget) : 100;
    const code = generateRoomCode();

    const room = {
      code,
      hostId: socket.id,
      startingBudget: budget,
      fillWithAi: Boolean(fillWithAi),
      leagueMode: LEAGUE_LABELS[leagueMode] ? leagueMode : 'all',
      status: 'lobby',
      managers: [{
        id: socket.id,
        name,
        isHuman: true,
        personality: null,
        budget,
        scoutPoints: 3,
        squad: []
      }],
      pool: [],
      currentIndex: 0,
      visibleStatKeys: [],
      roundBids: new Map(),
      unlockedHints: new Map(),
      isRevealed: false
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.emit('room_joined', { code, playerId: socket.id, isHost: true });
    broadcastLobby(room);
  });

  socket.on('join_room', ({ code, playerName }) => {
    const cleanCode = String(code || '').trim();
    const room = rooms.get(cleanCode);
    if (!room) {
      socket.emit('error_msg', 'Oda bulunamadı. Kodu kontrol edin.');
      return;
    }
    if (room.status !== 'lobby') {
      socket.emit('error_msg', 'Bu odada oyun zaten başlamış.');
      return;
    }
    const humanCount = room.managers.filter(m => m.isHuman).length;
    if (humanCount >= 4) {
      socket.emit('error_msg', 'Oda dolu (maksimum 4 oyuncu).');
      return;
    }

    const name = (playerName || `Oyuncu ${humanCount + 1}`).trim().slice(0, 18) || `Oyuncu ${humanCount + 1}`;
    room.managers.push({
      id: socket.id,
      name,
      isHuman: true,
      personality: null,
      budget: room.startingBudget,
      scoutPoints: 3,
      squad: []
    });

    socket.join(cleanCode);
    socket.data.roomCode = cleanCode;
    socket.emit('room_joined', { code: cleanCode, playerId: socket.id, isHost: false });
    broadcastLobby(room);
  });

  socket.on('start_game', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.hostId !== socket.id || room.status !== 'lobby') return;

    const humanCount = room.managers.filter(m => m.isHuman).length;
    if (!room.fillWithAi && humanCount < 2) {
      socket.emit('error_msg', 'En az 2 oyuncu gerekli veya Yapay Zekâ desteğini açın.');
      return;
    }

    if (room.fillWithAi) {
      const aiTemplates = [
        { name: 'Kaan (AI)', personality: 'aggressive' },
        { name: 'Elif (AI)', personality: 'moneyball' },
        { name: 'Mert (AI)', personality: 'balanced' }
      ];
      let aiIdx = 0;
      while (room.managers.length < 4 && aiIdx < aiTemplates.length) {
        const tpl = aiTemplates[aiIdx++];
        room.managers.push({
          id: `ai_${aiIdx}`,
          name: tpl.name,
          isHuman: false,
          personality: tpl.personality,
          budget: room.startingBudget,
          scoutPoints: 0,
          squad: []
        });
      }
    }

    room.status = 'playing';
    room.pool = buildBalancedPool(room.leagueMode);
    room.currentIndex = 0;
    startRound(room);
  });

  socket.on('use_hint', ({ hintType }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing' || room.isRevealed) return;
    const mgr = room.managers.find(m => m.id === socket.id);
    if (!mgr || mgr.scoutPoints <= 0) return;

    if (!room.unlockedHints.has(socket.id)) {
      room.unlockedHints.set(socket.id, new Set());
    }
    const set = room.unlockedHints.get(socket.id);
    if (set.has(hintType)) return;

    const player = room.pool[room.currentIndex];
    let text = '';
    if (hintType === 'weakFoot') {
      text = `Zayıf Ayak: ${player.weakFoot}★ • Beceri: ${player.skillMoves}★`;
    } else if (hintType === 'mentality') {
      text = `Dayanıklılık: ${player.stats.stamina ?? '-'} • Soğukkanlılık: ${player.stats.composure ?? '-'}`;
    } else if (hintType === 'band') {
      text = `Tahmini Seviye: ${ratingBand(player.rating)}`;
    } else {
      return;
    }

    mgr.scoutPoints -= 1;
    set.add(hintType);
    socket.emit('hint_unlocked', {
      hintType,
      text,
      scoutPoints: mgr.scoutPoints
    });
  });

  socket.on('submit_bid', ({ amount }) => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing' || room.isRevealed) return;
    const mgr = room.managers.find(m => m.id === socket.id);
    if (!mgr || room.roundBids.has(socket.id)) return;

    const player = room.pool[room.currentIndex];
    const bidNum = Math.floor(Number(amount) || 0);
    const validBid = (needsGroup(mgr, player.group) && bidNum > 0 && bidNum <= maxSafeBid(mgr))
      ? bidNum
      : 0;

    room.roundBids.set(socket.id, validBid);

    const humans = room.managers.filter(m => m.isHuman);
    const submittedCount = humans.filter(h => room.roundBids.has(h.id)).length;

    io.to(room.code).emit('bid_progress', {
      submittedCount,
      humanCount: humans.length
    });

    if (submittedCount >= humans.length) {
      resolveRound(room);
    }
  });

  socket.on('next_round', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status !== 'playing' || !room.isRevealed) return;
    if (room.hostId !== socket.id) return;
    room.currentIndex++;
    startRound(room);
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    if (room.status === 'lobby') {
      room.managers = room.managers.filter(m => m.id !== socket.id);
      if (room.managers.length === 0) {
        rooms.delete(code);
      } else {
        if (room.hostId === socket.id) {
          room.hostId = room.managers[0].id;
        }
        broadcastLobby(room);
      }
    } else if (room.status === 'playing') {
      const mgr = room.managers.find(m => m.id === socket.id);
      if (mgr) {
        // Convert disconnected player to AI so the match doesn't freeze for friends
        mgr.isHuman = false;
        mgr.personality = 'balanced';
        if (!mgr.name.includes('(Ayrıldı)')) mgr.name += ' (AI)';
      }
      const remainingHumans = room.managers.filter(m => m.isHuman);
      if (remainingHumans.length === 0) {
        rooms.delete(code);
        return;
      }
      if (room.hostId === socket.id) {
        room.hostId = remainingHumans[0].id;
        io.to(room.code).emit('host_changed', { hostId: room.hostId });
      }
      if (!room.isRevealed) {
        const submittedCount = remainingHumans.filter(h => room.roundBids.has(h.id)).length;
        if (submittedCount >= remainingHumans.length) {
          resolveRound(room);
        }
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`Moneyball FC sunucusu http://localhost:${PORT} adresinde çalışıyor`);
});
