// ============================================================
// modes/dbd.js — Dead by Daylight режим (Полная реализация)
// ============================================================

const {
  PLAYER_SPEED, PLAYER_RADIUS, WEAPONS, WINDOWS, OBSTACLES, PLATFORMS_3D,
  getGroundHeight, applyPhysics
} = require('../shared/constants');

let itemIdCounter = 0;
function setItemIdCounter(val) { itemIdCounter = val; }
function getItemIdCounter() { return itemIdCounter; }

// ============================================================
// DbD State Initialization
// ============================================================
function initDbdState() {
  return {
    generators: [
      { id: 'gen_1', x: -16, z: 6, progress: 0, repaired: false, checkTimer: 0, repairingCount: 0 },
      { id: 'gen_2', x: 20, z: -11, progress: 0, repaired: false, checkTimer: 0, repairingCount: 0 },
      { id: 'gen_3', x: -23, z: -6, progress: 0, repaired: false, checkTimer: 0, repairingCount: 0 },
      { id: 'gen_4', x: 8, z: 11, progress: 0, repaired: false, checkTimer: 0, repairingCount: 0 },
      { id: 'gen_5', x: 0, z: 0, progress: 0, repaired: false, checkTimer: 0, repairingCount: 0 },
      { id: 'gen_6', x: 20, z: 9, progress: 0, repaired: false, checkTimer: 0, repairingCount: 0 },
      { id: 'gen_7', x: 0, z: -28, progress: 0, repaired: false, checkTimer: 0, repairingCount: 0 }
    ],
    hooks: [
      { id: 'hook_1', x: 24, z: 12, occupantId: null },
      { id: 'hook_2', x: 26, z: -20, occupantId: null },
      { id: 'hook_3', x: -26, z: 16, occupantId: null },
      { id: 'hook_4', x: -5, z: -5, occupantId: null },
      { id: 'hook_5', x: -12, z: -24, occupantId: null },
      { id: 'hook_6', x: 5, z: 25, occupantId: null }
    ],
    pallets: [
      { id: 'pallet_1', x: 20, z: -14, angle: 0, dropped: false, broken: false, breakProgress: 0 },
      { id: 'pallet_2', x: -6, z: 16, angle: 0, dropped: false, broken: false, breakProgress: 0 },
      { id: 'pallet_3', x: -18, z: -15, angle: Math.PI / 4, dropped: false, broken: false, breakProgress: 0 },
      { id: 'pallet_4', x: 15, z: 18, angle: -Math.PI / 4, dropped: false, broken: false, breakProgress: 0 },
      { id: 'pallet_5', x: 2, z: -2, angle: 0, dropped: false, broken: false, breakProgress: 0 },
      { id: 'pallet_6', x: 15, z: 22, angle: Math.PI / 2, dropped: false, broken: false, breakProgress: 0 },
      { id: 'pallet_7', x: -28, z: 4, angle: 0, dropped: false, broken: false, breakProgress: 0 },
      { id: 'pallet_8', x: 0, z: -20, angle: Math.PI / 2, dropped: false, broken: false, breakProgress: 0 }
    ],
    exitGates: [
      { id: 'gate_1', x: -39, z: 0, progress: 0, opened: false },
      { id: 'gate_2', x: 39, z: 0, progress: 0, opened: false }
    ],
    exitGatesPowered: false,
    escapedCount: 0,
    sacrificedCount: 0,
    checkResultTimers: {}
  };
}

