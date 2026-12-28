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
import {
  appendReplayShot,
  captureCanvasPreview,
  clearAllData,
  createSession,
  deleteSession,
  exportDatabaseJSON,
  finishSession,
  getProfile,
  getReplay,
  importDatabaseJSON,
  listSessions,
  saveProfile,
} from './db.js';
import { STORY_CHAPTERS, computeChapterStars } from './story.js';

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

const btnHistory = document.getElementById('btn-history');
const btnMute = document.getElementById('btn-mute');
const btnNew = document.getElementById('btn-new');
const camBtns = Array.from(document.querySelectorAll('.cam-btn'));

const dbModal = document.getElementById('db-modal');
const btnDbClose = document.getElementById('btn-db-close');
const dbTabs = Array.from(document.querySelectorAll('.db-tab'));
const tabStory = document.getElementById('tab-story');
const tabSessions = document.getElementById('tab-sessions');
const tabProfile = document.getElementById('tab-profile');
const dbImportInput = document.getElementById('db-import-input');

const replayBar = document.getElementById('replay-bar');
const replayLabel = document.getElementById('replay-label');
const repPrev = document.getElementById('rep-prev');
const repPlay = document.getElementById('rep-play');
const repNext = document.getElementById('rep-next');
const repSpeed = document.getElementById('rep-speed');
const repExit = document.getElementById('rep-exit');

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
  // Local DB, Story & Replay state
  profile: null,
  sessionId: null,
  activeStoryChapter: null,
  playerFouls: 0,
  playerPocketed: 0,
  shotCounter: 0,
  recordingShot: null,
  recordTick: 0,
  replay: {
    active: false,
    shots: [],
    shotIdx: 0,
    frameIdx: 0,
    timer: 0,
    paused: false,
    speed: 1,
    sessionTitle: '',
  },
};

function snapshotBalls() {
  return game.balls.map((b) => [
    b.id,
    Number(b.x.toFixed(4)),
    Number(b.z.toFixed(4)),
    Number(b.y.toFixed(4)),
    b.pocketed ? 1 : 0,
    Number(b.dropProgress.toFixed(2)),
  ]);
}

function applyBallSnapshot(snap) {
  if (!Array.isArray(snap)) return;
  for (const row of snap) {
    const [id, x, z, y, pock, drop] = row;
    const b = game.balls.find((item) => item.id === id);
    if (!b) continue;
    b.x = x;
    b.z = z;
    b.y = y;
    b.vx = 0;
    b.vz = 0;
    b.pocketed = Boolean(pock);
    b.dropProgress = drop ?? (pock ? 1 : 0);
  }
  poolScene.syncBalls(game.balls, 0);
}

// Initialize local IndexedDB profile quietly
getProfile()
  .then((p) => {
    game.profile = p;
  })
  .catch(() => {});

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

