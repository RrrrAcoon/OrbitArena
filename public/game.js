// Game Client state
console.log("GAME.JS STARTING EXECUTION...");
let socket = null;
let myId = null;
let arenaRadius = 40;
let obstacles = [];

const PLATFORMS_3D = [
  // 1. Coal Tower Warehouse
  { x: -16, z: 16, w: 16, d: 12, h: 2.5 },
  { x: -16, z: 16, w: 8, d: 6, h: 5 },
  { x: -7, z: 16, w: 2, d: 2, h: 1.25 }, // Crate to jump up

  // 2. Killer Shack
  { x: 20, z: -20, w: 8, d: 8, h: 3 },
  { x: 20, z: -15, w: 2, d: 2, h: 1.5 }, // Crate to jump up

  // 3. The Hill (Sacrificial mound)
  { x: 22, z: 20, w: 8, d: 8, h: 3.5 },
  { x: 17, z: 20, w: 2, d: 2, h: 1.75 }, // Mound ramp box

  // 4. Jungle Gym 1 (Bottom Left L-T Loop)
  { x: -20, z: -10, w: 8, d: 1, h: 2.5 },
  { x: -16, z: -15, w: 1, d: 10, h: 2.5 },

  // 5. Jungle Gym 2 (Top Right Loop)
  { x: 15, z: 12, w: 1, d: 8, h: 2.5 },
  { x: 10, z: 16, w: 10, d: 1, h: 2.5 }
];

// DBD Windows (vault locations)
const WINDOWS = [
  { id: 'win_tower_drop', x: -16, z: 10, nx: 0, nz: -1 },  // Tower 2nd floor drop
  { id: 'win_tower_ground', x: -8, z: 16, nx: 1, nz: 0 },  // Tower ground window
  { id: 'win_shack', x: 16, z: -20, nx: -1, nz: 0 },        // Killer Shack window
  { id: 'win_gym1', x: -20, z: -10, nx: 0, nz: -1 },       // Jungle Gym 1 window
  { id: 'win_gym2', x: 10, z: 16, nx: 0, nz: 1 },         // Jungle Gym 2 window
  { id: 'win_center', x: 0, z: 4, nx: 0, nz: 1 }           // Center ruins window
];

function getGroundHeight(x, z, room) {
  if (room !== '3D') return 0;
  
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

// Game state lists
let serverPlayers = {};
let serverBullets = {};
let serverItems = {};

let playerMeshes = {};
let bulletMeshes = {};
let itemMeshes = {};
let playerUiElements = {}; // HTML name tags + reload rings
let isAnimating = false;

// Particle and Visual systems
let particles = [];
let shockwaves = [];

// Three.js instances
let scene, camera, renderer;
let arenaBoundaryRing;

// Input states
const inputs = {
    moveX: 0,
    moveZ: 0,
    angle: 0,
    pitch: 0,
    shoot: false,
    activeWeapon: 'blaster',
    syringe: false,
    dash: false,
    reload: false,
    interact: false,
    crouch: false,
    sprint: false
};

let aimYaw = 0; // 3D Camera yaw
let aimPitch = 0; // 3D Camera pitch
let mouseX = 0;
let mouseY = 0;
let isPointerLocked = false;
let isChatActive = false;

// Room Lobby Browser state
let myRoomId = null;
let currentLobbyPlayers = [];
let isSkillCheckActive = false;
let skillCheckPointerAngle = 0;
let skillCheckStartAngle = 0;
let skillCheckEndAngle = 0;
let skillCheckGreatAngle = 0;
let skillCheckResultSent = false;
let killerAuraActiveTimer = 0;

let dbdStateMeshes = {
    generators: {},
    hooks: {},
    pallets: {},
    exitGates: {},
    windows: {}
};

// Cooldown displays
let localDashCooldown = 0;
let localSyringeCooldown = 0;
let mouseSensitivity = 1.0;

// Camera views — selected before battle
let selectedGameMode = '3D'; // chosen in lobby
let cameraMode = '3D';       // active in game (3D, 2D_TILT, 2D_FLAT)
const camSettings = {
    '3D': { distance: 10, height: 4.5, fov: 60 },
    '2D_TILT': { distance: 0, height: 20, fov: 45, offsetZ: 10 }, 
    '2D_FLAT': { distance: 0, height: 26, fov: 35, offsetZ: 0 } 
};

// UI DOM references
const uiLayer = document.getElementById('ui-layer');
const connectionStatus = document.getElementById('connection-status');
const connectionText = document.getElementById('connection-text');
const pingText = document.getElementById('ping-text');
const killFeed = document.getElementById('kill-feed');
const mainMenu = document.getElementById('main-menu');
const nicknameInput = document.getElementById('nickname');
const hud = document.getElementById('hud');
const healthBar = document.getElementById('health-bar');
const healthText = document.getElementById('health-text');
const shieldBar = document.getElementById('shield-bar');
const shieldText = document.getElementById('shield-text');
const scoreboardList = document.getElementById('score-list');
const chatPanel = document.getElementById('chat-panel');
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const respawnScreen = document.getElementById('respawn-screen');
const respawnCountdown = document.getElementById('respawn-countdown');
const crosshair = document.getElementById('crosshair');
const pointerLockPrompt = document.getElementById('pointer-lock-prompt');

// Cooldown DOM elements
const cooldownSyringe = document.getElementById('cooldown-syringe');
const cooldownDash = document.getElementById('cooldown-dash');
const healIndicator = document.getElementById('heal-indicator');

// Reload HUD DOM
const reloadHud = document.getElementById('reload-hud');
const reloadRingProgress = document.getElementById('reload-ring-progress');

// 2D sub-mode controls
const cameraControls2d = document.getElementById('camera-controls-2d');

// Weapon Slot DOM selections
const weaponSlots = {
    blaster: document.getElementById('w-slot-blaster'),
    shotgun: document.getElementById('w-slot-shotgun'),
    launcher: document.getElementById('w-slot-launcher'),
    exo_minigun: document.getElementById('w-slot-exo-minigun'),
    exo_rocket: document.getElementById('w-slot-exo-rocket')
};

// ====== Mode Card Selection in Lobby ======
document.querySelectorAll('.mode-card').forEach(card => {
    card.addEventListener('click', () => {
        document.querySelectorAll('.mode-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        selectedGameMode = card.getAttribute('data-mode');
    });
});

// Color selection logic
let selectedColor = '#ff0055';
document.querySelectorAll('.color-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        selectedColor = e.target.getAttribute('data-color');
    });
});

// Setup nickname triggers
nicknameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        nicknameInput.blur();
    }
});

document.getElementById('sensitivity').addEventListener('input', (e) => {
    mouseSensitivity = parseFloat(e.target.value);
    document.getElementById('sens-val').textContent = mouseSensitivity.toFixed(1);
});

// Switch weapon visual slots on click
Object.keys(weaponSlots).forEach(wKey => {
    weaponSlots[wKey].addEventListener('click', () => {
        if (mainMenu.classList.contains('active')) return;
        selectWeapon(wKey);
    });
});

// 2D Sub-mode toggle (only visible in 2D)
document.getElementById('cam-2d-tilt').addEventListener('click', () => set2DSubMode('2D_TILT'));
document.getElementById('cam-2d-flat').addEventListener('click', () => set2DSubMode('2D_FLAT'));

// Keyboard input capture
const keysPressed = {};

window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        if (mainMenu.classList.contains('active')) return;
        
        if (!isChatActive) {
            isChatActive = true;
            chatPanel.classList.remove('hidden');
            chatInput.focus();
            resetMoveInputs();
        } else {
            const msg = chatInput.value.trim();
            if (msg !== '' && socket && socket.readyState === WebSocket.OPEN) {
                socket.send(JSON.stringify({ type: 'chat', message: msg }));
            }
            chatInput.value = '';
            chatInput.blur();
            isChatActive = false;
            if (cameraMode === '3D') {
                document.body.requestPointerLock();
            }
        }
        return;
    }
    
    if (isChatActive) return;

    // Track active key presses
    keysPressed[e.key.toLowerCase()] = true;
    keysPressed[e.code.toLowerCase()] = true; // e.g. Space

    // Interact (E key)
    if (e.key === 'e' || e.key === 'E' || e.key === 'у' || e.key === 'У') {
        inputs.interact = true;
        sendInputs();
    }

    // Crouch (C or Left Control)
    if (e.key === 'c' || e.key === 'C' || e.key === 'с' || e.key === 'С' || e.code === 'ControlLeft' || e.code === 'ControlRight') {
        inputs.crouch = true;
        sendInputs();
    }

    // Sprint (Shift)
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        inputs.sprint = true;
        sendInputs();
    }

    // Weapon Selection Hotkeys (1, 2, 3)
    if (serverPlayers[myId] && serverPlayers[myId].isExo) {
        if (e.key === '1') selectWeapon('exo_minigun');
        if (e.key === '2') selectWeapon('exo_rocket');
    } else {
        if (e.key === '1') selectWeapon('blaster');
        if (e.key === '2') selectWeapon('shotgun');
        if (e.key === '3') selectWeapon('launcher');
    }

    // Reload (R key)
    if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        inputs.reload = true;
        sendInputs();
        setTimeout(() => { inputs.reload = false; }, 50);
    }

    // Abilities trigger (Q: syringe)
    if (e.key === 'q' || e.key === 'Q' || e.key === 'й' || e.key === 'Й') {
        inputs.syringe = true;
        sendInputs();
        setTimeout(() => { inputs.syringe = false; }, 50);
    }

    if (e.code === 'Space') {
        e.preventDefault(); // prevent scrolling
        if (isSkillCheckActive) {
            checkSkillCheck();
        } else {
            inputs.dash = true;
            sendInputs();
            setTimeout(() => { inputs.dash = false; }, 50);
        }
    }

    updateMovementVectors();
});

window.addEventListener('keyup', (e) => {
    if (isChatActive) return;
    
    keysPressed[e.key.toLowerCase()] = false;
    keysPressed[e.code.toLowerCase()] = false;

    // Interact release
    if (e.key === 'e' || e.key === 'E' || e.key === 'у' || e.key === 'У') {
        inputs.interact = false;
        sendInputs();
    }

    // Crouch release
    if (e.key === 'c' || e.key === 'C' || e.key === 'с' || e.key === 'С' || e.code === 'ControlLeft' || e.code === 'ControlRight') {
        inputs.crouch = false;
        sendInputs();
    }

    // Sprint release
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        inputs.sprint = false;
        sendInputs();
    }

    updateMovementVectors();
});

function resetMoveInputs() {
    Object.keys(keysPressed).forEach(k => { keysPressed[k] = false; });
    inputs.moveX = 0;
    inputs.moveZ = 0;
    inputs.shoot = false;
    inputs.interact = false;
    inputs.crouch = false;
    inputs.sprint = false;
    sendInputs();
}

// Translate raw keyboard states into 2D/3D camera-relative direction vector
function updateMovementVectors() {
    let moveW = keysPressed['w'] || keysPressed['ц'];
    let moveS = keysPressed['s'] || keysPressed['ы'];
    let moveA = keysPressed['a'] || keysPressed['ф'];
    let moveD = keysPressed['d'] || keysPressed['в'];

    let mx = 0;
    let mz = 0;

    if (cameraMode === '3D') {
        // 3D camera relative movements
        if (moveW) {
            mx += Math.cos(aimYaw);
            mz += Math.sin(aimYaw);
        }
        if (moveS) {
            mx -= Math.cos(aimYaw);
            mz -= Math.sin(aimYaw);
        }
        if (moveA) {
            // Strafe left (aimYaw - PI/2)
            mx += Math.sin(aimYaw);
            mz -= Math.cos(aimYaw);
        }
        if (moveD) {
            // Strafe right (aimYaw + PI/2)
            mx -= Math.sin(aimYaw);
            mz += Math.cos(aimYaw);
        }
    } else {
        // 2D global grid relative movements
        if (moveW) mz -= 1;
        if (moveS) mz += 1;
        if (moveA) mx -= 1;
        if (moveD) mx += 1;
    }

    // Normalize vector
    if (mx !== 0 || mz !== 0) {
        const length = Math.sqrt(mx * mx + mz * mz);
        inputs.moveX = mx / length;
        inputs.moveZ = mz / length;
    } else {
        inputs.moveX = 0;
        inputs.moveZ = 0;
    }

    sendInputs();
}

function selectWeapon(wKey) {
    if (!weaponSlots[wKey]) return;
    inputs.activeWeapon = wKey;
    Object.keys(weaponSlots).forEach(k => {
        if (weaponSlots[k]) weaponSlots[k].classList.remove('active');
    });
    weaponSlots[wKey].classList.add('active');
    sendInputs();
}

