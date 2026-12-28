import './style.css';
import { audio } from './audio.js';
import { BALL_DEFS, BALL_R, HALF_H, HALF_W, HEADSTRING_X, PHYSICS } from './constants.js';
import {
  chooseAIShot,
  computeAimPrediction,
  createShotLog,
  stepPhysics,
} from './physics.js';
import {
  createRackPositions,
  evaluateShot,
  getBallGroup,
  isGroupCleared,
  isValidCuePlacement,
} from './rules.js';
import { PoolScene } from './scene.js';

// ---- DOM references ----
const canvas = document.getElementById('game-canvas');
const cardP0 = document.getElementById('card-p0');
const cardP1 = document.getElementById('card-p1');
const nameP0 = document.getElementById('name-p0');
const nameP1 = document.getElementById('name-p1');
const groupP0 = document.getElementById('group-p0');
const groupP1 = document.getElementById('group-p1');
const trayP0 = document.getElementById('tray-p0');
const trayP1 = document.getElementById('tray-p1');

const toastEl = document.getElementById('toast');
const aiPanel = document.getElementById('ai-panel');
const aiDiffPill = document.getElementById('ai-diff-pill');
const aiHeadline = document.getElementById('ai-headline');
const aiStepsEl = document.getElementById('ai-steps');
const aiCandidatesEl = document.getElementById('ai-candidates');
const spinWidget = document.getElementById('spin-widget');
const spinDot = document.getElementById('spin-dot');
const btnResetSpin = document.getElementById('btn-reset-spin');

const powerPanel = document.getElementById('power-panel');
const chuteBallsEl = document.getElementById('chute-balls');
const powerTrack = document.getElementById('power-track');
const powerFill = document.getElementById('power-fill');
const powerHandle = document.getElementById('power-handle');
const powerPct = document.getElementById('power-pct');

const btnMute = document.getElementById('btn-mute');
const btnNew = document.getElementById('btn-new');
const camBtns = Array.from(document.querySelectorAll('.cam-btn'));

const overlay = document.getElementById('overlay');
const modalBadge = document.getElementById('modal-badge');
const modalTitle = document.getElementById('modal-title');
const modalSubtitle = document.getElementById('modal-subtitle');
const modeBtns = Array.from(document.querySelectorAll('.mode-btn'));
const diffSection = document.getElementById('diff-section');
const diffBtns = Array.from(document.querySelectorAll('.diff-btn'));
const btnStart = document.getElementById('btn-start');

// ---- Scene ----
const poolScene = new PoolScene(canvas);

// ---- Game State ----
const game = {
  mode: 'ai', // 'ai' | 'pvp'
  difficulty: 'medium', // 'easy' | 'medium' | 'hard'
  phase: 'MENU', // 'MENU' | 'AIMING' | 'BALL_IN_HAND' | 'STRIKING' | 'BALLS_MOVING' | 'AI_THINKING' | 'GAME_OVER'
  currentPlayer: 0, // 0 or 1
  groups: [null, null], // [null|'solids'|'stripes', ...]
  isBreakShot: true,
  behindHeadstring: true,
  aimAngle: 0,
  power: 0, // 0..1 while pulling
  spin: { x: 0, y: 0 }, // x: english (-1..1), y: top/back (-1..1)
  balls: [],
  shotLog: null,
  aiTimer: 0,
  aiPlan: null,
  placementPos: { x: HEADSTRING_X, z: 0 },
  placementValid: true,
  keys: new Set(),
  pullingPower: false,
  spaceCharging: false,
  spaceChargeDir: 1,
  aimDragging: false,
};

let toastTimer = null;
let aiPanelHideTimer = null;