function initRack(recordSession = true) {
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
  game.playerFouls = 0;
  game.playerPocketed = 0;
  game.shotCounter = 0;
  game.recordingShot = null;
  game.recordTick = 0;
  exitReplay(false);

  poolScene.resetBallRotations();
  poolScene.syncBalls(game.balls, 0);
  hideAIReasoning(0);
  updateSpinUI();
  updatePowerUI(0);
  updateHUD();

  // Start a new local DB session record with a real WebGL thumbnail preview
  const storyCh = game.activeStoryChapter;
  const startMsg = storyCh
    ? `Ch. ${storyCh.number}: ${storyCh.title} — vs ${storyCh.opponent}!`
    : 'Your break! Aim and pull the power bar or hold Space.';
  showToast(startMsg);

  if (recordSession) {
    poolScene.render();
    const preview = captureCanvasPreview(canvas);
    createSession({
      mode: game.mode,
      difficulty: game.difficulty,
      storyChapterId: storyCh ? storyCh.id : null,
      storyTitle: storyCh ? `Ch.${storyCh.number} · ${storyCh.title}` : null,
      preview,
    })
      .then((sess) => {
        game.sessionId = sess.id;
      })
      .catch(() => {});
  } else {
    game.sessionId = null;
  }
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

function executeShot(power, spin = game.spin, aiReasoning = null) {
  const cue = getCueBall();
  if (!cue || cue.pocketed) return;
  const p = Math.max(0.06, Math.min(1, power));

  audio.unlock();
  const shooter = game.currentPlayer;
  const wasBreak = game.isBreakShot;
  const beforeSnap = snapshotBalls();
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
    game.shotCounter += 1;
    game.recordTick = 0;
    game.recordingShot = {
      n: game.shotCounter,
      player: shooter,
      ts: Date.now(),
      angle: Number(angle.toFixed(4)),
      power: Number(p.toFixed(3)),
      spin: { x: Number(spin.x.toFixed(2)), y: Number(spin.y.toFixed(2)) },
      isBreak: wasBreak,
      aiReasoning: aiReasoning || null,
      before: beforeSnap,
      frames: [],
    };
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

  // Track player fouls & pocketed counts
  const shooter = game.currentPlayer;
  const objPocketed = (result.pocketedIds || []).filter((id) => id !== 0).length;
  if (shooter === 0) {
    game.playerPocketed += objPocketed;
    if (result.foul) game.playerFouls += 1;
  }

  // Persist shot replay record into local IndexedDB
  if (game.sessionId && game.recordingShot) {
    const rec = {
      ...game.recordingShot,
      after: snapshotBalls(),
      pocketedIds: result.pocketedIds || [],
      foul: Boolean(result.foul),
      foulReason: result.foulReason || '',
    };
    appendReplayShot(game.sessionId, rec, {
      groups: game.groups,
      playerFouls: game.playerFouls,
      playerPocketed: game.playerPocketed,
    }).catch(() => {});
    game.recordingShot = null;
  }

  if (result.gameOver) {
    game.phase = 'GAME_OVER';
    updateHUD();
    const isAI = game.mode === 'ai';
    const won = result.winner === 0;
    const storyCh = game.activeStoryChapter;

    // Persist session completion + profile XP/stats/story stars locally!
    poolScene.render();
    const endPreview = captureCanvasPreview(canvas);
    if (game.sessionId) {
      finishSession(game.sessionId, {
        winner: result.winner,
        reason: result.reason,
        groups: game.groups,
        preview: endPreview,
        playerFouls: game.playerFouls,
        playerPocketed: game.playerPocketed,
        shotCount: game.shotCounter,
      }).catch(() => {});
    }

    (async () => {
      try {
        const prof = await getProfile();
        prof.gamesPlayed += 1;
        prof.totalBallsPocketed += game.playerPocketed;
        prof.totalFouls += game.playerFouls;
        if (won) {
          prof.wins += 1;
          prof.currentStreak += 1;
          prof.bestStreak = Math.max(prof.bestStreak, prof.currentStreak);
          prof.xp += storyCh ? storyCh.xpReward : game.difficulty === 'hard' ? 140 : game.difficulty === 'medium' ? 90 : 60;
        } else {
          prof.losses += 1;
          prof.currentStreak = 0;
          prof.xp += 20;
        }
        if (storyCh && won) {
          const stars = computeChapterStars({
            won: true,
            playerFouls: game.playerFouls,
            shotCount: game.shotCounter,
          });
          const prev = prof.storyProgress[storyCh.id];
          prof.storyProgress[storyCh.id] = {
            completed: true,
            stars: Math.max(prev?.stars || 0, stars),
            bestShots: prev?.bestShots ? Math.min(prev.bestShots, game.shotCounter) : game.shotCounter,
            completedAt: Date.now(),
          };
        }
        game.profile = await saveProfile(prof);
      } catch {
        // ignore storage errors
      }
    })();

    const winnerLabel = isAI
      ? won
        ? storyCh
          ? `Chapter ${storyCh.number} Cleared!`
          : 'You Win!'
        : `${storyCh ? storyCh.opponent : 'AI'} Wins`
      : `Player ${result.winner + 1} Wins!`;
    modalBadge.textContent = storyCh ? `STORY · CH.${storyCh.number}` : 'GAME OVER';
    modalTitle.textContent = winnerLabel;
    modalSubtitle.textContent = result.reason;
    btnStart.textContent = 'Play Again';
    overlay.classList.remove('hidden');
    if (won || !isAI) audio.playWin();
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
  game.activeStoryChapter = null;
  overlay.classList.add('hidden');
  initRack();
});

// ---- Local Database Modal: Story, Sessions & Replays, Profile/Backup ----
function switchDbTab(name) {
  dbTabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  tabStory.classList.toggle('active', name === 'story');
  tabSessions.classList.toggle('active', name === 'sessions');
  tabProfile.classList.toggle('active', name === 'profile');
  if (name === 'story') renderStoryTab();
  if (name === 'sessions') renderSessionsTab();
  if (name === 'profile') renderProfileTab();
}

async function renderStoryTab() {
  const prof = await getProfile().catch(() => null);
  if (!prof) {
    tabStory.innerHTML = '<div class="empty-state">Local database unavailable in this context.</div>';
    return;
  }
  game.profile = prof;
  const lvlStart = (prof.level - 1) ** 2 * 80;
  const lvlEnd = prof.level ** 2 * 80;
  const pct = Math.max(0, Math.min(100, Math.round(((prof.xp - lvlStart) / Math.max(1, lvlEnd - lvlStart)) * 100)));

  const rows = STORY_CHAPTERS.map((ch) => {
    const prog = prof.storyProgress?.[ch.id];
    const stars = prog?.stars || 0;
    const starStr = `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`;
    return `
      <div class="story-row ${prog?.completed ? 'done' : ''}">
        <div class="story-num">${ch.number}</div>
        <div class="story-info">
          <div class="story-title">${ch.title}</div>
          <div class="story-meta">vs ${ch.opponent} · ${ch.difficulty.toUpperCase()} · +${ch.xpReward} XP</div>
          <div class="story-desc">${ch.story}</div>
        </div>
        <div class="story-stars" title="Best stars">${starStr}</div>
        <button class="play-sm-btn" data-chapter="${ch.id}">${prog?.completed ? 'Replay' : 'Play'}</button>
      </div>
    `;
  }).join('');

  tabStory.innerHTML = `
    <div class="xp-bar-wrap">
      <span>LVL ${prof.level}</span>
      <div class="xp-track"><div class="xp-fill" style="width:${pct}%"></div></div>
      <span>${prof.xp} XP</span>
    </div>
    <div class="story-list">${rows}</div>
  `;

  tabStory.querySelectorAll('[data-chapter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ch = STORY_CHAPTERS.find((c) => c.id === btn.dataset.chapter);
      if (!ch) return;
      audio.unlock();
      game.mode = 'ai';
      game.difficulty = ch.difficulty;
      game.activeStoryChapter = ch;
      dbModal.classList.add('hidden');
      overlay.classList.add('hidden');
      initRack();
    });
  });
}

