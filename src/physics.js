import {
  ALL_WALL_SEGMENTS,
  BALL_D,
  BALL_R,
  HALF_H,
  HALF_W,
  PHYSICS,
  POCKETS,
} from './constants.js';
import { getBallGroup, isGroupCleared } from './rules.js';

export function createShotLog() {
  return {
    firstHitBallId: null,
    railAfterFirstHit: false,
    pocketedBalls: [],
    scratch: false,
    events: [], // { type: 'ball'|'rail'|'pocket', intensity, x, z, ballId? }
  };
}

// Advance physics simulation by dt seconds using fixed substeps.
// Returns { moving: boolean, events: Array }
export function stepPhysics(balls, dt, shotLog) {
  const clampedDt = Math.min(dt, 0.05);
  const subDt = clampedDt / PHYSICS.substeps;
  const events = [];

  for (let s = 0; s < PHYSICS.substeps; s++) {
    // 1. Move active balls & apply friction/spin
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (b.pocketed) {
        // Animate falling into pocket well
        if (b.dropProgress < 1) {
          b.dropProgress = Math.min(1, b.dropProgress + subDt * 3.8);
          b.x += (b.pocketX - b.x) * Math.min(1, subDt * 12);
          b.z += (b.pocketZ - b.z) * Math.min(1, subDt * 12);
          b.y = BALL_R - b.dropProgress * b.dropProgress * 0.22;
          b.vx *= 0.92;
          b.vz *= 0.92;
        }
        continue;
      }

      const speed = Math.hypot(b.vx, b.vz);
      if (speed > 0) {
        // Rolling friction + slight viscous damping
        const decel = PHYSICS.rollingDrag + speed * PHYSICS.linearDamping;
        const newSpeed = Math.max(0, speed - decel * subDt);
        const scale = newSpeed / speed;
        b.vx *= scale;
        b.vz *= scale;

        // If cue ball has remaining follow/draw before first contact, slight felt coupling
        if (b.id === 0 && b.postHitTimer > 0) {
          b.postHitTimer = Math.max(0, b.postHitTimer - subDt);
          const blend = Math.min(1, subDt * 6.5);
          b.vx += b.followVx * blend;
          b.vz += b.followVz * blend;
          b.followVx *= Math.max(0, 1 - blend * 1.15);
          b.followVz *= Math.max(0, 1 - blend * 1.15);
        }

        // Decay english spin gradually
        b.english *= Math.max(0, 1 - PHYSICS.spinDecay * subDt);
        if (Math.abs(b.english) < 0.005) b.english = 0;

        b.x += b.vx * subDt;
        b.z += b.vz * subDt;
      }

      // 2. Pocket capture check & gravity funnel
      let captured = false;
      for (let p = 0; p < POCKETS.length; p++) {
        const pk = POCKETS[p];
        const dx = b.x - pk.x;
        const dz = b.z - pk.z;
        const dist = Math.hypot(dx, dz);

        if (dist < pk.r) {
          // Strong funneling once ball center enters pocket mouth
          if (dist < pk.r * 0.80) {
            b.pocketed = true;
            b.pocketId = pk.id;
            b.pocketX = pk.x;
            b.pocketZ = pk.z;
            b.dropProgress = 0;
            b.y = BALL_R;
            b.followVx = 0;
            b.followVz = 0;
            b.postHitTimer = 0;

            if (shotLog) {
              shotLog.pocketedBalls.push(b.id);
              if (b.id === 0) shotLog.scratch = true;
            }
            events.push({ type: 'pocket', intensity: 1, x: pk.x, z: pk.z, ballId: b.id });
            captured = true;
            break;
          } else {
            // Subtle pull down into pocket lip
            const pull = (1 - dist / pk.r) * 7.5 * subDt;
            const inv = dist > 1e-5 ? 1 / dist : 0;
            b.vx -= dx * inv * pull;
            b.vz -= dz * inv * pull;
          }
        }
      }
      if (captured) continue;

      // 3. Cushion & pocket-jaw segment collisions
      for (let w = 0; w < ALL_WALL_SEGMENTS.length; w++) {
        const seg = ALL_WALL_SEGMENTS[w];
        const sx = seg.x2 - seg.x1;
        const sz = seg.z2 - seg.z1;
        const segLenSq = sx * sx + sz * sz;
        let t = ((b.x - seg.x1) * sx + (b.z - seg.z1) * sz) / segLenSq;
        t = Math.max(0, Math.min(1, t));
        const cx = seg.x1 + sx * t;
        const cz = seg.z1 + sz * t;

        const dx = b.x - cx;
        const dz = b.z - cz;
        const distSq = dx * dx + dz * dz;

        if (distSq < BALL_R * BALL_R && distSq > 1e-10) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;

          // Push out of wall
          const overlap = BALL_R - dist;
          b.x += nx * overlap;
          b.z += nz * overlap;

          const vn = b.vx * nx + b.vz * nz;
          if (vn < 0) {
            const tx = -nz;
            const tz = nx;
            let vt = b.vx * tx + b.vz * tz;

            // Side-spin (english) kick along cushion tangent (right-hand CCW -> opposite to slip!)
            if (b.id === 0 && Math.abs(b.english) > 0.01) {
              const kick = b.english * Math.abs(vn) * PHYSICS.englishRailEffect;
              vt -= kick;
              b.english *= 0.48;
            }

            const newVn = -vn * PHYSICS.restitutionRail;
            const newVt = vt * 0.96;
            b.vx = nx * newVn + tx * newVt;
            b.vz = nz * newVn + tz * newVt;

            const intensity = Math.min(1, Math.abs(vn) / 3.8);
            if (intensity > 0.03) {
              events.push({ type: 'rail', intensity, x: cx, z: cz, ballId: b.id });
            }
            if (shotLog && shotLog.firstHitBallId !== null && Math.abs(vn) > 0.08) {
              shotLog.railAfterFirstHit = true;
            }
          }
        }
      }

      // Safety clamp so no ultra-fast freak collision ever escapes the outer frame
      const hardX = HALF_W + 0.075;
      const hardZ = HALF_H + 0.075;
      if (Math.abs(b.x) > hardX) {
        b.x = Math.sign(b.x) * hardX;
        b.vx *= -0.5;
      }
      if (Math.abs(b.z) > hardZ) {
        b.z = Math.sign(b.z) * hardZ;
        b.vz *= -0.5;
      }
    }

    // 4. Ball-to-ball elastic collisions
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        const minDist = BALL_D;

        if (distSq < minDist * minDist && distSq > 1e-10) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;

          // Positional separation (equal mass)
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;

          // Relative velocity along contact normal
          const dvx = a.vx - b.vx;
          const dvz = a.vz - b.vz;
          const relVel = dvx * nx + dvz * nz;

          if (relVel > 0) {
            const impulse = relVel * (1 + PHYSICS.restitutionBall) * 0.5;
            a.vx -= nx * impulse;
            a.vz -= nz * impulse;
            b.vx += nx * impulse;
            b.vz += nz * impulse;

            // Log first ball hit by cue ball
            if (shotLog && shotLog.firstHitBallId === null) {
              if (a.id === 0) {
                shotLog.firstHitBallId = b.id;
                applyFollowDrawOnContact(a, relVel);
              } else if (b.id === 0) {
                shotLog.firstHitBallId = a.id;
                applyFollowDrawOnContact(b, relVel);
              }
            }

            const intensity = Math.min(1, relVel / 3.4);
            if (intensity > 0.025) {
              events.push({
                type: 'ball',
                intensity,
                x: (a.x + b.x) * 0.5,
                z: (a.z + b.z) * 0.5,
              });
            }
          }
        }
      }
    }
  }

  // 5. Stop threshold check
  let moving = false;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) {
      if (b.dropProgress < 1) moving = true;
      continue;
    }
    const speed = Math.hypot(b.vx, b.vz);
    const hasPendingSpin = b.id === 0 && b.postHitTimer > 0 && Math.hypot(b.followVx, b.followVz) > 0.02;
    if (speed < PHYSICS.stopSpeed && !hasPendingSpin) {
      b.vx = 0;
      b.vz = 0;
      b.english = 0;
      b.followVx = 0;
      b.followVz = 0;
      b.postHitTimer = 0;
    } else {
      moving = true;
    }
  }

  return { moving, events };
}

