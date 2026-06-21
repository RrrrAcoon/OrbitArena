// ============================================================
// modes/arena.js — Логика классического режима Арена
// ============================================================

const {
  PLAYER_SPEED, PLAYER_RADIUS, MAX_HEALTH, RESPAWN_TIME, WEAPONS,
  POWERUP_RADIUS, MAX_LOOT, LOOT_SPAWN_INTERVAL, LOOT_TYPES,
  EXO_RESPAWN, EXO_DURATION, MEGA_MEDKIT_RESPAWN, OBSTACLES,
  getGroundHeight, getSpawnPoint, createPlayerWeapons, applyPhysics
} = require('../shared/constants');

let bulletIdCounter = 0;
let itemIdCounter = 0;

function setBulletIdCounter(val) { bulletIdCounter = val; }
function getBulletIdCounter() { return bulletIdCounter; }
function setItemIdCounter(val) { itemIdCounter = val; }
function getItemIdCounter() { return itemIdCounter; }

// ============================================================
// Start Arena Match
// ============================================================
function startArenaMatch(room) {
  room.status = 'playing';
  room.bullets = [];
  room.items = [];
  room.tickCount = 0;

  Object.values(room.players).forEach(p => {
    p.ready = false;
    const spawn = getSpawnPoint();
    p.x = spawn.x;
    p.z = spawn.z;
    p.y = spawn.y;
    p.health = MAX_HEALTH;
    p.shield = 0;
    p.isDead = false;
    p.currentWeapon = 'blaster';
    p.weapons = createPlayerWeapons();
    p.isExo = false;
    p.exoTimer = 0;
    p.reloading = false;
    p.reloadWeapon = null;
    p.reloadTick = 0;
    p.reloadMaxTick = 0;
    p.speedBoost = 0;
    p.dashActive = 0;
    p.dashCooldown = 0;
    p.syringeTicks = 0;
    p.syringeTimer = 0;
    p.syringeCooldown = 0;
    p.lastShotTick = 0;
    p.kills = 0;
    p.deaths = 0;
    p.respawnTimer = 0;
  });
}

// ============================================================
// Handle Arena-specific Input
// ============================================================
function handleArenaInput(player, data, room, tickCount) {
  if (player.isDead) return;

  player.inputs = data.inputs;
  player.angle = data.inputs.angle || 0;
  player.pitch = data.inputs.pitch || 0;

  // Switch weapon
  if (WEAPONS[data.inputs.activeWeapon] && data.inputs.activeWeapon !== player.currentWeapon) {
    const isExoWeapon = data.inputs.activeWeapon === 'exo_minigun' || data.inputs.activeWeapon === 'exo_rocket';
    if (player.isExo === isExoWeapon) {
      if (player.reloading) {
        player.reloading = false;
        player.reloadWeapon = null;
        player.reloadTick = 0;
        player.reloadMaxTick = 0;
      }
      player.currentWeapon = data.inputs.activeWeapon;
    }
  }

  // Reload (R)
  if (data.inputs.reload && !player.reloading) {
    const wKey = player.currentWeapon;
    const wSpec = WEAPONS[wKey];
    const wState = player.weapons[wKey];
    if (wState && wState.magazine < wSpec.magazineSize && wState.reserve > 0) {
      player.reloading = true;
      player.reloadWeapon = wKey;
      player.reloadTick = 0;
      player.reloadMaxTick = wSpec.reloadTicks;
    }
  }

  // Syringe (Q) — heal over time
  if (data.inputs.syringe && player.syringeCooldown <= 0 && player.health < MAX_HEALTH && !player.isExo) {
    player.syringeCooldown = 1500;
    player.syringeTicks = 5;
    player.syringeTimer = 0;
  }

  // Dash (Space)
  if (data.inputs.dash && player.dashCooldown <= 0 && !player.isExo) {
    player.dashCooldown = 240;
    player.dashActive = 12;
  }
}