async function renderSessionsTab() {
  const sessions = await listSessions(40).catch(() => []);
  if (!sessions.length) {
    tabSessions.innerHTML = '<div class="empty-state">No matches saved yet. Play a rack to automatically record its preview &amp; full 3D shot replay!</div>';
    return;
  }

  tabSessions.innerHTML = `<div class="session-grid">${sessions
    .map((s) => {
      const dateStr = new Date(s.startedAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const badgeCls = s.status !== 'completed' ? 'open' : s.winner === 0 ? 'win' : 'loss';
      const badgeTxt = s.status !== 'completed' ? 'In Progress' : s.mode === 'pvp' ? `P${s.winner + 1} Won` : s.winner === 0 ? 'Victory' : 'Defeat';
      const title = s.storyTitle || (s.mode === 'ai' ? `vs AI · ${s.difficulty}` : '2 Players');
      const thumb = s.preview
        ? `<img class="session-thumb" src="${s.preview}" alt="Match preview" />`
        : `<div class="session-thumb empty">No preview</div>`;
      return `
        <div class="session-card">
          ${thumb}
          <div class="session-info">
            <div class="session-head">
              <strong style="font-size:12px">${title}</strong>
              <span class="session-badge ${badgeCls}">${badgeTxt}</span>
            </div>
            <div class="session-sub">${dateStr} · ${s.shotCount || 0} ${(s.shotCount || 0) === 1 ? 'shot' : 'shots'}</div>
            <div class="session-actions">
              <button class="tiny-btn" data-replay="${s.id}">▶ Replay</button>
              <button class="tiny-btn danger" data-del="${s.id}">Delete</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('')}</div>`;

  tabSessions.querySelectorAll('[data-replay]').forEach((btn) => {
    btn.addEventListener('click', () => startSessionReplay(btn.dataset.replay));
  });
  tabSessions.querySelectorAll('[data-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await deleteSession(btn.dataset.del);
      renderSessionsTab();
    });
  });
}

async function renderProfileTab() {
  const prof = await getProfile().catch(() => null);
  const sessions = await listSessions(200).catch(() => []);
  if (!prof) {
    tabProfile.innerHTML = '<div class="empty-state">Local database unavailable.</div>';
    return;
  }
  const winRate = prof.gamesPlayed ? Math.round((prof.wins / prof.gamesPlayed) * 100) : 0;
  const chaptersDone = Object.values(prof.storyProgress || {}).filter((p) => p.completed).length;

  tabProfile.innerHTML = `
    <div class="stats-grid">
      <div class="stat-box"><div class="stat-val">${prof.level}</div><div class="stat-lbl">Player Level (${prof.xp} XP)</div></div>
      <div class="stat-box"><div class="stat-val">${prof.wins}/${prof.gamesPlayed}</div><div class="stat-lbl">Wins (${winRate}%)</div></div>
      <div class="stat-box"><div class="stat-val">${chaptersDone}/${STORY_CHAPTERS.length}</div><div class="stat-lbl">Story Chapters</div></div>
      <div class="stat-box"><div class="stat-val">${prof.totalBallsPocketed}</div><div class="stat-lbl">Balls Pocketed</div></div>
      <div class="stat-box"><div class="stat-val">${prof.bestStreak}</div><div class="stat-lbl">Best Win Streak</div></div>
      <div class="stat-box"><div class="stat-val">${sessions.length}</div><div class="stat-lbl">Saved Replays</div></div>
    </div>
    <div class="db-actions-row">
      <button id="btn-export-db" class="action-btn">Export Backup (JSON)</button>
      <button id="btn-import-db" class="action-btn">Import Backup</button>
      <button id="btn-clear-db" class="tiny-btn danger" style="padding:7px 12px">Reset Local DB</button>
    </div>
    <p style="margin-top:12px;font-size:11.5px;color:var(--text-muted);line-height:1.45">
      Stored locally in your browser / desktop app via <b>IndexedDB</b> (<code>EightBallPoolDB</code>): story progress, match previews, shot logs, and full 3D replay frames. Zero cloud account required.
    </p>
  `;

  document.getElementById('btn-export-db')?.addEventListener('click', async () => {
    const json = await exportDatabaseJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `8ball-pool-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('Local database backup exported!', false, 2000);
  });
  document.getElementById('btn-import-db')?.addEventListener('click', () => dbImportInput.click());
  document.getElementById('btn-clear-db')?.addEventListener('click', async () => {
    if (!confirm('Clear all saved story progress, match previews, and replays?')) return;
    await clearAllData();
    game.profile = await getProfile();
    renderProfileTab();
    showToast('Local database cleared.', false, 2000);
  });
}

dbImportInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    await importDatabaseJSON(await file.text());
    game.profile = await getProfile();
    renderProfileTab();
    showToast('Backup restored successfully!', false, 2400);
  } catch (err) {
    showToast(`Import failed: ${err.message}`, true, 3000);
  }
  dbImportInput.value = '';
});

btnHistory.addEventListener('click', () => {
  dbModal.classList.remove('hidden');
  switchDbTab('story');
});
btnDbClose.addEventListener('click', () => dbModal.classList.add('hidden'));
dbTabs.forEach((tab) => tab.addEventListener('click', () => switchDbTab(tab.dataset.tab)));

// ---- Live 3D Shot-by-Shot Replay Player ----
async function startSessionReplay(sessionId) {
  const rep = await getReplay(sessionId);
  if (!rep.shots || !rep.shots.length) {
    showToast('This match has no recorded shots yet.', true, 2200);
    return;
  }
  dbModal.classList.add('hidden');
  overlay.classList.add('hidden');
  game.phase = 'REPLAY';
  game.replay = {
    active: true,
    shots: rep.shots,
    shotIdx: 0,
    frameIdx: 0,
    timer: 0,
    paused: false,
    speed: 1,
  };
  replayBar.classList.remove('hidden');
  document.body.classList.add('in-replay');
  repPlay.textContent = '⏸';
  repSpeed.textContent = '1×';
  loadReplayShot(0);
}