function showAIReasoning(reasoning, revealedCount = Infinity) {
  if (!reasoning) return;
  clearTimeout(aiPanelHideTimer);
  aiDiffPill.textContent = game.difficulty.toUpperCase();
  aiHeadline.textContent = reasoning.headline || 'Evaluating table...';

  aiStepsEl.innerHTML = '';
  const steps = (reasoning.steps || []).slice(0, revealedCount);
  for (const s of steps) {
    const li = document.createElement('li');
    li.textContent = s;
    aiStepsEl.appendChild(li);
  }

  aiCandidatesEl.innerHTML = '';
  if (revealedCount >= 2 && reasoning.candidates && reasoning.candidates.length > 0) {
    reasoning.candidates.forEach((c, idx) => {
      const row = document.createElement('div');
      row.className = idx === 0 ? 'ai-cand-row best' : 'ai-cand-row';
      row.innerHTML = `<span>${idx === 0 ? '★ ' : ''}#${c.ballId} → ${c.pocketName} (${c.cutDeg}°)</span><span>${c.score.toFixed(2)}</span>`;
      aiCandidatesEl.appendChild(row);
    });
  }

  aiPanel.classList.remove('hidden');
}

function hideAIReasoning(delay = 0) {
  clearTimeout(aiPanelHideTimer);
  if (delay > 0) {
    aiPanelHideTimer = setTimeout(() => aiPanel.classList.add('hidden'), delay);
  } else {
    aiPanel.classList.add('hidden');
  }
}

function showToast(msg, isFoul = false, duration = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.toggle('foul', Boolean(isFoul));
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  if (duration > 0) {
    toastTimer = setTimeout(() => {
      toastEl.classList.add('hidden');
    }, duration);
  }
}

function getCueBall() {
  return game.balls.find((b) => b.id === 0);
}

function initRack() {
  const positions = createRackPositions();
  game.balls = positions.map((p) => ({
    id: p.id,
    x: p.x,
    z: p.z,
    y: BALL_R,
    vx: 0,
    vz: 0,
    english: 0,
    pendingTopBack: 0,
    shotDirX: 1,
    shotDirZ: 0,
    followVx: 0,
    followVz: 0,
    postHitTimer: 0,
    pocketed: false,
    pocketId: -1,
    pocketX: 0,
    pocketZ: 0,
    dropProgress: 0,
  }));

  game.currentPlayer = 0;
  game.groups = [null, null];
  game.isBreakShot = true;
  game.behindHeadstring = true;
  game.aimAngle = 0;
  game.power = 0;
  game.spin = { x: 0, y: 0 };
  game.shotLog = null;
  game.aiPlan = null;
  game.aiTimer = 0;
  game.phase = 'AIMING';

  poolScene.resetBallRotations();
  poolScene.syncBalls(game.balls, 0);
  hideAIReasoning(0);
  updateSpinUI();
  updatePowerUI(0);
  updateHUD();
  showToast('Your break! Aim and pull the power bar or hold Space.');
}

function updateHUD() {
  const isAI = game.mode === 'ai';
  nameP0.textContent = isAI ? 'You' : 'Player 1';
  if (isAI) {
    const label = game.difficulty === 'easy' ? 'Easy' : game.difficulty === 'hard' ? 'Hard' : 'Med';
    nameP1.textContent = `AI · ${label}`;
  } else {
    nameP1.textContent = 'Player 2';
  }

  cardP0.classList.toggle('active', game.currentPlayer === 0 && game.phase !== 'GAME_OVER');
  cardP1.classList.toggle('active', game.currentPlayer === 1 && game.phase !== 'GAME_OVER');

  const formatGroup = (playerIdx) => {
    const g = game.groups[playerIdx];
    if (!g) return 'Open Table';
    if (isGroupCleared(game.balls, g)) return '8-Ball!';
    return g === 'solids' ? 'Solids (1–7)' : 'Stripes (9–15)';
  };

  groupP0.textContent = formatGroup(0);
  groupP1.textContent = formatGroup(1);

  renderBallTray(trayP0, game.groups[0]);
  renderBallTray(trayP1, game.groups[1]);
  renderReturnChute();

  const humanTurn =
    (game.phase === 'AIMING' || game.phase === 'BALL_IN_HAND') &&
    !(game.mode === 'ai' && game.currentPlayer === 1);
  powerPanel.classList.toggle('disabled', !humanTurn || game.phase === 'BALL_IN_HAND');
}