// ============================================================
// Update Arena Players
// ============================================================
function updateArenaPlayers(room, broadcastToRoom, tickCount) {
  for (const id in room.players) {
    const player = room.players[id];

    if (player.isDead) {
      player.respawnTimer--;
      if (player.respawnTimer <= 0) {
        const spawn = getSpawnPoint();
        player.x = spawn.x;
        player.y = spawn.y;
        player.z = spawn.z;
        player.health = MAX_HEALTH;
        player.shield = 0;
        player.isDead = false;
        player.speedBoost = 0;
        player.dashCooldown = 0;
        player.dashActive = 0;
        player.syringeCooldown = 0;
        player.syringeTicks = 0;
        player.reloading = false;
        player.reloadWeapon = null;
        player.reloadTick = 0;
        player.reloadMaxTick = 0;
        player.isExo = false;
        player.exoTimer = 0;
        player.currentWeapon = 'blaster';
        player.weapons = createPlayerWeapons();
      }
      continue;
    }

    // Cooldowns
    if (player.speedBoost > 0) player.speedBoost--;
    if (player.dashCooldown > 0) player.dashCooldown--;
    if (player.syringeCooldown > 0) player.syringeCooldown--;

    // Exoskeleton timer
    if (player.isExo) {
      player.exoTimer--;
      if (player.exoTimer <= 0) {
        player.isExo = false;
        player.exoTimer = 0;
        player.currentWeapon = 'blaster';
        if (player.health > MAX_HEALTH) player.health = MAX_HEALTH;
        if (player.reloading) {
          player.reloading = false;
          player.reloadWeapon = null;
          player.reloadTick = 0;
          player.reloadMaxTick = 0;
        }
        broadcastToRoom(room.id, {
          type: 'chat', sender: 'Server',
          message: `${player.name}'s Exoskeleton power has depleted!`
        });
      }
    }

    // Syringe heal
    if (player.syringeTicks > 0) {
      player.syringeTimer--;
      if (player.syringeTimer <= 0) {
        player.health = Math.min(MAX_HEALTH, player.health + 5);
        player.syringeTicks--;
        player.syringeTimer = 300;
        broadcastToRoom(room.id, { type: 'syringe_tick', playerId: player.id, health: player.health });
      }
    }

    // Reload ticks
    if (player.reloading) {
      player.reloadTick++;
      if (player.reloadTick >= player.reloadMaxTick) {
        const wKey = player.reloadWeapon;
        const wSpec = WEAPONS[wKey];
        const wState = player.weapons[wKey];
        if (wState) {
          const needed = wSpec.magazineSize - wState.magazine;
          const transfer = Math.min(needed, wState.reserve);
          wState.magazine += transfer;
          wState.reserve -= transfer;
        }
        player.reloading = false;
        player.reloadWeapon = null;
        player.reloadTick = 0;
        player.reloadMaxTick = 0;
      }
    }

    // Movement
    let currentSpeed = PLAYER_SPEED;
    if (player.dashActive > 0) {
      currentSpeed = PLAYER_SPEED * 3.2;
      player.dashActive--;
    } else if (player.speedBoost > 0) {
      currentSpeed = PLAYER_SPEED * 1.5;
    }

    const mx = player.inputs.moveX;
    const mz = player.inputs.moveZ;
    if (mx !== 0 || mz !== 0) {
      player.x += mx * currentSpeed;
      player.z += mz * currentSpeed;
    }

    // Physics
    applyPhysics(player, room);

    // Shooting
    if (player.inputs.shoot && !player.reloading) {
      const wSpec = WEAPONS[player.currentWeapon];
      if (wSpec && tickCount - player.lastShotTick >= wSpec.fireRate) {
        player.lastShotTick = tickCount;
        const fireHeight = player.isExo ? 1.55 * 3 : 1.55;
        const wState = player.weapons[player.currentWeapon];

        if (wState && wState.magazine > 0) {
          wState.magazine--;

          if (player.currentWeapon === 'shotgun') {
            const count = wSpec.pellets;
            const halfSpread = wSpec.spread / 2;
            for (let i = 0; i < count; i++) {
              const spreadAngle = player.angle - halfSpread + (i / (count - 1)) * wSpec.spread;
              room.bullets.push({
                id: bulletIdCounter++, ownerId: player.id, type: 'shotgun', damage: wSpec.damage,
                x: player.x + Math.cos(spreadAngle) * (PLAYER_RADIUS + 0.2),
                y: player.y + fireHeight,
                z: player.z + Math.sin(spreadAngle) * (PLAYER_RADIUS + 0.2),
                vx: Math.cos(spreadAngle) * Math.cos(player.pitch) * wSpec.speed,
                vy: Math.sin(player.pitch) * wSpec.speed,
                vz: Math.sin(spreadAngle) * Math.cos(player.pitch) * wSpec.speed,
                color: player.color, life: 25
              });
            }
          } else if (player.currentWeapon === 'launcher' || player.currentWeapon === 'exo_rocket') {
            room.bullets.push({
              id: bulletIdCounter++, ownerId: player.id, type: 'plasma',
              weaponType: player.currentWeapon, damage: wSpec.damage,
              x: player.x + Math.cos(player.angle) * (PLAYER_RADIUS + 0.3),
              y: player.y + fireHeight,
              z: player.z + Math.sin(player.angle) * (PLAYER_RADIUS + 0.3),
              vx: Math.cos(player.angle) * Math.cos(player.pitch) * wSpec.speed,
              vy: Math.sin(player.pitch) * wSpec.speed,
              vz: Math.sin(player.angle) * Math.cos(player.pitch) * wSpec.speed,
              color: '#00ff66', life: 90
            });
          } else {
            const spreadAngle = player.angle + (Math.random() - 0.5) * (wSpec.spread || 0);
            room.bullets.push({
              id: bulletIdCounter++, ownerId: player.id, type: 'blaster', damage: wSpec.damage,
              x: player.x + Math.cos(player.angle) * (PLAYER_RADIUS + 0.2),
              y: player.y + fireHeight,
              z: player.z + Math.sin(player.angle) * (PLAYER_RADIUS + 0.2),
              vx: Math.cos(spreadAngle) * Math.cos(player.pitch) * wSpec.speed,
              vy: Math.sin(player.pitch) * wSpec.speed,
              vz: Math.sin(spreadAngle) * Math.cos(player.pitch) * wSpec.speed,
              color: player.color, life: 60
            });
          }
        } else if (wState && wState.reserve > 0 && !player.reloading) {
          player.reloading = true;
          player.reloadWeapon = player.currentWeapon;
          player.reloadTick = 0;
          player.reloadMaxTick = wSpec.reloadTicks;
        }
      }
    }

    // Loot pickups
    for (let i = room.items.length - 1; i >= 0; i--) {
      const it = room.items[i];
      const dx = player.x - it.x;
      const dy = player.y - it.y;
      const dz = player.z - it.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

      const pickupDist = (it.type === 'exoskeleton' || it.type === 'mega_medkit') ? 2.0 : (PLAYER_RADIUS + POWERUP_RADIUS);
      if (dist < pickupDist) {
        let pickedUp = false;
        if (it.type === 'mega_medkit') {
          if (player.health < 75) {
            player.health = 75; pickedUp = true;
            room.megaMedkit.active = false; room.megaMedkit.timer = 0;
          }
        } else if (it.type === 'exoskeleton') {
          player.isExo = true;
          player.exoTimer = EXO_DURATION;
          player.health += 500;
          player.weapons.exo_minigun = { magazine: 500, reserve: 0 };
          player.weapons.exo_rocket = { magazine: 4, reserve: 0 };
          player.currentWeapon = 'exo_minigun';
          pickedUp = true;
          room.exoskeleton.active = false; room.exoskeleton.timer = 0;
        } else if (it.type === 'small_medkit') {
          if (player.health < MAX_HEALTH) {
            player.health = Math.min(MAX_HEALTH, player.health + 25);
            pickedUp = true;
          }
        } else if (it.type === 'speed') {
          player.speedBoost = 300; pickedUp = true;
        } else if (it.type === 'shield') {
          player.shield = Math.min(50, player.shield + 25); pickedUp = true;
        } else if (it.type === 'ammo') {
          player.weapons.blaster.reserve = Math.min(WEAPONS.blaster.maxReserve, player.weapons.blaster.reserve + 20);
          player.weapons.shotgun.reserve = Math.min(WEAPONS.shotgun.maxReserve, player.weapons.shotgun.reserve + 5);
          player.weapons.launcher.reserve = Math.min(WEAPONS.launcher.maxReserve, player.weapons.launcher.reserve + 2);
          pickedUp = true;
        }

        if (pickedUp) {
          room.items.splice(i, 1);
          broadcastToRoom(room.id, { type: 'pickup', playerId: player.id, itemType: it.type });
        }
      }
    }
  }
}

