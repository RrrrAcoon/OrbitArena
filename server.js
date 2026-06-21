// ============================================================
// server.js — Точка входа: Express, WebSocket, роутер сообщений
// ============================================================

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const os = require('os');

// Import modules
const C = require('./shared/constants');
const arena = require('./modes/arena');
const dbd = require('./modes/dbd');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// ============================================================
// Game State
// ============================================================
const rooms = {};
const players = {};
let tickCount = 0;

// ============================================================
// Helpers
// ============================================================
function broadcastToRoom(roomId, data) {
  const message = JSON.stringify(data);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client.roomId === roomId) {
      client.send(message);
    }
  });
}

function sendRoomsList(ws = null) {
  const roomData = Object.values(rooms).map(r => ({
    id: r.id, name: r.name, mode: r.mode, status: r.status,
    playerCount: Object.keys(r.players).length
  }));
  const payload = JSON.stringify({ type: 'room_list', rooms: roomData });

  if (ws) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  } else {
    wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN && !client.roomId) {
        client.send(payload);
      }
    });
  }
}

function broadcastRoomLobby(roomId) {
  const room = rooms[roomId];
  if (!room) return;
  const list = Object.values(room.players).map(p => ({
    id: p.id, name: p.name, color: p.color, role: p.role, ready: p.ready
  }));
  broadcastToRoom(roomId, {
    type: 'lobby_state', roomId, roomName: room.name, mode: room.mode, players: list
  });
}

function joinPlayerToRoom(playerId, roomId, ws) {
  const room = rooms[roomId];
  if (!room) return;

  if (ws.roomId) {
    leavePlayerFromRoom(playerId, ws.roomId, ws);
  }

  ws.roomId = roomId;
  const p = players[playerId];
  p.room = roomId;
  p.ready = false;
  p.role = room.mode === 'dbd' ? 'survivor' : 'spectator';
  p.health = C.MAX_HEALTH;
  p.shield = 0;
  p.isDead = false;
  p.isExo = false;
  p.exoTimer = 0;
  p.weapons = C.createPlayerWeapons();
  p.currentWeapon = 'blaster';

  // DbD-specific state
  p.dbdState = room.mode === 'dbd' ? 'healthy' : null;
  p.crawlingProgress = 0;
  p.hookProgress = 0;
  p.wiggleProgress = 0;
  p.isCarried = false;
  p.carriedPlayerId = null;
  p.isCrouching = false;
  p.isSprinting = false;
  p.stunTimer = 0;
  p.speedBoostTimer = 0;
  p.vaultCooldown = 0;
  p.vaultingWindowId = null;
  p.vaultingTimer = 0;
  p.attackCooldown = 0;
  p.attackSlowdown = 0;

  room.players[playerId] = p;

  ws.send(JSON.stringify({
    type: 'room_joined', roomId, roomName: room.name, mode: room.mode
  }));

  broadcastRoomLobby(roomId);
  sendRoomsList();
}

function leavePlayerFromRoom(playerId, roomId, ws) {
  const room = rooms[roomId];
  if (!room) return;

  const p = players[playerId];
  if (p && p.carriedPlayerId) {
    const carried = room.players[p.carriedPlayerId];
    if (carried) { carried.isCarried = false; carried.dbdState = 'downed'; }
    p.carriedPlayerId = null;
  }
  if (p && p.isCarried) {
    for (const other of Object.values(room.players)) {
      if (other.carriedPlayerId === playerId) { other.carriedPlayerId = null; }
    }
    p.isCarried = false;
  }

  delete room.players[playerId];
  ws.roomId = null;
  if (p) { p.room = null; p.ready = false; }

  if (Object.keys(room.players).length === 0) {
    delete rooms[roomId];
  } else {
    broadcastRoomLobby(roomId);
  }

  ws.send(JSON.stringify({ type: 'room_left' }));
  sendRoomsList();
}

function startMatch(roomId) {
  const room = rooms[roomId];
  if (!room) return;

  if (room.mode === 'dbd') {
    dbd.startDbdMatch(room);
  } else {
    arena.startArenaMatch(room);
  }
  broadcastToRoom(roomId, { type: 'match_started' });
}