// Set 2D sub-mode (BS or Flat) — only relevant in 2D mode
function set2DSubMode(mode) {
    cameraMode = mode;
    document.querySelectorAll('#camera-controls-2d .cam-btn').forEach(btn => btn.classList.remove('active'));
    if (mode === '2D_TILT') {
        document.getElementById('cam-2d-tilt').classList.add('active');
    } else {
        document.getElementById('cam-2d-flat').classList.add('active');
    }
}

// Pointer Lock change listener
document.addEventListener('pointerlockchange', () => {
    isPointerLocked = (document.pointerLockElement === document.body);
    if (cameraMode === '3D' && !isPointerLocked && !isChatActive) {
        pointerLockPrompt.classList.remove('hidden');
    } else {
        pointerLockPrompt.classList.add('hidden');
    }
});

// Aiming rotation updates
window.addEventListener('mousemove', (e) => {
    if (mainMenu.classList.contains('active')) return;

    if (cameraMode === '3D') {
        if (isPointerLocked) {
            const sensitivity = 0.0025;
            aimYaw += e.movementX * sensitivity * mouseSensitivity;
            aimPitch -= e.movementY * sensitivity * mouseSensitivity;
            
            // Clamp pitch to prevent looking too far up/down
            const maxPitch = Math.PI / 2 - 0.05;
            aimPitch = Math.max(-maxPitch, Math.min(maxPitch, aimPitch));
            
            inputs.angle = aimYaw;
            inputs.pitch = aimPitch;
            
            // Recompute movement vectors since aimYaw updated
            updateMovementVectors();
        }
    } else {
        mouseX = (e.clientX / window.innerWidth) * 2 - 1;
        mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
    }
});

// Click shoots / locks pointer
window.addEventListener('mousedown', (e) => {
    if (mainMenu.classList.contains('active') || isChatActive) return;

    if (cameraMode === '3D' && !isPointerLocked) {
        document.body.requestPointerLock();
        return;
    }

    if (e.button === 0) {
        inputs.shoot = true;
        sendInputs();
    }
});

window.addEventListener('mouseup', (e) => {
    if (e.button === 0) {
        inputs.shoot = false;
        sendInputs();
    }
});

window.addEventListener('resize', () => {
    if (!renderer) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// Setup 3D Scene
function init3D() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070913);
    scene.fog = new THREE.FogExp2(0x070913, 0.015);

    camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    
    // Clear old canvases
    const gameContainer = document.getElementById('game-container');
    gameContainer.innerHTML = '';
    gameContainer.appendChild(renderer.domElement);

    // Light
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.25);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
    dirLight.position.set(25, 45, 25);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 120;
    const d = 45;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    scene.add(dirLight);

    // Floor Mesh (Terrain)
    const groundGeo = new THREE.PlaneGeometry(250, 250, 100, 100);
    
    const positionAttribute = groundGeo.attributes.position;
    for (let i = 0; i < positionAttribute.count; i++) {
        const vx = positionAttribute.getX(i);
        const vy = positionAttribute.getY(i); 
        const h = getGroundHeight(vx, -vy, cameraMode);
        positionAttribute.setZ(i, h);
    }
    groundGeo.computeVertexNormals();

    const groundMat = new THREE.MeshStandardMaterial({ color: 0x0a0c16, roughness: 0.85, metalness: 0.15 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    if (!isAnimating) {
        isAnimating = true;
        animate();
    }
}

function buildArena(radius, obstaclesList) {
    // Glow border ring
    const ringGeo = new THREE.RingGeometry(radius - 0.25, radius + 0.25, 64);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff0055, side: THREE.DoubleSide });
    arenaBoundaryRing = new THREE.Mesh(ringGeo, ringMat);
    arenaBoundaryRing.rotation.x = Math.PI / 2;
    arenaBoundaryRing.position.y = 0.05;
    scene.add(arenaBoundaryRing);

    // Cylindrical visual boundary
    const borderGeo = new THREE.CylinderGeometry(radius, radius, 1, 64, 1, true);
    const borderMat = new THREE.MeshBasicMaterial({ color: 0xff0055, transparent: true, opacity: 0.08, side: THREE.DoubleSide });
    const border = new THREE.Mesh(borderGeo, borderMat);
    border.position.y = 0.5;
    scene.add(border);

    // 3D Box Platforms
    if (cameraMode === '3D') {
        PLATFORMS_3D.forEach(plat => {
            const geo = new THREE.BoxGeometry(plat.w, plat.h, plat.d);
            const mat = new THREE.MeshStandardMaterial({ color: 0x2a324a, roughness: 0.8, metalness: 0.1 });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.set(plat.x, plat.h / 2, plat.z);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            scene.add(mesh);
            
            // Neon edges
            const edges = new THREE.EdgesGeometry(geo);
            const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x00ffcc, transparent: true, opacity: 0.3 }));
            mesh.add(line);
        });
    }

    // Obstacle Pillars
    obstaclesList.forEach(obs => {
        const yBase = getGroundHeight(obs.x, obs.z, cameraMode);
        const cylGeo = new THREE.CylinderGeometry(obs.radius, obs.radius, 4.5, 32);
        const cylMat = new THREE.MeshStandardMaterial({ color: 0x141a2e, roughness: 0.4, metalness: 0.75 });
        const pillar = new THREE.Mesh(cylGeo, cylMat);
        pillar.position.set(obs.x, yBase + 2.25, obs.z);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        scene.add(pillar);

        const pillarRingGeo = new THREE.RingGeometry(obs.radius - 0.15, obs.radius, 32);
        const pillarRingMat = new THREE.MeshBasicMaterial({ color: 0x00f3ff, side: THREE.DoubleSide });
        const pillarRing = new THREE.Mesh(pillarRingGeo, pillarRingMat);
        pillarRing.rotation.x = Math.PI / 2;
        pillarRing.position.set(obs.x, yBase + 4.52, obs.z);
        scene.add(pillarRing);

        obstacles.push(pillar);
    });
}