// ============================================================
// Start DbD Match
// ============================================================
function startDbdMatch(room) {
  room.status = 'playing';
  room.bullets = [];
  room.items = [];
  room.tickCount = 0;

  let survCount = 0;
  const totalSurvivors = Object.values(room.players).filter(p => p.role === 'survivor').length;

  Object.values(room.players).forEach(p => {
    p.ready = false;
    p.isDead = false;
    p.isExo = false;
    p.shield = 0;
    p.reloading = false;
    p.speedBoostTimer = 0;
    p.stunTimer = 0;
    p.vaultCooldown = 0;
    p.vaultingWindowId = null;
    p.vaultingTimer = 0;
    p.lastShotTick = 0;

    // Killer attack cooldown system (NEW)
    p.attackCooldown = 0;       // ticks remaining before next attack
    p.attackSlowdown = 0;       // ticks of movement slowdown after attack

    if (p.role === 'killer') {
      p.health = 100;
      p.weapons = { cleaver: { magazine: 999, reserve: 0 } };
      p.currentWeapon = 'cleaver';
      p.x = 25; p.z = 25;
      p.y = getGroundHeight(p.x, p.z);
    } else {
      p.health = 100;
      p.weapons = {};
      p.currentWeapon = 'none';
      p.dbdState = 'healthy';
      p.crawlingProgress = 0;
      p.hookProgress = 0;
      p.wiggleProgress = 0;
      p.isCarried = false;
      p.carriedPlayerId = null;
      p.isCrouching = false;
      p.isSprinting = false;

      const angle = (survCount / Math.max(1, totalSurvivors)) * Math.PI * 2;
      p.x = Math.cos(angle) * 22;
      p.z = Math.sin(angle) * 22;
      p.y = getGroundHeight(p.x, p.z);
      survCount++;
    }
  });

  room.dbd = initDbdState();
}

// ============================================================
// Handle DbD-specific Input
// ============================================================
function handleDbdInput(player, data, room, broadcastToRoom) {
  if (player.isDead) return;

  player.inputs = data.inputs;
  player.angle = data.inputs.angle || 0;
  player.pitch = data.inputs.pitch || 0;
  player.isCrouching = !!data.inputs.crouch;
  player.isSprinting = !!data.inputs.sprint;

  if (player.role === 'survivor') {
    // Flashlight (Q) — blind killer
    if (data.inputs.syringe && player.syringeCooldown <= 0 && (player.dbdState === 'healthy' || player.dbdState === 'injured')) {
      player.syringeCooldown = 1200;
      const killer = Object.values(room.players).find(pl => pl.role === 'killer');
      if (killer) {
        const dx = killer.x - player.x;
        const dz = killer.z - player.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const angleToKiller = Math.atan2(dz, dx);
        let diff = Math.abs(angleToKiller - player.angle);
        while (diff > Math.PI) diff -= Math.PI * 2;
        diff = Math.abs(diff);
        if (dist < 6.5 && diff < 0.6) {
          killer.stunTimer = 180;
          broadcastToRoom(room.id, { type: 'killer_blinded', killerId: killer.id, survivorId: player.id });
        }
      }
    }

    // Medkit (Space) — heal self from injured
    if (data.inputs.dash && player.dashCooldown <= 0 && player.dbdState === 'injured') {
      player.dashCooldown = 1800;
      player.dbdState = 'healthy';
      player.health = 100;
      broadcastToRoom(room.id, { type: 'healed', healerId: player.id, healedId: player.id, state: 'healthy' });
    }
  } else if (player.role === 'killer') {
    // Rage Sprint (Q)
    if (data.inputs.syringe && player.syringeCooldown <= 0 && player.stunTimer <= 0) {
      player.syringeCooldown = 900;
      player.speedBoostTimer = 180;
      broadcastToRoom(room.id, { type: 'rage_activate', killerId: player.id });
    }

    // Aura Reveal (Space)
    if (data.inputs.dash && player.dashCooldown <= 0 && player.stunTimer <= 0) {
      player.dashCooldown = 1200;
      broadcastToRoom(room.id, { type: 'aura_reveal', killerId: player.id, duration: 300 });
    }
  }
}