function applyFollowDrawOnContact(cue, impactSpeed) {
  if (Math.abs(cue.pendingTopBack) < 0.02) return;
  const strength = Math.min(impactSpeed, 4.2) * cue.pendingTopBack * PHYSICS.topBackSpinAccel;
  cue.followVx = cue.shotDirX * strength;
  cue.followVz = cue.shotDirZ * strength;
  cue.postHitTimer = 0.28;
  cue.pendingTopBack = 0;
}

// Raycast circle (ghost ball) against object balls and table cushions for aiming guide.
export function computeAimPrediction(cue, dirX, dirZ, balls) {
  let bestDist = 4.2;
  let hitType = 'none';
  let targetBall = null;

  // 1. Check sphere-ray intersection with every active object ball (expanded radius = BALL_D)
  const hitR = BALL_D;
  const hitRSq = hitR * hitR;

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.id === 0 || b.pocketed) continue;
    const ocX = b.x - cue.x;
    const ocZ = b.z - cue.z;
    const proj = ocX * dirX + ocZ * dirZ;
    if (proj <= 0) continue;

    const perpSq = ocX * ocX + ocZ * ocZ - proj * proj;
    if (perpSq >= hitRSq) continue;

    const thc = Math.sqrt(hitRSq - perpSq);
    const t = proj - thc;
    if (t >= 0 && t < bestDist) {
      bestDist = t;
      hitType = 'ball';
      targetBall = b;
    }
  }

  // 2. Check cushion bounds (inner rail planes offset by BALL_R)
  const innerX = HALF_W - BALL_R;
  const innerZ = HALF_H - BALL_R;
  const checkPlane = (t) => {
    if (t > 0 && t < bestDist) {
      bestDist = t;
      hitType = 'rail';
      targetBall = null;
    }
  };
  if (Math.abs(dirX) > 1e-6) {
    if (dirX > 0) checkPlane((innerX - cue.x) / dirX);
    else checkPlane((-innerX - cue.x) / dirX);
  }
  if (Math.abs(dirZ) > 1e-6) {
    if (dirZ > 0) checkPlane((innerZ - cue.z) / dirZ);
    else checkPlane((-innerZ - cue.z) / dirZ);
  }

  const ghostX = cue.x + dirX * bestDist;
  const ghostZ = cue.z + dirZ * bestDist;

  let objDirX = 0;
  let objDirZ = 0;
  let cueDeflectX = 0;
  let cueDeflectZ = 0;
  let deflectMag = 0;

  if (hitType === 'ball' && targetBall) {
    const nx = targetBall.x - ghostX;
    const nz = targetBall.z - ghostZ;
    const len = Math.hypot(nx, nz) || 1;
    objDirX = nx / len;
    objDirZ = nz / len;

    // 90° tangent line for cue ball stun deflection
    const vn = dirX * objDirX + dirZ * objDirZ;
    const tx = dirX - objDirX * vn;
    const tz = dirZ - objDirZ * vn;
    deflectMag = Math.hypot(tx, tz);
    if (deflectMag > 0.02) {
      cueDeflectX = tx / deflectMag;
      cueDeflectZ = tz / deflectMag;
    }
  }

  return {
    hitType,
    dist: bestDist,
    ghostX,
    ghostZ,
    targetBall,
    objDirX,
    objDirZ,
    cueDeflectX,
    cueDeflectZ,
    deflectMag,
  };
}