// ============================================================
// WebSocket Connection Handler
// ============================================================
wss.on('connection', (ws) => {
  const playerId = Math.random().toString(36).substring(2, 9);
  ws.playerId = playerId;
  ws.roomId = null;

  players[playerId] = {
    id: playerId,
    name: `Player_${playerId.toUpperCase()}`,
    x: 0, y: 0, z: 0,
    angle: 0, pitch: 0,
    health: C.MAX_HEALTH,
    kills: 0, deaths: 0,
    color: C.getRandomColor(),
    isDead: false,
    respawnTimer: 0,
    lastShotTick: 0,
    isExo: false, exoTimer: 0,
    currentWeapon: 'blaster',
    weapons: C.createPlayerWeapons(),
    reloading: false, reloadWeapon: null, reloadTick: 0, reloadMaxTick: 0,
    speedBoost: 0, shield: 0, dashActive: 0, dashCooldown: 0,
    syringeTicks: 0, syringeTimer: 0, syringeCooldown: 0,
    gameMode: '3D',
    room: null,
    role: 'spectator',
    ready: false,
    dbdState: null,
    crawlingProgress: 0, hookProgress: 0, wiggleProgress: 0,
    isCarried: false, carriedPlayerId: null,
    isCrouching: false, isSprinting: false,
    stunTimer: 0, speedBoostTimer: 0,
    vaultCooldown: 0, vaultingWindowId: null, vaultingTimer: 0,
    attackCooldown: 0, attackSlowdown: 0,
    inputs: {
      moveX: 0, moveZ: 0, angle: 0, pitch: 0, shoot: false, activeWeapon: 'blaster',
      syringe: false, dash: false, reload: false,
      interact: false, crouch: false, sprint: false
    }
  };

  ws.send(JSON.stringify({
    type: 'init', playerId,
    settings: { arenaRadius: C.ARENA_RADIUS, obstacles: C.OBSTACLES }
  }));

  sendRoomsList(ws);

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);

      // ====== Room Management ======
      if (data.type === 'create_room') {
        const roomId = Math.random().toString(36).substring(2, 9);
        const roomName = data.name ? data.name.substring(0, 15) : `Room_${roomId}`;
        const mode = data.mode === 'dbd' ? 'dbd' : 'arena';

        rooms[roomId] = {
          id: roomId, name: roomName, mode: mode, status: 'lobby',
          players: {}, bullets: [], items: [],
          exoskeleton: { active: false, timer: 0 },
          megaMedkit: { active: false, timer: 0 },
          tickCount: 0,
          dbd: mode === 'dbd' ? dbd.initDbdState() : null
        };
        joinPlayerToRoom(playerId, roomId, ws);
      }

      if (data.type === 'join_room') {
        if (rooms[data.roomId] && rooms[data.roomId].status === 'lobby') {
          joinPlayerToRoom(playerId, data.roomId, ws);
        }
      }

      if (data.type === 'leave_room') {
        if (ws.roomId) leavePlayerFromRoom(playerId, ws.roomId, ws);
      }

      if (data.type === 'select_role') {
        const room = rooms[ws.roomId];
        if (room && room.status === 'lobby' && room.mode === 'dbd') {
          const player = players[playerId];
          const hasKiller = Object.values(room.players).some(p => p.role === 'killer' && p.id !== playerId);
          if (data.role === 'killer' && hasKiller) {
            ws.send(JSON.stringify({ type: 'chat', sender: 'Server', message: 'Роль Маньяка уже занята!' }));
            return;
          }
          player.role = data.role;
          broadcastRoomLobby(ws.roomId);
        }
      }

      if (data.type === 'ready') {
        const room = rooms[ws.roomId];
        if (room && room.status === 'lobby') {
          players[playerId].ready = data.ready;
          broadcastRoomLobby(ws.roomId);
          const allReady = Object.values(room.players).every(p => p.ready);
          if (allReady && Object.keys(room.players).length > 0) {
            startMatch(ws.roomId);
          }
        }
      }

      if (data.type === 'get_rooms') sendRoomsList(ws);

      // ====== Player Info ======
      if (data.type === 'join') {
        if (data.name && data.name.trim() !== '') {
          const nick = data.name.trim();
          const isPatriot = nick.toLowerCase() === 'патриот' || nick.toLowerCase() === 'patriot' || nick.toLowerCase() === 'пвтриот' || nick.toLowerCase() === 'pvtriot';
          players[playerId].name = isPatriot ? ' ' : nick.substring(0, 12);
        }
        if (data.color) players[playerId].color = data.color;
        sendRoomsList(ws);
      }

      // ====== Game Input (routed to mode) ======
      if (data.type === 'input') {
        const player = players[playerId];
        if (player && !player.isDead && player.room) {
          const room = rooms[player.room];
          if (room && room.status === 'playing') {
            if (room.mode === 'dbd') {
              dbd.handleDbdInput(player, data, room, broadcastToRoom);
            } else {
              arena.handleArenaInput(player, data, room, tickCount);
            }
          }
        }
      }

      // ====== DbD Skill Check Result ======
      if (data.type === 'skill_check_result') {
        const player = players[playerId];
        if (player && player.room) {
          const room = rooms[player.room];
          if (room && room.mode === 'dbd' && room.dbd) {
            dbd.handleSkillCheckResult(player, data, room, broadcastToRoom);
          }
        }
      }

      // ====== Chat ======
      if (data.type === 'chat') {
        const player = players[playerId];
        if (player) {
          const payload = {
            type: 'chat', sender: player.name,
            message: data.message.substring(0, 80), color: player.color
          };
          if (player.room) {
            broadcastToRoom(player.room, payload);
          } else {
            wss.clients.forEach(client => {
              if (client.readyState === WebSocket.OPEN && !client.roomId) {
                client.send(JSON.stringify(payload));
              }
            });
          }
        }
      }

      // ====== Ping ======
      if (data.type === 'ping') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pong', time: data.time }));
        }
      }
    } catch (e) {
      console.error('Error handling player input', e);
    }
  });

  ws.on('close', () => {
    const name = players[playerId] ? players[playerId].name : playerId;
    if (ws.roomId) leavePlayerFromRoom(playerId, ws.roomId, ws);
    delete players[playerId];
    console.log(`Player left: ${name}`);
  });
});