// ============================================================
// Update DbD Players (movement, vaulting, wiggling, etc.)
// ============================================================
function updateDbdPlayers(room, broadcastToRoom, tickCount) {
  for (const id in room.players) {
    const player = room.players[id];

    // Cooldowns
    if (player.speedBoostTimer > 0) player.speedBoostTimer--;
    if (player.stunTimer > 0) player.stunTimer--;
    if (player.vaultCooldown > 0) player.vaultCooldown--;
    if (player.syringeCooldown > 0) player.syringeCooldown--;
    if (player.dashCooldown > 0) player.dashCooldown--;
    if (player.attackCooldown > 0) player.attackCooldown--;
    if (player.attackSlowdown > 0) player.attackSlowdown--;

    // Vaulting progress for Killer
    if (player.role === 'killer' && player.vaultingWindowId) {
      player.vaultingTimer--;
      if (player.vaultingTimer <= 0) {
        const win = WINDOWS.find(w => w.id === player.vaultingWindowId);
        if (win) {
          player.x = win.x + win.nx * 2.2;
          player.z = win.z + win.nz * 2.2;
        }
        player.vaultingWindowId = null;
        player.vaultCooldown = 90;
      }
    }

    // Movement speed
    let currentSpeed = PLAYER_SPEED;
    if (player.role === 'killer') {
      if (player.stunTimer > 0 || player.vaultingWindowId) {
        currentSpeed = 0;
      } else if (player.attackSlowdown > 0) {
        currentSpeed = PLAYER_SPEED * 0.3; // Heavy slowdown after attack
      } else if (player.carriedPlayerId) {
        currentSpeed = PLAYER_SPEED * 0.95;
      } else if (player.speedBoostTimer > 0) {
        currentSpeed = PLAYER_SPEED * 1.3 * 1.6; // Rage Sprint
      } else {
        currentSpeed = PLAYER_SPEED * 1.32;
      }
    } else {
      if (player.dbdState === 'downed') {
        currentSpeed = PLAYER_SPEED * 0.25;
      } else if (player.isCarried || player.dbdState === 'hooked' || player.dbdState === 'escaped' || player.dbdState === 'sacrificed') {
        currentSpeed = 0;
      } else if (player.speedBoostTimer > 0) {
        currentSpeed = PLAYER_SPEED * 1.8;
      } else if (player.isCrouching) {
        currentSpeed = PLAYER_SPEED * 0.5;
      } else if (player.isSprinting) {
        currentSpeed = PLAYER_SPEED * 1.05;
      } else {
        currentSpeed = PLAYER_SPEED * 0.85;
      }
    }

    // Apply movement
    if (player.dbdState !== 'hooked' && !player.isCarried && player.dbdState !== 'escaped' && player.dbdState !== 'sacrificed' && !player.vaultingWindowId && player.stunTimer <= 0) {
      const mx = player.inputs.moveX;
      const mz = player.inputs.moveZ;
      if (mx !== 0 || mz !== 0) {
        player.x += mx * currentSpeed;
        player.z += mz * currentSpeed;

        // Scratch marks from sprinting (healthy only)
        if (player.role === 'survivor' && player.isSprinting && (player.dbdState === 'healthy' || player.dbdState === 'injured') && room.tickCount % 12 === 0) {
          room.items.push({
            id: `scratch_${itemIdCounter++}`,
            x: player.x, y: getGroundHeight(player.x, player.z) + 0.05, z: player.z,
            type: 'scratch_mark', color: '#ff0000', life: 300
          });
        }

        // Blood pools from injured survivors (NEW)
        if (player.role === 'survivor' && player.dbdState === 'injured' && room.tickCount % 10 === 0) {
          room.items.push({
            id: `blood_${itemIdCounter++}`,
            x: player.x + (Math.random() - 0.5) * 0.5,
            y: getGroundHeight(player.x, player.z) + 0.02,
            z: player.z + (Math.random() - 0.5) * 0.5,
            type: 'blood_pool', color: '#880000', life: 300
          });
        }
      }
    }

    // Wiggling
    if (player.role === 'survivor' && player.isCarried) {
      if (player.inputs.moveX !== 0 || player.inputs.moveZ !== 0) {
        player.wiggleProgress += 1;
        if (player.wiggleProgress >= 500) {
          player.isCarried = false;
          player.dbdState = 'injured';
          player.health = 50;
          player.wiggleProgress = 0;
          player.speedBoostTimer = 90;
          const killer = Object.values(room.players).find(pl => pl.role === 'killer');
          if (killer) {
            killer.carriedPlayerId = null;
            killer.stunTimer = 180;
          }
          broadcastToRoom(room.id, { type: 'wiggle_out', playerId: player.id });
        }
      }
    }

    // Lock carried position to killer
    if (player.role === 'killer' && player.carriedPlayerId) {
      const carried = room.players[player.carriedPlayerId];
      if (carried) {
        carried.x = player.x;
        carried.z = player.z;
        carried.y = player.y + 1.2;
      }
    }

    // Physics
    applyPhysics(player, room);

    // Pallet collision (block movement for non-broken dropped pallets)
    if (room.dbd) {
      room.dbd.pallets.forEach(pal => {
        if (pal.dropped && !pal.broken) {
          const dx = player.x - pal.x;
          const dz = player.z - pal.z;
          const dist = Math.sqrt(dx * dx + dz * dz);
          const collisionDist = (player.isExo ? PLAYER_RADIUS * 2.2 : PLAYER_RADIUS) + 0.8;
          if (dist < collisionDist) {
            const angle = Math.atan2(dz, dx);
            player.x = pal.x + Math.cos(angle) * collisionDist;
            player.z = pal.z + Math.sin(angle) * collisionDist;
          }
        }
      });
    }

    // Window vaults (E key)
    if (player.inputs.interact && player.vaultCooldown <= 0 && player.stunTimer <= 0 && player.attackCooldown <= 0) {
      WINDOWS.forEach(win => {
        const dx = player.x - win.x;
        const dz = player.z - win.z;
        if (Math.sqrt(dx * dx + dz * dz) < 1.8) {
          if (player.role === 'survivor' && (player.dbdState === 'healthy' || player.dbdState === 'injured')) {
            player.x = win.x + win.nx * 2.2;
            player.z = win.z + win.nz * 2.2;
            player.vaultCooldown = 90;
            broadcastToRoom(room.id, { type: 'vault', playerId: player.id, windowId: win.id });
          } else if (player.role === 'killer' && !player.carriedPlayerId && !player.vaultingWindowId) {
            player.vaultingWindowId = win.id;
            player.vaultingTimer = 90;
            broadcastToRoom(room.id, { type: 'vault', playerId: player.id, windowId: win.id });
          }
        }
      });
    }

    // ============================================================
    // Killer Attack (LMB) — with proper miss/hit cooldowns
    // ============================================================
    if (player.role === 'killer' && player.inputs.shoot && player.attackCooldown <= 0 && player.stunTimer <= 0 && !player.vaultingWindowId) {
      player.attackCooldown = 45; // Base attack rate limit

      let hitAny = false;
      Object.values(room.players).forEach(surv => {
        if (surv.role === 'killer' || surv.isDead || surv.dbdState === 'escaped' || surv.dbdState === 'sacrificed' || surv.dbdState === 'hooked' || surv.isCarried) return;

        const dx = surv.x - player.x;
        const dz = surv.z - player.z;
        const dist = Math.sqrt(dx * dx + dz * dz);

        const angleToSurv = Math.atan2(dz, dx);
        let diff = Math.abs(angleToSurv - player.angle);
        while (diff > Math.PI) diff -= Math.PI * 2;
        diff = Math.abs(diff);

        if (dist < 2.5 && diff < 1.0) {
          hitAny = true;
          if (surv.dbdState === 'healthy') {
            surv.dbdState = 'injured';
            surv.health = 50;
            surv.speedBoostTimer = 120; // 2 sec speed burst on hit
            broadcastToRoom(room.id, { type: 'hit', playerId: surv.id, health: 50 });
          } else if (surv.dbdState === 'injured') {
            surv.dbdState = 'downed';
            surv.health = 15;
            surv.speedBoostTimer = 0;
            broadcastToRoom(room.id, { type: 'downed', playerId: surv.id });
          }
        }
      });

      if (hitAny) {
        // Successful hit: killer wipes blade (2.5 sec slowdown)
        player.attackSlowdown = 150;
        player.attackCooldown = 150;
      } else {
        // Miss: killer whiffs (1.5 sec slowdown)
        player.attackSlowdown = 90;
        player.attackCooldown = 90;
      }

      broadcastToRoom(room.id, { type: 'killer_attack', hit: hitAny, killerId: player.id });
    }
  }
}