function renderBallTray(container, group) {
  container.innerHTML = '';
  if (!group) return;

  const ids = group === 'solids' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
  if (isGroupCleared(game.balls, group)) {
    ids.splice(0, ids.length, 8);
  }

  for (const id of ids) {
    const def = BALL_DEFS[id];
    const ball = game.balls.find((b) => b.id === id);
    const el = document.createElement('div');
    el.className = 'mini-ball';
    if (def.stripe) el.classList.add('stripe');
    if (!ball || ball.pocketed) el.classList.add('pocketed');
    el.style.background = def.stripe ? '#f5f1e6' : def.color;
    el.style.setProperty('--bcolor', def.color);
    el.setAttribute('data-num', String(id));
    container.appendChild(el);
  }
}

function renderReturnChute() {
  if (!chuteBallsEl) return;
  chuteBallsEl.innerHTML = '';
  const pocketed = game.balls.filter((b) => b.id > 0 && b.pocketed);
  for (const b of pocketed.slice(-11)) {
    const def = BALL_DEFS[b.id];
    const el = document.createElement('div');
    el.className = 'mini-ball';
    if (def.stripe) el.classList.add('stripe');
    el.style.background = def.stripe ? '#f5f1e6' : def.color;
    el.style.setProperty('--bcolor', def.color);
    el.setAttribute('data-num', String(b.id));
    chuteBallsEl.appendChild(el);
  }
}

function updateSpinUI() {
  const px = 50 + game.spin.x * 36;
  const py = 50 - game.spin.y * 36;
  spinDot.style.left = `${px}%`;
  spinDot.style.top = `${py}%`;
}

function updatePowerUI(p) {
  const pct = Math.round(p * 100);
  powerFill.style.height = `${pct}%`;
  powerHandle.style.top = `${p * 52}%`;
  powerPct.textContent = `${pct}%`;
}

// Check if aiming at a wrong-group ball (colors the guide red)
function isAimingAtFoulBall(prediction) {
  if (!prediction || prediction.hitType !== 'ball' || !prediction.targetBall) return false;
  const g = game.groups[game.currentPlayer];
  if (!g) return false;
  const tGroup = getBallGroup(prediction.targetBall.id);
  if (isGroupCleared(game.balls, g)) return tGroup !== 'eight';
  return tGroup !== g;
}

function executeShot(power, spin = game.spin) {
  const cue = getCueBall();
  if (!cue || cue.pocketed) return;
  const p = Math.max(0.06, Math.min(1, power));

  audio.unlock();
  game.phase = 'STRIKING';
  const angle = game.aimAngle;
  updatePowerUI(0);
  powerPanel.classList.add('disabled');

  poolScene.startCueStrike(cue, angle, p, () => {
    const speed = PHYSICS.minShotSpeed + (PHYSICS.maxShotSpeed - PHYSICS.minShotSpeed) * Math.pow(p, 1.15);
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);

    cue.vx = dirX * speed;
    cue.vz = dirZ * speed;
    cue.shotDirX = dirX;
    cue.shotDirZ = dirZ;
    cue.english = spin.x;
    cue.pendingTopBack = spin.y;
    cue.followVx = 0;
    cue.followVz = 0;
    cue.postHitTimer = 0;

    game.shotLog = createShotLog();
    game.power = 0;
    game.phase = 'BALLS_MOVING';

    audio.playCueStrike(p);
    poolScene.spawnImpactBurst(cue.x - dirX * BALL_R, cue.z - dirZ * BALL_R, p * 0.7, '#7bc4ff');
  });
}