function connectToServer() {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}`;
    
    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
        connectionStatus.querySelector('.status-indicator').className = 'status-indicator online';
        connectionText.textContent = 'Подключено';
        
        setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
                socket.send(JSON.stringify({ type: 'ping', time: Date.now() }));
            }
        }, 2000);
    };

    socket.onclose = () => {
        connectionStatus.querySelector('.status-indicator').className = 'status-indicator';
        connectionText.textContent = 'Отключено';
        pingText.textContent = '-- ms';
        
        mainMenu.classList.add('active');
        hud.classList.add('hidden');
        chatPanel.classList.add('hidden');
        document.exitPointerLock();
        clearAllMeshes();
    };

    socket.onmessage = (event) => {
        const data = JSON.parse(event.data);

        if (data.type === 'init') {
            myId = data.playerId;
            arenaRadius = data.settings.arenaRadius;
            buildArena(arenaRadius, data.settings.obstacles);
            showScreen('browser');
        }

        if (data.type === 'room_list') {
            if (!myRoomId) {
                renderRoomsList(data.rooms);
            }
        }

        if (data.type === 'room_joined') {
            myRoomId = data.roomId;
            clearAllMeshes();
            clearAllDbdMeshes();
            showScreen('lobby');
            document.getElementById('lobby-room-name').querySelector('span').textContent = data.roomName;
            document.getElementById('lobby-room-mode').textContent = `Режим: ${data.mode === 'dbd' ? 'Dead by Daylight' : 'Арена (Классический бой)'}`;
            
            const rolesBox = document.getElementById('lobby-dbd-roles');
            if (data.mode === 'dbd') {
                rolesBox.style.display = 'block';
            } else {
                rolesBox.style.display = 'none';
            }
        }

        if (data.type === 'room_left') {
            myRoomId = null;
            clearAllMeshes();
            clearAllDbdMeshes();
            showScreen('browser');
        }

        if (data.type === 'lobby_state') {
            renderLobbyPlayers(data.players, data.mode);
        }

        if (data.type === 'match_started') {
            showScreen('game');
            if (cameraMode === '3D') {
                document.body.requestPointerLock();
            }
        }

        if (data.type === 'dbd_match_ended') {
            if (document.pointerLockElement) {
                document.exitPointerLock();
            }
            showScreen('lobby');
            clearAllMeshes();
            clearAllDbdMeshes();
            alert(`Игра окончена!\nВыживших сбежало: ${data.escaped}\nПринесено в жертву: ${data.sacrificed}`);
        }

        if (data.type === 'skill_check_trigger') {
            if (data.playerId === myId) {
                triggerSkillCheck();
            }
        }

        if (data.type === 'killer_blinded') {
            addChatMessage("Server", "Выживший ослепил Маньяка фонариком!", "#ffcc00");
            if (data.killerId === myId) {
                flashScreenWhite();
            }
        }

        if (data.type === 'killer_stunned') {
            addChatMessage("Server", "Маньяк оглушен палеткой!", "#ff0055");
        }

        if (data.type === 'rage_activate') {
            addChatMessage("Server", "Маньяк активировал Яростный Бег!", "#ff0055");
        }

        if (data.type === 'aura_reveal') {
            const me = serverPlayers[myId];
            if (me && me.role === 'killer') {
                killerAuraActiveTimer = data.duration;
                addChatMessage("Server", "Подсветка аур активна!", "#ffcc00");
            }
        }

        if (data.type === 'gen_repaired') {
            addChatMessage("Server", "Генератор починен! Осталось меньше.", "#00ff66");
            flashScreenColor('#00ff66', 0.2, 400);
        }

        if (data.type === 'exit_gates_powered') {
            addChatMessage("Server", "Питание подано на ворота! Найдите рычаг ворот.", "#ffcc00");
            flashScreenColor('#ffcc00', 0.3, 800);
        }

        if (data.type === 'gate_opened') {
            addChatMessage("Server", "Выходные ворота открыты! Бегите к выходу!", "#00ff66");
        }

        if (data.type === 'hooked') {
            addChatMessage("Server", "Выживший подвешен на крюк!", "#cc00ff");
        }

        if (data.type === 'unhooked') {
            addChatMessage("Server", "Выживший спасен с крюка!", "#00f3ff");
        }

        if (data.type === 'escaped') {
            addChatMessage("Server", "Выживший сбежал из арены!", "#00ff66");
        }

        if (data.type === 'sacrificed') {
            addChatMessage("Server", "Выживший принесен в жертву!", "#ff0055");
        }

        if (data.type === 'gen_exploded') {
            addChatMessage("Server", "Взрыв генератора!", "#ff3300");
            spawnSparks(data.x, 1.0, data.z, '#ff5500', 25);
        }

        if (data.type === 'pong') {
            pingText.textContent = `${Date.now() - data.time} ms`;
        }

        if (data.type === 'exo_spawn') {
            const notif = document.getElementById('exo-notification');
            notif.style.display = 'block';
            setTimeout(() => { notif.style.display = 'none'; }, 4000);
        }

        if (data.type === 'state') {
            serverPlayers = {};
            data.players.forEach(p => { serverPlayers[p.id] = p; });
            
            serverBullets = {};
            data.bullets.forEach(b => { serverBullets[b.id] = b; });

            serverItems = {};
            data.items.forEach(it => { serverItems[it.id] = it; });
            
            updateScoreboard(data.players);
            updateLocalHUD();

            if (data.dbd) {
                updateDbdModels(data.dbd);
            } else {
                clearAllDbdMeshes();
            }
        }

        if (data.type === 'chat') {
            addChatMessage(data.sender, data.message, data.color);
        }

        if (data.type === 'elimination') {
            showElimination(data.killerName, data.killerColor, data.killedName, data.killedColor);
        }

        if (data.type === 'hit') {
            const player = serverPlayers[data.playerId];
            if (player) {
                spawnSparks(player.x, 0.9, player.z, '#ff2222', 8);
            }
            if (data.playerId === myId) {
                triggerDamageFlash();
            }
        }

        if (data.type === 'downed') {
            const player = serverPlayers[data.playerId];
            if (player) {
                spawnSparks(player.x, 0.5, player.z, '#ff0000', 15);
            }
            if (data.playerId === myId) {
                flashScreenColor('#ff0000', 0.5, 1200);
                addChatMessage('Server', 'Вы упали! Ждите помощи или ползите.', '#ff0055');
            }
        }

        if (data.type === 'killer_attack') {
            if (data.killerId === myId) {
                if (data.hit) {
                    flashScreenColor('#ff0000', 0.15, 300);
                } else {
                    // Miss whiff visual
                    flashScreenColor('#ffffff', 0.08, 200);
                }
            }
            // Visual for hit survivor
            if (!data.hit) {
                const killer = serverPlayers[data.killerId];
                if (killer) {
                    spawnSparks(killer.x + Math.cos(killer.angle) * 1.5, 1.0, killer.z + Math.sin(killer.angle) * 1.5, '#888888', 5);
                }
            }
        }

        if (data.type === 'picked_up') {
            addChatMessage('Server', 'Маньяк поднял выжившего!', '#cc00ff');
        }

        if (data.type === 'wiggle_out') {
            addChatMessage('Server', 'Выживший вырвался!', '#00ffcc');
            if (data.playerId === myId) {
                flashScreenColor('#00ffcc', 0.2, 400);
            }
        }

        if (data.type === 'pallet_dropped') {
            addChatMessage('Server', 'Палетка сброшена!', '#ffcc00');
        }

        if (data.type === 'pallet_broken') {
            addChatMessage('Server', 'Маньяк сломал палетку!', '#ff5500');
        }

        if (data.type === 'healed') {
            addChatMessage('Server', 'Выживший вылечен!', '#00ff66');
            if (data.healedId === myId) {
                flashScreenColor('#00ff66', 0.2, 400);
            }
        }

        if (data.type === 'pickup') {
            const player = serverPlayers[data.playerId];
            if (player) {
                let color = '#ffff00';
                if (data.itemType === 'mega_medkit') color = '#00ff66';
                if (data.itemType === 'small_medkit') color = '#ff0033';
                if (data.itemType === 'shield') color = '#00ffff';
                if (data.itemType === 'ammo') color = '#cc00ff';
                spawnSparks(player.x, 0.5, player.z, color, 15);
            }
        }

        if (data.type === 'explosion') {
            createExplosionShockwave(data.x, data.z, data.radius);
        }

        if (data.type === 'syringe_activate') {
            const player = serverPlayers[data.playerId];
            if (player) {
                spawnSparks(player.x, 0.4, player.z, '#00ff66', 8);
            }
        }
    };
}

function clearAllMeshes() {
    Object.values(playerMeshes).forEach(m => scene.remove(m));
    Object.values(bulletMeshes).forEach(m => scene.remove(m));
    Object.values(itemMeshes).forEach(m => scene.remove(m));
    Object.values(playerUiElements).forEach(el => {
        if (el.nameTag) el.nameTag.remove();
        if (el.reloadRing) el.reloadRing.remove();
    });
    
    playerMeshes = {};
    bulletMeshes = {};
    itemMeshes = {};
    playerUiElements = {};
    
    if (arenaBoundaryRing) scene.remove(arenaBoundaryRing);
    obstacles.forEach(o => scene.remove(o));
    obstacles = [];
}

function updatePlayerInfo() {
    let nick = nicknameInput.value.trim() || 'Игрок';
    
    const isPatriot = nick.toLowerCase() === 'патриот' || 
                      nick.toLowerCase() === 'patriot' || 
                      nick.toLowerCase() === 'пвтриот' || 
                      nick.toLowerCase() === 'pvtriot';
    
    if (isPatriot) {
        nick = ' ';
    }

    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({
            type: 'join',
            name: nick,
            color: selectedColor,
            mode: selectedGameMode
        }));
    }
    cameraMode = selectedGameMode === '3D' ? '3D' : '2D_TILT';
}

function sendInputs() {
    if (socket && socket.readyState === WebSocket.OPEN && myId) {
        socket.send(JSON.stringify({
            type: 'input',
            inputs: inputs
        }));
    }
}

function addChatMessage(sender, message, color) {
    const isServer = (sender === 'Server');
    const msgDiv = document.createElement('div');
    msgDiv.className = isServer ? 'chat-msg server-msg' : 'chat-msg';
    
    if (isServer) {
        msgDiv.innerHTML = `<span class="msg-text">${message}</span>`;
    } else {
        const spanColor = color || '#00f3ff';
        msgDiv.innerHTML = `<span class="sender" style="color: ${spanColor}">${sender}:</span><span class="msg-text">${message}</span>`;
    }
    
    chatMessages.appendChild(msgDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

function showElimination(killerName, killerColor, killedName, killedColor) {
    const item = document.createElement('div');
    item.className = 'feed-item';
    item.style.borderLeftColor = killerColor;
    item.innerHTML = `<span class="killer" style="color: ${killerColor}">${killerName}</span> убрал <span class="killed" style="color: ${killedColor}">${killedName}</span>`;
    
    killFeed.appendChild(item);
    setTimeout(() => {
        item.style.animation = 'slideIn 0.3s ease-out reverse';
        setTimeout(() => item.remove(), 300);
    }, 4000);
}

function updateScoreboard(playerList) {
    const sorted = [...playerList].sort((a, b) => b.kills - a.kills);
    scoreboardList.innerHTML = '';
    sorted.forEach((p, idx) => {
        const row = document.createElement('div');
        row.className = p.id === myId ? 'score-row self' : 'score-row';
        row.innerHTML = `
            <div class="player-name">
                <span class="player-color-dot" style="color: ${p.color}; background-color: ${p.color}"></span>
                ${idx + 1}. ${p.name}
            </div>
            <div class="player-stats">${p.kills} / ${p.deaths}</div>
        `;
        scoreboardList.appendChild(row);
    });
}

function updateLocalHUD() {
    const me = serverPlayers[myId];
    if (!me) return;

    // HP & Shield
    const hpPct = (me.health / 100) * 100;
    healthBar.style.width = `${hpPct}%`;
    healthText.textContent = `${me.health} / 100`;

    const shPct = (me.shield / 50) * 100;
    shieldBar.style.width = `${shPct}%`;
    shieldText.textContent = `${me.shield} / 50`;

    // Healing syringe regen text indicator
    if (me.isHealing) {
        healIndicator.classList.remove('hidden');
    } else {
        healIndicator.classList.add('hidden');
    }

    // Cooldown logic
    localDashCooldown = me.dashCooldown;
    localSyringeCooldown = me.syringeCooldown;

    if (localDashCooldown > 0) {
        cooldownDash.textContent = localDashCooldown;
        cooldownDash.classList.remove('hidden');
    } else {
        cooldownDash.classList.add('hidden');
    }

    if (localSyringeCooldown > 0) {
        cooldownSyringe.textContent = localSyringeCooldown;
        cooldownSyringe.classList.remove('hidden');
    } else {
        cooldownSyringe.classList.add('hidden');
    }

    // Server weapon sync (only override on state transitions to avoid network race conditions)
    const isExoWeapon = inputs.activeWeapon === 'exo_minigun' || inputs.activeWeapon === 'exo_rocket';
    if (me.isExo !== isExoWeapon) {
        inputs.activeWeapon = me.isExo ? 'exo_minigun' : 'blaster';
        selectWeapon(inputs.activeWeapon);
    }

    // Exosuit slot toggling
    if (me.isExo) {
        weaponSlots.blaster.style.display = 'none';
        weaponSlots.shotgun.style.display = 'none';
        weaponSlots.launcher.style.display = 'none';
        weaponSlots.exo_minigun.style.display = 'flex';
        weaponSlots.exo_rocket.style.display = 'flex';
    } else {
        weaponSlots.blaster.style.display = 'flex';
        weaponSlots.shotgun.style.display = 'flex';
        weaponSlots.launcher.style.display = 'flex';
        weaponSlots.exo_minigun.style.display = 'none';
        weaponSlots.exo_rocket.style.display = 'none';
    }

    // Weapon Inventory: Magazine | Reserve
    Object.keys(weaponSlots).forEach(wKey => {
        const ammoSpan = document.getElementById(`ammo-${wKey}`);
        const reloadBar = document.getElementById(`reload-bar-${wKey}`);
        
        if (me.weaponsList && me.weaponsList[wKey]) {
            const wData = me.weaponsList[wKey];
            ammoSpan.textContent = `${wData.magazine} | ${wData.reserve}`;
        }
        
        // Show reload bar on active weapon slot if reloading
        if (me.reloading && me.currentWeapon === wKey) {
            reloadBar.classList.remove('hidden');
            reloadBar.querySelector('.reload-bar-fill').style.width = `${me.reloadProgress * 100}%`;
            weaponSlots[wKey].classList.add('reloading-slot');
        } else {
            reloadBar.classList.add('hidden');
            weaponSlots[wKey].classList.remove('reloading-slot');
        }
    });

    // Center-screen reload HUD ring
    if (me.reloading) {
        reloadHud.classList.remove('hidden');
        // stroke-dashoffset goes from 113.1 (empty) to 0 (full)
        const circumference = 113.1;
        const offset = circumference * (1 - me.reloadProgress);
        reloadRingProgress.style.strokeDashoffset = offset;
    } else {
        reloadHud.classList.add('hidden');
    }

    if (me.isDead) {
        respawnScreen.classList.remove('hidden');
        respawnCountdown.textContent = Math.ceil(me.respawnTimer / 60);
    } else {
        respawnScreen.classList.add('hidden');
    }

    // Update controls legend and interaction prompts for DbD
    updateControlsLegend(me);
    updateInteractionPrompt(me);
}

// ====== Controls Legend (In-Game, Role-Specific) ======
function updateControlsLegend(me) {
    const legend = document.getElementById('controls-legend');
    const content = document.getElementById('controls-legend-content');
    if (!legend || !content || !me) return;

    const isDbdMode = me.role === 'killer' || me.role === 'survivor';

    if (isDbdMode) {
        legend.classList.remove('hidden');
        if (me.role === 'survivor') {
            content.innerHTML = `
                <div class="legend-row"><kbd>WASD</kbd><span class="legend-desc">Движение</span></div>
                <div class="legend-row"><kbd>E</kbd><span class="legend-desc">Починка / Палетка / Крюк / Ворота</span></div>
                <div class="legend-row"><kbd>Shift</kbd><span class="legend-desc">Бег (оставляет следы!)</span></div>
                <div class="legend-row"><kbd>C</kbd><span class="legend-desc">Присесть (скрывает ник)</span></div>
                <div class="legend-row"><kbd>Q</kbd><span class="legend-desc">Фонарик (ослепить маньяка)</span></div>
                <div class="legend-row"><kbd>Space</kbd><span class="legend-desc">Аптечка (вылечить себя)</span></div>
            `;
        } else {
            content.innerHTML = `
                <div class="legend-row"><kbd>WASD</kbd><span class="legend-desc">Движение</span></div>
                <div class="legend-row"><kbd>ЛКМ</kbd><span class="legend-desc">Удар (2 хита = лежит)</span></div>
                <div class="legend-row"><kbd>E</kbd><span class="legend-desc">Подобрать / Повесить / Сломать палетку</span></div>
                <div class="legend-row"><kbd>Q</kbd><span class="legend-desc">Ярость (ускорение бега)</span></div>
                <div class="legend-row"><kbd>Space</kbd><span class="legend-desc">Чтение аур (подсветить выживших)</span></div>
            `;
        }
    } else {
        // Arena mode — show basic controls
        legend.classList.remove('hidden');
        content.innerHTML = `
            <div class="legend-row"><kbd>WASD</kbd><span class="legend-desc">Движение</span></div>
            <div class="legend-row"><kbd>ЛКМ</kbd><span class="legend-desc">Стрельба</span></div>
            <div class="legend-row"><kbd>1-3</kbd><span class="legend-desc">Смена оружия</span></div>
            <div class="legend-row"><kbd>R</kbd><span class="legend-desc">Перезарядка</span></div>
            <div class="legend-row"><kbd>Q</kbd><span class="legend-desc">Шприц (реген)</span></div>
            <div class="legend-row"><kbd>Space</kbd><span class="legend-desc">Рывок</span></div>
        `;
    }
}

// ====== Contextual Interaction Prompt ======
function updateInteractionPrompt(me) {
    const prompt = document.getElementById('interact-prompt');
    const promptText = document.getElementById('interact-prompt-text');
    if (!prompt || !promptText || !me) {
        if (prompt) prompt.classList.add('hidden');
        return;
    }

    const isDbdMode = me.role === 'killer' || me.role === 'survivor';
    if (!isDbdMode || me.isDead || me.dbdState === 'escaped' || me.dbdState === 'sacrificed') {
        prompt.classList.add('hidden');
        return;
    }

    let nearestPrompt = null;
    const INTERACT_RANGE = 2.5;

    // Check generators (survivor only)
    if (me.role === 'survivor' && (me.dbdState === 'healthy' || me.dbdState === 'injured')) {
        // Check server state items for nearby generators etc
        // We read from the last dbd state sent to us
        const dbdPanel = document.getElementById('dbd-match-info');
        if (dbdPanel && !dbdPanel.classList.contains('hidden')) {
            // Use server player data for proximity checks
            // Generators — check proximity via mesh positions
            Object.keys(dbdStateMeshes.generators).forEach(genId => {
                const mesh = dbdStateMeshes.generators[genId];
                if (mesh) {
                    const dx = me.x - mesh.position.x;
                    const dz = me.z - mesh.position.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);
                    if (dist < INTERACT_RANGE) {
                        nearestPrompt = 'Нажмите E: Починка генератора';
                    }
                }
            });

            // Pallets (standing) — drop
            Object.keys(dbdStateMeshes.pallets).forEach(palId => {
                const mesh = dbdStateMeshes.pallets[palId];
                if (mesh) {
                    const upright = mesh.getObjectByName('upright');
                    const dropped = mesh.getObjectByName('dropped');
                    if (upright && upright.visible) {
                        const dx = me.x - mesh.position.x;
                        const dz = me.z - mesh.position.z;
                        const dist = Math.sqrt(dx * dx + dz * dz);
                        if (dist < INTERACT_RANGE) {
                            nearestPrompt = 'Нажмите E: Скинуть палетку';
                        }
                    } else if (dropped && dropped.visible) {
                        const dx = me.x - mesh.position.x;
                        const dz = me.z - mesh.position.z;
                        const dist = Math.sqrt(dx * dx + dz * dz);
                        if (dist < INTERACT_RANGE) {
                            nearestPrompt = 'Нажмите E: Перепрыгнуть палетку';
                        }
                    }
                }
            });

            // Hooks — rescue
            Object.keys(dbdStateMeshes.hooks).forEach(hookId => {
                const mesh = dbdStateMeshes.hooks[hookId];
                if (mesh) {
                    const rope = mesh.getObjectByName('rope');
                    if (rope && rope.visible) {
                        const dx = me.x - mesh.position.x;
                        const dz = me.z - mesh.position.z;
                        const dist = Math.sqrt(dx * dx + dz * dz);
                        if (dist < INTERACT_RANGE) {
                            nearestPrompt = 'Нажмите E: Спасти с крюка';
                        }
                    }
                }
            });

            // Exit gates (if powered)
            Object.keys(dbdStateMeshes.exitGates).forEach(gateId => {
                const mesh = dbdStateMeshes.exitGates[gateId];
                if (mesh) {
                    const neon = mesh.getObjectByName('neon');
                    if (neon) {
                        const dx = me.x - mesh.position.x;
                        const dz = me.z - mesh.position.z;
                        const dist = Math.sqrt(dx * dx + dz * dz);
                        if (dist < INTERACT_RANGE) {
                            nearestPrompt = 'Нажмите E: Открыть ворота';
                        }
                    }
                }
            });
        }
    }

    // Killer prompts
    if (me.role === 'killer') {
        // Near downed survivor — pick up
        if (!me.carriedPlayerId) {
            Object.values(serverPlayers).forEach(p => {
                if (p.role === 'survivor' && p.dbdState === 'downed' && !p.isCarried) {
                    const dx = me.x - p.x;
                    const dz = me.z - p.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);
                    if (dist < INTERACT_RANGE) {
                        nearestPrompt = 'Нажмите E: Подобрать выжившего';
                    }
                }
            });
        } else {
            // Near hook — place on hook
            Object.keys(dbdStateMeshes.hooks).forEach(hookId => {
                const mesh = dbdStateMeshes.hooks[hookId];
                if (mesh) {
                    const dx = me.x - mesh.position.x;
                    const dz = me.z - mesh.position.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);
                    if (dist < INTERACT_RANGE) {
                        nearestPrompt = 'Нажмите E: Повесить на крюк';
                    }
                }
            });
        }

        // Near dropped pallet — break
        Object.keys(dbdStateMeshes.pallets).forEach(palId => {
            const mesh = dbdStateMeshes.pallets[palId];
            if (mesh) {
                const dropped = mesh.getObjectByName('dropped');
                if (dropped && dropped.visible) {
                    const dx = me.x - mesh.position.x;
                    const dz = me.z - mesh.position.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);
                    if (dist < INTERACT_RANGE) {
                        nearestPrompt = 'Нажмите E: Сломать палетку';
                    }
                }
            }
        });
    }

    if (nearestPrompt) {
        promptText.textContent = nearestPrompt;
        prompt.classList.remove('hidden');
    } else {
        prompt.classList.add('hidden');
    }
}

function triggerDamageFlash() {
    renderer.domElement.style.filter = 'saturate(1.6) sepia(0.2) hue-rotate(-25deg)';
    setTimeout(() => {
        renderer.domElement.style.filter = '';
    }, 150);
}

// Spark Particle Spawner
function spawnSparks(x, y, z, color, count) {
    const hexColor = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
        const size = 0.05 + Math.random() * 0.08;
        const geo = new THREE.BoxGeometry(size, size, size);
        const mat = new THREE.MeshBasicMaterial({ color: hexColor });
        const mesh = new THREE.Mesh(geo, mat);
        
        mesh.position.set(x, y + (Math.random() - 0.5) * 0.25, z);
        scene.add(mesh);

        const speed = 0.06 + Math.random() * 0.12;
        const angle = Math.random() * Math.PI * 2;
        const vy = 0.04 + Math.random() * 0.12;
        
        particles.push({
            mesh: mesh,
            vx: Math.cos(angle) * speed,
            vy: vy,
            vz: Math.sin(angle) * speed,
            life: 20 + Math.random() * 15
        });
    }
}

// Plasma rocket splash shockwave
function createExplosionShockwave(x, z, maxRadius) {
    const ringGeo = new THREE.RingGeometry(0.1, 0.3, 32);
    const ringMat = new THREE.MeshBasicMaterial({ 
        color: 0x00ff66, 
        side: THREE.DoubleSide, 
        transparent: true, 
        opacity: 0.85 
    });
    const mesh = new THREE.Mesh(ringGeo, ringMat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, 0.06, z);
    scene.add(mesh);

    shockwaves.push({
        mesh: mesh,
        radius: 0.3,
        maxRadius: maxRadius,
        life: 18 // lasts 18 frames
    });

    // Spawns multiple particles upwards
    spawnSparks(x, 0.1, z, '#00ff66', 15);
    spawnSparks(x, 0.5, z, '#ffffff', 8);
}

// Custom 3D Humanoid Robot Mesh
function createHumanoidMesh(color) {
    const group = new THREE.Group();
    const hexColor = new THREE.Color(color);

    // Torso (Box)
    const torsoGeo = new THREE.BoxGeometry(0.7, 0.9, 0.45);
    const torsoMat = new THREE.MeshStandardMaterial({ color: hexColor, roughness: 0.3, metalness: 0.7 });
    const torso = new THREE.Mesh(torsoGeo, torsoMat);
    torso.position.y = 0.95;
    torso.castShadow = true;
    torso.receiveShadow = true;
    group.add(torso);

    // Head (Sphere)
    const headGeo = new THREE.SphereGeometry(0.28, 16, 16);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x181e35, roughness: 0.2, metalness: 0.8 });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.55;
    head.castShadow = true;
    group.add(head);

    // Visor strip
    const visorGeo = new THREE.BoxGeometry(0.12, 0.08, 0.35);
    const visorMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const visor = new THREE.Mesh(visorGeo, visorMat);
    visor.position.set(0.22, 1.55, 0); // pointing positive X
    group.add(visor);

    // Joint groups for arms and legs to rotate properly
    
    // Left Leg Group
    const leftLegGroup = new THREE.Group();
    leftLegGroup.position.set(0, 0.55, -0.2);
    const legGeo = new THREE.CylinderGeometry(0.12, 0.1, 0.6, 8);
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1f243a, roughness: 0.5 });
    const leftLegMesh = new THREE.Mesh(legGeo, legMat);
    leftLegMesh.position.y = -0.3; // offset center to swing from pivot
    leftLegMesh.castShadow = true;
    leftLegGroup.add(leftLegMesh);
    leftLegGroup.name = "leftLeg";
    group.add(leftLegGroup);

    // Right Leg Group
    const rightLegGroup = new THREE.Group();
    rightLegGroup.position.set(0, 0.55, 0.2);
    const rightLegMesh = new THREE.Mesh(legGeo, legMat);
    rightLegMesh.position.y = -0.3;
    rightLegMesh.castShadow = true;
    rightLegGroup.add(rightLegMesh);
    rightLegGroup.name = "rightLeg";
    group.add(rightLegGroup);

    // Left Arm Group
    const leftArmGroup = new THREE.Group();
    leftArmGroup.position.set(0, 1.25, -0.32);
    const armGeo = new THREE.CylinderGeometry(0.1, 0.08, 0.7, 8);
    const leftArmMesh = new THREE.Mesh(armGeo, legMat);
    leftArmMesh.position.y = -0.35;
    leftArmMesh.castShadow = true;
    leftArmGroup.add(leftArmMesh);
    leftArmGroup.name = "leftArm";
    group.add(leftArmGroup);

    // Right Arm Group (holding weapon)
    const rightArmGroup = new THREE.Group();
    rightArmGroup.position.set(0, 1.25, 0.32);
    const rightArmMesh = new THREE.Mesh(armGeo, legMat);
    rightArmMesh.position.y = -0.35;
    rightArmMesh.castShadow = true;
    rightArmGroup.add(rightArmMesh);
    rightArmGroup.name = "rightArm";
    
    // Weapon Cylinder pointing forward
    const gunGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.7, 8);
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x0f111a, metalness: 0.9, roughness: 0.2 });
    const gun = new THREE.Mesh(gunGeo, gunMat);
    gun.name = "gun";
    gun.rotation.z = Math.PI / 2; // horizontal
    gun.position.set(0.35, -0.4, 0); // below arm, pointing forward
    rightArmGroup.add(gun);
    
    group.add(rightArmGroup);

    // Shadow blob
    const shadowGeo = new THREE.RingGeometry(0, 0.7, 16);
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = Math.PI / 2;
    shadow.position.y = 0.01;
    group.add(shadow);

    scene.add(group);
    return group;
}

function createItemMesh(type, color) {
    const group = new THREE.Group();
    const hexColor = new THREE.Color(color);

    if (type === 'blood_pool') {
        // Dark red blood puddle on the ground
        const poolGeo = new THREE.CircleGeometry(0.25 + Math.random() * 0.15, 8);
        const poolMat = new THREE.MeshBasicMaterial({ color: 0x880000, side: THREE.DoubleSide, transparent: true, opacity: 0.7 });
        const pool = new THREE.Mesh(poolGeo, poolMat);
        pool.rotation.x = -Math.PI / 2;
        pool.position.y = 0.02;
        group.add(pool);
    } else if (type === 'scratch_mark') {
        const ringGeo = new THREE.RingGeometry(0.01, 0.25, 8);
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xff0000, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.02;
        group.add(ring);
    } else if (type === 'mega_medkit') {
        // Large green cross: two intersecting horizontal/vertical boxes
        const crossHGeo = new THREE.BoxGeometry(1.2, 0.3, 0.3);
        const crossVGeo = new THREE.BoxGeometry(0.3, 1.2, 0.3);
        const crossMat = new THREE.MeshStandardMaterial({ 
            color: hexColor, 
            emissive: hexColor, 
            emissiveIntensity: 0.4,
            roughness: 0.2
        });
        const crossH = new THREE.Mesh(crossHGeo, crossMat);
        const crossV = new THREE.Mesh(crossVGeo, crossMat);
        crossH.position.y = 0.6;
        crossV.position.y = 0.6;
        group.add(crossH);
        group.add(crossV);

        // Pulsing base ring
        const ringGeo = new THREE.RingGeometry(0.7, 0.8, 24);
        const ringMat = new THREE.MeshBasicMaterial({ color: hexColor, side: THREE.DoubleSide, transparent: true, opacity: 0.5 });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.02;
        group.add(ring);

    } else if (type === 'exoskeleton') {
        const boxGeo = new THREE.BoxGeometry(1.5, 1.5, 1.5);
        const boxMat = new THREE.MeshStandardMaterial({ 
            color: hexColor,
            emissive: hexColor,
            emissiveIntensity: 0.2,
            transparent: true,
            opacity: 0.8
        });
        const mesh = new THREE.Mesh(boxGeo, boxMat);
        mesh.position.y = 0.75;
        
        const edges = new THREE.EdgesGeometry(boxGeo);
        const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 2 }));
        mesh.add(line);
        group.add(mesh);

    } else if (type === 'small_medkit') {
        // Small red cross
        const crossHGeo = new THREE.BoxGeometry(0.65, 0.18, 0.18);
        const crossVGeo = new THREE.BoxGeometry(0.18, 0.65, 0.18);
        const crossMat = new THREE.MeshStandardMaterial({ 
            color: hexColor, 
            emissive: hexColor,
            emissiveIntensity: 0.35 
        });
        const crossH = new THREE.Mesh(crossHGeo, crossMat);
        const crossV = new THREE.Mesh(crossVGeo, crossMat);
        crossH.position.y = 0.35;
        crossV.position.y = 0.35;
        group.add(crossH);
        group.add(crossV);

    } else if (type === 'ammo') {
        // Ammo box: rotating magenta container box
        const boxGeo = new THREE.BoxGeometry(0.6, 0.5, 0.6);
        const boxMat = new THREE.MeshStandardMaterial({ color: hexColor, roughness: 0.3, metalness: 0.8 });
        const box = new THREE.Mesh(boxGeo, boxMat);
        box.position.y = 0.4;
        box.castShadow = true;
        group.add(box);

        // Highlight stripe
        const stripGeo = new THREE.BoxGeometry(0.65, 0.1, 0.65);
        const stripMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const strip = new THREE.Mesh(stripGeo, stripMat);
        strip.position.y = 0.4;
        group.add(strip);

    } else {
        // Default Powerups (Speed / Shield) - floating rotating diamond
        const octaGeo = new THREE.OctahedronGeometry(0.4);
        const octaMat = new THREE.MeshStandardMaterial({ 
            color: hexColor, 
            emissive: hexColor, 
            emissiveIntensity: 0.3,
            roughness: 0.15,
            metalness: 0.9 
        });
        const octa = new THREE.Mesh(octaGeo, octaMat);
        octa.position.y = 0.55;
        octa.castShadow = true;
        group.add(octa);

        const ringGeo = new THREE.RingGeometry(0.4, 0.48, 16);
        const ringMat = new THREE.MeshBasicMaterial({ color: hexColor, side: THREE.DoubleSide, transparent: true, opacity: 0.5 });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.02;
        group.add(ring);
    }

    scene.add(group);
    return group;
}

// Generate bullets dynamically based on weapon type
function createBulletMesh(type, color) {
    if (type === 'plasma') {
        // Large glowing green plasma orb
        const geo = new THREE.SphereGeometry(0.48, 12, 12);
        const mat = new THREE.MeshBasicMaterial({ color: 0x00ff66 });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.y = 0.6;
        
        // Add point light source for plasma ball
        const light = new THREE.PointLight(0x00ff66, 1.2, 5);
        light.name = "light";
        mesh.add(light);
        scene.add(mesh);
        return mesh;
    } else {
        // Small basic sphere
        const hexColor = new THREE.Color(color);
        const radius = type === 'shotgun' ? 0.12 : 0.22;
        const geo = new THREE.SphereGeometry(radius, 8, 8);
        const mat = new THREE.MeshBasicMaterial({ color: hexColor });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.y = 0.6;
        scene.add(mesh);
        return mesh;
    }
}

// Update text label projections over player meshes (with reload ring)
function updateNameTagOverlay(player, mesh) {
    let uiEl = playerUiElements[player.id];
    if (!uiEl) {
        // Create name tag
        const nameTag = document.createElement('div');
        nameTag.className = 'player-name-tag';
        nameTag.style.position = 'absolute';
        nameTag.style.pointerEvents = 'none';
        nameTag.style.zIndex = '5';
        nameTag.style.transform = 'translate(-50%, -100%)';
        nameTag.style.display = 'flex';
        nameTag.style.flexDirection = 'column';
        nameTag.style.alignItems = 'center';
        nameTag.style.gap = '2px';
        
        nameTag.innerHTML = `
            <span class="p-name" style="font-size: 11px; font-weight: 800; font-family: var(--font-heading); text-shadow: 0 1px 3px black;">${player.name}</span>
            <div class="p-h-container" style="width: 50px; height: 5px; background: rgba(0,0,0,0.5); border-radius: 3px; overflow:hidden; border: 1px solid rgba(255,255,255,0.1);">
                <div class="p-h-bar" style="width: 100%; height: 100%; background: #ff0055;"></div>
            </div>
        `;
        uiLayer.appendChild(nameTag);

        // Create reload ring overlay
        const reloadRing = document.createElement('div');
        reloadRing.className = 'reload-ring-overlay';
        reloadRing.style.display = 'none';
        reloadRing.innerHTML = `
            <svg viewBox="0 0 28 28">
                <circle class="reload-ring-bg" cx="14" cy="14" r="12" />
                <circle class="reload-ring-fill-player" cx="14" cy="14" r="12" />
            </svg>
            <span class="reload-text">R</span>
        `;
        uiLayer.appendChild(reloadRing);

        uiEl = { nameTag, reloadRing };
        playerUiElements[player.id] = uiEl;
    }

    const el = uiEl.nameTag;
    const reloadEl = uiEl.reloadRing;

    const me = serverPlayers[myId];
    const localRole = me ? me.role : 'spectator';
    const isDbdMode = !!(me && me.role && me.role !== 'spectator');
    const isAuraRevealed = isDbdMode && localRole === 'killer' && killerAuraActiveTimer > 0 && player.role === 'survivor';
    
    // Killer does NOT see survivor names — only health bars when aura revealed
    const killerCantSeeNames = isDbdMode && localRole === 'killer' && player.role === 'survivor' && !isAuraRevealed;
    // Hide name tags if player is crouching, escaped, or sacrificed in DBD mode
    const shouldHideTag = isDbdMode && player.role === 'survivor' && 
        ((player.isCrouching && !isAuraRevealed) || player.dbdState === 'escaped' || player.dbdState === 'sacrificed' || killerCantSeeNames);

    if (player.isDead || mainMenu.classList.contains('active') || shouldHideTag) {
        el.style.display = 'none';
        reloadEl.style.display = 'none';
        return;
    } else {
        el.style.display = 'flex';
    }

    const heightOffset = player.isExo ? 6.5 : 2.5;
    const tempV = new THREE.Vector3(mesh.position.x, mesh.position.y + heightOffset, mesh.position.z); // overhead
    tempV.project(camera);

    if (tempV.z > 1) {
        el.style.display = 'none';
        reloadEl.style.display = 'none';
        return;
    }

    const x = (tempV.x *  .5 + .5) * window.innerWidth;
    const y = (tempV.y * -.5 + .5) * window.innerHeight;

    el.style.left = `${x}px`;
    el.style.top = `${y}px`;

    const healthBarEl = el.querySelector('.p-h-bar');
    const maxHp = player.isExo ? 600 : 100;
    const hpPct = Math.max(0, Math.min(100, (player.health / maxHp) * 100));
    healthBarEl.style.width = `${hpPct}%`;
    healthBarEl.style.backgroundColor = player.shield > 0 ? '#00ffff' : '#ff0055';
    
    const nameEl = el.querySelector('.p-name');
    if (player.name.trim() === '') {
        nameEl.style.display = 'none';
    } else {
        nameEl.style.display = 'block';
        nameEl.textContent = player.name;
    }
    
    // Add text tag glows if active or aura reveal
    if (isAuraRevealed) {
        nameEl.style.textShadow = '0 0 10px #ff0055, 0 0 4px #ff0055';
        nameEl.style.color = '#ff0055';
    } else {
        nameEl.style.color = player.color;
        if (player.isHealing) {
            nameEl.style.textShadow = '0 0 6px #00ff66';
        } else {
            nameEl.style.textShadow = '0 1px 3px black';
        }
    }

    // Reload ring indicator (visible to all players)
    if (player.reloading && player.reloadProgress > 0) {
        reloadEl.style.display = 'flex';
        // Position above the name tag
        const reloadHeightOffset = player.isExo ? 5.5 : 2.5;
        const reloadV = new THREE.Vector3(mesh.position.x, mesh.position.y + reloadHeightOffset, mesh.position.z);
        reloadV.project(camera);
        if (reloadV.z > 1) {
            reloadEl.style.display = 'none';
        } else {
            const rx = (reloadV.x * .5 + .5) * window.innerWidth;
            const ry = (reloadV.y * -.5 + .5) * window.innerHeight;
            reloadEl.style.left = `${rx}px`;
            reloadEl.style.top = `${ry}px`;
            
            // Update SVG ring fill
            const circumference = 2 * Math.PI * 12; // r=12
            const fillCircle = reloadEl.querySelector('.reload-ring-fill-player');
            fillCircle.style.strokeDasharray = circumference;
            fillCircle.style.strokeDashoffset = circumference * (1 - player.reloadProgress);
        }
    } else {
        reloadEl.style.display = 'none';
    }
}

// Raycast aim on ground plane in 2D views
const raycaster = new THREE.Raycaster();
const mouseVec = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function update2DAiming() {
    if (cameraMode === '3D') return;

    mouseVec.set(mouseX, mouseY);
    raycaster.setFromCamera(mouseVec, camera);

    const intersection = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(groundPlane, intersection)) {
        const me = serverPlayers[myId];
        if (me && !me.isDead) {
            const dx = intersection.x - me.x;
            const dz = intersection.z - me.z;
            const angle = Math.atan2(dz, dx);
            
            if (inputs.angle !== angle) {
                inputs.angle = angle;
                sendInputs();
            }
        }
    }
}

// Animation loop
function animate() {

    requestAnimationFrame(animate);

    const time = Date.now();

    // Decrement Killer Aura reveal timer
    if (killerAuraActiveTimer > 0) {
        killerAuraActiveTimer--;
    }

    // Update active circular QTE check
    updateSkillCheck();

    // 1. Update expanding shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i--) {
        const s = shockwaves[i];
        s.life--;
        s.radius += (s.maxRadius - s.radius) * 0.15;
        
        s.mesh.scale.set(s.radius, s.radius, 1);
        s.mesh.material.opacity = (s.life / 18) * 0.85;

        if (s.life <= 0) {
            scene.remove(s.mesh);
            s.mesh.geometry.dispose();
            s.mesh.material.dispose();
            shockwaves.splice(i, 1);
        }
    }

    // 2. Update particle sparks
    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.mesh.position.x += p.vx;
        p.mesh.position.y += p.vy;
        p.mesh.position.z += p.vz;
        p.vy -= 0.005; // Gravity
        p.life--;
        if (p.life <= 0) {
            scene.remove(p.mesh);
            p.mesh.geometry.dispose();
            p.mesh.material.dispose();
            particles.splice(i, 1);
        }
    }

    // 3. Sync player meshes and limb animations
    const activePlayerIds = new Set(Object.keys(serverPlayers));

    // Remove old players
    Object.keys(playerMeshes).forEach(id => {
        if (!activePlayerIds.has(id)) {
            scene.remove(playerMeshes[id]);
            playerMeshes[id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete playerMeshes[id];

            if (playerUiElements[id]) {
                if (playerUiElements[id].nameTag) playerUiElements[id].nameTag.remove();
                if (playerUiElements[id].reloadRing) playerUiElements[id].reloadRing.remove();
                delete playerUiElements[id];
            }
        }
    });

    // Create / Update active player meshes
    activePlayerIds.forEach(id => {
        const sp = serverPlayers[id];
        let mesh = playerMeshes[id];
        
        if (!mesh) {
            mesh = createHumanoidMesh(sp.color);
            playerMeshes[id] = mesh;
        }

        mesh.visible = !sp.isDead;
        if (sp.isExo) {
            mesh.scale.set(3, 3, 3);
        } else {
            mesh.scale.set(1, 1, 1);
        }

        // Position interpolation (Smooth LERP)
        const lastX = mesh.position.x;
        const lastZ = mesh.position.z;
        
        mesh.position.x += (sp.x - mesh.position.x) * 0.35;
        mesh.position.z += (sp.z - mesh.position.z) * 0.35;

        // Calculate velocity based on movement since last tick
        const dx = mesh.position.x - lastX;
        const dz = mesh.position.z - lastZ;
        const velocity = Math.sqrt(dx * dx + dz * dz);

        // Rotation interpolation (preventing 360 spin wraps)
        const targetAngle = -sp.angle;
        let diff = targetAngle - mesh.rotation.y;
        while (diff < -Math.PI) diff += Math.PI * 2;
        while (diff > Math.PI) diff -= Math.PI * 2;
        mesh.rotation.y += diff * 0.35;

        // Reset visual rotation offsets
        mesh.rotation.x = 0;
        mesh.rotation.z = 0;

        // Visual animation: swing legs and arms if moving
        const leftLeg = mesh.getObjectByName("leftLeg");
        const rightLeg = mesh.getObjectByName("rightLeg");
        const leftArm = mesh.getObjectByName("leftArm");
        const rightArm = mesh.getObjectByName("rightArm");
        
        let targetY = sp.y;

        if (sp.dbdState === 'downed') {
            mesh.rotation.x = Math.PI / 2; // lay down flat on ground
            targetY = sp.y + 0.15;
        } else if (sp.isCarried) {
            mesh.rotation.z = Math.PI / 2; // carried sideways
        } else if (sp.isCrouching) {
            targetY = sp.y - 0.4;
        }

        const canSwing = velocity > 0.015 && !sp.isDead && sp.dbdState !== 'downed' && !sp.isCarried;
        if (canSwing) {
            // Swing speeds and angles scale with speed boosts and dashes
            let animSpeed = sp.isDashing ? 0.04 : (sp.speedBoost ? 0.025 : 0.016);
            let swingMax = sp.isDashing ? 0.95 : 0.65;
            
            const swingAngle = Math.sin(time * animSpeed) * swingMax;
            
            if (leftLeg) leftLeg.rotation.z = swingAngle;
            if (rightLeg) rightLeg.rotation.z = -swingAngle;
            
            // Swing arms in opposition to legs
            if (leftArm) leftArm.rotation.z = -swingAngle * 0.8;
            if (rightArm) rightArm.rotation.z = swingAngle * 0.8;
            
            // Hover body bobbing (only if not crouching)
            if (!sp.isCrouching) {
                targetY += Math.abs(Math.sin(time * animSpeed * 2)) * 0.12;
            }
        } else {
            // Reset to stationary stance
            if (leftLeg) leftLeg.rotation.z = 0;
            if (rightLeg) rightLeg.rotation.z = 0;
            if (leftArm) leftArm.rotation.z = 0;
            if (rightArm) rightArm.rotation.z = 0;
        }
        
        mesh.position.y += (targetY - mesh.position.y) * 0.35;

        // Dynamic weapon visual updates
        const gun = mesh.getObjectByName("gun");
        if (gun && gun.userData.lastWeapon !== sp.currentWeapon) {
            gun.userData.lastWeapon = sp.currentWeapon;
            
            if (sp.currentWeapon === 'none') {
                gun.visible = false;
            } else {
                gun.visible = true;
                if (sp.currentWeapon === 'shotgun') {
                    gun.scale.set(0.7, 1.3, 1.4); // short and wide
                    gun.material.color.setHex(0x3a3d4d); 
                    gun.material.emissive.setHex(0x000000);
                } else if (sp.currentWeapon === 'launcher') {
                    gun.scale.set(1.2, 1.5, 1.5); // long and fat
                    gun.material.color.setHex(0x0a1c12); 
                    gun.material.emissive.setHex(0x00ff66); // glowing green energy core
                    gun.material.emissiveIntensity = 0.5;
                } else if (sp.currentWeapon === 'exo_minigun') {
                    gun.scale.set(1.4, 2.0, 1.3); // huge multi-barrel minigun
                    gun.material.color.setHex(0x221111);
                    gun.material.emissive.setHex(0xff0055); // glowing pink barrels
                    gun.material.emissiveIntensity = 0.6;
                } else if (sp.currentWeapon === 'exo_rocket') {
                    gun.scale.set(1.8, 2.5, 1.8); // massive rocket box
                    gun.material.color.setHex(0x111122);
                    gun.material.emissive.setHex(0x00ffcc); // glowing cyan energy
                    gun.material.emissiveIntensity = 0.7;
                } else if (sp.currentWeapon === 'cleaver') {
                    gun.scale.set(0.12, 1.1, 0.6); // flat blade shape
                    gun.material.color.setHex(0x555566);
                    gun.material.emissive.setHex(0xff0000); // blood red glow
                    gun.material.emissiveIntensity = 0.55;
                } else {
                    // blaster (default)
                    gun.scale.set(1.0, 1.0, 1.0); // original
                    gun.material.color.setHex(0x0f111a);
                    gun.material.emissive.setHex(new THREE.Color(sp.color).getHex());
                    gun.material.emissiveIntensity = 0.4;
                }
            }
        }
    });

    update2DAiming();

    // 4. Sync bullets
    const activeBulletIds = new Set(Object.keys(serverBullets));

    Object.keys(bulletMeshes).forEach(id => {
        if (!activeBulletIds.has(id)) {
            const mesh = bulletMeshes[id];
            scene.remove(mesh);
            mesh.traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete bulletMeshes[id];
        }
    });

    activeBulletIds.forEach(id => {
        const sb = serverBullets[id];
        let mesh = bulletMeshes[id];
        if (!mesh) {
            mesh = createBulletMesh(sb.type, sb.color);
            bulletMeshes[id] = mesh;
            mesh.position.set(sb.x, sb.y, sb.z);
        }

        mesh.position.x += (sb.x - mesh.position.x) * 0.75;
        mesh.position.y += (sb.y - mesh.position.y) * 0.75;
        mesh.position.z += (sb.z - mesh.position.z) * 0.75;

        // Spark particles along trails
        if (sb.type === 'plasma') {
            if (Math.random() < 0.45) {
                spawnSparks(mesh.position.x, mesh.position.y, mesh.position.z, '#00ff66', 1);
            }
        } else {
            if (Math.random() < 0.22) {
                spawnSparks(mesh.position.x, mesh.position.y, mesh.position.z, sb.color, 1);
            }
        }
    });

    // 5. Sync items (Mega Medkit, Drops, Crates)
    const activeItemIds = new Set(Object.keys(serverItems));

    Object.keys(itemMeshes).forEach(id => {
        if (!activeItemIds.has(id)) {
            scene.remove(itemMeshes[id]);
            itemMeshes[id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete itemMeshes[id];
        }
    });

    const meUser = serverPlayers[myId];
    const localRole = meUser ? meUser.role : 'spectator';

    activeItemIds.forEach(id => {
        const sIt = serverItems[id];
        let mesh = itemMeshes[id];
        if (!mesh) {
            mesh = createItemMesh(sIt.type, sIt.color);
            itemMeshes[id] = mesh;
            mesh.position.set(sIt.x, sIt.y, sIt.z);
        }

        if (sIt.type === 'scratch_mark' || sIt.type === 'blood_pool') {
            mesh.visible = (localRole === 'killer');
        } else {
            mesh.visible = true;
        }

        // Float / Rotate animations
        const timeFactor = time * 0.0035;
        const baseY = sIt.y;
        if (sIt.type === 'scratch_mark' || sIt.type === 'blood_pool') {
            // No float/rotate animation
        } else if (sIt.type === 'mega_medkit') {
            // Pulse and rotate
            mesh.rotation.y += 0.02;
            const scale = 1.0 + Math.sin(timeFactor * 1.5) * 0.08;
            mesh.scale.set(scale, scale, scale);
        } else if (sIt.type === 'small_medkit') {
            mesh.rotation.y += 0.015;
            mesh.position.y = baseY + Math.sin(timeFactor) * 0.08;
        } else {
            // Speed / Shield / Ammo rotating floating
            mesh.rotation.y += 0.025;
            mesh.position.y = baseY + Math.sin(timeFactor) * 0.12;
        }
    });

    // 6. Camera Follow updates
    const myPlayerMesh = playerMeshes[myId];
    const myServerData = serverPlayers[myId];
    
    // Manage local player mesh visibility (hide in 3D mode for First-Person)
    if (myPlayerMesh) {
        if (cameraMode === '3D') {
            myPlayerMesh.visible = false;
        } else {
            myPlayerMesh.visible = !myServerData.isDead;
        }
    }

    if (myPlayerMesh && myServerData) {
        const ts = camSettings[cameraMode];
        
        if (cameraMode === '3D') {
            // First-person camera (CS2 style)
            const headHeight = myServerData.isExo ? 1.55 * 3 : 1.55; 
            
            // Camera position is exactly at player's head
            camera.position.x = myPlayerMesh.position.x;
            camera.position.y = myPlayerMesh.position.y + headHeight;
            camera.position.z = myPlayerMesh.position.z;

            // The look target incorporates both Yaw and Pitch
            const lookX = camera.position.x + Math.cos(aimYaw) * Math.cos(aimPitch);
            const lookY = camera.position.y + Math.sin(aimPitch);
            const lookZ = camera.position.z + Math.sin(aimYaw) * Math.cos(aimPitch);

            camera.lookAt(new THREE.Vector3(lookX, lookY, lookZ));
        } else {
            // 2D Camera Follow
            const targetCamX = myPlayerMesh.position.x;
            const targetCamZ = myPlayerMesh.position.z + ts.offsetZ;
            const targetCamY = ts.height; // Flat Y for 2D

            camera.position.x += (targetCamX - camera.position.x) * 0.25; // Faster tracking
            camera.position.z += (targetCamZ - camera.position.z) * 0.25;
            camera.position.y += (targetCamY - camera.position.y) * 0.25;

            // Lock camera rotation instead of using lookAt
            if (cameraMode === '2D_FLAT') {
                camera.rotation.set(-Math.PI / 2, 0, 0); // Straight down
            } else if (cameraMode === '2D_TILT') {
                camera.rotation.set(-Math.PI / 4, 0, 0); // 45 degrees
            }
        }
    }
    // MUST update matrices before projecting 3D to 2D
    camera.updateMatrixWorld();

    // Update name tags AFTER camera positioning
    Object.keys(playerMeshes).forEach(id => {
        const sp = serverPlayers[id];
        const mesh = playerMeshes[id];
        if (sp && mesh) {
            updateNameTagOverlay(sp, mesh);
        }
    });

    if (renderer && scene && camera) {
        renderer.render(scene, camera);
    }
}

// ====== Screen Manager ======
function showScreen(screenId) {
    mainMenu.classList.add('hidden');
    mainMenu.classList.remove('active');
    document.getElementById('room-lobby').classList.add('hidden');
    hud.classList.add('hidden');
    chatPanel.classList.add('hidden');
    crosshair.classList.add('hidden');
    
    if (screenId !== 'game') {
        if (document.pointerLockElement) {
            document.exitPointerLock();
        }
    }
    
    if (screenId === 'menu' || screenId === 'browser') {
        mainMenu.classList.remove('hidden');
        mainMenu.classList.add('active');
    } else if (screenId === 'lobby') {
        document.getElementById('room-lobby').classList.remove('hidden');
        chatPanel.classList.remove('hidden');
    } else if (screenId === 'game') {
        hud.classList.remove('hidden');
        chatPanel.classList.remove('hidden');
        if (cameraMode === '3D') {
            crosshair.classList.remove('hidden');
        } else {
            crosshair.classList.add('hidden');
        }
    }
}

// ====== Room list rendering ======
function renderRoomsList(rooms) {
    const listEl = document.getElementById('rooms-list');
    listEl.innerHTML = '';
    if (rooms.length === 0) {
        listEl.innerHTML = '<div class="no-rooms-msg">Нет активных комнат. Создайте первую!</div>';
        return;
    }
    rooms.forEach(r => {
        const item = document.createElement('div');
        item.className = 'room-item';
        item.innerHTML = `
            <div class="room-info">
                <span class="room-name-text">${r.name}</span>
                <span class="room-meta-text">Режим: ${r.mode === 'dbd' ? 'Dead by Daylight' : 'Арена'} | Статус: ${r.status === 'playing' ? 'В игре' : 'Лобби'}</span>
            </div>
            <div class="room-players-badge">${r.playerCount} игроков</div>
        `;
        
        if (r.status === 'lobby') {
            item.addEventListener('click', () => {
                if (socket && socket.readyState === WebSocket.OPEN) {
                    updatePlayerInfo();
                    socket.send(JSON.stringify({ type: 'join_room', roomId: r.id }));
                }
            });
        } else {
            item.style.opacity = '0.7';
            item.style.cursor = 'not-allowed';
        }
        listEl.appendChild(item);
    });
}

// ====== Lobby players rendering ======
function renderLobbyPlayers(playersList, mode) {
    const listEl = document.getElementById('lobby-players-list');
    listEl.innerHTML = '';
    
    let isMeReady = false;
    playersList.forEach(p => {
        if (p.id === myId) {
            isMeReady = p.ready;
        }
        
        const row = document.createElement('div');
        row.className = 'lobby-player-row';
        
        let roleBadge = '';
        if (mode === 'dbd') {
            roleBadge = `<span class="lobby-player-role-badge ${p.role}">${p.role === 'killer' ? 'Маньяк' : 'Выживший'}</span>`;
        }
        
        row.innerHTML = `
            <div class="lobby-player-info">
                <span class="lobby-player-color-dot" style="color: ${p.color}; background-color: ${p.color}"></span>
                <span class="lobby-player-name">${p.name}</span>
                ${roleBadge}
            </div>
            <span class="lobby-player-ready-badge ${p.ready ? 'ready' : 'not-ready'}">${p.ready ? 'Готов' : 'Не готов'}</span>
        `;
        listEl.appendChild(row);
    });

    const readyBtn = document.getElementById('lobby-ready-btn');
    if (isMeReady) {
        readyBtn.textContent = 'ОТМЕНИТЬ ГОТОВНОСТЬ';
        readyBtn.className = 'glow-btn secondary-btn';
    } else {
        readyBtn.textContent = 'ГОТОВ';
        readyBtn.className = 'glow-btn ready-btn';
    }
}

// ====== DBD Models syncing & creators ======
function updateDbdModels(dbd) {
    // Generators
    const activeGenIds = new Set();
    dbd.generators.forEach(gen => {
        activeGenIds.add(gen.id);
        let mesh = dbdStateMeshes.generators[gen.id];
        if (!mesh) {
            mesh = createGeneratorMesh();
            dbdStateMeshes.generators[gen.id] = mesh;
            mesh.position.set(gen.x, getGroundHeight(gen.x, gen.z, cameraMode), gen.z);
            scene.add(mesh);
        }
        
        const bulb = mesh.getObjectByName("bulb");
        const gear1 = mesh.getObjectByName("gear1");
        const gear2 = mesh.getObjectByName("gear2");
        
        if (bulb) {
            if (gen.repaired) {
                bulb.material.color.setHex(0x00ff66);
                bulb.material.emissive.setHex(0x00ff66);
                bulb.material.emissiveIntensity = 1.0;
            } else {
                if (gen.progress > 0) {
                    const flash = (Math.sin(Date.now() * 0.01) * 0.5 + 0.5);
                    bulb.material.color.setHex(0xffaa00);
                    bulb.material.emissive.setHex(0xffaa00);
                    bulb.material.emissiveIntensity = 0.3 + flash * 0.7 * (gen.progress / 2400);
                } else {
                    bulb.material.color.setHex(0xff0000);
                    bulb.material.emissive.setHex(0xff0000);
                    bulb.material.emissiveIntensity = 0.2;
                }
            }
        }
        
        if (gen.repairingCount > 0 && !gen.repaired) {
            const rotSpeed = 0.05 * gen.repairingCount;
            if (gear1) gear1.rotation.y += rotSpeed;
            if (gear2) gear2.rotation.z -= rotSpeed;
        }
    });
    
    Object.keys(dbdStateMeshes.generators).forEach(id => {
        if (!activeGenIds.has(id)) {
            scene.remove(dbdStateMeshes.generators[id]);
            dbdStateMeshes.generators[id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete dbdStateMeshes.generators[id];
        }
    });

    // Hooks
    const activeHookIds = new Set();
    dbd.hooks.forEach(hook => {
        activeHookIds.add(hook.id);
        let mesh = dbdStateMeshes.hooks[hook.id];
        if (!mesh) {
            mesh = createHookMesh();
            dbdStateMeshes.hooks[hook.id] = mesh;
            mesh.position.set(hook.x, getGroundHeight(hook.x, hook.z, cameraMode), hook.z);
            scene.add(mesh);
        }
        
        const rope = mesh.getObjectByName("rope");
        if (rope) {
            rope.visible = !!hook.occupantId;
        }
    });
    Object.keys(dbdStateMeshes.hooks).forEach(id => {
        if (!activeHookIds.has(id)) {
            scene.remove(dbdStateMeshes.hooks[id]);
            dbdStateMeshes.hooks[id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete dbdStateMeshes.hooks[id];
        }
    });

    // Pallets
    const activePalletIds = new Set();
    dbd.pallets.forEach(pal => {
        activePalletIds.add(pal.id);
        let mesh = dbdStateMeshes.pallets[pal.id];
        if (!mesh) {
            mesh = createPalletMesh();
            dbdStateMeshes.pallets[pal.id] = mesh;
            scene.add(mesh);
        }
        
        mesh.position.set(pal.x, getGroundHeight(pal.x, pal.z, cameraMode), pal.z);
        mesh.rotation.y = -pal.angle;
        
        const uprightGroup = mesh.getObjectByName("upright");
        const droppedGroup = mesh.getObjectByName("dropped");
        const brokenGroup = mesh.getObjectByName("broken");
        
        if (pal.broken) {
            if (uprightGroup) uprightGroup.visible = false;
            if (droppedGroup) droppedGroup.visible = false;
            if (brokenGroup) brokenGroup.visible = true;
        } else if (pal.dropped) {
            if (uprightGroup) uprightGroup.visible = false;
            if (droppedGroup) droppedGroup.visible = true;
            if (brokenGroup) brokenGroup.visible = false;
        } else {
            if (uprightGroup) uprightGroup.visible = true;
            if (droppedGroup) droppedGroup.visible = false;
            if (brokenGroup) brokenGroup.visible = false;
        }
    });
    Object.keys(dbdStateMeshes.pallets).forEach(id => {
        if (!activePalletIds.has(id)) {
            scene.remove(dbdStateMeshes.pallets[id]);
            dbdStateMeshes.pallets[id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete dbdStateMeshes.pallets[id];
        }
    });

    // Exit Gates
    const activeGateIds = new Set();
    dbd.exitGates.forEach(gate => {
        activeGateIds.add(gate.id);
        let mesh = dbdStateMeshes.exitGates[gate.id];
        if (!mesh) {
            mesh = createExitGateMesh();
            dbdStateMeshes.exitGates[gate.id] = mesh;
            mesh.position.set(gate.x, getGroundHeight(gate.x, gate.z, cameraMode), gate.z);
            mesh.rotation.y = gate.x < 0 ? Math.PI / 2 : -Math.PI / 2;
            scene.add(mesh);
        }
        
        const door = mesh.getObjectByName("door");
        if (door) {
            const maxSlideY = 5.0;
            const progressRatio = gate.progress / 900;
            door.position.y = 2.5 + progressRatio * maxSlideY;
        }
        
        const neon = mesh.getObjectByName("neon");
        if (neon) {
            if (gate.opened) {
                neon.material.color.setHex(0x00ff66);
                neon.material.emissive.setHex(0x00ff66);
            } else if (dbd.exitGatesPowered) {
                const flash = (Math.sin(Date.now() * 0.015) > 0);
                neon.material.color.setHex(0xffcc00);
                neon.material.emissive.setHex(flash ? 0xffcc00 : 0x000000);
            } else {
                neon.material.color.setHex(0x333333);
                neon.material.emissive.setHex(0x000000);
            }
        }
    });
    Object.keys(dbdStateMeshes.exitGates).forEach(id => {
        if (!activeGateIds.has(id)) {
            scene.remove(dbdStateMeshes.exitGates[id]);
            dbdStateMeshes.exitGates[id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete dbdStateMeshes.exitGates[id];
        }
    });

    // Windows
    const activeWinIds = new Set();
    dbd.windows.forEach(win => {
        activeWinIds.add(win.id);
        let mesh = dbdStateMeshes.windows[win.id];
        if (!mesh) {
            mesh = createWindowFrameMesh();
            dbdStateMeshes.windows[win.id] = mesh;
            mesh.position.set(win.x, getGroundHeight(win.x, win.z, cameraMode), win.z);
            
            const windowNorm = WINDOWS.find(w => w.id === win.id);
            if (windowNorm) {
                const angle = Math.atan2(windowNorm.nz, windowNorm.nx);
                mesh.rotation.y = -angle;
            }
            scene.add(mesh);
        }
    });
    Object.keys(dbdStateMeshes.windows).forEach(id => {
        if (!activeWinIds.has(id)) {
            scene.remove(dbdStateMeshes.windows[id]);
            dbdStateMeshes.windows[id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
            delete dbdStateMeshes.windows[id];
        }
    });

    updateDbdHUDPanel(dbd);
}

function clearAllDbdMeshes() {
    Object.keys(dbdStateMeshes).forEach(category => {
        Object.keys(dbdStateMeshes[category]).forEach(id => {
            scene.remove(dbdStateMeshes[category][id]);
            dbdStateMeshes[category][id].traverse(child => {
                if (child.isMesh) {
                    child.geometry.dispose();
                    child.material.dispose();
                }
            });
        });
        dbdStateMeshes[category] = {};
    });
    
    document.getElementById('dbd-match-info').classList.add('hidden');
    document.getElementById('dbd-survivors-panel').classList.add('hidden');
}

function createGeneratorMesh() {
    const group = new THREE.Group();
    
    // Base Box
    const baseGeo = new THREE.BoxGeometry(1.6, 1.0, 1.6);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x3d4352, roughness: 0.9, metalness: 0.6 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = 0.5;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);
    
    // Pipes
    const pipeGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.2, 8);
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x1d222e, roughness: 0.6 });
    const pipe1 = new THREE.Mesh(pipeGeo, pipeMat);
    pipe1.rotation.z = Math.PI / 2;
    pipe1.position.set(0, 0.8, 0.5);
    group.add(pipe1);
    
    // Neon core indicator pole
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.5, 8);
    const pole = new THREE.Mesh(poleGeo, pipeMat);
    pole.position.set(-0.5, 1.75, -0.5);
    group.add(pole);
    
    // Light bulb at top of indicator pole
    const bulbGeo = new THREE.SphereGeometry(0.2, 16, 16);
    const bulbMat = new THREE.MeshStandardMaterial({ color: 0xff0000, roughness: 0.1 });
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(-0.5, 2.5, -0.5);
    bulb.name = "bulb";
    group.add(bulb);
    
    // Gears
    const gearGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.1, 12);
    const gearMat = new THREE.MeshStandardMaterial({ color: 0x6e7687, metalness: 0.8, roughness: 0.4 });
    
    const gear1 = new THREE.Mesh(gearGeo, gearMat);
    gear1.rotation.x = Math.PI / 2;
    gear1.position.set(0.85, 0.5, 0);
    gear1.name = "gear1";
    group.add(gear1);
    
    const gear2 = new THREE.Mesh(gearGeo, gearMat);
    gear2.position.set(0, 1.05, 0);
    gear2.name = "gear2";
    group.add(gear2);
    
    return group;
}

function createHookMesh() {
    const group = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x1a1a24, metalness: 0.9, roughness: 0.3 });
    
    // Main Pole
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 3.5, 8);
    const pole = new THREE.Mesh(poleGeo, steelMat);
    pole.position.y = 1.75;
    pole.castShadow = true;
    group.add(pole);
    
    // Top Arm
    const armGeo = new THREE.BoxGeometry(0.8, 0.15, 0.15);
    const arm = new THREE.Mesh(armGeo, steelMat);
    arm.position.set(0.3, 3.4, 0);
    group.add(arm);
    
    // Hook piece hanging
    const hookGroup = new THREE.Group();
    hookGroup.position.set(0.6, 3.1, 0);
    
    const curveGeo = new THREE.TorusGeometry(0.2, 0.05, 8, 24, Math.PI);
    const curve = new THREE.Mesh(curveGeo, steelMat);
    curve.rotation.y = Math.PI / 2;
    hookGroup.add(curve);
    
    const ropeGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8);
    const rope = new THREE.Mesh(ropeGeo, new THREE.MeshBasicMaterial({ color: 0x885533 }));
    rope.position.y = 0.25;
    rope.name = "rope";
    hookGroup.add(rope);
    
    group.add(hookGroup);
    return group;
}

function createPalletMesh() {
    const group = new THREE.Group();
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a6f53, roughness: 0.95 });
    
    // 1. Upright Group
    const upright = new THREE.Group();
    upright.name = "upright";
    
    // Vertical wooden slats
    for (let i = -1; i <= 1; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.4, 1.4), woodMat);
        slat.position.set(i * 0.35, 0.7, 0);
        slat.castShadow = true;
        upright.add(slat);
    }
    // Horizontal crossboards
    const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.15, 0.05), woodMat);
    cross1.position.set(0, 0.4, 0.7);
    upright.add(cross1);
    const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.15, 0.05), woodMat);
    cross2.position.set(0, 1.0, 0.7);
    upright.add(cross2);
    group.add(upright);
    
    // 2. Dropped Group
    const dropped = new THREE.Group();
    dropped.name = "dropped";
    
    // Flat wooden slats on ground
    for (let i = -1; i <= 1; i++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.1, 0.35), woodMat);
        slat.position.set(0, 0.05, i * 0.35);
        slat.castShadow = true;
        dropped.add(slat);
    }
    const cross3 = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, 0.9), woodMat);
    cross3.position.set(0.5, 0.1, 0);
    dropped.add(cross3);
    const cross4 = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.05, 0.9), woodMat);
    cross4.position.set(-0.5, 0.1, 0);
    dropped.add(cross4);
    group.add(dropped);
    
    // 3. Broken Group
    const broken = new THREE.Group();
    broken.name = "broken";
    
    const part1 = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.8), woodMat);
    part1.position.set(-1.0, 0.04, 0);
    part1.rotation.y = 0.2;
    broken.add(part1);
    
    const part2 = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.08, 0.8), woodMat);
    part2.position.set(1.0, 0.04, 0);
    part2.rotation.y = -0.25;
    broken.add(part2);
    
    group.add(broken);
    return group;
}

function createExitGateMesh() {
    const group = new THREE.Group();
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x222630, roughness: 0.9 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x111115, metalness: 0.85, roughness: 0.4 });
    
    // Left Pillar
    const pillar1 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 6.0, 1.0), concreteMat);
    pillar1.position.set(-2.5, 3.0, 0);
    pillar1.castShadow = true;
    pillar1.receiveShadow = true;
    group.add(pillar1);
    
    // Right Pillar
    const pillar2 = new THREE.Mesh(new THREE.BoxGeometry(1.0, 6.0, 1.0), concreteMat);
    pillar2.position.set(2.5, 3.0, 0);
    pillar2.castShadow = true;
    pillar2.receiveShadow = true;
    group.add(pillar2);
    
    // Door frame top beam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.8, 1.0), concreteMat);
    beam.position.set(0, 5.6, 0);
    group.add(beam);
    
    // Sliding door panel
    const door = new THREE.Mesh(new THREE.BoxGeometry(4.0, 5.0, 0.15), ironMat);
    door.position.set(0, 2.5, 0);
    door.name = "door";
    door.castShadow = true;
    group.add(door);
    
    // Neon sign / status light at top center
    const neon = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.1 }));
    neon.position.set(0, 5.0, 0.5);
    neon.name = "neon";
    group.add(neon);
    
    return group;
}

function createWindowFrameMesh() {
    const group = new THREE.Group();
    const glowMat = new THREE.MeshBasicMaterial({ color: 0x00f3ff, transparent: true, opacity: 0.85 });
    
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.8, 0.12), glowMat);
    c1.position.set(-1.0, 0.9, 0);
    group.add(c1);
    
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.8, 0.12), glowMat);
    c2.position.set(1.0, 0.9, 0);
    group.add(c2);
    
    const c3 = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.12, 0.12), glowMat);
    c3.position.set(0, 1.8, 0);
    group.add(c3);
    
    const c4 = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.12, 0.12), glowMat);
    c4.position.set(0, 0.06, 0);
    group.add(c4);
    
    return group;
}

// ====== Skill Check QTE Ticker ======
function updateSkillCheck() {
    if (!isSkillCheckActive) return;
    
    skillCheckPointerAngle += 4.2; // rotate pointer
    
    const pointerCircle = document.getElementById('sc-pointer-circle');
    if (pointerCircle) {
        pointerCircle.style.strokeDasharray = "2.5 251.3";
        pointerCircle.style.strokeDashoffset = `${-(skillCheckPointerAngle / 360) * 251.3}`;
    }
    
    if (skillCheckPointerAngle > skillCheckEndAngle + 10) {
        if (!skillCheckResultSent) {
            sendSkillCheckResult(false);
        }
    }
}

function checkSkillCheck() {
    if (!isSkillCheckActive || skillCheckResultSent) return;
    
    if (skillCheckPointerAngle >= skillCheckStartAngle && skillCheckPointerAngle <= skillCheckEndAngle) {
        sendSkillCheckResult(true);
    } else {
        sendSkillCheckResult(false);
    }
}

function sendSkillCheckResult(success) {
    skillCheckResultSent = true;
    isSkillCheckActive = false;
    document.getElementById('skill-check-container').classList.add('hidden');
    
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({
            type: 'skill_check_result',
            success: success
        }));
    }
    
    if (success) {
        addChatMessage("Server", "Успешная проверка реакции!", "#00ff66");
    } else {
        addChatMessage("Server", "Взрыв генератора! Проверка провалена.", "#ff0055");
    }
}

function triggerSkillCheck() {
    isSkillCheckActive = true;
    skillCheckResultSent = false;
    
    skillCheckStartAngle = 90 + Math.random() * 140;
    skillCheckEndAngle = skillCheckStartAngle + 35 + Math.random() * 15;
    skillCheckGreatAngle = skillCheckStartAngle + 7;
    skillCheckPointerAngle = 0;
    
    document.getElementById('skill-check-container').classList.remove('hidden');
    
    const targetCircle = document.getElementById('sc-target-circle');
    const greatCircle = document.getElementById('sc-great-circle');
    
    if (targetCircle) {
        const targetSize = skillCheckEndAngle - skillCheckStartAngle;
        const dashLength = (targetSize / 360) * 251.3;
        const dashOffset = (skillCheckStartAngle / 360) * 251.3;
        targetCircle.style.strokeDasharray = `${dashLength} 251.3`;
        targetCircle.style.strokeDashoffset = `${-dashOffset}`;
    }
    
    if (greatCircle) {
        const greatSize = skillCheckGreatAngle - skillCheckStartAngle;
        const dashLength = (greatSize / 360) * 251.3;
        const dashOffset = (skillCheckStartAngle / 360) * 251.3;
        greatCircle.style.strokeDasharray = `${dashLength} 251.3`;
        greatCircle.style.strokeDashoffset = `${-dashOffset}`;
    }
}

// ====== DBD HUD Stats ======
function updateDbdHUDPanel(dbd) {
    const me = serverPlayers[myId];
    const localRole = me ? me.role : 'spectator';

    document.getElementById('dbd-match-info').classList.remove('hidden');
    document.getElementById('dbd-survivors-panel').classList.remove('hidden');
    
    const repairedCount = dbd.generators.filter(g => g.repaired).length;
    const gensNeeded = 5;
    const remaining = Math.max(0, gensNeeded - repairedCount);
    document.getElementById('dbd-gens-left').textContent = `${repairedCount} / ${gensNeeded} (${remaining} осталось)`;
    
    const statusText = dbd.exitGates.some(g => g.opened) ? "ОТКРЫТЫ" : 
                       (dbd.exitGatesPowered ? "ПОД НАПРЯЖЕНИЕМ" : "Блокированы");
    const statusVal = document.getElementById('dbd-gates-status');
    statusVal.textContent = statusText;
    if (statusText === "ОТКРЫТЫ") {
        statusVal.style.color = "var(--neon-green)";
    } else if (statusText === "ПОД НАПРЯЖЕНИЕМ") {
        statusVal.style.color = "var(--neon-yellow)";
    } else {
        statusVal.style.color = "var(--text-dim)";
    }
    
    const wepPanel = document.getElementById('weapons-panel');
    const abPanel = document.getElementById('abilities-panel');
    
    if (localRole === 'survivor') {
        if (wepPanel) wepPanel.classList.add('hidden');
        if (abPanel) abPanel.classList.remove('hidden');
        
        const localDashCD = me ? me.dashCooldown : 0;
        const localSyringeCD = me ? me.syringeCooldown : 0;
        
        const syringeIcon = abPanel.querySelector('#ab-syringe .ab-icon');
        const syringeTitle = abPanel.querySelector('#ab-syringe');
        const dashIcon = abPanel.querySelector('#ab-dash .ab-icon');
        const dashTitle = abPanel.querySelector('#ab-dash');
        
        if (syringeIcon) syringeIcon.textContent = "🔦";
        if (syringeTitle) syringeTitle.title = "Фонарик: ослепить маньяка (Q)";
        if (dashIcon) dashIcon.textContent = "🩹";
        if (dashTitle) dashTitle.title = "Аптечка: вылечить себя (Space)";
        
        const cdSyringeEl = document.getElementById('cooldown-syringe');
        const cdDashEl = document.getElementById('cooldown-dash');
        
        if (localSyringeCD > 0) {
            if (cdSyringeEl) {
                cdSyringeEl.textContent = Math.ceil(localSyringeCD / 60);
                cdSyringeEl.classList.remove('hidden');
            }
        } else {
            if (cdSyringeEl) cdSyringeEl.classList.add('hidden');
        }
        
        if (localDashCD > 0) {
            if (cdDashEl) {
                cdDashEl.textContent = Math.ceil(localDashCD / 60);
                cdDashEl.classList.remove('hidden');
            }
        } else {
            if (cdDashEl) cdDashEl.classList.add('hidden');
        }
        
    } else if (localRole === 'killer') {
        if (wepPanel) wepPanel.classList.remove('hidden');
        if (abPanel) abPanel.classList.remove('hidden');
        
        const syringeIcon = abPanel.querySelector('#ab-syringe .ab-icon');
        const syringeTitle = abPanel.querySelector('#ab-syringe');
        const dashIcon = abPanel.querySelector('#ab-dash .ab-icon');
        const dashTitle = abPanel.querySelector('#ab-dash');
        
        if (syringeIcon) syringeIcon.textContent = "😡";
        if (syringeTitle) syringeTitle.title = "Ярость: ускорение бега (Q)";
        if (dashIcon) dashIcon.textContent = "👁️";
        if (dashTitle) dashTitle.title = "Чтение аур: подсветить выживших (Space)";
        
        const localDashCD = me ? me.dashCooldown : 0;
        const localSyringeCD = me ? me.syringeCooldown : 0;
        const cdSyringeEl = document.getElementById('cooldown-syringe');
        const cdDashEl = document.getElementById('cooldown-dash');
        
        if (localSyringeCD > 0) {
            if (cdSyringeEl) {
                cdSyringeEl.textContent = Math.ceil(localSyringeCD / 60);
                cdSyringeEl.classList.remove('hidden');
            }
        } else {
            if (cdSyringeEl) cdSyringeEl.classList.add('hidden');
        }
        
        if (localDashCD > 0) {
            if (cdDashEl) {
                cdDashEl.textContent = Math.ceil(localDashCD / 60);
                cdDashEl.classList.remove('hidden');
            }
        } else {
            if (cdDashEl) cdDashEl.classList.add('hidden');
        }
    } else {
        if (wepPanel) wepPanel.classList.add('hidden');
        if (abPanel) abPanel.classList.add('hidden');
    }
    
    const panel = document.getElementById('dbd-survivors-panel');
    panel.innerHTML = '';
    
    const survivors = Object.values(serverPlayers).filter(p => p.role === 'survivor');
    survivors.forEach(s => {
        const row = document.createElement('div');
        const stateClass = s.dbdState || 'healthy';
        row.className = `surv-status-row ${stateClass}`;
        
        let icon = '🏃';
        let stateName = 'Здоров';
        if (s.dbdState === 'injured') { icon = '🩹'; stateName = 'Ранен'; }
        else if (s.dbdState === 'downed') { icon = '🩸'; stateName = 'Лежит'; }
        else if (s.dbdState === 'hooked') { icon = '🪝'; stateName = 'На крюке'; }
        else if (s.dbdState === 'escaped') { icon = '🚪'; stateName = 'Сбежал'; }
        else if (s.dbdState === 'sacrificed') { icon = '💀'; stateName = 'Пожертвован'; }
        
        row.innerHTML = `
            <span class="surv-status-icon">${icon}</span>
            <span class="surv-status-name" style="color: ${s.color}">${s.name}</span>
            <span class="surv-status-state-text">${stateName}</span>
        `;
        panel.appendChild(row);
    });
}

// ====== Screen Visual Flashes ======
function flashScreenWhite() {
    const flash = document.createElement('div');
    flash.style.position = 'absolute';
    flash.style.top = '0';
    flash.style.left = '0';
    flash.style.width = '100vw';
    flash.style.height = '100vh';
    flash.style.backgroundColor = '#ffffff';
    flash.style.zIndex = '9999';
    flash.style.transition = 'opacity 1.5s ease-out';
    flash.style.pointerEvents = 'none';
    uiLayer.appendChild(flash);
    
    flash.offsetHeight;
    
    setTimeout(() => {
        flash.style.opacity = '0';
        setTimeout(() => flash.remove(), 1500);
    }, 200);
}

function flashScreenColor(color, maxOpacity, duration) {
    const flash = document.createElement('div');
    flash.style.position = 'absolute';
    flash.style.top = '0';
    flash.style.left = '0';
    flash.style.width = '100vw';
    flash.style.height = '100vh';
    flash.style.backgroundColor = color;
    flash.style.zIndex = '9998';
    flash.style.opacity = maxOpacity;
    flash.style.transition = `opacity ${duration}ms ease-out`;
    flash.style.pointerEvents = 'none';
    uiLayer.appendChild(flash);
    
    flash.offsetHeight;
    
    setTimeout(() => {
        flash.style.opacity = '0';
        setTimeout(() => flash.remove(), duration);
    }, 50);
}

// ====== Setup Event Listeners ======
document.getElementById('create-room-btn').addEventListener('click', () => {
    const nameInput = document.getElementById('new-room-name');
    const name = nameInput.value.trim();
    const mode = document.getElementById('new-room-mode').value;
    if (socket && socket.readyState === WebSocket.OPEN) {
        updatePlayerInfo();
        socket.send(JSON.stringify({
            type: 'create_room',
            name: name,
            mode: mode
        }));
    }
    nameInput.value = '';
});

document.getElementById('lobby-ready-btn').addEventListener('click', () => {
    const isReady = document.getElementById('lobby-ready-btn').textContent === 'ГОТОВ';
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'ready', ready: isReady }));
    }
});

document.getElementById('lobby-leave-btn').addEventListener('click', () => {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'leave_room' }));
    }
});

document.getElementById('refresh-rooms-btn').addEventListener('click', () => {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'get_rooms' }));
    }
});

document.querySelectorAll('#lobby-dbd-roles .role-card').forEach(card => {
    card.addEventListener('click', () => {
        document.querySelectorAll('#lobby-dbd-roles .role-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        const role = card.getAttribute('data-role');
        if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'select_role', role: role }));
        }
    });
});

// Start game engine and connection immediately on load
init3D();
connectToServer();
