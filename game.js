(() => {
  const canvas = document.getElementById('arena');
  const ctx = canvas.getContext('2d');

  // HUD elements
  const scoreVal = document.getElementById('scoreVal');
  const bestVal = document.getElementById('bestVal');
  const levelVal = document.getElementById('levelVal');
  const waveVal = document.getElementById('waveVal');
  const timeVal = document.getElementById('timeVal');
  const coinVal = document.getElementById('coinVal');
  const multiVal = document.getElementById('multiVal');
  const hpBar = document.getElementById('hpBar');
  const dashFill = document.getElementById('dashFill');
  const muteBtn = document.getElementById('muteBtn');
  const pauseBtn = document.getElementById('pauseBtn');

  // Overlays
  const startOverlay = document.getElementById('startOverlay');
  const pauseOverlay = document.getElementById('pauseOverlay');
  const gameOverOverlay = document.getElementById('gameOverOverlay');
  const winOverlay = document.getElementById('winOverlay');
  const startBtn = document.getElementById('startBtn');
  const resumeBtn = document.getElementById('resumeBtn');
  const restartBtn = document.getElementById('restartBtn');
  const nextLevelBtn = document.getElementById('nextLevelBtn');
  const finalScore = document.getElementById('finalScore');
  const finalBest = document.getElementById('finalBest');
  const finalWave = document.getElementById('finalWave');
  const winScore = document.getElementById('winScore');
  const winBest = document.getElementById('winBest');
  const winLevel = document.getElementById('winLevel');

  // Arena logical dimensions (updated on resize)
  let width = 960;
  let height = 560;
  let dpr = 1;
  const WALL_THICKNESS = 10;
  const MIN_ARENA_W = 260;
  const MIN_ARENA_H = 200;
  const SHRINK_RATE_START = 5.0; // px/sec per side at start
  const SHRINK_RATE_MAX = 21.0;  // px/sec per side near timer end
  let shrinkMargin = 0;
  let shrinkSides = { left: 0, right: 0, top: 0, bottom: 0 };
  let sideRates = { left: 1, right: 1, top: 1, bottom: 1 };
  let patternTimer = 2.5;
  let suddenShrinkTimer = 8.0;
  let suddenShrinkActive = 0;
  let currentShrinkRate = SHRINK_RATE_START;
  let shrinkSlowTimer = 0;

  function randomizeShrinkPattern() {
    const keys = ['left', 'right', 'top', 'bottom'];
    const activeCount = Math.random() < 0.4 ? 1 : 2;
    for (const k of keys) sideRates[k] = 0.12;
    for (let i = 0; i < activeCount; i++) {
      const pick = keys[Math.floor(Math.random() * keys.length)];
      sideRates[pick] = rand(1.1, 2.0);
    }
    patternTimer = rand(2.0, 3.8);
  }

  function getMaxShrink() {
    const maxX = Math.max(0, (width - WALL_THICKNESS * 2 - MIN_ARENA_W) / 2);
    const maxY = Math.max(0, (height - WALL_THICKNESS * 2 - MIN_ARENA_H) / 2);
    return Math.min(maxX, maxY);
  }

  function getBounds() {
    return {
      left: WALL_THICKNESS + shrinkSides.left,
      right: width - WALL_THICKNESS - shrinkSides.right,
      top: WALL_THICKNESS + shrinkSides.top,
      bottom: height - WALL_THICKNESS - shrinkSides.bottom
    };
  }

  function constrainPlayerToBounds() {
    const b = getBounds();
    const minX = b.left + player.radius;
    const maxX = b.right - player.radius;
    const minY = b.top + player.radius;
    const maxY = b.bottom - player.radius;
    let hitWall = false;

    if (player.x < minX) {
      player.x = minX;
      if (player.vx < 0) player.vx = 0;
      hitWall = true;
    } else if (player.x > maxX) {
      player.x = maxX;
      if (player.vx > 0) player.vx = 0;
      hitWall = true;
    }

    if (player.y < minY) {
      player.y = minY;
      if (player.vy < 0) player.vy = 0;
      hitWall = true;
    } else if (player.y > maxY) {
      player.y = maxY;
      if (player.vy > 0) player.vy = 0;
      hitWall = true;
    }

    if (hitWall && player.dashTimer > 0) {
      player.dashTimer = 0;
    }
  }

  // Game state
  const STATE = { TITLE: 'title', PLAYING: 'playing', PAUSED: 'paused', OVER: 'over', WIN: 'win' };
  const SURVIVAL_DURATION = 45; // seconds (final strict countdown)
  let level = 1;
  let coinGoal = 12;
  let gameState = STATE.TITLE;
  let timeLeft = SURVIVAL_DURATION;
  let coinsCollected = 0;
  let obstacles = [];

  const STORAGE_KEY = 'core_guard_best_v1';
  let bestScore = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10) || 0;
  bestVal.textContent = bestScore;

  // Audio (Web Audio synth, zero external assets)
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => { });
    }
  }

  function playTone(freq, duration, type = 'triangle', volume = 0.08, endFreq = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  // Input state
  const keys = new Set();
  const mouse = { x: 0, y: 0, down: false, active: false };

  // Entities
  const player = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    radius: 16,
    angle: -Math.PI / 2,
    speed: 310,
    accel: 18,
    friction: 14,
    hp: 3,
    maxHp: 3,
    shield: false,
    invuln: 0,
    fireTimer: 0,
    fireRate: 0.14,
    rapidTimer: 0,
    speedBoostTimer: 0,
    dashCooldown: 0,
    dashMaxCooldown: 1.6,
    dashTimer: 0,
    dashDirX: 0,
    dashDirY: 0,
    trail: []
  };

  let bullets = [];
  let enemies = [];
  let particles = [];
  let popups = [];
  let pickups = [];
  let coins = [];
  let hazards = [];
  let rings = [];
  let boss = null;
  let bossSpawned = false;
  let bossShots = [];
  let safeZone = { x: 0, y: 0, radius: 68, life: 6.5, maxLife: 6.5 };
  let spinner = { angle: 0, innerR: 48, length: 170, speed: 0.95 };

  let score = 0;
  let wave = 1;
  let combo = 0;
  let comboTimer = 0;
  let multi = 1;
  let elapsed = 0;
  let spawnTimer = 0.8;
  let coinSpawnTimer = 2.0;
  let shake = 0;

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(320, Math.floor(rect.width));
    height = Math.max(240, Math.floor(rect.height));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (gameState === STATE.TITLE) {
      player.x = width / 2;
      player.y = height / 2;
      mouse.x = width / 2 + 120;
      mouse.y = height / 2;
    } else {
      constrainPlayerToObstacles();
      constrainPlayerToBounds();
    }
  }

  function generateObstacles() {
    obstacles = [];
    const cx = width / 2;
    const cy = height / 2;
    const wallT = 18;

    const addRect = (x, y, w, h, shift = null) => {
      const rx = Math.round(x - w / 2);
      const ry = Math.round(y - h / 2);
      obstacles.push({
        x: rx,
        y: ry,
        baseX: rx,
        baseY: ry,
        w: Math.round(w),
        h: Math.round(h),
        shifting: Boolean(shift),
        shiftAxis: shift ? shift.axis : null,
        shiftAmp: shift ? shift.amp : 0,
        shiftSpeed: shift ? shift.speed : 0,
        shiftPhase: shift ? shift.phase : 0
      });
    };

    // Inner corridor walls creating narrow top/bottom and left/right passages around center
    const hGap = Math.min(width * 0.19, 175);
    const vGap = Math.min(height * 0.22, 125);
    const segW = Math.min(width * 0.14, 120);
    const segH = Math.min(height * 0.16, 86);

    // Left & right horizontal divider walls (shift vertically)
    addRect(cx - hGap - segW * 0.5, cy, segW, wallT, { axis: 'y', amp: 52, speed: 1.15, phase: 0 });
    addRect(cx + hGap + segW * 0.5, cy, segW, wallT, { axis: 'y', amp: 52, speed: 1.15, phase: Math.PI });

    // Top & bottom vertical bastion walls (shift horizontally to widen/narrow gates)
    addRect(cx - 110, cy - vGap - segH * 0.35, wallT, segH * 0.7, { axis: 'x', amp: 36, speed: 1.3, phase: 0 });
    addRect(cx + 110, cy - vGap - segH * 0.35, wallT, segH * 0.7, { axis: 'x', amp: 36, speed: 1.3, phase: Math.PI });
    addRect(cx - 110, cy + vGap + segH * 0.35, wallT, segH * 0.7, { axis: 'x', amp: 36, speed: 1.3, phase: Math.PI });
    addRect(cx + 110, cy + vGap + segH * 0.35, wallT, segH * 0.7, { axis: 'x', amp: 36, speed: 1.3, phase: 0 });

    // Four strategic moving corner blocks
    const ox = Math.min(width * 0.28, 250);
    const oy = Math.min(height * 0.26, 145);
    addRect(cx - ox, cy - oy, 48, 48, { axis: 'x', amp: 34, speed: 0.9, phase: 0.4 });
    addRect(cx + ox, cy - oy, 48, 48, { axis: 'x', amp: 34, speed: 0.9, phase: Math.PI + 0.4 });
    addRect(cx - ox, cy + oy, 48, 48, { axis: 'y', amp: 28, speed: 1.0, phase: 1.2 });
    addRect(cx + ox, cy + oy, 48, 48, { axis: 'y', amp: 28, speed: 1.0, phase: Math.PI + 1.2 });
  }

  function resolveCircleRect(entity, rect) {
    const closestX = clamp(entity.x, rect.x, rect.x + rect.w);
    const closestY = clamp(entity.y, rect.y, rect.y + rect.h);
    const dx = entity.x - closestX;
    const dy = entity.y - closestY;
    const distSq = dx * dx + dy * dy;
    const r = entity.radius;

    if (distSq >= r * r) return false;

    const dist = Math.sqrt(distSq);
    if (dist > 0.0001) {
      const overlap = r - dist;
      const nx = dx / dist;
      const ny = dy / dist;
      entity.x += nx * overlap;
      entity.y += ny * overlap;
      if (entity === player) {
        if (Math.abs(nx) > Math.abs(ny)) player.vx = 0;
        else player.vy = 0;
      }
    } else {
      // Center is inside the rect; push out along shortest axis
      const leftPen = entity.x - rect.x;
      const rightPen = rect.x + rect.w - entity.x;
      const topPen = entity.y - rect.y;
      const bottomPen = rect.y + rect.h - entity.y;
      const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
      if (minPen === leftPen) entity.x = rect.x - r;
      else if (minPen === rightPen) entity.x = rect.x + rect.w + r;
      else if (minPen === topPen) entity.y = rect.y - r;
      else entity.y = rect.y + rect.h + r;
    }
    return true;
  }

  function constrainPlayerToObstacles() {
    let hit = false;
    for (const obs of obstacles) {
      if (resolveCircleRect(player, obs)) {
        hit = true;
        damagePlayer();
      }
    }
    if (hit && player.dashTimer > 0) player.dashTimer = 0;
  }

  function pointInObstacle(x, y, pad = 0) {
    for (const obs of obstacles) {
      if (
        x >= obs.x - pad &&
        x <= obs.x + obs.w + pad &&
        y >= obs.y - pad &&
        y <= obs.y + obs.h + pad
      ) {
        return true;
      }
    }
    return false;
  }

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function rand(min, max) {
    return Math.random() * (max - min) + min;
  }

  function resetGame(targetLevel = 1) {
    level = targetLevel;
    coinGoal = 12 + (level - 1) * 2;
    if (level === 1) score = 0;
    wave = 1;
    combo = 0;
    comboTimer = 0;
    multi = 1;
    elapsed = 0;
    timeLeft = SURVIVAL_DURATION;
    coinsCollected = 0;
    spawnTimer = 0.6;
    coinSpawnTimer = 1.6;
    shake = 0;
    shrinkMargin = 0;
    shrinkSides = { left: 0, right: 0, top: 0, bottom: 0 };
    randomizeShrinkPattern();
    suddenShrinkTimer = rand(6.5, 10.0);
    suddenShrinkActive = 0;
    currentShrinkRate = SHRINK_RATE_START;
    shrinkSlowTimer = 0;
    generateObstacles();

    bullets = [];
    enemies = [];
    particles = [];
    popups = [];
    pickups = [];
    coins = [];
    hazards = [];
    rings = [];
    boss = null;
    bossSpawned = false;
    bossShots = [];
    initHazards();
    relocateSafeZone();
    spinner.angle = 0;

    // Always position player at the exact center of the arena
    player.x = width / 2;
    player.y = height / 2;
    player.vx = 0;
    player.vy = 0;
    player.angle = -Math.PI / 2;
    player.hp = player.maxHp;
    player.shield = false;
    player.invuln = 0.8;
    player.fireTimer = 0;
    player.rapidTimer = 0;
    player.speedBoostTimer = 0;
    player.dashCooldown = 0;
    player.dashTimer = 0;
    player.trail = [];

    updateHUD();
  }

  function updateHUD() {
    scoreVal.textContent = Math.floor(score).toLocaleString();
    bestVal.textContent = Math.floor(bestScore).toLocaleString();
    levelVal.textContent = level;
    waveVal.textContent = wave;
    timeVal.textContent = Math.max(0, timeLeft).toFixed(1);
    coinVal.textContent = `${coinsCollected}/${coinGoal}`;
    multiVal.textContent = `x${multi}`;

    hpBar.innerHTML = '';
    for (let i = 0; i < player.maxHp; i++) {
      const pip = document.createElement('div');
      pip.className = 'hp-pip' + (i < player.hp ? ' full' : '');
      hpBar.appendChild(pip);
    }
    if (player.shield) {
      const shieldPip = document.createElement('div');
      shieldPip.className = 'hp-pip shield';
      shieldPip.title = 'Shield Active';
      hpBar.appendChild(shieldPip);
    }

    const dashReady = 1 - clamp(player.dashCooldown / player.dashMaxCooldown, 0, 1);
    dashFill.style.width = `${dashReady * 100}%`;
  }

  function startGame(targetLevel = 1) {
    ensureAudio();
    resetGame(targetLevel);
    gameState = STATE.PLAYING;
    startOverlay.classList.add('hidden');
    pauseOverlay.classList.add('hidden');
    gameOverOverlay.classList.add('hidden');
    winOverlay.classList.add('hidden');
    playTone(440, 0.14, 'triangle', 0.08, 660);
  }

  function togglePause() {
    if (gameState === STATE.PLAYING) {
      gameState = STATE.PAUSED;
      pauseOverlay.classList.remove('hidden');
    } else if (gameState === STATE.PAUSED) {
      gameState = STATE.PLAYING;
      pauseOverlay.classList.add('hidden');
    }
  }

  function endGame() {
    gameState = STATE.OVER;
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }
    finalScore.textContent = score.toLocaleString();
    finalBest.textContent = bestScore.toLocaleString();
    finalWave.textContent = wave;
    updateHUD();
    gameOverOverlay.classList.remove('hidden');
    playTone(220, 0.35, 'sawtooth', 0.09, 65);
  }

  function winGame() {
    gameState = STATE.WIN;
    const timeBonus = Math.floor(timeLeft * 20);
    score = Math.floor(score) + timeBonus;
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
    }
    winScore.textContent = score.toLocaleString();
    winBest.textContent = bestScore.toLocaleString();
    winLevel.textContent = level;
    updateHUD();
    winOverlay.classList.remove('hidden');
    playTone(523.25, 0.16, 'triangle', 0.08, 659.25);
    setTimeout(() => playTone(659.25, 0.22, 'triangle', 0.08, 783.99), 140);
  }

  function spawnParticles(x, y, color, count = 10, speedMin = 60, speedMax = 220, life = 0.45) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = rand(speedMin, speedMax);
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: rand(2, 4.5),
        color,
        life: rand(life * 0.6, life),
        maxLife: life
      });
    }
  }

  function spawnPopup(x, y, text, color = '#ffffff') {
    popups.push({ x, y, text, color, life: 0.75, maxLife: 0.75 });
  }

  function spawnEnemy() {
    const b = getBounds();
    const pad = 18;
    const left = b.left + pad;
    const right = Math.max(left, b.right - pad);
    const top = b.top + pad;
    const bottom = Math.max(top, b.bottom - pad);
    const edge = Math.floor(Math.random() * 4);
    let x, y;
    if (edge === 0) { x = rand(left, right); y = top; }
    else if (edge === 1) { x = right; y = rand(top, bottom); }
    else if (edge === 2) { x = rand(left, right); y = bottom; }
    else { x = left; y = rand(top, bottom); }

    const roll = Math.random();
    let type = 'chaser';
    if (wave >= 1 && roll > 0.55) type = 'flanker';
    if (wave >= 2 && roll > 0.75) type = 'sprinter';
    if (wave >= 3 && roll > 0.88) type = 'tank';

    const specs = {
      chaser: { radius: 14, hp: 1, speed: 100 + wave * 6, color: '#ff4f5e', points: 10 },
      flanker: { radius: 13, hp: 1, speed: 118 + wave * 6, color: '#a855f7', points: 18 },
      sprinter: { radius: 11, hp: 1, speed: 162 + wave * 8, color: '#ffc845', points: 15 },
      tank: { radius: 22, hp: 4, speed: 68 + wave * 4, color: '#ff3e9e', points: 35 }
    };
    const s = specs[type];

    enemies.push({
      type,
      x, y,
      radius: s.radius,
      hp: s.hp,
      maxHp: s.hp,
      speed: s.speed,
      color: s.color,
      points: s.points,
      spawnTimer: 0.55,
      hitFlash: 0,
      angle: 0,
      phase: Math.random() * Math.PI * 2,
      orbitDir: Math.random() < 0.5 ? 1 : -1
    });
  }

  function spawnPickup(x, y) {
    if (Math.random() > 0.10) return;
    const r = Math.random();
    const kind = r < 0.24 ? 'speed' : r < 0.48 ? 'shield' : r < 0.72 ? 'slow' : r < 0.88 ? 'rapid' : 'wave';
    pickups.push({
      x, y, kind,
      radius: 12,
      life: 9
    });
  }

  function spawnBoss() {
    bossSpawned = true;
    const b = getBounds();
    boss = {
      x: (b.left + b.right) / 2,
      y: b.top + 54,
      vx: 0,
      vy: 0,
      radius: 30,
      hp: 24 + (level - 1) * 6,
      maxHp: 24 + (level - 1) * 6,
      hitFlash: 0,
      attackTimer: 1.6,
      patternIdx: 0,
      chargeTimer: 0,
      angle: Math.PI / 2
    };
    spawnPopup(boss.x, boss.y + 48, 'BOSS INCOMING!', '#ff3e9e');
    rings.push({ x: boss.x, y: boss.y, r: 20, maxR: 180, color: '#ff3e9e', life: 0.55 });
    playTone(130, 0.35, 'sawtooth', 0.09, 65);
  }

  function relocateSafeZone() {
    const b = getBounds();
    const pad = 74;
    const minX = b.left + pad;
    const maxX = b.right - pad;
    const minY = b.top + pad;
    const maxY = b.bottom - pad;
    const x = maxX > minX ? rand(minX, maxX) : (b.left + b.right) / 2;
    const y = maxY > minY ? rand(minY, maxY) : (b.top + b.bottom) / 2;
    safeZone = {
      x, y,
      radius: 62,
      life: 5.0,
      maxLife: 5.0,
      vx: rand(-38, 38),
      vy: rand(-38, 38)
    };
  }

  function pointToSegmentDist(px, py, x1, y1, x2, y2) {
    const vx = x2 - x1;
    const vy = y2 - y1;
    const lenSq = vx * vx + vy * vy || 1;
    const t = clamp(((px - x1) * vx + (py - y1) * vy) / lenSq, 0, 1);
    const cx = x1 + t * vx;
    const cy = y1 + t * vy;
    return Math.hypot(px - cx, py - cy);
  }

  function initHazards() {
    hazards = [];
    const b = getBounds();
    const configs = [
      { x: b.left + 80, y: b.top + 80, vx: 225, vy: 180 },
      { x: b.right - 80, y: b.bottom - 80, vx: -210, vy: -195 },
      { x: b.right - 80, y: b.top + 80, vx: -190, vy: 215 }
    ];
    for (const c of configs) {
      hazards.push({
        x: c.x,
        y: c.y,
        vx: c.vx,
        vy: c.vy,
        radius: 13,
        rot: 0
      });
    }
  }

  function spawnCoin() {
    if (coins.length >= 4) return;
    const b = getBounds();
    const pad = 24;
    const minX = b.left + pad;
    const maxX = b.right - pad;
    const minY = b.top + pad;
    const maxY = b.bottom - pad;
    if (maxX <= minX || maxY <= minY) return;

    for (let attempt = 0; attempt < 15; attempt++) {
      const x = rand(minX, maxX);
      const y = rand(minY, maxY);
      if (!pointInObstacle(x, y, 18) && Math.hypot(x - player.x, y - player.y) > 48) {
        coins.push({
          x,
          y,
          radius: 10,
          value: 50,
          life: 10
        });
        return;
      }
    }
  }

  function fireBullet() {
    const speed = 640;
    const spread = player.rapidTimer > 0 ? rand(-0.08, 0.08) : 0;
    const a = player.angle + spread;
    const muzzleX = player.x + Math.cos(a) * (player.radius + 6);
    const muzzleY = player.y + Math.sin(a) * (player.radius + 6);

    bullets.push({
      x: muzzleX,
      y: muzzleY,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      radius: 4.5,
      color: player.rapidTimer > 0 ? '#7bff6e' : '#38e8ff',
      life: 1.5
    });

    spawnParticles(muzzleX, muzzleY, player.rapidTimer > 0 ? '#7bff6e' : '#38e8ff', 2, 40, 120, 0.18);
    playTone(player.rapidTimer > 0 ? 780 : 620, 0.06, 'square', 0.035, 320);
  }

  function triggerDash() {
    if (player.dashCooldown > 0 || player.dashTimer > 0) return;
    let dx = 0, dy = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;

    if (dx === 0 && dy === 0) {
      dx = Math.cos(player.angle);
      dy = Math.sin(player.angle);
    } else {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
    }

    player.dashDirX = dx;
    player.dashDirY = dy;
    player.dashTimer = 0.16;
    player.dashCooldown = player.dashMaxCooldown;
    player.invuln = Math.max(player.invuln, 0.24);
    spawnParticles(player.x, player.y, '#38e8ff', 10, 60, 180, 0.28);
    playTone(300, 0.12, 'sine', 0.06, 620);
  }

  function damagePlayer() {
    if (player.invuln > 0) return;
    if (player.shield) {
      player.shield = false;
      player.invuln = 0.9;
      shake = 8;
      rings.push({ x: player.x, y: player.y, r: 16, maxR: 120, color: '#ffc845', life: 0.35 });
      spawnParticles(player.x, player.y, '#ffc845', 18, 90, 260, 0.45);
      playTone(500, 0.18, 'triangle', 0.08, 180);
      updateHUD();
      return;
    }

    player.hp -= 1;
    player.invuln = 1.1;
    combo = 0;
    multi = 1;
    shake = 12;
    spawnParticles(player.x, player.y, '#ff4f5e', 20, 80, 260, 0.5);
    playTone(170, 0.22, 'sawtooth', 0.09, 70);
    updateHUD();

    if (player.hp <= 0) {
      endGame();
    }
  }

  function update(dt) {
    if (gameState !== STATE.PLAYING) {
      // Gentle idle animation for background arena
      player.angle = Math.sin(performance.now() * 0.001) * 0.4 - Math.PI / 2;
      return;
    }

    elapsed += dt;
    timeLeft = Math.max(0, SURVIVAL_DURATION - elapsed);
    if (timeLeft <= 0) {
      if (coinsCollected >= coinGoal) winGame();
      else endGame();
      return;
    }
    // Shifting stage geometry
    for (const obs of obstacles) {
      if (!obs.shifting) continue;
      const offset = Math.sin(elapsed * obs.shiftSpeed + obs.shiftPhase) * obs.shiftAmp;
      if (obs.shiftAxis === 'x') obs.x = obs.baseX + offset;
      else if (obs.shiftAxis === 'y') obs.y = obs.baseY + offset;
    }

    // Random per-side arena shrinking, accelerating as the timer progresses
    const progress = clamp(elapsed / SURVIVAL_DURATION, 0, 1);
    const baseShrinkRate = SHRINK_RATE_START + (SHRINK_RATE_MAX - SHRINK_RATE_START) * progress;
    currentShrinkRate = shrinkSlowTimer > 0 ? baseShrinkRate * 0.25 : baseShrinkRate;

    // Occasional sudden shrinking event (all 4 sides surge inward!)
    suddenShrinkTimer -= dt;
    if (suddenShrinkTimer <= 0) {
      suddenShrinkActive = 0.9;
      suddenShrinkTimer = rand(7.0, 11.0);
      shake = Math.max(shake, 10);
      spawnPopup(width / 2, height / 2 - 64, 'SUDDEN SHRINK!', '#ff4f5e');
      playTone(180, 0.28, 'sawtooth', 0.08, 95);
    }

    let surgeMult = 1;
    if (suddenShrinkActive > 0) {
      suddenShrinkActive -= dt;
      surgeMult = 3.2;
    }

    patternTimer -= dt;
    if (patternTimer <= 0) {
      randomizeShrinkPattern();
    }

    const availW = width - WALL_THICKNESS * 2 - shrinkSides.left - shrinkSides.right;
    const availH = height - WALL_THICKNESS * 2 - shrinkSides.top - shrinkSides.bottom;

    if (availW > MIN_ARENA_W) {
      const rateL = suddenShrinkActive > 0 ? currentShrinkRate * surgeMult : currentShrinkRate * sideRates.left;
      const rateR = suddenShrinkActive > 0 ? currentShrinkRate * surgeMult : currentShrinkRate * sideRates.right;
      const addL = Math.min((availW - MIN_ARENA_W), rateL * dt);
      shrinkSides.left += addL;
      const remW = Math.max(0, availW - addL - MIN_ARENA_W);
      shrinkSides.right += Math.min(remW, rateR * dt);
    }
    if (availH > MIN_ARENA_H) {
      const rateT = suddenShrinkActive > 0 ? currentShrinkRate * surgeMult : currentShrinkRate * sideRates.top;
      const rateB = suddenShrinkActive > 0 ? currentShrinkRate * surgeMult : currentShrinkRate * sideRates.bottom;
      const addT = Math.min((availH - MIN_ARENA_H), rateT * dt);
      shrinkSides.top += addT;
      const remH = Math.max(0, availH - addT - MIN_ARENA_H);
      shrinkSides.bottom += Math.min(remH, rateB * dt);
    }
    shrinkMargin = Math.max(shrinkSides.left, shrinkSides.right, shrinkSides.top, shrinkSides.bottom);
    const newWave = 1 + Math.floor(elapsed / 18);
    if (newWave > wave) {
      wave = newWave;
      spawnPopup(width / 2, height / 2 - 48, `WAVE ${wave}`, '#38e8ff');
      rings.push({ x: player.x, y: player.y, r: 20, maxR: 260, color: '#38e8ff', life: 0.55 });
      playTone(520, 0.2, 'triangle', 0.07, 880);
    }

    if (shake > 0) shake = Math.max(0, shake - dt * 36);
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);
    if (player.rapidTimer > 0) player.rapidTimer = Math.max(0, player.rapidTimer - dt);
    if (player.speedBoostTimer > 0) player.speedBoostTimer = Math.max(0, player.speedBoostTimer - dt);
    if (shrinkSlowTimer > 0) shrinkSlowTimer = Math.max(0, shrinkSlowTimer - dt);
    if (player.dashCooldown > 0) player.dashCooldown = Math.max(0, player.dashCooldown - dt);

    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) {
        combo = 0;
        multi = 1;
      }
    }

    // Smooth four-directional player movement
    if (player.dashTimer > 0) {
      player.dashTimer -= dt;
      const dashSpeed = 760;
      player.vx = player.dashDirX * dashSpeed;
      player.vy = player.dashDirY * dashSpeed;
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      player.trail.push({ x: player.x, y: player.y, life: 0.22 });
    } else {
      let ix = 0, iy = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;

      if (ix !== 0 || iy !== 0) {
        const len = Math.hypot(ix, iy);
        ix /= len;
        iy /= len;
      }

      const moveSpeed = player.speedBoostTimer > 0 ? player.speed * 1.55 : player.speed;
      const targetVx = ix * moveSpeed;
      const targetVy = iy * moveSpeed;
      const rate = (ix !== 0 || iy !== 0) ? player.accel : player.friction;
      const blend = 1 - Math.exp(-rate * dt);

      player.vx += (targetVx - player.vx) * blend;
      player.vy += (targetVy - player.vy) * blend;

      if (Math.hypot(player.vx, player.vy) < 1) {
        player.vx = 0;
        player.vy = 0;
      }

      player.x += player.vx * dt;
      player.y += player.vy * dt;

      if (!mouse.active && (ix !== 0 || iy !== 0)) {
        player.angle = Math.atan2(iy, ix);
      }
    }

    constrainPlayerToObstacles();
    constrainPlayerToBounds();

    // Aiming
    if (mouse.active) {
      player.angle = Math.atan2(mouse.y - player.y, mouse.x - player.x);
    }

    // Firing
    player.fireTimer -= dt;
    const wantFire = mouse.down || keys.has('Space');
    if (wantFire && player.fireTimer <= 0) {
      fireBullet();
      player.fireTimer = player.rapidTimer > 0 ? player.fireRate * 0.48 : player.fireRate;
    }

    // Spawn enemies
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      const count = wave >= 5 ? 2 : 1;
      for (let i = 0; i < count; i++) spawnEnemy();
      spawnTimer = Math.max(0.32, 1.35 - wave * 0.09);
    }

    // Spawn collectible energy coins
    coinSpawnTimer -= dt;
    if (coinSpawnTimer <= 0) {
      spawnCoin();
      coinSpawnTimer = rand(2.6, 4.2);
    }

    // Update dash trail
    for (let i = player.trail.length - 1; i >= 0; i--) {
      player.trail[i].life -= dt;
      if (player.trail[i].life <= 0) player.trail.splice(i, 1);
    }

    // Update bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -10 || b.x > width + 10 || b.y < -10 || b.y > height + 10) {
        bullets.splice(i, 1);
      } else if (pointInObstacle(b.x, b.y, b.radius)) {
        spawnParticles(b.x, b.y, b.color, 3, 30, 100, 0.16);
        bullets.splice(i, 1);
      }
    }

    // Update enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.spawnTimer > 0) {
        e.spawnTimer -= dt;
        continue;
      }
      if (e.hitFlash > 0) e.hitFlash -= dt;

      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = dx / dist;
      const ny = dy / dist;
      let mx = nx;
      let my = ny;

      if (e.type === 'flanker') {
        // Surround pattern: curve tangentially around the player to cut off escapes
        const tangentX = -ny * e.orbitDir;
        const tangentY = nx * e.orbitDir;
        const orbitWeight = dist > 110 ? 0.85 : 0.35;
        mx = nx * (1 - orbitWeight * 0.45) + tangentX * orbitWeight;
        my = ny * (1 - orbitWeight * 0.45) + tangentY * orbitWeight;
        const mLen = Math.hypot(mx, my) || 1;
        mx /= mLen;
        my /= mLen;
      } else if (e.type === 'sprinter') {
        // Zigzag weaving pursuit
        const waveOffset = Math.sin(elapsed * 7 + e.phase) * 0.65;
        mx = nx + -ny * waveOffset;
        my = ny + nx * waveOffset;
        const mLen = Math.hypot(mx, my) || 1;
        mx /= mLen;
        my /= mLen;
      }

      e.angle = Math.atan2(my, mx);
      e.x += mx * e.speed * dt;
      e.y += my * e.speed * dt;
      for (const obs of obstacles) {
        if (resolveCircleRect(e, obs)) {
          // Slide tangentially around the obstacle so enemies never get stuck behind walls
          const slideDir = e.orbitDir || 1;
          e.x += (-my * slideDir) * e.speed * 0.75 * dt;
          e.y += (mx * slideDir) * e.speed * 0.75 * dt;
          resolveCircleRect(e, obs);
        }
      }

      // Bullet collisions
      let killed = false;
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (Math.hypot(b.x - e.x, b.y - e.y) < e.radius + b.radius) {
          bullets.splice(j, 1);
          e.hp -= 1;
          e.hitFlash = 0.08;
          spawnParticles(b.x, b.y, e.color, 4, 40, 140, 0.2);
          if (e.hp <= 0) {
            killed = true;
            combo += 1;
            comboTimer = 2.8;
            multi = Math.min(8, 1 + Math.floor(combo / 4));
            const pts = e.points * multi;
            score += pts;
            if (score > bestScore) bestScore = score;
            shake = Math.max(shake, e.type === 'tank' ? 7 : 3);
            spawnParticles(e.x, e.y, e.color, e.type === 'tank' ? 18 : 10, 60, 230, 0.42);
            spawnPopup(e.x, e.y - 10, `+${pts}`, e.color);
            spawnPickup(e.x, e.y);
            playTone(e.type === 'tank' ? 150 : 280, 0.09, 'triangle', 0.05, 90);
            break;
          } else {
            playTone(360, 0.05, 'square', 0.025, 240);
          }
        }
      }

      if (killed) {
        enemies.splice(i, 1);
        continue;
      }

      // Player collision
      if (Math.hypot(player.x - e.x, player.y - e.y) < player.radius + e.radius - 2) {
        enemies.splice(i, 1);
        damagePlayer();
      }
    }

    // Final boss spawn & multi-pattern AI (scales faster as arena shrinks)
    if (!bossSpawned && elapsed >= 12) {
      spawnBoss();
    }
    if (boss) {
      const shrinkScale = 1 + clamp(shrinkMargin / 180, 0, 1.2);
      if (boss.hitFlash > 0) boss.hitFlash -= dt;

      const bdx = player.x - boss.x;
      const bdy = player.y - boss.y;
      const bdist = Math.hypot(bdx, bdy) || 1;
      boss.angle = Math.atan2(bdy, bdx);

      if (boss.chargeTimer > 0) {
        boss.chargeTimer -= dt;
        boss.x += boss.vx * dt;
        boss.y += boss.vy * dt;
      } else {
        // Gentle strafe/approach
        boss.x += (bdx / bdist) * 52 * dt;
        boss.y += (bdy / bdist) * 52 * dt;
      }

      const bb = getBounds();
      boss.x = clamp(boss.x, bb.left + boss.radius, bb.right - boss.radius);
      boss.y = clamp(boss.y, bb.top + boss.radius, bb.bottom - boss.radius);

      boss.attackTimer -= dt * shrinkScale;
      if (boss.attackTimer <= 0) {
        const pattern = boss.patternIdx % 3;
        boss.patternIdx += 1;
        if (pattern === 0) {
          // Radial Nova
          const count = shrinkMargin > 80 ? 12 : 8;
          for (let k = 0; k < count; k++) {
            const a = (Math.PI * 2 / count) * k + boss.angle * 0.2;
            bossShots.push({
              x: boss.x, y: boss.y,
              vx: Math.cos(a) * 230,
              vy: Math.sin(a) * 230,
              radius: 6,
              life: 3.5
            });
          }
          playTone(240, 0.16, 'square', 0.05, 140);
          boss.attackTimer = 2.4;
        } else if (pattern === 1) {
          // Aimed 3-shot spread
          for (const offset of [-0.22, 0, 0.22]) {
            const a = boss.angle + offset;
            bossShots.push({
              x: boss.x + Math.cos(a) * boss.radius,
              y: boss.y + Math.sin(a) * boss.radius,
              vx: Math.cos(a) * 320,
              vy: Math.sin(a) * 320,
              radius: 6,
              life: 3.0
            });
          }
          playTone(320, 0.12, 'sawtooth', 0.05, 180);
          boss.attackTimer = 2.0;
        } else {
          // Dash Charge toward player
          boss.vx = (bdx / bdist) * 330;
          boss.vy = (bdy / bdist) * 330;
          boss.chargeTimer = 0.55;
          spawnParticles(boss.x, boss.y, '#ff3e9e', 10, 60, 180, 0.3);
          playTone(170, 0.2, 'sawtooth', 0.07, 90);
          boss.attackTimer = 2.2;
        }
      }

      // Bullet vs Boss collisions
      for (let j = bullets.length - 1; j >= 0; j--) {
        const bu = bullets[j];
        if (Math.hypot(bu.x - boss.x, bu.y - boss.y) < boss.radius + bu.radius) {
          bullets.splice(j, 1);
          boss.hp -= 1;
          boss.hitFlash = 0.08;
          spawnParticles(bu.x, bu.y, '#ff3e9e', 4, 40, 140, 0.2);
          if (boss.hp <= 0) {
            const pts = 500 * multi;
            score += pts;
            if (score > bestScore) bestScore = Math.floor(score);
            shake = 14;
            rings.push({ x: boss.x, y: boss.y, r: 24, maxR: 260, color: '#ff3e9e', life: 0.6 });
            spawnParticles(boss.x, boss.y, '#ff3e9e', 30, 90, 320, 0.65);
            spawnPopup(boss.x, boss.y, `BOSS +${pts}`, '#ff3e9e');
            playTone(440, 0.28, 'triangle', 0.09, 880);
            boss = null;
            break;
          }
        }
      }

      // Player vs Boss collision
      if (boss && Math.hypot(player.x - boss.x, player.y - boss.y) < player.radius + boss.radius - 2) {
        damagePlayer();
      }
    }

    // Update boss projectiles
    const bsb = getBounds();
    for (let i = bossShots.length - 1; i >= 0; i--) {
      const s = bossShots[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.life -= dt;
      if (s.life <= 0 || s.x < bsb.left || s.x > bsb.right || s.y < bsb.top || s.y > bsb.bottom || pointInObstacle(s.x, s.y, s.radius)) {
        bossShots.splice(i, 1);
        continue;
      }
      if (Math.hypot(player.x - s.x, player.y - s.y) < player.radius + s.radius) {
        bossShots.splice(i, 1);
        damagePlayer();
      }
    }

    // Update disappearing & drifting safe zone
    safeZone.life -= dt;
    if (safeZone.life <= 0) {
      relocateSafeZone();
    } else {
      const szb = getBounds();
      safeZone.x += (safeZone.vx || 0) * dt;
      safeZone.y += (safeZone.vy || 0) * dt;
      if (safeZone.x - safeZone.radius < szb.left || safeZone.x + safeZone.radius > szb.right) {
        safeZone.vx = -(safeZone.vx || 0);
        safeZone.x = clamp(safeZone.x, szb.left + safeZone.radius, szb.right - safeZone.radius);
      }
      if (safeZone.y - safeZone.radius < szb.top || safeZone.y + safeZone.radius > szb.bottom) {
        safeZone.vy = -(safeZone.vy || 0);
        safeZone.y = clamp(safeZone.y, szb.top + safeZone.radius, szb.bottom - safeZone.radius);
      }
      if (Math.hypot(player.x - safeZone.x, player.y - safeZone.y) < safeZone.radius) {
        score += 10 * dt;
        if (score > bestScore) bestScore = Math.floor(score);
      }
    }

    // Update rotating hazard beam
    spinner.angle += spinner.speed * dt;
    const scx = width / 2;
    const scy = height / 2;
    const cosA = Math.cos(spinner.angle);
    const sinA = Math.sin(spinner.angle);
    const hitArm1 = pointToSegmentDist(
      player.x, player.y,
      scx + cosA * spinner.innerR, scy + sinA * spinner.innerR,
      scx + cosA * spinner.length, scy + sinA * spinner.length
    );
    const hitArm2 = pointToSegmentDist(
      player.x, player.y,
      scx - cosA * spinner.innerR, scy - sinA * spinner.innerR,
      scx - cosA * spinner.length, scy - sinA * spinner.length
    );
    if (hitArm1 < player.radius + 4 || hitArm2 < player.radius + 4) {
      damagePlayer();
    }

    // Update moving hazards
    const hb = getBounds();
    for (const h of hazards) {
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.rot += dt * 4.5;

      // Bounce off shrinking arena walls
      if (h.x - h.radius < hb.left) {
        h.x = hb.left + h.radius;
        h.vx = Math.abs(h.vx);
      } else if (h.x + h.radius > hb.right) {
        h.x = hb.right - h.radius;
        h.vx = -Math.abs(h.vx);
      }
      if (h.y - h.radius < hb.top) {
        h.y = hb.top + h.radius;
        h.vy = Math.abs(h.vy);
      } else if (h.y + h.radius > hb.bottom) {
        h.y = hb.bottom - h.radius;
        h.vy = -Math.abs(h.vy);
      }

      // Bounce off stationary obstacles
      for (const obs of obstacles) {
        const closestX = clamp(h.x, obs.x, obs.x + obs.w);
        const closestY = clamp(h.y, obs.y, obs.y + obs.h);
        const dx = h.x - closestX;
        const dy = h.y - closestY;
        if (dx * dx + dy * dy < h.radius * h.radius) {
          if (Math.abs(dx) > Math.abs(dy)) h.vx = -h.vx;
          else h.vy = -h.vy;
          resolveCircleRect(h, obs);
        }
      }

      // Player collision
      if (Math.hypot(player.x - h.x, player.y - h.y) < player.radius + h.radius - 2) {
        const nx = (h.x - player.x) || 1;
        const ny = (h.y - player.y) || 0;
        const len = Math.hypot(nx, ny);
        const speed = Math.hypot(h.vx, h.vy) || 180;
        h.vx = (nx / len) * speed;
        h.vy = (ny / len) * speed;
        damagePlayer();
      }
    }

    // Update collectible energy coins
    const cb = getBounds();
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      c.life -= dt;
      const outOfBounds = c.x < cb.left + c.radius || c.x > cb.right - c.radius || c.y < cb.top + c.radius || c.y > cb.bottom - c.radius;
      if (c.life <= 0 || outOfBounds) {
        coins.splice(i, 1);
        continue;
      }
      if (Math.hypot(player.x - c.x, player.y - c.y) < player.radius + c.radius + 4) {
        const pts = c.value * multi;
        score += pts;
        coinsCollected += 1;
        if (score > bestScore) bestScore = score;
        spawnParticles(c.x, c.y, '#ffc845', 10, 50, 170, 0.35);
        spawnPopup(c.x, c.y - 8, `+${pts}`, '#ffc845');
        playTone(760, 0.08, 'sine', 0.06, 1120);
        coins.splice(i, 1);
        if (coinsCollected >= coinGoal) {
          winGame();
          return;
        }
      }
    }

    // Update pickups
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.life -= dt;
      if (p.life <= 0) {
        pickups.splice(i, 1);
        continue;
      }
      if (Math.hypot(player.x - p.x, player.y - p.y) < player.radius + p.radius + 4) {
        if (p.kind === 'rapid') {
          player.rapidTimer = 6;
          spawnPopup(p.x, p.y, 'RAPID FIRE', '#7bff6e');
        } else if (p.kind === 'speed') {
          player.speedBoostTimer = 6;
          spawnPopup(p.x, p.y, 'SPEED BOOST', '#00e5ff');
        } else if (p.kind === 'slow') {
          shrinkSlowTimer = 6;
          spawnPopup(p.x, p.y, 'SLOW SHRINK', '#c084fc');
        } else if (p.kind === 'shield') {
          player.shield = true;
          spawnPopup(p.x, p.y, 'SHIELD', '#ffc845');
        } else {
          // Shockwave clears nearby enemies
          rings.push({ x: player.x, y: player.y, r: 16, maxR: 260, color: '#38e8ff', life: 0.42 });
          shake = 9;
          for (let k = enemies.length - 1; k >= 0; k--) {
            const e = enemies[k];
            if (Math.hypot(e.x - player.x, e.y - player.y) < 260) {
              score += e.points * multi;
              spawnParticles(e.x, e.y, e.color, 10, 60, 220, 0.35);
              enemies.splice(k, 1);
            }
          }
          spawnPopup(p.x, p.y, 'SHOCKWAVE', '#38e8ff');
        }
        playTone(620, 0.16, 'sine', 0.07, 940);
        pickups.splice(i, 1);
      }
    }

    // Update rings
    for (let i = rings.length - 1; i >= 0; i--) {
      rings[i].life -= dt;
      rings[i].r += (rings[i].maxR - rings[i].r) * Math.min(1, dt * 10);
      if (rings[i].life <= 0) rings.splice(i, 1);
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    // Update popups
    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 34 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    updateHUD();
  }

  function drawGrid() {
    const step = 48;
    ctx.strokeStyle = 'rgba(56, 104, 178, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Subtle center marker highlighting the starting position
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(width / 2, height / 2, 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(width / 2 - 58, height / 2);
    ctx.lineTo(width / 2 - 30, height / 2);
    ctx.moveTo(width / 2 + 30, height / 2);
    ctx.lineTo(width / 2 + 58, height / 2);
    ctx.moveTo(width / 2, height / 2 - 58);
    ctx.lineTo(width / 2, height / 2 - 30);
    ctx.moveTo(width / 2, height / 2 + 30);
    ctx.lineTo(width / 2, height / 2 + 58);
    ctx.stroke();
    ctx.restore();
  }

  function drawPlayer() {
    // Dash afterimage trail
    for (const t of player.trail) {
      ctx.save();
      ctx.globalAlpha = (t.life / 0.22) * 0.4;
      ctx.fillStyle = '#38e8ff';
      ctx.beginPath();
      ctx.arc(t.x, t.y, player.radius * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.angle);

    const blink = player.invuln > 0 && Math.floor(performance.now() / 60) % 2 === 0;
    if (blink) ctx.globalAlpha = 0.45;

    // Glow
    ctx.shadowColor = '#38e8ff';
    ctx.shadowBlur = 18;

    // Body ring
    ctx.fillStyle = '#0c1d33';
    ctx.strokeStyle = player.rapidTimer > 0 ? '#7bff6e' : '#38e8ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, player.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Directional turret / nose
    ctx.fillStyle = '#e6faff';
    ctx.beginPath();
    ctx.moveTo(player.radius + 7, 0);
    ctx.lineTo(4, -7);
    ctx.lineTo(4, 7);
    ctx.closePath();
    ctx.fill();

    // Inner core
    ctx.fillStyle = player.rapidTimer > 0 ? '#7bff6e' : '#38e8ff';
    ctx.beginPath();
    ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Shield ring
    if (player.shield) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 200, 69, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#ffc845';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(player.x, player.y, player.radius + 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEnemy(e) {
    ctx.save();
    ctx.translate(e.x, e.y);

    if (e.spawnTimer > 0) {
      ctx.strokeStyle = e.color;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2;
      const r = e.radius + e.spawnTimer * 26;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    ctx.rotate(e.angle);
    ctx.shadowColor = e.color;
    ctx.shadowBlur = 14;
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;

    if (e.type === 'chaser') {
      // Diamond
      const r = e.radius;
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(0, r * 0.85);
      ctx.lineTo(-r, 0);
      ctx.lineTo(0, -r * 0.85);
      ctx.closePath();
      ctx.fill();
    } else if (e.type === 'flanker') {
      // Orbiting flanker chevron
      const r = e.radius;
      ctx.beginPath();
      ctx.moveTo(r + 2, 0);
      ctx.lineTo(-r * 0.5, -r * 0.9);
      ctx.lineTo(-r * 0.15, 0);
      ctx.lineTo(-r * 0.5, r * 0.9);
      ctx.closePath();
      ctx.fill();
    } else if (e.type === 'sprinter') {
      // Triangle
      const r = e.radius + 3;
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.lineTo(-r * 0.8, -r * 0.72);
      ctx.lineTo(-r * 0.8, r * 0.72);
      ctx.closePath();
      ctx.fill();
    } else {
      // Tank hexagon
      const r = e.radius;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#ff9dd1';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.restore();
  }

  function render() {
    ctx.save();
    if (shake > 0) {
      ctx.translate(rand(-shake, shake), rand(-shake, shake));
    }

    // Background clear
    ctx.fillStyle = '#060b14';
    ctx.fillRect(-20, -20, width + 40, height + 40);

    drawGrid();

    // Solid shrinking arena boundary walls
    ctx.save();
    const b = getBounds();
    const t = WALL_THICKNESS;
    const outerLeft = b.left - t;
    const outerTop = b.top - t;
    const outerRight = b.right + t;
    const outerBottom = b.bottom + t;

    // Outer hazard zone (shrunk area)
    if (shrinkMargin > 0.5) {
      ctx.fillStyle = 'rgba(255, 50, 80, 0.14)';
      ctx.fillRect(0, 0, width, outerTop);
      ctx.fillRect(0, outerBottom, width, height - outerBottom);
      ctx.fillRect(0, outerTop, outerLeft, outerBottom - outerTop);
      ctx.fillRect(outerRight, outerTop, width - outerRight, outerBottom - outerTop);
    }

    // Warning indicators for sections about to become dangerous / disappear
    if (gameState === STATE.PLAYING && shrinkMargin < getMaxShrink()) {
      const warnDepth = Math.min(34, Math.max(14, currentShrinkRate * 4));
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
      const innerW = b.right - b.left;
      const innerH = b.bottom - b.top;

      ctx.fillStyle = `rgba(255, 160, 40, ${0.08 + pulse * 0.14})`;
      ctx.fillRect(b.left, b.top, innerW, warnDepth);
      ctx.fillRect(b.left, b.bottom - warnDepth, innerW, warnDepth);
      ctx.fillRect(b.left, b.top + warnDepth, warnDepth, Math.max(0, innerH - warnDepth * 2));
      ctx.fillRect(b.right - warnDepth, b.top + warnDepth, warnDepth, Math.max(0, innerH - warnDepth * 2));

      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = `rgba(255, 200, 69, ${0.4 + pulse * 0.45})`;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        b.left + warnDepth,
        b.top + warnDepth,
        Math.max(0, innerW - warnDepth * 2),
        Math.max(0, innerH - warnDepth * 2)
      );
      ctx.restore();
    }

    // Solid walls framing the active playable area
    ctx.fillStyle = '#182a4a';
    ctx.fillRect(outerLeft, outerTop, outerRight - outerLeft, t);
    ctx.fillRect(outerLeft, b.bottom, outerRight - outerLeft, t);
    ctx.fillRect(outerLeft, b.top, t, b.bottom - b.top);
    ctx.fillRect(b.right, b.top, t, b.bottom - b.top);

    ctx.strokeStyle = shrinkMargin > 0.5 ? '#ff4f5e' : '#38e8ff';
    ctx.lineWidth = 2;
    ctx.strokeRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
    ctx.restore();

    // Dangerous stationary & shifting obstacles
    ctx.save();
    for (const obs of obstacles) {
      ctx.fillStyle = obs.shifting ? '#2b1b0e' : '#24101c';
      ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
      ctx.strokeStyle = obs.shifting ? '#ffc845' : '#ff4f5e';
      ctx.lineWidth = 2;
      ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);
      ctx.strokeStyle = obs.shifting ? 'rgba(255, 200, 69, 0.35)' : 'rgba(255, 79, 94, 0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(obs.x + 8, obs.y + 8, obs.w - 16, obs.h - 16);
    }
    ctx.restore();

    // Shockwave rings
    for (const ring of rings) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, ring.life / 0.5);
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Disappearing safe zone
    if (gameState === STATE.PLAYING && safeZone.life > 0) {
      const warnRatio = safeZone.life < 2.0 ? Math.max(0.25, safeZone.life / 2.0) : 1;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * (safeZone.life < 2.0 ? 0.018 : 0.006));
      const r = safeZone.radius * warnRatio;
      ctx.save();
      ctx.fillStyle = `rgba(123, 255, 110, ${0.08 + pulse * 0.08})`;
      ctx.strokeStyle = safeZone.life < 2.0 ? '#ffc845' : '#7bff6e';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(safeZone.x, safeZone.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Rotating hazard beam
    if (gameState === STATE.PLAYING) {
      const scx = width / 2;
      const scy = height / 2;
      const cosA = Math.cos(spinner.angle);
      const sinA = Math.sin(spinner.angle);
      ctx.save();
      ctx.shadowColor = '#ff3e9e';
      ctx.shadowBlur = 14;
      ctx.strokeStyle = '#ff3e9e';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(scx + cosA * spinner.innerR, scy + sinA * spinner.innerR);
      ctx.lineTo(scx + cosA * spinner.length, scy + sinA * spinner.length);
      ctx.moveTo(scx - cosA * spinner.innerR, scy - sinA * spinner.innerR);
      ctx.lineTo(scx - cosA * spinner.length, scy - sinA * spinner.length);
      ctx.stroke();
      ctx.restore();
    }

    // Final boss & boss projectiles
    if (boss) {
      ctx.save();
      ctx.translate(boss.x, boss.y);
      ctx.shadowColor = '#ff3e9e';
      ctx.shadowBlur = 22;
      ctx.fillStyle = boss.hitFlash > 0 ? '#ffffff' : '#2a0920';
      ctx.strokeStyle = '#ff3e9e';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (Math.PI / 4) * k + boss.angle * 0.3;
        const r = k % 2 === 0 ? boss.radius + 4 : boss.radius - 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ff3e9e';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Boss HP bar
      const bw = 64;
      const bh = 6;
      const bx = boss.x - bw / 2;
      const by = boss.y - boss.radius - 16;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#ff3e9e';
      ctx.fillRect(bx, by, bw * Math.max(0, boss.hp / boss.maxHp), bh);
    }

    for (const s of bossShots) {
      ctx.save();
      ctx.shadowColor = '#ff3e9e';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#ff7bc0';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Moving hazards (spinning spiked orbs)
    for (const h of hazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.rotate(h.rot);
      ctx.shadowColor = '#ff5722';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ff5722';
      ctx.beginPath();
      const spikes = 8;
      for (let k = 0; k < spikes * 2; k++) {
        const r = k % 2 === 0 ? h.radius + 4 : h.radius - 4;
        const a = (Math.PI / spikes) * k;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#240806';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Collectible energy coins
    for (const c of coins) {
      const pulse = 1 + Math.sin(performance.now() * 0.009 + c.x) * 0.14;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(pulse, pulse);
      ctx.shadowColor = '#ffc845';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ffc845';
      ctx.beginPath();
      ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff5cc';
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(4, 0);
      ctx.lineTo(0, 5);
      ctx.lineTo(-4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Pickups
    for (const p of pickups) {
      const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.14;
      const color = p.kind === 'rapid' ? '#7bff6e'
        : p.kind === 'speed' ? '#00e5ff'
        : p.kind === 'slow' ? '#c084fc'
        : p.kind === 'shield' ? '#ffc845'
        : '#38e8ff';
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(pulse, pulse);
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = color;
      ctx.fillStyle = 'rgba(10, 18, 34, 0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = p.kind === 'rapid' ? 'R'
        : p.kind === 'speed' ? '»'
        : p.kind === 'slow' ? '◷'
        : p.kind === 'shield' ? 'S'
        : 'W';
      ctx.fillText(label, 0, 1);
      ctx.restore();
    }

    // Bullets
    for (const b of bullets) {
      ctx.save();
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Enemies
    for (const e of enemies) drawEnemy(e);

    // Player
    drawPlayer();

    // Particles
    for (const pt of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      ctx.restore();
    }

    // Floating score popups
    for (const pop of popups) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = pop.color;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.restore();
    }

    ctx.restore();
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Event listeners
  window.addEventListener('resize', resize);

  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (gameState === STATE.PLAYING) triggerDash();
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      togglePause();
    }
    if (e.code === 'KeyM') {
      muted = !muted;
      muteBtn.textContent = muted ? '🔇' : '🔊';
    }
    if (e.code === 'KeyR' && (gameState === STATE.OVER || gameState === STATE.WIN)) {
      startGame(1);
    }
    if (e.code === 'Enter') {
      if (gameState === STATE.WIN) startGame(level + 1);
      else if (gameState === STATE.OVER || gameState === STATE.TITLE) startGame(1);
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.code));

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
    mouse.active = true;
  });

  canvas.addEventListener('mousedown', (e) => {
    ensureAudio();
    if (e.button === 0) mouse.down = true;
    if (e.button === 2 && gameState === STATE.PLAYING) triggerDash();
  });

  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) mouse.down = false;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  startBtn?.addEventListener('click', () => startGame(1));
  resumeBtn?.addEventListener('click', togglePause);
  restartBtn?.addEventListener('click', () => startGame(1));
  nextLevelBtn?.addEventListener('click', () => startGame(level + 1));
  pauseBtn?.addEventListener('click', togglePause);
  muteBtn?.addEventListener('click', () => {
    muted = !muted;
    muteBtn.textContent = muted ? '🔇' : '🔊';
  });

  // Initialize
  resize();
  updateHUD();
  requestAnimationFrame(loop);
})();