function onShotSettled() {
  const result = evaluateShot({
    state: game,
    balls: game.balls,
    shotLog: game.shotLog || createShotLog(),
  });

  if (result.assignedGroups) {
    game.groups = result.assignedGroups;
  }

  const wasBreak = game.isBreakShot;
  game.isBreakShot = false;

  if (result.gameOver) {
    game.phase = 'GAME_OVER';
    updateHUD();
    const isAI = game.mode === 'ai';
    const winnerLabel = isAI
      ? result.winner === 0
        ? 'You Win!'
        : 'AI Wins'
      : `Player ${result.winner + 1} Wins!`;
    modalBadge.textContent = 'GAME OVER';
    modalTitle.textContent = winnerLabel;
    modalSubtitle.textContent = result.reason;
    btnStart.textContent = 'Play Again';
    overlay.classList.remove('hidden');
    if (result.winner === 0 || !isAI) audio.playWin();
    else audio.playFoul();
    return;
  }

  game.currentPlayer = result.nextPlayer;
  game.behindHeadstring = result.behindHeadstring;

  // Handle scratch respawn
  const cue = getCueBall();
  if (result.ballInHand) {
    audio.playFoul();
    if (cue.pocketed) {
      cue.pocketed = false;
      cue.dropProgress = 0;
      cue.y = BALL_R;
      cue.vx = 0;
      cue.vz = 0;
      cue.x = HEADSTRING_X - 0.1;
      cue.z = 0;
      // Nudge if occupied
      for (let tries = 0; tries < 25; tries++) {
        if (isValidCuePlacement(cue.x, cue.z, game.balls, game.behindHeadstring)) break;
        cue.x = -HALF_W + BALL_R * 2 + Math.random() * (game.behindHeadstring ? HALF_W + HEADSTRING_X - BALL_R * 3 : HALF_W * 1.4);
        cue.z = (Math.random() - 0.5) * (HALF_H * 1.6);
      }
      poolScene.syncBalls(game.balls, 0);
    }
    game.placementPos = { x: cue.x, z: cue.z };
    game.placementValid = isValidCuePlacement(cue.x, cue.z, game.balls, game.behindHeadstring);
  }

  // Turn banner messages
  const turnWho =
    game.mode === 'ai'
      ? game.currentPlayer === 0
        ? 'Your turn'
        : 'AI thinking...'
      : `Player ${game.currentPlayer + 1}'s turn`;

  if (result.foul) {
    const scope = result.behindHeadstring ? ' (behind the line)' : ' (anywhere)';
    showToast(`${result.foulReason} Ball in hand${scope}.`, true, 3600);
  } else if (result.assignedGroups) {
    const g = game.groups[game.currentPlayer];
    showToast(`${turnWho} — assigned ${g.toUpperCase()}!`, false, 3000);
  } else if (result.keepTurn && !wasBreak) {
    showToast(`Nice shot! ${turnWho} again.`, false, 2000);
  } else {
    showToast(turnWho, false, 1800);
  }

  // Enter next state
  if (game.mode === 'ai' && game.currentPlayer === 1) {
    game.phase = 'AI_THINKING';
    game.aiTimer = 2.15;
    game.aiDuration = 2.15;
    game.aiShownSteps = 0;
    if (result.ballInHand) {
      placeCueBallForAI(result.behindHeadstring);
    }
    game.aiPlan = chooseAIShot({
      balls: game.balls,
      aiGroup: game.groups[1],
      isBreakShot: game.isBreakShot,
      difficulty: game.difficulty,
    });
    showAIReasoning(game.aiPlan.reasoning, 1);
  } else if (result.ballInHand) {
    hideAIReasoning(1400);
    game.phase = 'BALL_IN_HAND';
  } else {
    hideAIReasoning(1400);
    game.phase = 'AIMING';
  }

  updateHUD();
}

function placeCueBallForAI(behindHeadstring) {
  const cue = getCueBall();
  const minX = -HALF_W + BALL_R * 2;
  const maxX = behindHeadstring ? HEADSTRING_X - 0.02 : HALF_W - BALL_R * 2;
  const minZ = -HALF_H + BALL_R * 2;
  const maxZ = HALF_H - BALL_R * 2;

  for (let i = 0; i < 40; i++) {
    const x = minX + Math.random() * (maxX - minX);
    const z = minZ + Math.random() * (maxZ - minZ);
    if (isValidCuePlacement(x, z, game.balls, behindHeadstring)) {
      cue.x = x;
      cue.z = z;
      cue.y = BALL_R;
      cue.pocketed = false;
      poolScene.syncBalls(game.balls, 0);
      return;
    }
  }
}