// ============================================================
// Update Arena Bullets
// ============================================================
function updateArenaBullets(room, broadcastToRoom) {
  for (let i = room.bullets.length - 1; i >= 0; i--) {
    const b = room.bullets[i];
    b.x += b.vx; b.y += b.vy; b.z += b.vz;
    b.life--;

    let hit = false;
    let hitWall = false;

    if (b.y < getGroundHeight(b.x, b.z)) { hit = true; hitWall = true; }
    if (!hit && Math.sqrt(b.x * b.x + b.z * b.z) > require('../shared/constants').ARENA_RADIUS) {
      hit = true; hitWall = true;
    }
    if (!hit) {
      for (const obs of OBSTACLES) {
        if (Math.sqrt((b.x - obs.x) ** 2 + (b.z - obs.z) ** 2) < obs.radius + 0.1) {
          hit = true; hitWall = true; break;
        }
      }
    }
    if (!hit) {
      for (const plat of require('../shared/constants').PLATFORMS_3D) {
        if (Math.abs(b.x - plat.x) < plat.w / 2 && Math.abs(b.z - plat.z) < plat.d / 2 && b.y < plat.h) {
          hit = true; hitWall = true; break;
        }
      }
    }

    if (!hit) {
      for (const pid in room.players) {
        const p = room.players[pid];
        if (p.isDead || p.id === b.ownerId) continue;

        const currentRadius = p.isExo ? PLAYER_RADIUS * 2.5 : PLAYER_RADIUS;
        const centerHeight = p.isExo ? 2.4 : 0.8;
        const dist = Math.sqrt((b.x - p.x) ** 2 + (b.y - (p.y + centerHeight)) ** 2 + (b.z - p.z) ** 2);

        if (dist < currentRadius + 0.4) {
          hit = true;
          if (b.type === 'plasma') break;

          if (p.shield > 0) {
            p.shield -= b.damage;
            if (p.shield < 0) { p.health += p.shield; p.shield = 0; }
          } else {
            p.health -= b.damage;
          }

          if (p.health <= 0) {
            p.health = 0; p.isDead = true; p.isExo = false; p.exoTimer = 0;
            p.respawnTimer = RESPAWN_TIME; p.deaths++;

            const killer = room.players[b.ownerId];
            if (killer) {
              killer.kills++;
              broadcastElimination(killer, p, room, broadcastToRoom);
            } else {
              broadcastElimination(null, p, room, broadcastToRoom);
            }
          } else {
            broadcastToRoom(room.id, { type: 'hit', playerId: p.id });
          }
          break;
        }
      }
    }

    if (hit && b.type === 'plasma') {
      const wSpec = WEAPONS[b.weaponType || 'launcher'];
      triggerPlasmaExplosion(b.x, b.y, b.z, b.ownerId, wSpec.splashRadius, wSpec.splashDamage, room, broadcastToRoom);
    }

    if (hit || b.life <= 0) {
      room.bullets.splice(i, 1);
    }
  }
}