// Check if line segment (x1,z1)->(x2,z2) is clear of blocking balls
function isPathClear(x1, z1, x2, z2, balls, ignoreIds, clearance = BALL_D * 0.99) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return false;
  const ux = dx / len;
  const uz = dz / len;
  const clrSq = clearance * clearance;

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed || ignoreIds.includes(b.id)) continue;
    const vx = b.x - x1;
    const vz = b.z - z1;
    const proj = vx * ux + vz * uz;
    if (proj <= 0 || proj >= len) continue;
    const perpSq = vx * vx + vz * vz - proj * proj;
    if (perpSq < clrSq) return false;
  }
  return true;
}

const POCKET_NAMES = [
  'Top-Left Corner',
  'Top Side',
  'Top-Right Corner',
  'Bottom-Left Corner',
  'Bottom Side',
  'Bottom-Right Corner',
];

// Smart AI shot selector for Easy / Medium / Hard with transparent reasoning log
export function chooseAIShot({ balls, aiGroup, isBreakShot, difficulty = 'medium' }) {
  const cue = balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) {
    return {
      angle: 0,
      power: 0.65,
      spin: { x: 0, y: 0 },
      reasoning: {
        headline: 'Recovering cue ball',
        steps: ['Cue ball unavailable — defaulting to center line shot.'],
        candidates: [],
      },
    };
  }

  if (isBreakShot) {
    const apex = balls.find((b) => !b.pocketed && b.id !== 0);
    const baseAngle = apex ? Math.atan2(apex.z - cue.z, apex.x - cue.x) : 0;
    const jitter = (Math.random() - 0.5) * 0.035;
    const power = 0.92 + Math.random() * 0.08;
    return {
      angle: baseAngle + jitter,
      power,
      spin: { x: 0, y: 0.15 },
      reasoning: {
        headline: 'Power Break Shot',
        steps: [
          `Target: head ball #${apex ? apex.id : '?'} at rack apex`,
          `Applied slight top-spin (+15%) to hold center table`,
          `Selected ${Math.round(power * 100)}% break power`,
        ],
        candidates: [],
      },
    };
  }

  // Determine legal target balls
  const onEight = Boolean(aiGroup && isGroupCleared(balls, aiGroup));
  let candidates;
  let targetLabel;
  if (onEight) {
    candidates = balls.filter((b) => !b.pocketed && b.id === 8);
    targetLabel = 'the 8-ball';
  } else if (aiGroup) {
    candidates = balls.filter((b) => !b.pocketed && getBallGroup(b.id) === aiGroup);
    targetLabel = `${aiGroup} (${candidates.length} left)`;
  } else {
    candidates = balls.filter((b) => !b.pocketed && b.id !== 0 && b.id !== 8);
    targetLabel = `open table (${candidates.length} object balls)`;
  }

  let bestShot = null;
  let bestScore = -Infinity;
  const totalLines = candidates.length * POCKETS.length;
  const playable = [];
  let blockedCount = 0;
  let steepCount = 0;

  for (const ball of candidates) {
    for (const pk of POCKETS) {
      const targetX = pk.x + (pk.isSide ? 0 : Math.sign(-pk.x) * 0.015);
      const targetZ = pk.z + Math.sign(-pk.z) * (pk.isSide ? 0.02 : 0.015);

      const bpX = targetX - ball.x;
      const bpZ = targetZ - ball.z;
      const bpLen = Math.hypot(bpX, bpZ);
      if (bpLen < 0.05) continue;
      const uX = bpX / bpLen;
      const uZ = bpZ / bpLen;

      const ghostX = ball.x - uX * BALL_D;
      const ghostZ = ball.z - uZ * BALL_D;

      if (Math.abs(ghostX) > HALF_W - BALL_R * 0.9 || Math.abs(ghostZ) > HALF_H - BALL_R * 0.9) {
        steepCount++;
        continue;
      }

      const cgX = ghostX - cue.x;
      const cgZ = ghostZ - cue.z;
      const cgLen = Math.hypot(cgX, cgZ);
      if (cgLen < 0.04) continue;
      const cX = cgX / cgLen;
      const cZ = cgZ / cgLen;

      const cutDot = cX * uX + cZ * uZ;
      if (cutDot < 0.24) {
        steepCount++;
        continue;
      }

      if (!isPathClear(cue.x, cue.z, ghostX, ghostZ, balls, [0, ball.id], BALL_D * 0.96)) {
        blockedCount++;
        continue;
      }
      if (!isPathClear(ball.x, ball.z, targetX, targetZ, balls, [0, ball.id], BALL_D * 0.90)) {
        blockedCount++;
        continue;
      }

      let score = cutDot * 3.0 - bpLen * 0.95 - cgLen * 0.45;
      if (pk.isSide && cutDot < 0.6) score -= 0.7;

      let scratchRisk = false;
      const tx = cX - uX * cutDot;
      const tz = cZ - uZ * cutDot;
      const tLen = Math.hypot(tx, tz);
      if (tLen > 0.1) {
        const dX = tx / tLen;
        const dZ = tz / tLen;
        for (const spk of POCKETS) {
          const sx = spk.x - ghostX;
          const sz = spk.z - ghostZ;
          const proj = sx * dX + sz * dZ;
          if (proj > 0) {
            const perp = Math.abs(sx * dZ - sz * dX);
            if (perp < spk.r * 0.9) {
              score -= 0.9;
              scratchRisk = true;
            }
          }
        }
      }

      const distFactor = Math.min(1, (cgLen * 0.45 + bpLen * 0.85) / 2.2);
      const power = Math.min(0.88, Math.max(0.32, 0.34 + distFactor * 0.45 + (1 - cutDot) * 0.16));
      const cutDeg = Math.round((Math.acos(Math.max(-1, Math.min(1, cutDot))) * 180) / Math.PI);
      const entry = {
        ballId: ball.id,
        pocketId: pk.id,
        pocketName: POCKET_NAMES[pk.id] || 'Pocket',
        cutDeg,
        score: Number(score.toFixed(2)),
        scratchRisk,
        angle: Math.atan2(cZ, cX),
        power,
        spin: { x: 0, y: 0 },
      };
      playable.push(entry);

      if (score > bestScore) {
        bestScore = score;
        bestShot = entry;
      }
    }
  }

  playable.sort((a, b) => b.score - a.score);
  const topCandidates = playable.slice(0, 3);
  const steps = [
    `Scanning ${targetLabel} × 6 pockets (${totalLines} lines)`,
    `Filtered ${blockedCount} blocked & ${steepCount} steep-cut paths → ${playable.length} playable`,
  ];
  let headline;

  // Fallback: hit closest unobstructed legal ball directly (safe legal contact)
  if (!bestShot && candidates.length > 0) {
    let closest = candidates[0];
    let minD = Infinity;
    for (const ball of candidates) {
      const d = Math.hypot(ball.x - cue.x, ball.z - cue.z);
      const clear = isPathClear(cue.x, cue.z, ball.x, ball.z, balls, [0, ball.id], BALL_D * 0.9);
      const eff = clear ? d : d + 10;
      if (eff < minD) {
        minD = eff;
        closest = ball;
      }
    }
    bestShot = {
      ballId: closest.id,
      pocketName: 'Safety contact',
      cutDeg: 0,
      score: 0,
      scratchRisk: false,
      angle: Math.atan2(closest.z - cue.z, closest.x - cue.x),
      power: 0.56,
      spin: { x: 0, y: 0 },
    };
    headline = `Safety shot → contact #${closest.id}`;
    steps.push(`No clean pocket line available — playing legal contact on #${closest.id}`);
    steps.push(`Selected gentle ${Math.round(bestShot.power * 100)}% power to avoid foul`);
  } else if (bestShot) {
    headline = `Targeting #${bestShot.ballId} → ${bestShot.pocketName}`;
    steps.push(`Best line: #${bestShot.ballId} (${bestShot.cutDeg}° cut, score ${bestShot.score.toFixed(2)})`);
    steps.push(
      bestShot.scratchRisk
        ? 'Cue tangent check: slight scratch risk (penalized score)'
        : 'Cue tangent check: safe — clear of all pockets'
    );
    steps.push(`Selected ${Math.round(bestShot.power * 100)}% power (${difficulty} aim precision)`);
  } else {
    headline = 'Scanning table';
  }

  // Apply difficulty inaccuracy jitter
  const outAngle = bestShot ? bestShot.angle : 0;
  const outPower = bestShot ? bestShot.power : 0.5;
  const spread = difficulty === 'easy' ? 0.085 : difficulty === 'medium' ? 0.032 : 0.008;
  const pSpread = difficulty === 'easy' ? 0.22 : difficulty === 'medium' ? 0.10 : 0.04;

  return {
    angle: outAngle + (Math.random() - 0.5) * spread,
    power: Math.min(0.95, Math.max(0.24, outPower + (Math.random() - 0.5) * pSpread)),
    spin: { x: 0, y: 0 },
    altAngles: topCandidates.map((c) => c.angle),
    reasoning: {
      headline,
      steps,
      candidates: topCandidates.map((c) => ({
        ballId: c.ballId,
        pocketName: c.pocketName,
        cutDeg: c.cutDeg,
        score: c.score,
      })),
    },
  };
}