// ---- Input Handling ----
function isHumanInteractive() {
  return (
    (game.phase === 'AIMING' || game.phase === 'BALL_IN_HAND') &&
    !(game.mode === 'ai' && game.currentPlayer === 1)
  );
}

canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (!isHumanInteractive()) return;
  if (e.button !== 0) return;

  const pt = poolScene.screenToTable(e.clientX, e.clientY);
  if (!pt) return;

  if (game.phase === 'BALL_IN_HAND') {
    const valid = isValidCuePlacement(pt.x, pt.z, game.balls, game.behindHeadstring);
    if (valid) {
      const cue = getCueBall();
      cue.x = pt.x;
      cue.z = pt.z;
      cue.y = BALL_R;
      poolScene.syncBalls(game.balls, 0);
      game.phase = 'AIMING';
      poolScene.updatePlacementRing({ visible: false, showHeadstring: false });
      updateHUD();
      showToast('Cue ball placed! Aim and shoot.', false, 1600);
    } else {
      showToast('Invalid placement — move away from balls/rails.', true, 1600);
    }
    return;
  }

  game.aimDragging = true;
  aimTowardPoint(pt);
});

window.addEventListener('pointermove', (e) => {
  if (game.pullingPower) {
    handlePowerDrag(e.clientY);
    return;
  }
  if (!isHumanInteractive()) return;

  // In Orbit mode only update aim when left-dragging so users can look freely
  if (poolScene.camPreset === 'orbit' && !game.aimDragging && game.phase !== 'BALL_IN_HAND') {
    return;
  }

  // Only update aim on pointer move if not holding right mouse (orbiting)
  // and cursor is over the canvas (prevents jerking aim when clicking HUD buttons)
  if (e.buttons === 2) return;
  if (e.target !== canvas && !game.aimDragging) return;

  const pt = poolScene.screenToTable(e.clientX, e.clientY);
  if (!pt) return;

  if (game.phase === 'BALL_IN_HAND') {
    const x = Math.max(-HALF_W + BALL_R, Math.min(game.behindHeadstring ? HEADSTRING_X : HALF_W - BALL_R, pt.x));
    const z = Math.max(-HALF_H + BALL_R, Math.min(HALF_H - BALL_R, pt.z));
    game.placementPos = { x, z };
    game.placementValid = isValidCuePlacement(x, z, game.balls, game.behindHeadstring);
    const cue = getCueBall();
    if (cue) {
      cue.x = x;
      cue.z = z;
      poolScene.syncBalls(game.balls, 0);
    }
    return;
  }

  if (game.phase === 'AIMING' && (game.aimDragging || !game.spaceCharging)) {
    aimTowardPoint(pt, e.shiftKey);
  }
});

window.addEventListener('pointerup', () => {
  game.aimDragging = false;
  if (game.pullingPower) {
    game.pullingPower = false;
    if (game.power >= 0.06 && isHumanInteractive() && game.phase === 'AIMING') {
      executeShot(game.power, game.spin);
    } else {
      game.power = 0;
      updatePowerUI(0);
    }
  }
});

function aimTowardPoint(pt, fine = false) {
  const cue = getCueBall();
  if (!cue || cue.pocketed) return;
  const dx = pt.x - cue.x;
  const dz = pt.z - cue.z;
  if (Math.hypot(dx, dz) < 0.025) return;
  const targetAngle = Math.atan2(dz, dx);
  if (fine) {
    // Smooth fine aim interpolation when holding Shift
    let diff = targetAngle - game.aimAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    game.aimAngle += diff * 0.14;
  } else {
    game.aimAngle = targetAngle;
  }
}

// Right-side tactile Power Pull Bar
powerTrack.addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (!isHumanInteractive() || game.phase !== 'AIMING') return;
  e.preventDefault();
  e.stopPropagation();
  game.pullingPower = true;
  handlePowerDrag(e.clientY);
});

function handlePowerDrag(clientY) {
  const rect = powerTrack.getBoundingClientRect();
  game.power = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  updatePowerUI(game.power);
}