function triggerPlasmaExplosion(x, y, z, ownerId, dmgRadius, maxDmg, room, broadcastToRoom) {
  broadcastToRoom(room.id, { type: 'explosion', x, y, z, radius: dmgRadius });

  for (const id in room.players) {
    const p = room.players[id];
    if (p.isDead) continue;

    const centerHeight = p.isExo ? 2.4 : 0.8;
    const dx = p.x - x;
    const dy = (p.y + centerHeight) - y;
    const dz = p.z - z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (dist < dmgRadius) {
      const dmgFactor = 1 - (dist / dmgRadius);
      const appliedDamage = Math.round(maxDmg * dmgFactor);

      if (appliedDamage > 0) {
        if (p.shield > 0) {
          p.shield -= appliedDamage;
          if (p.shield < 0) { p.health += p.shield; p.shield = 0; }
        } else {
          p.health -= appliedDamage;
        }

        if (p.health <= 0) {
          p.health = 0; p.isDead = true; p.isExo = false; p.exoTimer = 0;
          p.respawnTimer = RESPAWN_TIME; p.deaths++;
          const killer = room.players[ownerId];
          if (killer && killer.id !== p.id) {
            killer.kills++;
            broadcastElimination(killer, p, room, broadcastToRoom);
          } else {
            broadcastElimination(null, p, room, broadcastToRoom);
          }
        } else {
          broadcastToRoom(room.id, { type: 'hit', playerId: p.id });
        }
      }
    }
  }
}