// ============================================================
// Update DbD Game State (generators, hooks, pallets, gates, healing)
// ============================================================
function updateDbdState(room, broadcastToRoom) {
  const dbd = room.dbd;
  if (!dbd) return;

  // Skill check timers
  Object.keys(dbd.checkResultTimers).forEach(pId => {
    dbd.checkResultTimers[pId].timer--;
    if (dbd.checkResultTimers[pId].timer <= 0) {
      delete dbd.checkResultTimers[pId];
    }
  });

  // 1. Generators
  dbd.generators.forEach(gen => {
    if (gen.repaired) return;

    let repCount = 0;
    Object.values(room.players).forEach(p => {
      if (p.role === 'survivor' && (p.dbdState === 'healthy' || p.dbdState === 'injured') && p.stunTimer <= 0) {
        const dx = p.x - gen.x;
        const dz = p.z - gen.z;
        if (Math.sqrt(dx * dx + dz * dz) < 2.2 && p.inputs.interact) {
          repCount++;
          p.repairingGenId = gen.id;
        } else if (p.repairingGenId === gen.id) {
          p.repairingGenId = null;
        }
      }
    });

    gen.repairingCount = repCount;
    if (repCount > 0) {
      gen.progress = Math.min(2400, gen.progress + repCount);

      gen.checkTimer++;
      if (gen.checkTimer >= 360 + Math.random() * 240) {
        gen.checkTimer = 0;
        Object.values(room.players).forEach(p => {
          if (p.repairingGenId === gen.id) {
            broadcastToRoom(room.id, { type: 'skill_check_trigger', playerId: p.id });
          }
        });
      }

      if (gen.progress >= 2400) {
        gen.repaired = true;
        gen.progress = 2400;
        broadcastToRoom(room.id, { type: 'gen_repaired', genId: gen.id });

        const completed = dbd.generators.filter(g => g.repaired).length;
        if (completed >= 5 && !dbd.exitGatesPowered) {
          dbd.exitGatesPowered = true;
          broadcastToRoom(room.id, { type: 'exit_gates_powered' });
        }
      }
    }
  });

  // 2. Hooks — sacrifice timer + rescue
  dbd.hooks.forEach(hook => {
    if (!hook.occupantId) return;

    const victim = room.players[hook.occupantId];
    if (victim) {
      if (room.tickCount % 45 === 0) {
        victim.health = Math.max(0, victim.health - 1);
        if (victim.health <= 0) {
          victim.dbdState = 'sacrificed';
          hook.occupantId = null;
          dbd.sacrificedCount++;
          broadcastToRoom(room.id, { type: 'sacrificed', playerId: victim.id });
          checkDbdMatchEnd(room, broadcastToRoom);
        }
      }
    }

    // Rescue by other survivors (E near hook)
    Object.values(room.players).forEach(p => {
      if (p.role === 'survivor' && p.id !== hook.occupantId && (p.dbdState === 'healthy' || p.dbdState === 'injured') && p.stunTimer <= 0) {
        const dx = p.x - hook.x;
        const dz = p.z - hook.z;
        if (Math.sqrt(dx * dx + dz * dz) < 2.0 && p.inputs.interact) {
          p.unhookingProgress = (p.unhookingProgress || 0) + 1;
          if (p.unhookingProgress >= 120) {
            p.unhookingProgress = 0;
            const saved = room.players[hook.occupantId];
            if (saved) {
              saved.dbdState = 'injured';
              saved.health = 50;
              saved.isCarried = false;
              saved.x = hook.x + 1.5;
              saved.z = hook.z;
              saved.y = getGroundHeight(saved.x, saved.z);
              hook.occupantId = null;
              broadcastToRoom(room.id, { type: 'unhooked', rescuerId: p.id, victimId: saved.id });
            }
          }
        } else {
          p.unhookingProgress = 0;
        }
      }
    });
  });

  // 3. Exit Gates
  if (dbd.exitGatesPowered) {
    dbd.exitGates.forEach(gate => {
      if (gate.opened) return;
      let opening = false;
      Object.values(room.players).forEach(p => {
        if (p.role === 'survivor' && (p.dbdState === 'healthy' || p.dbdState === 'injured') && p.stunTimer <= 0) {
          const dx = p.x - gate.x;
          const dz = p.z - gate.z;
          if (Math.sqrt(dx * dx + dz * dz) < 2.2 && p.inputs.interact) {
            opening = true;
          }
        }
      });
      if (opening) {
        gate.progress += 1;
        if (gate.progress >= 900) {
          gate.opened = true;
          gate.progress = 900;
          broadcastToRoom(room.id, { type: 'gate_opened', gateId: gate.id });
        }
      }
    });
  }

  // 4. Healing and escape
  Object.values(room.players).forEach(p => {
    if (p.role !== 'survivor' || p.isDead || p.dbdState === 'escaped' || p.dbdState === 'sacrificed') return;

    // Heal other survivors (E near injured/downed ally)
    if (p.inputs.interact && p.stunTimer <= 0) {
      Object.values(room.players).forEach(target => {
        if (target.role === 'survivor' && target.id !== p.id && (target.dbdState === 'injured' || target.dbdState === 'downed') && !target.isCarried && target.dbdState !== 'hooked') {
          const dx = target.x - p.x;
          const dz = target.z - p.z;
          if (Math.sqrt(dx * dx + dz * dz) < 1.8) {
            target.healingProgress = (target.healingProgress || 0) + 1;
            if (target.healingProgress >= 600) {
              target.healingProgress = 0;
              if (target.dbdState === 'downed') {
                target.dbdState = 'injured';
                target.health = 50;
              } else if (target.dbdState === 'injured') {
                target.dbdState = 'healthy';
                target.health = 100;
              }
              broadcastToRoom(room.id, { type: 'healed', healerId: p.id, healedId: target.id, state: target.dbdState });
            }
          }
        }
      });
    }

    // Escape through open gates
    if (dbd.exitGatesPowered) {
      dbd.exitGates.forEach(gate => {
        if (gate.opened) {
          const dx = p.x - gate.x;
          const dz = p.z - gate.z;
          if (Math.sqrt(dx * dx + dz * dz) < 4.0) {
            p.dbdState = 'escaped';
            p.health = 0;
            dbd.escapedCount++;
            broadcastToRoom(room.id, { type: 'escaped', playerId: p.id });
            checkDbdMatchEnd(room, broadcastToRoom);
          }
        }
      });
    }
  });

  // 5. Pallets — Survivors drop (E), Killer breaks (E), Survivors vault over dropped (E while near)
  dbd.pallets.forEach(pal => {
    if (pal.broken) return;

    if (pal.dropped) {
      // Killer can break dropped pallets (E)
      const killer = Object.values(room.players).find(p => p.role === 'killer');
      if (killer && killer.stunTimer <= 0 && !killer.vaultingWindowId && killer.attackCooldown <= 0) {
        const dx = killer.x - pal.x;
        const dz = killer.z - pal.z;
        if (Math.sqrt(dx * dx + dz * dz) < 2.0 && killer.inputs.interact) {
          pal.breakProgress = (pal.breakProgress || 0) + 1;
          if (pal.breakProgress >= 120) {
            pal.broken = true;
            pal.dropped = false;
            broadcastToRoom(room.id, { type: 'pallet_broken', palletId: pal.id });
          }
        } else {
          pal.breakProgress = 0;
        }
      }

      // Survivors can vault over dropped pallets (E near)
      Object.values(room.players).forEach(p => {
        if (p.role === 'survivor' && (p.dbdState === 'healthy' || p.dbdState === 'injured') && p.stunTimer <= 0 && p.vaultCooldown <= 0) {
          const dx = p.x - pal.x;
          const dz = p.z - pal.z;
          const dist = Math.sqrt(dx * dx + dz * dz);
          if (dist < 1.5 && p.inputs.interact) {
            // Vault over: push to other side
            const pushDir = Math.atan2(dz, dx);
            p.x = pal.x + Math.cos(pushDir) * 2.0;
            p.z = pal.z + Math.sin(pushDir) * 2.0;
            p.vaultCooldown = 60;
            broadcastToRoom(room.id, { type: 'vault', playerId: p.id, windowId: pal.id });
          }
        }
      });
    } else {
      // Survivors can drop standing pallets (E)
      Object.values(room.players).forEach(p => {
        if (p.role === 'survivor' && (p.dbdState === 'healthy' || p.dbdState === 'injured') && p.stunTimer <= 0) {
          const dx = p.x - pal.x;
          const dz = p.z - pal.z;
          if (Math.sqrt(dx * dx + dz * dz) < 1.5 && p.inputs.interact) {
            pal.dropped = true;

            // Stun killer if nearby
            const killer = Object.values(room.players).find(pl => pl.role === 'killer');
            if (killer) {
              const kdx = killer.x - pal.x;
              const kdz = killer.z - pal.z;
              if (Math.sqrt(kdx * kdx + kdz * kdz) < 2.2) {
                killer.stunTimer = 180; // 3 seconds stun
                if (killer.carriedPlayerId) {
                  const carried = room.players[killer.carriedPlayerId];
                  if (carried) {
                    carried.isCarried = false;
                    carried.dbdState = 'injured';
                    carried.health = 50;
                    carried.speedBoostTimer = 90;
                  }
                  killer.carriedPlayerId = null;
                }
                broadcastToRoom(room.id, { type: 'killer_stunned', killerId: killer.id });
              }
            }
            broadcastToRoom(room.id, { type: 'pallet_dropped', palletId: pal.id });
          }
        }
      });
    }
  });

  // 6. Killer pick up / hook
  const killer = Object.values(room.players).find(pl => pl.role === 'killer');
  if (killer && killer.stunTimer <= 0 && !killer.vaultingWindowId && killer.attackCooldown <= 0) {
    if (killer.inputs.interact) {
      if (killer.carriedPlayerId) {
        // Hook carried player
        let placedOnHook = false;
        dbd.hooks.forEach(hook => {
          if (!hook.occupantId && !placedOnHook) {
            const dx = killer.x - hook.x;
            const dz = killer.z - hook.z;
            if (Math.sqrt(dx * dx + dz * dz) < 2.0) {
              placedOnHook = true;
              hook.occupantId = killer.carriedPlayerId;
              const victim = room.players[killer.carriedPlayerId];
              if (victim) {
                victim.isCarried = false;
                victim.dbdState = 'hooked';
                victim.x = hook.x;
                victim.z = hook.z;
                victim.y = getGroundHeight(hook.x, hook.z) + 1.5;
                victim.hookProgress = 0;
              }
              killer.carriedPlayerId = null;
              broadcastToRoom(room.id, { type: 'hooked', killerId: killer.id, victimId: hook.occupantId, hookId: hook.id });
            }
          }
        });
      } else {
        // Pick up downed player
        let pickedUp = false;
        Object.values(room.players).forEach(surv => {
          if (surv.role === 'survivor' && surv.dbdState === 'downed' && !surv.isCarried && !pickedUp) {
            const dx = killer.x - surv.x;
            const dz = killer.z - surv.z;
            if (Math.sqrt(dx * dx + dz * dz) < 1.8) {
              pickedUp = true;
              killer.carriedPlayerId = surv.id;
              surv.isCarried = true;
              surv.wiggleProgress = 0;
              broadcastToRoom(room.id, { type: 'picked_up', killerId: killer.id, victimId: surv.id });
            }
          }
        });
      }
    }
  }

  // Age scratch marks and blood pools
  for (let i = room.items.length - 1; i >= 0; i--) {
    const it = room.items[i];
    if (it.type === 'scratch_mark' || it.type === 'blood_pool') {
      it.life--;
      if (it.life <= 0) {
        room.items.splice(i, 1);
      }
    }
  }
}