// Spin (English) selector
let draggingSpin = false;
function updateSpinFromEvent(e) {
  const rect = spinWidget.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const r = rect.width * 0.44;
  let sx = (e.clientX - cx) / r;
  let sy = -(e.clientY - cy) / r;
  const len = Math.hypot(sx, sy);
  if (len > 1) {
    sx /= len;
    sy /= len;
  }
  game.spin.x = sx;
  game.spin.y = sy;
  updateSpinUI();
}
spinWidget.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  draggingSpin = true;
  updateSpinFromEvent(e);
});
window.addEventListener('pointermove', (e) => {
  if (draggingSpin) updateSpinFromEvent(e);
});
window.addEventListener('pointerup', () => {
  draggingSpin = false;
});
spinWidget.addEventListener('dblclick', () => {
  game.spin = { x: 0, y: 0 };
  updateSpinUI();
});
btnResetSpin.addEventListener('click', () => {
  game.spin = { x: 0, y: 0 };
  updateSpinUI();
});

// Keyboard controls
window.addEventListener('keydown', (e) => {
  game.keys.add(e.code);

  if (e.code === 'Digit1') selectCamera('broadcast');
  if (e.code === 'Digit2') selectCamera('overhead');
  if (e.code === 'Digit3') selectCamera('cue');
  if (e.code === 'Digit4') selectCamera('orbit');

  if (e.code === 'Space' && !e.repeat && isHumanInteractive() && game.phase === 'AIMING') {
    e.preventDefault();
    audio.unlock();
    game.spaceCharging = true;
    game.spaceChargeDir = 1;
    game.power = 0.08;
    updatePowerUI(game.power);
  }
});

window.addEventListener('keyup', (e) => {
  game.keys.delete(e.code);
  if (e.code === 'Space' && game.spaceCharging) {
    game.spaceCharging = false;
    if (isHumanInteractive() && game.phase === 'AIMING' && game.power >= 0.06) {
      executeShot(game.power, game.spin);
    } else {
      game.power = 0;
      updatePowerUI(0);
    }
  }
});

// Camera buttons
function selectCamera(preset) {
  camBtns.forEach((b) => b.classList.toggle('active', b.dataset.cam === preset));
  poolScene.setCameraPreset(preset, getCueBall(), game.aimAngle);
}
camBtns.forEach((btn) => {
  btn.addEventListener('click', () => selectCamera(btn.dataset.cam));
});

// Mute toggle
btnMute.addEventListener('click', () => {
  audio.unlock();
  const muted = audio.toggleMute();
  btnMute.textContent = muted ? '🔇' : '🔊';
});

// New game modal
btnNew.addEventListener('click', () => {
  modalBadge.textContent = 'THREE.JS BILLIARDS';
  modalTitle.textContent = '8-Ball Pool';
  modalSubtitle.textContent = 'Pick a mode to start a fresh rack.';
  btnStart.textContent = 'Start New Rack';
  overlay.classList.remove('hidden');
});

modeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    modeBtns.forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    game.mode = btn.dataset.mode;
    diffSection.style.display = game.mode === 'ai' ? 'block' : 'none';
  });
});

diffBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    diffBtns.forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    game.difficulty = btn.dataset.diff;
  });
});

btnStart.addEventListener('click', () => {
  audio.unlock();
  overlay.classList.add('hidden');
  initRack();
});

// Prevent context menu on canvas so right-drag orbits seamlessly
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('resize', () => poolScene.resize());

// ---- Main Loop ----
// Show a live racked table immediately behind the start modal!
initRack();
game.phase = 'MENU';
showToast('', false, 0);
toastEl.classList.add('hidden');

