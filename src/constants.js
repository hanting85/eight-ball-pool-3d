export const PLAY_W = 2.60;
export const PLAY_H = 1.30;
export const HALF_W = PLAY_W / 2;
export const HALF_H = PLAY_H / 2;

export const BALL_R = 0.036;
export const BALL_D = BALL_R * 2;

// Headstring (left quarter line for break / break-scratch ball-in-hand)
export const HEADSTRING_X = -PLAY_W * 0.25;
export const FOOTSPOT_X = PLAY_W * 0.25;

// Table frame / rail dimensions
export const RAIL_WIDTH = 0.135;
export const RAIL_HEIGHT = 0.058;
export const CUSHION_WIDTH = 0.045;
export const SLATE_THICKNESS = 0.085;
export const APRON_HEIGHT = 0.175;
export const LEG_HEIGHT = 0.72;

// Pocket mouth gaps (measured from inner cushion corners / center)
export const CORNER_GAP = 0.098;
export const SIDE_GAP = 0.068;

// Pockets (x, z, capture radius, visual rim radius, isSide)
export const POCKETS = [
  { id: 0, x: -HALF_W - 0.012, z: -HALF_H - 0.012, r: 0.084, rimR: 0.072, isSide: false },
  { id: 1, x: 0, z: -HALF_H - 0.032, r: 0.079, rimR: 0.068, isSide: true },
  { id: 2, x: HALF_W + 0.012, z: -HALF_H - 0.012, r: 0.084, rimR: 0.072, isSide: false },
  { id: 3, x: -HALF_W - 0.012, z: HALF_H + 0.012, r: 0.084, rimR: 0.072, isSide: false },
  { id: 4, x: 0, z: HALF_H + 0.032, r: 0.079, rimR: 0.068, isSide: true },
  { id: 5, x: HALF_W + 0.012, z: HALF_H + 0.012, r: 0.084, rimR: 0.072, isSide: false },
];

// Six cushion line segments (exact inner bounce faces)
export const CUSHION_SEGMENTS = [
  // Top-left & Top-right (z = -HALF_H)
  { x1: -HALF_W + CORNER_GAP, z1: -HALF_H, x2: -SIDE_GAP, z2: -HALF_H, nx: 0, nz: 1 },
  { x1: SIDE_GAP, z1: -HALF_H, x2: HALF_W - CORNER_GAP, z2: -HALF_H, nx: 0, nz: 1 },
  // Bottom-left & Bottom-right (z = +HALF_H)
  { x1: -HALF_W + CORNER_GAP, z1: HALF_H, x2: -SIDE_GAP, z2: HALF_H, nx: 0, nz: -1 },
  { x1: SIDE_GAP, z1: HALF_H, x2: HALF_W - CORNER_GAP, z2: HALF_H, nx: 0, nz: -1 },
  // Left (x = -HALF_W)
  { x1: -HALF_W, z1: -HALF_H + CORNER_GAP, x2: -HALF_W, z2: HALF_H - CORNER_GAP, nx: 1, nz: 0 },
  // Right (x = +HALF_W)
  { x1: HALF_W, z1: -HALF_H + CORNER_GAP, x2: HALF_W, z2: HALF_H - CORNER_GAP, nx: -1, nz: 0 },
];