function broadcastElimination(killer, killed, room, broadcastToRoom) {
  room.items.push({
    id: `loot_${itemIdCounter++}`,
    x: killed.x, y: killed.y, z: killed.z,
    type: 'small_medkit', color: '#ff2222'
  });

  broadcastToRoom(room.id, {
    type: 'elimination',
    killerName: killer ? killer.name : 'Своя Ракета',
    killerColor: killer ? killer.color : '#ffffff',
    killedName: killed.name,
    killedColor: killed.color
  });
}

// ============================================================
// Arena Loot Spawning
// ============================================================
function spawnLoot(room) {
  if (room.items.filter(it => it.type !== 'mega_medkit' && it.type !== 'small_medkit').length >= MAX_LOOT) return;
  const spawn = getSpawnPoint();
  const type = LOOT_TYPES[Math.floor(Math.random() * LOOT_TYPES.length)];
  let color = '#ffff00';
  if (type === 'shield') color = '#00ffff';
  if (type === 'ammo') color = '#cc00ff';
  room.items.push({
    id: `loot_${itemIdCounter++}`,
    x: spawn.x, y: spawn.y, z: spawn.z,
    type, color
  });
}

function handleMegaMedkit(room, broadcastToRoom) {
  const m = room.megaMedkit;
  if (!m.active) {
    m.timer++;
    if (m.timer >= MEGA_MEDKIT_RESPAWN) {
      m.active = true;
      room.items.push({
        id: 'mega_medkit',
        x: 0, y: getGroundHeight(0, 8), z: 8,
        type: 'mega_medkit', color: '#00ff66'
      });
      broadcastToRoom(room.id, { type: 'mega_medkit_spawn' });
    }
  }
}

function handleExoskeleton(room, broadcastToRoom) {
  const exo = room.exoskeleton;
  if (!exo.active) {
    exo.timer++;
    if (exo.timer >= EXO_RESPAWN) {
      exo.active = true;
      const spawn = getSpawnPoint();
      room.items.push({
        id: `exo_${itemIdCounter++}`,
        x: spawn.x, y: spawn.y, z: spawn.z,
        type: 'exoskeleton', color: '#ff0055'
      });
      broadcastToRoom(room.id, { type: 'exo_spawn' });
    }
  }
}

module.exports = {
  startArenaMatch,
  handleArenaInput,
  updateArenaPlayers,
  updateArenaBullets,
  spawnLoot,
  handleMegaMedkit,
  handleExoskeleton,
  setBulletIdCounter, getBulletIdCounter,
  setItemIdCounter, getItemIdCounter
};