// ============================================================
// Broadcast Room State
// ============================================================
function broadcastRoomState(room) {
  const state = {
    type: 'state',
    status: room.status,
    mode: room.mode,
    players: [],
    bullets: [],
    items: [],
    dbd: room.mode === 'dbd' && room.dbd ? {
      generators: room.dbd.generators.map(g => ({ id: g.id, x: g.x, z: g.z, progress: g.progress, repaired: g.repaired, repairingCount: g.repairingCount })),
      hooks: room.dbd.hooks.map(h => ({ id: h.id, x: h.x, z: h.z, occupantId: h.occupantId })),
      pallets: room.dbd.pallets.map(pl => ({ id: pl.id, x: pl.x, z: pl.z, angle: pl.angle, dropped: pl.dropped, broken: pl.broken })),
      exitGates: room.dbd.exitGates.map(eg => ({ id: eg.id, x: eg.x, z: eg.z, progress: eg.progress, opened: eg.opened })),
      exitGatesPowered: room.dbd.exitGatesPowered,
      escapedCount: room.dbd.escapedCount,
      sacrificedCount: room.dbd.sacrificedCount,
      checkResultTimers: room.dbd.checkResultTimers,
      windows: C.WINDOWS.map(w => ({ id: w.id, x: w.x, z: w.z }))
    } : null
  };

  // Determine killer ID for name filtering
  const killerId = room.mode === 'dbd' ? (Object.values(room.players).find(p => p.role === 'killer') || {}).id : null;

  Object.values(room.players).forEach(p => {
    state.players.push({
      id: p.id,
      // Killer does NOT see survivor names (except through aura)
      name: p.name,
      x: p.x, y: p.y, z: p.z,
      angle: p.angle, pitch: p.pitch,
      health: p.health, shield: p.shield,
      kills: p.kills, deaths: p.deaths,
      color: p.color,
      isDead: p.isDead,
      role: p.role,
      ready: p.ready,
      isExo: p.isExo,
      dbdState: p.dbdState,
      isCarried: p.isCarried,
      carriedPlayerId: p.carriedPlayerId,
      isCrouching: p.isCrouching,
      isSprinting: p.isSprinting,
      stunTimer: p.stunTimer,
      speedBoostTimer: p.speedBoostTimer,
      attackCooldown: p.attackCooldown || 0,
      attackSlowdown: p.attackSlowdown || 0,
      reloading: p.reloading,
      currentWeapon: p.currentWeapon,
      respawnTimer: p.respawnTimer || 0,
      syringeCooldown: p.syringeCooldown || 0,
      dashCooldown: p.dashCooldown || 0,
      weaponsList: room.mode === 'arena' ? {
        blaster: { magazine: p.weapons.blaster ? p.weapons.blaster.magazine : 0, reserve: p.weapons.blaster ? p.weapons.blaster.reserve : 0 },
        shotgun: { magazine: p.weapons.shotgun ? p.weapons.shotgun.magazine : 0, reserve: p.weapons.shotgun ? p.weapons.shotgun.reserve : 0 },
        launcher: { magazine: p.weapons.launcher ? p.weapons.launcher.magazine : 0, reserve: p.weapons.launcher ? p.weapons.launcher.reserve : 0 },
        exo_minigun: p.weapons.exo_minigun ? { magazine: p.weapons.exo_minigun.magazine, reserve: p.weapons.exo_minigun.reserve } : null,
        exo_rocket: p.weapons.exo_rocket ? { magazine: p.weapons.exo_rocket.magazine, reserve: p.weapons.exo_rocket.reserve } : null
      } : null
    });
  });

  room.bullets.forEach(b => {
    state.bullets.push({ id: b.id, x: b.x, y: b.y, z: b.z, color: b.color, type: b.type });
  });

  room.items.forEach(it => {
    state.items.push({ id: it.id, x: it.x, y: it.y, z: it.z, type: it.type, color: it.color });
  });

  broadcastToRoom(room.id, state);
}