// Slight flared jaw segments leading into each pocket for realistic rail rattle
const JAW_DEPTH = 0.055;
export const JAW_SEGMENTS = [
  // Top-left corner jaws
  { x1: -HALF_W + CORNER_GAP, z1: -HALF_H, x2: -HALF_W + CORNER_GAP - 0.022, z2: -HALF_H - JAW_DEPTH },
  { x1: -HALF_W, z1: -HALF_H + CORNER_GAP, x2: -HALF_W - JAW_DEPTH, z2: -HALF_H + CORNER_GAP - 0.022 },
  // Top-right corner jaws
  { x1: HALF_W - CORNER_GAP, z1: -HALF_H, x2: HALF_W - CORNER_GAP + 0.022, z2: -HALF_H - JAW_DEPTH },
  { x1: HALF_W, z1: -HALF_H + CORNER_GAP, x2: HALF_W + JAW_DEPTH, z2: -HALF_H + CORNER_GAP - 0.022 },
  // Bottom-left corner jaws
  { x1: -HALF_W + CORNER_GAP, z1: HALF_H, x2: -HALF_W + CORNER_GAP - 0.022, z2: HALF_H + JAW_DEPTH },
  { x1: -HALF_W, z1: HALF_H - CORNER_GAP, x2: -HALF_W - JAW_DEPTH, z2: HALF_H - CORNER_GAP + 0.022 },
  // Bottom-right corner jaws
  { x1: HALF_W - CORNER_GAP, z1: HALF_H, x2: HALF_W - CORNER_GAP + 0.022, z2: HALF_H + JAW_DEPTH },
  { x1: HALF_W, z1: HALF_H - CORNER_GAP, x2: HALF_W + JAW_DEPTH, z2: HALF_H - CORNER_GAP + 0.022 },
  // Top-side jaws
  { x1: -SIDE_GAP, z1: -HALF_H, x2: -SIDE_GAP + 0.012, z2: -HALF_H - JAW_DEPTH },
  { x1: SIDE_GAP, z1: -HALF_H, x2: SIDE_GAP - 0.012, z2: -HALF_H - JAW_DEPTH },
  // Bottom-side jaws
  { x1: -SIDE_GAP, z1: HALF_H, x2: -SIDE_GAP + 0.012, z2: HALF_H + JAW_DEPTH },
  { x1: SIDE_GAP, z1: HALF_H, x2: SIDE_GAP - 0.012, z2: HALF_H + JAW_DEPTH },
];

export const ALL_WALL_SEGMENTS = [...CUSHION_SEGMENTS, ...JAW_SEGMENTS];

// Physics tuning (world units: meters, seconds)
export const PHYSICS = {
  substeps: 10,
  fixedDt: 1 / 60,
  restitutionBall: 0.945,
  restitutionRail: 0.78,
  rollingDrag: 0.42, // m/s^2 deceleration while rolling cleanly
  linearDamping: 0.045, // subtle air/felt viscous damping
  stopSpeed: 0.008, // speed below which ball stops
  spinDecay: 2.8, // english spin decay rate
  topBackSpinAccel: 0.55, // realistic follow / draw coupling strength
  englishRailEffect: 0.16, // side-spin deflection off rails
  maxShotSpeed: 5.4, // m/s on 100% power break
  minShotSpeed: 0.38, // m/s on gentle tap
};

// Standard pool ball definitions (0 = cue ball, 1-7 solids, 8 black, 9-15 stripes)
export const BALL_DEFS = [
  { id: 0, name: 'Cue', color: '#f7f3e8', stripe: false, group: 'cue' },
  { id: 1, name: '1', color: '#f0b800', stripe: false, group: 'solids' },
  { id: 2, name: '2', color: '#1452a8', stripe: false, group: 'solids' },
  { id: 3, name: '3', color: '#c82020', stripe: false, group: 'solids' },
  { id: 4, name: '4', color: '#4f247d', stripe: false, group: 'solids' },
  { id: 5, name: '5', color: '#e66418', stripe: false, group: 'solids' },
  { id: 6, name: '6', color: '#15703d', stripe: false, group: 'solids' },
  { id: 7, name: '7', color: '#7a1c1c', stripe: false, group: 'solids' },
  { id: 8, name: '8', color: '#141416', stripe: false, group: 'eight' },
  { id: 9, name: '9', color: '#f0b800', stripe: true, group: 'stripes' },
  { id: 10, name: '10', color: '#1452a8', stripe: true, group: 'stripes' },
  { id: 11, name: '11', color: '#c82020', stripe: true, group: 'stripes' },
  { id: 12, name: '12', color: '#4f247d', stripe: true, group: 'stripes' },
  { id: 13, name: '13', color: '#e66418', stripe: true, group: 'stripes' },
  { id: 14, name: '14', color: '#15703d', stripe: true, group: 'stripes' },
  { id: 15, name: '15', color: '#7a1c1c', stripe: true, group: 'stripes' },
];
