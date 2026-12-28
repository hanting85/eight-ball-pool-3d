import { BALL_D, BALL_R, FOOTSPOT_X, HEADSTRING_X, HALF_W, HALF_H } from './constants.js';

// Create standard 8-ball triangle rack positions with 8-ball in center,
// one solid and one stripe on the back corners.
export function createRackPositions() {
  const solids = [1, 2, 3, 4, 5, 6, 7];
  const stripes = [9, 10, 11, 12, 13, 14, 15];
  shuffle(solids);
  shuffle(stripes);

  // Pick back corners (positions 10 and 14 in 0-indexed row layout)
  const backLeft = solids.pop();
  const backRight = stripes.pop();
  const pool = [...solids, ...stripes];
  shuffle(pool);

  const slots = new Array(15);
  slots[4] = 8; // Center of row 3 (index 4 in triangle)
  slots[10] = backLeft;
  slots[14] = backRight;

  let pIdx = 0;
  for (let i = 0; i < 15; i++) {
    if (slots[i] === undefined) slots[i] = pool[pIdx++];
  }

  const rowSpacing = BALL_D * Math.sqrt(3) * 0.5 + 0.0008;
  const colSpacing = BALL_D + 0.0008;

  const positions = [{ id: 0, x: HEADSTRING_X, z: 0 }];
  let idx = 0;
  for (let row = 0; row < 5; row++) {
    const count = row + 1;
    const x = FOOTSPOT_X + row * rowSpacing;
    const zStart = -((count - 1) * colSpacing) / 2;
    for (let col = 0; col < count; col++) {
      const z = zStart + col * colSpacing;
      positions.push({ id: slots[idx++], x, z });
    }
  }
  return positions;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

export function getBallGroup(id) {
  if (id === 0) return 'cue';
  if (id === 8) return 'eight';
  if (id >= 1 && id <= 7) return 'solids';
  return 'stripes';
}

export function isGroupCleared(balls, group) {
  if (!group) return false;
  return balls.every((b) => b.pocketed || getBallGroup(b.id) !== group);
}

export function remainingCount(balls, group) {
  if (!group) return 7;
  return balls.filter((b) => !b.pocketed && getBallGroup(b.id) === group).length;
}

// Evaluate the outcome of a completed shot under classic 8-Ball rules.
export function evaluateShot({ state, balls, shotLog }) {
  const player = state.currentPlayer; // 0 or 1
  const other = 1 - player;
  const playerGroup = state.groups[player]; // null | 'solids' | 'stripes'
  const isBreak = state.isBreakShot;

  const pocketedIds = shotLog.pocketedBalls.slice();
  const cueScratched = shotLog.scratch || pocketedIds.includes(0);
  const eightPocketed = pocketedIds.includes(8);
  const objectPocketed = pocketedIds.filter((id) => id !== 0 && id !== 8);
  const firstHitId = shotLog.firstHitBallId;
  const hitRailAfterContact = shotLog.railAfterFirstHit;

  // Did player start this turn needing the 8-ball?
  const onEightBeforeShot = Boolean(playerGroup && isGroupCleared(balls.map((b) => (
    pocketedIds.includes(b.id) ? { ...b, pocketed: false } : b
  )), playerGroup));

  let foul = false;
  let foulReason = '';

  // Rule checks for foul (except on 8-ball win/loss checked right after)
  if (cueScratched) {
    foul = true;
    foulReason = 'Scratch! Cue ball pocketed.';
  } else if (firstHitId === null) {
    foul = true;
    foulReason = 'Foul: Cue ball missed all balls.';
  } else if (playerGroup !== null) {
    const firstGroup = getBallGroup(firstHitId);
    if (onEightBeforeShot) {
      if (firstGroup !== 'eight') {
        foul = true;
        foulReason = 'Foul: Must strike the 8-ball first.';
      }
    } else if (firstGroup !== playerGroup) {
      foul = true;
      foulReason = `Foul: Hit ${firstGroup === 'eight' ? 'the 8-ball' : firstGroup} instead of ${playerGroup}.`;
    }
  }

  // No rail contact / no pocket after first hit
  if (!foul && objectPocketed.length === 0 && !eightPocketed && !hitRailAfterContact) {
    foul = true;
    foulReason = 'Foul: No rail contact after hitting a ball.';
  }

  // 8-ball pocketed outcome
  if (eightPocketed) {
    if (isBreak) {
      // Friendly house rule: spotting or re-rack on break? Better yet, win only? Wait:
      // Standard APA/WPA: pocketing 8 on break without scratch wins, scratch loses.
      if (cueScratched) {
        return {
          gameOver: true,
          winner: other,
          reason: `P${player + 1} scratched while pocketing the 8-ball on the break!`,
          foul: true,
          foulReason: 'Scratch on the 8-ball!',
          assignedGroups: null,
          keepTurn: false,
          ballInHand: false,
          behindHeadstring: false,
          pocketedIds,
        };
      }
      return {
        gameOver: true,
        winner: player,
        reason: `8-ball on the break! Player ${player + 1} wins instantly!`,
        foul: false,
        foulReason: '',
        assignedGroups: null,
        keepTurn: true,
        ballInHand: false,
        behindHeadstring: false,
        pocketedIds,
      };
    }

    if (onEightBeforeShot && !foul) {
      return {
        gameOver: true,
        winner: player,
        reason: `Player ${player + 1} legally pocketed the 8-ball!`,
        foul: false,
        foulReason: '',
        assignedGroups: null,
        keepTurn: true,
        ballInHand: false,
        behindHeadstring: false,
        pocketedIds,
      };
    }

    return {
      gameOver: true,
      winner: other,
      reason: foul
        ? `Player ${player + 1} fouled while pocketing the 8-ball!`
        : `Player ${player + 1} pocketed the 8-ball too early!`,
      foul: true,
      foulReason: '8-ball loss',
      assignedGroups: null,
      keepTurn: false,
      ballInHand: false,
      behindHeadstring: false,
      pocketedIds,
    };
  }

  // Assign open table groups after break when a single group is first legally pocketed
  let assignedGroups = null;
  let keepTurn = false;

  if (!isBreak && state.groups[0] === null && !foul && objectPocketed.length > 0) {
    const firstPocketedGroup = getBallGroup(objectPocketed[0]);
    assignedGroups = [null, null];
    assignedGroups[player] = firstPocketedGroup;
    assignedGroups[other] = firstPocketedGroup === 'solids' ? 'stripes' : 'solids';
    keepTurn = true;
  } else if (!foul) {
    if (isBreak && objectPocketed.length > 0) {
      keepTurn = true;
    } else if (playerGroup !== null) {
      const pocketedOwn = objectPocketed.some((id) => getBallGroup(id) === playerGroup);
      keepTurn = pocketedOwn;
    } else if (objectPocketed.length > 0) {
      keepTurn = true;
    }
  }

  const nextPlayer = keepTurn ? player : other;

  return {
    gameOver: false,
    winner: null,
    reason: '',
    foul,
    foulReason,
    assignedGroups,
    keepTurn,
    nextPlayer,
    ballInHand: foul,
    behindHeadstring: foul && isBreak && cueScratched,
    pocketedIds,
  };
}

// Validate a cue ball placement position during Ball-in-Hand
export function isValidCuePlacement(x, z, balls, behindHeadstring = false) {
  const pad = BALL_R + 0.004;
  if (x < -HALF_W + pad || x > HALF_W - pad) return false;
  if (z < -HALF_H + pad || z > HALF_H - pad) return false;
  if (behindHeadstring && x > HEADSTRING_X) return false;

  const minDistSq = (BALL_D + 0.004) ** 2;
  for (const b of balls) {
    if (b.id === 0 || b.pocketed) continue;
    const dx = x - b.x;
    const dz = z - b.z;
    if (dx * dx + dz * dz < minDistSq) return false;
  }
  return true;
}