function loadReplayShot(idx) {
  const r = game.replay;
  r.shotIdx = Math.max(0, Math.min(r.shots.length - 1, idx));
  r.frameIdx = 0;
  r.timer = 0;
  const shot = r.shots[r.shotIdx];
  applyBallSnapshot(shot.before);
  game.aimAngle = shot.angle;
  game.power = shot.power;
  replayLabel.textContent = `Shot ${r.shotIdx + 1} / ${r.shots.length} · P${shot.player + 1}`;
  if (shot.aiReasoning) {
    showAIReasoning(shot.aiReasoning, Infinity);
  } else {
    hideAIReasoning(0);
  }
  showToast(
    shot.foul
      ? `Replay: P${shot.player + 1} — ${shot.foulReason}`
      : shot.pocketedIds?.length
      ? `Replay: P${shot.player + 1} pocketed #${shot.pocketedIds.join(', #')}`
      : `Replay: P${shot.player + 1} shot (${Math.round(shot.power * 100)}%)`,
    shot.foul,
    2000
  );
}

function exitReplay(resetToMenu = true) {
  game.replay.active = false;
  replayBar.classList.add('hidden');
  document.body.classList.remove('in-replay');
  hideAIReasoning(0);
  if (resetToMenu) {
    initRack(false);
    game.phase = 'MENU';
    overlay.classList.remove('hidden');
  }
}

repPrev.addEventListener('click', () => loadReplayShot(game.replay.shotIdx - 1));
repNext.addEventListener('click', () => loadReplayShot(game.replay.shotIdx + 1));
repPlay.addEventListener('click', () => {
  game.replay.paused = !game.replay.paused;
  repPlay.textContent = game.replay.paused ? '▶' : '⏸';
});
repSpeed.addEventListener('click', () => {
  game.replay.speed = game.replay.speed === 1 ? 2 : 1;
  repSpeed.textContent = `${game.replay.speed}×`;
});
repExit.addEventListener('click', () => exitReplay(true));

// Prevent context menu on canvas so right-drag orbits seamlessly
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('resize', () => poolScene.resize());

// ---- Main Loop ----
// Show a live racked table immediately behind the start modal (without creating a dummy DB session)!
initRack(false);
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
      executeShot(plan.power, plan.spin, plan.reasoning);
    }
  }

  // Cue strike follow-through animation
  poolScene.updateCueStrikeAnim(dt);

  // Live 3D Replay Playback step
  if (game.phase === 'REPLAY' && game.replay.active) {
    const r = game.replay;
    const shot = r.shots[r.shotIdx];
    if (!r.paused && shot) {
      r.timer += dt * r.speed;
      const frameStep = 0.048; // ~21 Hz keyframes
      while (r.timer >= frameStep) {
        r.timer -= frameStep;
        if (shot.frames && r.frameIdx < shot.frames.length) {
          applyBallSnapshot(shot.frames[r.frameIdx]);
          r.frameIdx += 1;
        } else {
          applyBallSnapshot(shot.after);
          if (r.shotIdx < r.shots.length - 1) {
            loadReplayShot(r.shotIdx + 1);
          } else {
            r.paused = true;
            repPlay.textContent = '▶';
          }
          break;
        }
      }
    }
  }

  // Physics step
  if (game.phase === 'BALLS_MOVING') {
    const { moving, events } = stepPhysics(game.balls, dt, game.shotLog);
    // Record compact ~20 Hz keyframe snapshot for 3D replay playback
    if (game.recordingShot) {
      game.recordTick += 1;
      if (game.recordTick % 3 === 0 && game.recordingShot.frames.length < 180) {
        game.recordingShot.frames.push(snapshotBalls());
      }
    }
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
