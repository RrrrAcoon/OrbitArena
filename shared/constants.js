// ============================================================
// shared/constants.js — Общие константы и хелперы
// ============================================================

const ARENA_RADIUS = 40;
const PLAYER_RADIUS = 0.8;
const PLAYER_SPEED = 0.12;
const BULLET_RADIUS = 0.25;
const MAX_HEALTH = 100;
const RESPAWN_TIME = 180;

const PLATFORMS_3D = [
  { x: -16, z: 16, w: 16, d: 12, h: 2.5 },
  { x: -16, z: 16, w: 8, d: 6, h: 5 },
  { x: -7, z: 16, w: 2, d: 2, h: 1.25 },
  { x: 20, z: -20, w: 8, d: 8, h: 3 },
  { x: 20, z: -15, w: 2, d: 2, h: 1.5 },
  { x: 22, z: 20, w: 8, d: 8, h: 3.5 },
  { x: 17, z: 20, w: 2, d: 2, h: 1.75 },
  { x: -20, z: -10, w: 8, d: 1, h: 2.5 },
  { x: -16, z: -15, w: 1, d: 10, h: 2.5 },
  { x: 15, z: 12, w: 1, d: 8, h: 2.5 },
  { x: 10, z: 16, w: 10, d: 1, h: 2.5 }
];

const WINDOWS = [
  { id: 'win_tower_drop', x: -16, z: 10, nx: 0, nz: -1 },
  { id: 'win_tower_ground', x: -8, z: 16, nx: 1, nz: 0 },
  { id: 'win_shack', x: 16, z: -20, nx: -1, nz: 0 },
  { id: 'win_gym1', x: -20, z: -10, nx: 0, nz: -1 },
  { id: 'win_gym2', x: 10, z: 16, nx: 0, nz: 1 },
  { id: 'win_center', x: 0, z: 4, nx: 0, nz: 1 }
];

const OBSTACLES = [
  { x: -10, z: -20, radius: 2.2 },
  { x: 10, z: -10, radius: 1.8 },
  { x: -25, z: -25, radius: 2.0 },
  { x: 28, z: 5, radius: 2.5 },
  { x: -2, z: 22, radius: 1.5 }
];

const WEAPONS = {
  blaster: {
    damage: 15, speed: 0.5, fireRate: 12, magazineSize: 15, maxReserve: 45,
    startMagazine: 15, startReserve: 25, reloadTicks: 210, pellets: 1, spread: 0, type: 'blaster'
  },
  shotgun: {
    damage: 10, speed: 0.45, fireRate: 45, magazineSize: 4, maxReserve: 11,
    startMagazine: 4, startReserve: 4, reloadTicks: 240, pellets: 4, spread: 0.22, type: 'shotgun'
  },
  launcher: {
    damage: 40, speed: 0.3, fireRate: 75, magazineSize: 2, maxReserve: 4,
    startMagazine: 2, startReserve: 1, reloadTicks: 300, pellets: 1, spread: 0,
    splashRadius: 4.5, splashDamage: 35, type: 'plasma'
  },
  exo_minigun: {
    damage: 8, speed: 0.6, fireRate: 4, magazineSize: 500, maxReserve: 0,
    startMagazine: 500, startReserve: 0, reloadTicks: 60, pellets: 1, spread: 0.08, type: 'blaster'
  },
  exo_rocket: {
    damage: 280, speed: 0.4, fireRate: 45, magazineSize: 4, maxReserve: 0,
    startMagazine: 4, startReserve: 0, reloadTicks: 60, pellets: 1, spread: 0,
    splashRadius: 9.0, splashDamage: 100, type: 'plasma'
  },
  cleaver: {
    damage: 50, speed: 0.1, fireRate: 45, magazineSize: 999, maxReserve: 0,
    startMagazine: 999, startReserve: 0, reloadTicks: 10, pellets: 1, spread: 0, type: 'melee'
  }
};

const POWERUP_RADIUS = 0.65;
const MAX_LOOT = 6;
const LOOT_SPAWN_INTERVAL = 240;
const LOOT_TYPES = ['speed', 'shield', 'ammo'];
const EXO_RESPAWN = 3600;
const EXO_DURATION = 7200;
const MEGA_MEDKIT_RESPAWN = 720;

const NEON_COLORS = [
  '#ff0055', '#00ffcc', '#ffcc00', '#cc00ff', '#33ff00', '#ff5500', '#0066ff', '#ff00aa'
];

// ============================================================
// Helper functions
// ============================================================

