// Local IndexedDB database for 3D 8-Ball Pool
// Stores: profile/stats, story campaign progress, match sessions (with JPEG previews), and shot-by-shot replays.

const DB_NAME = 'EightBallPoolDB';
const DB_VERSION = 1;
const PROFILE_KEY = 'local-player';

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('profile')) {
        db.createObjectStore('profile', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('sessions')) {
        const s = db.createObjectStore('sessions', { keyPath: 'id' });
        s.createIndex('startedAt', 'startedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('replays')) {
        db.createObjectStore('replays', { keyPath: 'sessionId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function defaultProfile() {
  return {
    id: PROFILE_KEY,
    name: 'Player',
    xp: 0,
    level: 1,
    gamesPlayed: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    totalBallsPocketed: 0,
    totalFouls: 0,
    storyProgress: {}, // { [chapterId]: { completed: true, stars: 1..3, bestShots, completedAt } }
    updatedAt: Date.now(),
  };
}

export function computeLevel(xp) {
  return Math.max(1, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 80)));
}

export async function getProfile() {
  const db = await openDB();
  const tx = db.transaction('profile', 'readwrite');
  const store = tx.objectStore('profile');
  let profile = await reqPromise(store.get(PROFILE_KEY));
  if (!profile) {
    profile = defaultProfile();
    store.put(profile);
  }
  await txDone(tx);
  return profile;
}

export async function saveProfile(profile) {
  profile.id = PROFILE_KEY;
  profile.level = computeLevel(profile.xp || 0);
  profile.updatedAt = Date.now();
  const db = await openDB();
  const tx = db.transaction('profile', 'readwrite');
  tx.objectStore('profile').put(profile);
  await txDone(tx);
  return profile;
}

export async function createSession({ mode, difficulty, storyChapterId = null, storyTitle = null, preview = null }) {
  const id = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const session = {
    id,
    startedAt: Date.now(),
    endedAt: null,
    mode,
    difficulty,
    storyChapterId,
    storyTitle,
    status: 'in_progress',
    winner: null,
    reason: '',
    shotCount: 0,
    playerPocketed: 0,
    playerFouls: 0,
    groups: [null, null],
    preview, // compact JPEG data URL
  };
  const replay = {
    sessionId: id,
    shots: [], // each shot: { n, player, angle, power, spin, isBreak, aiReasoning, before, after, frames, pocketedIds, foul, foulReason }
  };

  const db = await openDB();
  const tx = db.transaction(['sessions', 'replays'], 'readwrite');
  tx.objectStore('sessions').put(session);
  tx.objectStore('replays').put(replay);
  await txDone(tx);
  return session;
}

export async function appendReplayShot(sessionId, shotRecord, sessionPatch = {}) {
  const db = await openDB();
  const tx = db.transaction(['sessions', 'replays'], 'readwrite');
  const rStore = tx.objectStore('replays');
  const sStore = tx.objectStore('sessions');

  const replay = (await reqPromise(rStore.get(sessionId))) || { sessionId, shots: [] };
  replay.shots.push(shotRecord);
  rStore.put(replay);

  const session = await reqPromise(sStore.get(sessionId));
  if (session) {
    Object.assign(session, sessionPatch, {
      shotCount: replay.shots.length,
    });
    sStore.put(session);
  }
  await txDone(tx);
}

export async function finishSession(sessionId, { winner, reason, groups, preview = null, playerFouls = 0, playerPocketed = 0, shotCount = 0 }) {
  const db = await openDB();
  const tx = db.transaction('sessions', 'readwrite');
  const sStore = tx.objectStore('sessions');
  const session = await reqPromise(sStore.get(sessionId));
  if (session) {
    session.status = 'completed';
    session.endedAt = Date.now();
    session.winner = winner;
    session.reason = reason;
    session.groups = groups;
    session.playerFouls = playerFouls;
    session.playerPocketed = playerPocketed;
    session.shotCount = shotCount || session.shotCount;
    if (preview) session.preview = preview;
    sStore.put(session);
  }
  await txDone(tx);
  return session;
}

export async function listSessions(limit = 40) {
  const db = await openDB();
  const tx = db.transaction('sessions', 'readonly');
  const all = await reqPromise(tx.objectStore('sessions').getAll());
  await txDone(tx);
  all.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
  return all.slice(0, limit);
}

export async function getReplay(sessionId) {
  const db = await openDB();
  const tx = db.transaction('replays', 'readonly');
  const replay = await reqPromise(tx.objectStore('replays').get(sessionId));
  await txDone(tx);
  return replay || { sessionId, shots: [] };
}

export async function deleteSession(sessionId) {
  const db = await openDB();
  const tx = db.transaction(['sessions', 'replays'], 'readwrite');
  tx.objectStore('sessions').delete(sessionId);
  tx.objectStore('replays').delete(sessionId);
  await txDone(tx);
}

export async function clearAllData() {
  const db = await openDB();
  const tx = db.transaction(['profile', 'sessions', 'replays'], 'readwrite');
  tx.objectStore('profile').clear();
  tx.objectStore('sessions').clear();
  tx.objectStore('replays').clear();
  await txDone(tx);
}

export async function exportDatabaseJSON() {
  const [profile, sessions] = await Promise.all([getProfile(), listSessions(200)]);
  const replays = [];
  for (const s of sessions) {
    replays.push(await getReplay(s.id));
  }
  return JSON.stringify(
    {
      schema: 'EightBallPoolDB',
      version: DB_VERSION,
      exportedAt: new Date().toISOString(),
      profile,
      sessions,
      replays,
    },
    null,
    2
  );
}

export async function importDatabaseJSON(jsonString) {
  const parsed = JSON.parse(jsonString);
  if (parsed.schema !== 'EightBallPoolDB') {
    throw new Error('Invalid backup file format.');
  }
  const db = await openDB();
  const tx = db.transaction(['profile', 'sessions', 'replays'], 'readwrite');
  if (parsed.profile) {
    tx.objectStore('profile').put({ ...defaultProfile(), ...parsed.profile, id: PROFILE_KEY });
  }
  if (Array.isArray(parsed.sessions)) {
    const sStore = tx.objectStore('sessions');
    for (const s of parsed.sessions) sStore.put(s);
  }
  if (Array.isArray(parsed.replays)) {
    const rStore = tx.objectStore('replays');
    for (const r of parsed.replays) rStore.put(r);
  }
  await txDone(tx);
}

// Helper: compress live WebGL canvas snapshot to compact JPEG thumbnail (~8-12 KB)
export function captureCanvasPreview(canvas, width = 320, height = 180) {
  try {
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const ctx = off.getContext('2d');
    const srcW = canvas.width;
    const srcH = canvas.height;
    if (!srcW || !srcH) return null;
    // Cover-crop cleanly
    const srcAspect = srcW / srcH;
    const dstAspect = width / height;
    let sx = 0, sy = 0, sw = srcW, sh = srcH;
    if (srcAspect > dstAspect) {
      sw = srcH * dstAspect;
      sx = (srcW - sw) / 2;
    } else {
      sh = srcW / dstAspect;
      sy = (srcH - sh) / 2;
    }
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, width, height);
    return off.toDataURL('image/jpeg', 0.6);
  } catch {
    return null;
  }
}