// ============================================================
// Check DbD Match End
// ============================================================
function checkDbdMatchEnd(room, broadcastToRoom) {
  const dbd = room.dbd;
  if (!dbd) return;

  const survivors = Object.values(room.players).filter(p => p.role === 'survivor');
  const activeSurvivors = survivors.filter(p => p.dbdState !== 'escaped' && p.dbdState !== 'sacrificed');

  if (activeSurvivors.length === 0 && survivors.length > 0) {
    broadcastToRoom(room.id, {
      type: 'dbd_match_ended',
      escaped: dbd.escapedCount,
      sacrificed: dbd.sacrificedCount
    });

    room.status = 'lobby';
    Object.values(room.players).forEach(p => {
      p.ready = false;
      p.isDead = false;
      p.dbdState = null;
    });
  }
}

// ============================================================
// Handle Skill Check Result
// ============================================================
function handleSkillCheckResult(player, data, room, broadcastToRoom) {
  const dbd = room.dbd;
  if (!dbd) return;

  const success = !!data.success;
  dbd.checkResultTimers[player.id] = { type: success ? 'success' : 'fail', timer: 60 };

  if (player.repairingGenId) {
    const gen = dbd.generators.find(g => g.id === player.repairingGenId);
    if (gen) {
      if (success) {
        gen.progress = Math.min(2400, gen.progress + 180);
      } else {
        gen.progress = Math.max(0, gen.progress - 240);
        broadcastToRoom(room.id, { type: 'gen_exploded', genId: gen.id, x: gen.x, z: gen.z });
      }
    }
  }
}

module.exports = {
  initDbdState,
  startDbdMatch,
  handleDbdInput,
  updateDbdPlayers,
  updateDbdState,
  checkDbdMatchEnd,
  handleSkillCheckResult,
  setItemIdCounter, getItemIdCounter
};