let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Fine arrow-key aiming
  if (isHumanInteractive() && game.phase === 'AIMING') {
    const rate = game.keys.has('ShiftLeft') || game.keys.has('ShiftRight') ? 0.35 : 1.15;
    if (game.keys.has('ArrowLeft') || game.keys.has('KeyA')) game.aimAngle -= rate * dt;
    if (game.keys.has('ArrowRight') || game.keys.has('KeyD')) game.aimAngle += rate * dt;
  }

  // Space bar oscillating power charge
  if (game.spaceCharging && game.phase === 'AIMING') {
    game.power += game.spaceChargeDir * dt * 0.92;
    if (game.power >= 1) {
      game.power = 1;
      game.spaceChargeDir = -1;
    } else if (game.power <= 0.08) {
      game.power = 0.08;
      game.spaceChargeDir = 1;
    }
    updatePowerUI(game.power);
  }

  // AI turn execution with live step-by-step reasoning display & candidate cue sweep
  if (game.phase === 'AI_THINKING' && game.aiPlan) {
    const elapsed = (game.aiDuration || 2.15) - game.aiTimer;
    const totalSteps = (game.aiPlan.reasoning?.steps || []).length;
    const reveal = Math.min(totalSteps, 1 + Math.floor(elapsed / 0.34));
    if (reveal !== game.aiShownSteps) {
      game.aiShownSteps = reveal;
      showAIReasoning(game.aiPlan.reasoning, reveal);
    }

    // Subtly sweep cue between top candidate angles before locking onto final target
    let desiredAngle = game.aiPlan.angle;
    const alts = game.aiPlan.altAngles;
    if (alts && alts.length > 1 && elapsed < 0.72) {
      desiredAngle = alts[1];
    } else if (alts && alts.length > 2 && elapsed < 1.05) {
      desiredAngle = alts[2];
    }

    let diff = desiredAngle - game.aimAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    game.aimAngle += diff * Math.min(1, dt * 6.5);

    game.aiTimer -= dt;
    if (game.aiTimer <= 0.42) {
      game.power = Math.min(game.aiPlan.power, game.power + dt * 2.1);
    }
    if (game.aiTimer <= 0) {
      showAIReasoning(game.aiPlan.reasoning, totalSteps);
      game.aimAngle = game.aiPlan.angle;
      const plan = game.aiPlan;
      game.aiPlan = null;
      executeShot(plan.power, plan.spin);
    }
  }

  // Cue strike follow-through animation
  poolScene.updateCueStrikeAnim(dt);

  // Physics step
  if (game.phase === 'BALLS_MOVING') {
    const { moving, events } = stepPhysics(game.balls, dt, game.shotLog);
    for (const ev of events) {
      if (ev.type === 'ball') {
        audio.playBallHit(ev.intensity);
        if (ev.intensity > 0.38) poolScene.spawnImpactBurst(ev.x, ev.z, ev.intensity * 0.7);
      } else if (ev.type === 'rail') {
        audio.playRailHit(ev.intensity);
      } else if (ev.type === 'pocket') {
        audio.playPocketDrop();
        poolScene.spawnImpactBurst(ev.x, ev.z, 0.9, '#ffd97a');
        updateHUD();
      }
    }
    poolScene.syncBalls(game.balls, dt);

    if (!moving) {
      onShotSettled();
    }
  } else {
    poolScene.syncBalls(game.balls, 0);
  }

  // Update cue stick & aiming prediction guide
  const cueBall = getCueBall();
  const showCue =
    game.phase === 'AIMING' ||
    game.phase === 'AI_THINKING';
  let prediction = null;
  let foulTarget = false;
  if (showCue && cueBall && !cueBall.pocketed) {
    prediction = computeAimPrediction(
      cueBall,
      Math.cos(game.aimAngle),
      Math.sin(game.aimAngle),
      game.balls
    );
    foulTarget = isAimingAtFoulBall(prediction);
  }

  poolScene.updateCueAndAim({
    visible: showCue,
    cueBall,
    angle: game.aimAngle,
    power: game.power,
    prediction,
    isFoulTarget: foulTarget,
  });

  poolScene.updatePlacementRing({
    visible: game.phase === 'BALL_IN_HAND',
    x: game.placementPos.x,
    z: game.placementPos.z,
    valid: game.placementValid,
    showHeadstring: game.phase === 'BALL_IN_HAND' && game.behindHeadstring,
  });

  poolScene.updateCamera(dt, cueBall, game.aimAngle);
  poolScene.render();
}

requestAnimationFrame(animate);