function getRandomColor() {
  return NEON_COLORS[Math.floor(Math.random() * NEON_COLORS.length)];
}

function getGroundHeight(x, z) {
  let platformY = 0;
  for (const plat of PLATFORMS_3D) {
    const halfW = plat.w / 2;
    const halfD = plat.d / 2;
    if (x >= plat.x - halfW && x <= plat.x + halfW &&
        z >= plat.z - halfD && z <= plat.z + halfD) {
      if (plat.h > platformY) platformY = plat.h;
    }
  }
  return platformY;
}

function getSpawnPoint() {
  let spawn = { x: 0, y: 0, z: 0 };
  let valid = false;
  let attempts = 0;

  while (!valid && attempts < 100) {
    attempts++;
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.random() * (ARENA_RADIUS - 6);
    spawn.x = Math.cos(angle) * distance;
    spawn.z = Math.sin(angle) * distance;
    spawn.y = getGroundHeight(spawn.x, spawn.z);

    valid = true;
    for (const obs of OBSTACLES) {
      const dx = spawn.x - obs.x;
      const dz = spawn.z - obs.z;
      if (Math.sqrt(dx * dx + dz * dz) < obs.radius + PLAYER_RADIUS + 3) {
        valid = false;
        break;
      }
    }

    for (const plat of PLATFORMS_3D) {
      if (Math.abs(spawn.x - plat.x) < plat.w / 2 + 1 && Math.abs(spawn.z - plat.z) < plat.d / 2 + 1) {
        valid = false;
        break;
      }
    }
  }
  return spawn;
}

function createPlayerWeapons() {
  return {
    blaster: { magazine: WEAPONS.blaster.startMagazine, reserve: WEAPONS.blaster.startReserve },
    shotgun: { magazine: WEAPONS.shotgun.startMagazine, reserve: WEAPONS.shotgun.startReserve },
    launcher: { magazine: WEAPONS.launcher.startMagazine, reserve: WEAPONS.launcher.startReserve }
  };
}

// Apply common physics: boundary, obstacles, platforms, ground height
function applyPhysics(player, room) {
  const pRadius = player.isExo ? PLAYER_RADIUS * 2.2 : PLAYER_RADIUS;

  // Arena boundary
  const distToCenter = Math.sqrt(player.x * player.x + player.z * player.z);
  if (distToCenter + pRadius > ARENA_RADIUS) {
    const angle = Math.atan2(player.z, player.x);
    player.x = Math.cos(angle) * (ARENA_RADIUS - pRadius);
    player.z = Math.sin(angle) * (ARENA_RADIUS - pRadius);
  }

  // Obstacles collision
  for (const obs of OBSTACLES) {
    const ox = player.x - obs.x;
    const oz = player.z - obs.z;
    const dist = Math.sqrt(ox * ox + oz * oz);
    const minDist = obs.radius + pRadius;
    if (dist < minDist) {
      const pushDist = minDist - dist;
      const angle = Math.atan2(oz, ox);
      player.x += Math.cos(angle) * pushDist;
      player.z += Math.sin(angle) * pushDist;
    }
  }

  // Platform collision (push out if below platform height)
  for (const plat of PLATFORMS_3D) {
    const halfW = plat.w / 2 + pRadius;
    const halfD = plat.d / 2 + pRadius;
    if (Math.abs(player.x - plat.x) < halfW && Math.abs(player.z - plat.z) < halfD) {
      if (player.y < plat.h - 0.5) {
        const dx = player.x - plat.x;
        const dz = player.z - plat.z;
        const overlapX = halfW - Math.abs(dx);
        const overlapZ = halfD - Math.abs(dz);
        if (overlapX < overlapZ) {
          player.x += Math.sign(dx) * overlapX;
        } else {
          player.z += Math.sign(dz) * overlapZ;
        }
      }
    }
  }

  // Ground height
  player.y = getGroundHeight(player.x, player.z);
}

module.exports = {
  ARENA_RADIUS, PLAYER_RADIUS, PLAYER_SPEED, BULLET_RADIUS, MAX_HEALTH, RESPAWN_TIME,
  PLATFORMS_3D, WINDOWS, OBSTACLES, WEAPONS,
  POWERUP_RADIUS, MAX_LOOT, LOOT_SPAWN_INTERVAL, LOOT_TYPES,
  EXO_RESPAWN, EXO_DURATION, MEGA_MEDKIT_RESPAWN,
  NEON_COLORS,
  getRandomColor, getGroundHeight, getSpawnPoint, createPlayerWeapons, applyPhysics
};