// ============================================================
// 60 FPS Game Loop
// ============================================================
setInterval(() => {
  tickCount++;
  if (tickCount % 60 === 0) sendRoomsList();

  for (const roomId in rooms) {
    const room = rooms[roomId];
    if (room.status !== 'playing') continue;
    room.tickCount++;

    if (room.mode === 'arena') {
      if (room.tickCount % C.LOOT_SPAWN_INTERVAL === 0) arena.spawnLoot(room);
      arena.handleMegaMedkit(room, broadcastToRoom);
      arena.handleExoskeleton(room, broadcastToRoom);
      arena.updateArenaPlayers(room, broadcastToRoom, tickCount);
      arena.updateArenaBullets(room, broadcastToRoom);
    } else if (room.mode === 'dbd') {
      dbd.updateDbdPlayers(room, broadcastToRoom, tickCount);
      dbd.updateDbdState(room, broadcastToRoom);
    }

    broadcastRoomState(room);
  }
}, 1000 / 60);

// ============================================================
// Startup
// ============================================================
function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const k in interfaces) {
    for (const k2 in interfaces[k]) {
      const address = interfaces[k][k2];
      if (address.family === 'IPv4' && !address.internal) {
        addresses.push(address.address);
      }
    }
  }
  return addresses;
}

server.listen(PORT, () => {
  console.log(`=========================================`);
  console.log(`  Orbit Arena Autoritative Server Running! 🚀`);
  console.log(`=========================================`);
  console.log(`Local URL: http://localhost:${PORT}`);
  console.log(`LAN Connection addresses:`);
  const ips = getLocalIpAddresses();
  if (ips.length > 0) {
    ips.forEach(ip => {
      console.log(`  http://${ip}:${PORT}`);
    });
  }
  console.log(`=========================================`);
});
