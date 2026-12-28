import * as THREE from 'three';

function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Fast seeded PRNG & 2D smooth value noise / fBM for realistic organic textures
function hash2(x, y, seed = 1337) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise2(x, y, seed = 1337) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x, y, octaves = 4, seed = 1337) {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2(x * freq, y * freq, seed + i * 97);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function finishTexture(canvas, isColor = true, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  return tex;
}

// Simonis 860 worsted tournament green felt PBR set (EXACTLY UV-mapped to PLAY_W x PLAY_H)
export function createFeltTextures() {
  const w = 1024;
  const h = 512;
  const colorC = createCanvas(w, h);
  const bumpC = createCanvas(w, h);
  const roughC = createCanvas(w, h);

  const cCtx = colorC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    const edgeY = Math.min(ny, 1 - ny);
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const edgeX = Math.min(nx, 1 - nx);

      // Soft radial tournament lamp pool + cushion overhang AO
      const dx = (nx - 0.5) * 1.1;
      const dy = (ny - 0.5) * 1.0;
      const radial = Math.max(0, 1 - Math.hypot(dx, dy) * 0.92);
      // Subtle cushion overhang AO (smooth gentle shading, no heavy dark trench edge!)
      const railAO = Math.min(1, Math.min(edgeX * 32, edgeY * 18));
      const ao = 0.86 + 0.14 * Math.pow(railAO, 0.5);

      // Fine worsted diagonal twill weave + subtle macro nap blotchiness
      const twill = ((x + y * 2) % 4 === 0 ? 1 : -1) * 0.5 + ((x * 2 - y) % 5 === 0 ? 0.35 : -0.35);
      const micro = (hash2(x, y, 71) - 0.5) * 0.9;
      const nap = (fbm(nx * 14, ny * 7, 3, 211) - 0.5) * 0.22;

      // Subtle wear / brushed lighter sheen near breaking path
      const breakWear = Math.exp(-(((nx - 0.36) / 0.22) ** 2 + ((ny - 0.5) / 0.26) ** 2)) * 0.045;

      const light = (0.94 + radial * 0.14 + nap * 0.16 + breakWear) * ao;
      const grain = (twill * 2.2 + micro * 5.0);

      // Classic 8BP iconic tournament steel-blue / teal-slate cloth (rich center glow -> deep navy edges)
      const r = Math.max(0, Math.min(255, (48 * light) + grain * 0.65));
      const g = Math.max(0, Math.min(255, (118 * light) + grain * 0.85));
      const b = Math.max(0, Math.min(255, (152 * light) + grain * 0.95));

      const idx = (y * w + x) * 4;
      cImg.data[idx] = r;
      cImg.data[idx + 1] = g;
      cImg.data[idx + 2] = b;
      cImg.data[idx + 3] = 255;

      // Bump map (fine diagonal twill wool)
      const bv = Math.max(0, Math.min(255, 128 + twill * 22 + micro * 28));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      // Roughness map (mostly very matte 0.85..0.95)
      const rv = Math.max(0, Math.min(255, 224 + nap * 30 - breakWear * 260 + micro * 10));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle realistic blue chalk dust smudges near break spot & rack area
  const addChalkSmudge = (cx, cy, rad, alpha) => {
    const grd = cCtx.createRadialGradient(cx, cy, 1, cx, cy, rad);
    grd.addColorStop(0, `rgba(110, 178, 225, ${alpha})`);
    grd.addColorStop(1, 'rgba(110, 178, 225, 0)');
    cCtx.fillStyle = grd;
    cCtx.beginPath();
    cCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    cCtx.fill();
  };
  addChalkSmudge(w * 0.25, h * 0.5, 26, 0.14);
  addChalkSmudge(w * 0.27, h * 0.48, 16, 0.08);
  addChalkSmudge(w * 0.75, h * 0.5, 34, 0.06);

  // Faint friction burn streaks (white/silver micro-scuffs from break shots)
  const addBurn = (cx, cy, rad, alpha) => {
    const grd = cCtx.createRadialGradient(cx, cy, 1, cx, cy, rad);
    grd.addColorStop(0, `rgba(220, 240, 250, ${alpha})`);
    grd.addColorStop(1, 'rgba(220, 240, 250, 0)');
    cCtx.fillStyle = grd;
    cCtx.beginPath();
    cCtx.arc(cx, cy, rad, 0, Math.PI * 2);
    cCtx.fill();
  };
  addBurn(w * 0.25, h * 0.5, 11, 0.14);
  addBurn(w * 0.75, h * 0.5, 14, 0.10);
  addBurn(w * 0.79, h * 0.46, 8, 0.07);
  addBurn(w * 0.80, h * 0.54, 9, 0.07);

  // SINGLE authentic chalked headstring line at exact x = w * 0.25
  const headX = w * 0.25;
  cCtx.strokeStyle = 'rgba(232, 242, 236, 0.24)';
  cCtx.lineWidth = 1.6;
  cCtx.beginPath();
  cCtx.moveTo(headX, 0);
  cCtx.lineTo(headX, h);
  cCtx.stroke();

  // Authentic head spot (subtle white dot)
  cCtx.fillStyle = 'rgba(240, 246, 242, 0.42)';
  cCtx.beginPath();
  cCtx.arc(headX, h * 0.5, 3.6, 0, Math.PI * 2);
  cCtx.fill();

  // Center tiny dot
  cCtx.fillStyle = 'rgba(240, 246, 242, 0.18)';
  cCtx.beginPath();
  cCtx.arc(w * 0.5, h * 0.5, 2.5, 0, Math.PI * 2);
  cCtx.fill();

  // Authentic black adhesive foot-spot sticker with tiny white center dot
  const footX = w * 0.75;
  cCtx.fillStyle = '#141716';
  cCtx.beginPath();
  cCtx.arc(footX, h * 0.5, 9, 0, Math.PI * 2);
  cCtx.fill();
  cCtx.strokeStyle = 'rgba(255,255,255,0.16)';
  cCtx.lineWidth = 1;
  cCtx.stroke();
  cCtx.fillStyle = 'rgba(240,240,235,0.85)';
  cCtx.beginPath();
  cCtx.arc(footX, h * 0.5, 2.6, 0, Math.PI * 2);
  cCtx.fill();

  return {
    map: finishTexture(colorC, true),
    bumpMap: finishTexture(bumpC, false),
    roughnessMap: finishTexture(roughC, false),
  };
}

// Seamless matching worsted cloth texture for K-66 cushions
export function createCushionClothTextures() {
  const w = 256;
  const h = 256;
  const cC = createCanvas(w, h);
  const bC = createCanvas(w, h);
  const cCtx = cC.getContext('2d');
  const bCtx = bC.getContext('2d');
  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const twill = ((x + y * 2) % 4 === 0 ? 1 : -1) * 0.5;
      const micro = (hash2(x, y, 53) - 0.5) * 0.8;
      const nap = (fbm(x / 64, y / 64, 2, 199) - 0.5) * 0.14;
      const g = twill * 2.5 + micro * 5.0;
      const idx = (y * w + x) * 4;
      cImg.data[idx] = Math.max(0, Math.min(255, 38 + nap * 16 + g * 0.6));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, 108 + nap * 22 + g * 0.85));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, 146 + nap * 24 + g * 0.92));
      cImg.data[idx + 3] = 255;

      const bv = Math.max(0, Math.min(255, 128 + twill * 26 + micro * 26));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: finishTexture(cC, true, 3, 1),
    bumpMap: finishTexture(bC, false, 3, 1),
  };
}

// Figured walnut / rosewood PBR texture set (domain-warped cathedral grain + pores)
export function createWoodTextures(repeatX = 1, repeatY = 1) {
  const w = 512;
  const h = 512;
  const colorC = createCanvas(w, h);
  const bumpC = createCanvas(w, h);
  const roughC = createCanvas(w, h);

  const cCtx = colorC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;

      // Domain-warped straight fine walnut grain (subtle luxury figure, no blobby swirls!)
      const warp = fbm(nx * 2.0, ny * 5.0, 3, 307) * 0.16;
      const ringCoord = ny * 22.0 + warp * 3.8 + Math.sin(nx * Math.PI * 2) * 0.12;
      const rings = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2);
      const sharpGrain = Math.pow(rings, 0.72);

      const fineFibers = (fbm(nx * 44, ny * 5.0, 3, 521) - 0.5) * 0.18;
      const pores = hash2(x, y, 811) > 0.985 ? -0.22 : 0;

      // Rich glossy cherry-mahogany wood rails (inspired by classic 8BP table!)
      const t = Math.max(0, Math.min(1, sharpGrain * 0.58 + 0.24 + fineFibers + pores * 0.35));
      const r = 68 + t * 62;
      const g = 18 + t * 22;
      const b = 15 + t * 18;

      const idx = (y * w + x) * 4;
      cImg.data[idx] = Math.max(0, Math.min(255, r));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, g));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, b));
      cImg.data[idx + 3] = 255;

      const bv = Math.max(0, Math.min(255, 130 + fineFibers * 48 + (sharpGrain - 0.5) * 28 + pores * 90));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      // Satin hand-rubbed walnut roughness
      const rv = Math.max(0, Math.min(255, 134 + (1 - sharpGrain) * 28 - pores * 80));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: finishTexture(colorC, true, repeatX, repeatY),
    bumpMap: finishTexture(bumpC, false, repeatX, repeatY),
    roughnessMap: finishTexture(roughC, false, repeatX, repeatY),
  };
}

// Oil-rubbed dark oak hardwood plank floor PBR set
export function createFloorTextures() {
  const w = 512;
  const h = 512;
  const colorC = createCanvas(w, h);
  const bumpC = createCanvas(w, h);
  const roughC = createCanvas(w, h);

  const cCtx = colorC.getContext('2d');
  const bCtx = bumpC.getContext('2d');
  const rCtx = roughC.getContext('2d');

  const rows = 8;
  const cols = 2;
  const pH = h / rows;
  const pW = w / cols;

  // Base dark bevel gaps
  cCtx.fillStyle = '#0c0907';
  cCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#1a1a1a';
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#f0f0f0';
  rCtx.fillRect(0, 0, w, h);

  for (let row = 0; row < rows; row++) {
    const offset = (row % 2) * (pW * 0.5);
    for (let col = -1; col <= cols; col++) {
      const px = Math.floor(col * pW + offset);
      const py = Math.floor(row * pH);
      const seed = row * 31 + col * 17 + 901;
      const baseTone = 28 + hash2(col + 10, row + 10, 44) * 20;
      const plankRough = 128 + hash2(col + 5, row + 9, 88) * 52;

      const x0 = Math.max(0, px + 2);
      const x1 = Math.min(w, px + pW - 2);
      const y0 = Math.max(0, py + 2);
      const y1 = Math.min(h, py + pH - 2);

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const n = fbm((x - px) / 90, (y - py) / 14, 3, seed);
          const streak = (n - 0.5) * 22;
          const r = Math.max(0, Math.min(255, baseTone * 1.32 + streak * 0.9));
          const g = Math.max(0, Math.min(255, baseTone * 0.92 + streak * 0.65));
          const b = Math.max(0, Math.min(255, baseTone * 0.65 + streak * 0.45));
          cCtx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
          cCtx.fillRect(x, y, 1, 1);
        }
      }

      bCtx.fillStyle = '#909090';
      bCtx.fillRect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
      rCtx.fillStyle = `rgb(${plankRough | 0},${plankRough | 0},${plankRough | 0})`;
      rCtx.fillRect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
    }
  }

  return {
    map: finishTexture(colorC, true, 5, 5),
    bumpMap: finishTexture(bumpC, false, 5, 5),
    roughnessMap: finishTexture(roughC, false, 5, 5),
  };
}

// Low-pile woven lounge rug under the pool table
export function createRugTexture() {
  const w = 512;
  const h = 384;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#1b1d20';
  ctx.fillRect(0, 0, w, h);

  // Fine woven fiber texture
  for (let i = 0; i < 6500; i++) {
    const x = hash2(i, 1, 55) * w;
    const y = hash2(i, 2, 55) * h;
    const v = 22 + Math.floor(hash2(i, 3, 55) * 20);
    ctx.fillStyle = `rgb(${v + 4},${v + 2},${v + 2})`;
    ctx.fillRect(x, y, 3, 2);
  }

  // Understated double pinstripe gold/espresso border
  ctx.strokeStyle = 'rgba(182, 146, 86, 0.32)';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, w - 40, h - 40);
  ctx.strokeStyle = 'rgba(182, 146, 86, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(30, 30, w - 60, h - 60);

  return finishTexture(canvas, true);
}

// Black/speckled Irish linen cue wrap texture
export function createLinenWrapTexture() {
  const w = 256;
  const h = 256;
  const cC = createCanvas(w, h);
  const bC = createCanvas(w, h);
  const cCtx = cC.getContext('2d');
  const bCtx = bC.getContext('2d');

  cCtx.fillStyle = '#1a191c';
  cCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 3) {
    const shade = 20 + (hash2(1, y, 61) > 0.72 ? 28 : 0);
    cCtx.fillStyle = `rgb(${shade},${shade},${shade + 2})`;
    cCtx.fillRect(0, y, w, 2);

    const bVal = 115 + (y % 6 === 0 ? 55 : -35);
    bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.fillRect(0, y, w, 2);

    // Subtle white/silver linen flecks
    for (let x = 0; x < w; x += 12) {
      if (hash2(x, y, 91) > 0.86) {
        cCtx.fillStyle = 'rgba(180,180,175,0.28)';
        cCtx.fillRect(x, y, 5, 2);
      }
    }
  }

  return {
    map: finishTexture(cC, true, 1, 3),
    bumpMap: finishTexture(bC, false, 1, 3),
  };
}

// Maple cue shaft wood grain + subtle blue chalk patina at tip end
export function createMapleShaftTexture() {
  const w = 256;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#e5c79b';
  ctx.fillRect(0, 0, w, h);

  for (let x = 0; x < w; x++) {
    const n = fbm(x / 18, 0.4, 3, 412);
    const tone = (n - 0.5) * 28;
    ctx.fillStyle = `rgb(${Math.min(255, 229 + tone) | 0},${Math.min(255, 198 + tone * 0.88) | 0},${Math.min(255, 152 + tone * 0.75) | 0})`;
    ctx.fillRect(x, 0, 1, h);
  }

  // Subtle blue chalk staining toward the ferrule end (top of UV)
  const grd = ctx.createLinearGradient(0, 0, 0, h * 0.24);
  grd.addColorStop(0, 'rgba(42, 118, 196, 0.34)');
  grd.addColorStop(1, 'rgba(42, 118, 196, 0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, w, h * 0.24);

  return finishTexture(canvas, true);
}

// Authentic blue Master-style billiard chalk cube paper label
export function createChalkWrapperTexture() {
  const canvas = createCanvas(128, 128);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1d4d8f';
  ctx.fillRect(0, 0, 128, 128);

  // Cream vintage border
  ctx.fillStyle = '#e8dfc8';
  ctx.fillRect(8, 8, 112, 112);
  ctx.fillStyle = '#1c4f96';
  ctx.fillRect(14, 14, 100, 100);

  // Simple stylized oval label mark
  ctx.strokeStyle = '#f2e8ce';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(64, 64, 38, 22, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f2e8ce';
  ctx.font = 'bold 14px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MASTER', 64, 64);

  return finishTexture(canvas, true);
}

// Framed minimalist vintage billiard posters for the lounge walls
export function createPosterTexture(variant = 0) {
  const w = 256;
  const h = 340;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = variant === 0 ? '#182420' : variant === 1 ? '#1e1b18' : '#171d26';
  ctx.fillRect(0, 0, w, h);

  // Cream mat border
  ctx.strokeStyle = '#dfd4bc';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  if (variant === 0) {
    // Classic 8-ball graphic print
    ctx.fillStyle = '#e0b96a';
    ctx.font = 'bold 20px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('BILLIARD CLUB', w / 2, 66);
    ctx.fillStyle = '#0e0f10';
    ctx.beginPath();
    ctx.arc(w / 2, 178, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f5f1e6';
    ctx.beginPath();
    ctx.arc(w / 2, 178, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('8', w / 2, 180);
    ctx.fillStyle = 'rgba(223,212,188,0.7)';
    ctx.font = '600 11px Inter, sans-serif';
    ctx.fillText('TOURNAMENT TABLE · EST. 1894', w / 2, 286);
  } else {
    // Geometric triangle rack print
    ctx.fillStyle = '#e0b96a';
    ctx.font = 'bold 18px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('RUN THE TABLE', w / 2, 66);
    ctx.strokeStyle = '#d7cbb2';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2, 108);
    ctx.lineTo(w / 2 - 72, 236);
    ctx.lineTo(w / 2 + 72, 236);
    ctx.closePath();
    ctx.stroke();

    const colors = ['#f0b800', '#1452a8', '#c82020', '#141416', '#e66418', '#15703d'];
    let idx = 0;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c <= r; c++) {
        ctx.fillStyle = colors[idx++ % colors.length];
        const bx = w / 2 + (c - r / 2) * 32;
        const by = 148 + r * 30;
        ctx.beginPath();
        ctx.arc(bx, by, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(223,212,188,0.7)';
    ctx.font = '600 11px Inter, sans-serif';
    ctx.fillText('8-BALL CHAMPIONSHIP', w / 2, 286);
  }

  return finishTexture(canvas, true);
}

// High-res 1024x512 Aramith Pro-Cup pool ball textures
// Uses TRUE 3D unit-sphere projection for the cue ball's 6 red dots (ZERO seam clipping/distortion!)
export function createBallTexture(def) {
  const w = 1024;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  if (def.id === 0) {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    // 6 orthogonal face normals for Pro-Cup measles dots
    const dots = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    const cosInner = Math.cos(0.155);
    const cosOuter = Math.cos(0.175);

    for (let y = 0; y < h; y++) {
      const phi = ((y + 0.5) / h) * Math.PI; // 0 (north) .. PI (south)
      const sinPhi = Math.sin(phi);
      const ny = Math.cos(phi);
      for (let x = 0; x < w; x++) {
        const theta = ((x + 0.5) / w) * Math.PI * 2;
        const nx = sinPhi * Math.cos(theta);
        const nz = sinPhi * Math.sin(theta);

        let spotBlend = 0;
        for (let i = 0; i < 6; i++) {
          const d = dots[i];
          const dp = nx * d[0] + ny * d[1] + nz * d[2];
          if (dp > cosOuter) {
            spotBlend = dp >= cosInner ? 1 : (dp - cosOuter) / (cosInner - cosOuter);
            break;
          }
        }

        // Warm phenolic ivory base + crisp Aramith crimson dot
        const idx = (y * w + x) * 4;
        data[idx] = Math.round(244 * (1 - spotBlend) + 194 * spotBlend);
        data[idx + 1] = Math.round(238 * (1 - spotBlend) + 28 * spotBlend);
        data[idx + 2] = Math.round(224 * (1 - spotBlend) + 32 * spotBlend);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return finishTexture(canvas, true);
  }

  // Object balls: rich phenolic ivory & Aramith pigments
  if (def.stripe) {
    ctx.fillStyle = '#f3ede0';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = def.color;
    const bandTop = h * 0.255;
    const bandH = h * 0.49;
    ctx.fillRect(0, bandTop, w, bandH);

    // Subtle glossy transition rim on stripe edge
    const edgeGradTop = ctx.createLinearGradient(0, bandTop - 4, 0, bandTop + 5);
    edgeGradTop.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGradTop.addColorStop(0.5, 'rgba(0,0,0,0.09)');
    edgeGradTop.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edgeGradTop;
    ctx.fillRect(0, bandTop - 4, w, 9);

    const edgeGradBot = ctx.createLinearGradient(0, bandTop + bandH - 5, 0, bandTop + bandH + 4);
    edgeGradBot.addColorStop(0, 'rgba(0,0,0,0)');
    edgeGradBot.addColorStop(0.5, 'rgba(0,0,0,0.09)');
    edgeGradBot.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edgeGradBot;
    ctx.fillRect(0, bandTop + bandH - 5, w, 9);
  } else {
    ctx.fillStyle = def.color;
    ctx.fillRect(0, 0, w, h);
  }

  // Crisp Aramith-style number circles on opposite sides of equator
  const drawBadge = (cx, cy) => {
    const r = 64;
    ctx.fillStyle = '#f6f2e8';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Subtle dark ring hairline
    ctx.strokeStyle = def.id === 8 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Ball numeral
    ctx.fillStyle = '#121212';
    ctx.font = 'bold 74px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(def.id), cx, cy + 3);

    // Classic underline bar for 6 and 9
    if (def.id === 6 || def.id === 9) {
      ctx.fillStyle = '#121212';
      ctx.fillRect(cx - 20, cy + 37, 40, 6);
    }
  };

  drawBadge(w * 0.25, h * 0.5);
  drawBadge(w * 0.75, h * 0.5);

  return finishTexture(canvas, true);
}

// Soft radial AO contact shadow decal placed right underneath every ball
export function createContactShadowTexture() {
  const s = 128;
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  const grd = ctx.createRadialGradient(s / 2, s / 2, s * 0.04, s / 2, s / 2, s * 0.48);
  grd.addColorStop(0, 'rgba(3, 14, 24, 0.78)');
  grd.addColorStop(0.45, 'rgba(4, 18, 30, 0.42)');
  grd.addColorStop(0.75, 'rgba(4, 18, 30, 0.10)');
  grd.addColorStop(1, 'rgba(4, 18, 30, 0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, s, s);
  return finishTexture(c, true);
}

// Soft feathered glow texture for aim line dots & gentle highlights
export function createGlowDotTexture() {
  const s = 64;
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');
  const grd = ctx.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, s, s);
  return finishTexture(c, true);
}

// ---------------------------------------------------------------------------
// MAX-DETAIL MICRO-TEXTURES (pockets, leather, brushed chrome, chalk, screws, nameplate, cue)
// ---------------------------------------------------------------------------

// Dark pebbled grain leather for pocket liners, throats, and drop boots
export function createLeatherTextures() {
  const s = 256;
  const cC = createCanvas(s, s);
  const bC = createCanvas(s, s);
  const rC = createCanvas(s, s);
  const cCtx = cC.getContext('2d');
  const bCtx = bC.getContext('2d');
  const rCtx = rC.getContext('2d');

  const cImg = cCtx.createImageData(s, s);
  const bImg = bCtx.createImageData(s, s);
  const rImg = rCtx.createImageData(s, s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      // Multi-scale pebble grain via Voronoi-like fBM cells
      const n1 = fbm(x * 0.14, y * 0.14, 3, 601);
      const n2 = noise2(x * 0.38, y * 0.38, 709);
      const pebble = Math.pow(Math.max(0, Math.min(1, n1 * 0.72 + n2 * 0.28)), 1.35);
      const micro = (hash2(x, y, 733) - 0.5) * 0.18;

      const idx = (y * s + x) * 4;
      const base = 18 + pebble * 20 + micro * 12;
      cImg.data[idx] = Math.max(0, Math.min(255, base + 2));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, base));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, base - 1));
      cImg.data[idx + 3] = 255;

      const bv = Math.max(0, Math.min(255, 70 + pebble * 165));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      // Pebble tops slightly shinier, creases matte
      const rv = Math.max(0, Math.min(255, 205 - pebble * 70));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: finishTexture(cC, true, 2, 1),
    bumpMap: finishTexture(bC, false, 2, 1),
    roughnessMap: finishTexture(rC, false, 2, 1),
  };
}

// Vertical depth gradient for pocket drop-well interior (subtle lit upper leather -> deep shadow abyss)
export function createPocketWellTexture() {
  const w = 256;
  const h = 256;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');

  // Vertical gradient: top (0) receives faint ambient light, bottom (h) drops into deep dark shadow
  const grd = ctx.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0.0, '#1e1c1b');
  grd.addColorStop(0.28, '#100f0f');
  grd.addColorStop(0.65, '#070708');
  grd.addColorStop(1.0, '#020203');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical rib/molding texture inside leather liner boot
  for (let x = 0; x < w; x += 2) {
    const n = (noise2(x * 0.12, 1.5, 421) - 0.5) * 8;
    if (Math.abs(n) > 1) {
      ctx.fillStyle = n > 0 ? `rgba(255,255,255,${n * 0.004})` : `rgba(0,0,0,${-n * 0.01})`;
      ctx.fillRect(x, 0, 2, h * 0.72);
    }
  }
  return finishTexture(c, true, 2, 1);
}

// Fine anisotropic brushed-chrome micro-streaks for corner & side pocket castings
export function createBrushedMetalTextures() {
  const s = 256;
  const bC = createCanvas(s, s);
  const rC = createCanvas(s, s);
  const bCtx = bC.getContext('2d');
  const rCtx = rC.getContext('2d');

  const bImg = bCtx.createImageData(s, s);
  const rImg = rCtx.createImageData(s, s);

  for (let y = 0; y < s; y++) {
    const rowShift = (hash2(1, y, 313) - 0.5) * 0.4;
    for (let x = 0; x < s; x++) {
      const streak = fbm(x * 0.025, y * 0.48, 2, 349) * 0.7 + rowShift * 0.3;
      const fine = (hash2(x, y, 353) - 0.5) * 0.14;
      const idx = (y * s + x) * 4;

      const bv = Math.max(0, Math.min(255, 118 + streak * 65 + fine * 35));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      // Subtle roughness variance across brushed streaks (0.24..0.39)
      const rv = Math.max(0, Math.min(255, 68 + streak * 34 + fine * 18));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    bumpMap: finishTexture(bC, false, 2, 2),
    roughnessMap: finishTexture(rC, false, 2, 2),
  };
}

// Used blue Master chalk cube top with circular worn tip bowl & powdery edges
export function createChalkTopTexture() {
  const s = 128;
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#1b64b5';
  ctx.fillRect(0, 0, s, s);

  // Subtle powdery micro-speckle
  for (let i = 0; i < 900; i++) {
    const x = hash2(i, 1, 919) * s;
    const y = hash2(i, 2, 919) * s;
    const bright = hash2(i, 3, 919) > 0.5;
    ctx.fillStyle = bright ? 'rgba(130, 196, 250, 0.25)' : 'rgba(12, 46, 92, 0.25)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Worn concave circular tip divot in center
  const grd = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s * 0.38);
  grd.addColorStop(0.0, '#0f3f7a');
  grd.addColorStop(0.55, '#155096');
  grd.addColorStop(0.82, '#2d7cd0');
  grd.addColorStop(1.0, '#1b64b5');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * 0.38, 0, Math.PI * 2);
  ctx.fill();

  return finishTexture(c, true);
}

// Slotted machined countersunk fastener head texture
export function createScrewHeadTexture() {
  const s = 64;
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');

  const grd = ctx.createRadialGradient(s * 0.42, s * 0.38, 2, s / 2, s / 2, s / 2);
  grd.addColorStop(0, '#c8d0d8');
  grd.addColorStop(0.75, '#7e868e');
  grd.addColorStop(1, '#3d4247');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, s, s);

  // Dark recessed Phillips/cross drive slot
  ctx.fillStyle = '#181a1d';
  ctx.fillRect(s / 2 - 3, 14, 6, s - 28);
  ctx.fillRect(14, s / 2 - 3, s - 28, 6);

  return finishTexture(c, true);
}

// Engraved satin-chrome head-apron nameplate plaque
export function createNameplateTexture() {
  const w = 512;
  const h = 112;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');

  const grd = ctx.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#c6cdd4');
  grd.addColorStop(0.5, '#9ea6ae');
  grd.addColorStop(1, '#79818a');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, w, h);

  // Dark inset hairline border
  ctx.strokeStyle = '#25292e';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Corner pins
  [26, w - 26].forEach((px) => {
    ctx.fillStyle = '#33383e';
    ctx.beginPath();
    ctx.arc(px, h / 2, 7, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#1b1f24';
  ctx.font = 'bold 30px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CLASSIC VIII', w / 2, h / 2 - 12);

  ctx.fillStyle = '#363c44';
  ctx.font = '600 13px Inter, sans-serif';
  ctx.fillText('TOURNAMENT EDITION · 9 FT', w / 2, h / 2 + 20);

  return finishTexture(c, true);
}

// Classic 4-point spliced ebony/ivory/cherry cue forearm texture
export function createCueForearmTexture() {
  const w = 256;
  const h = 256;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');

  // Birdseye maple forearm base
  ctx.fillStyle = '#dfbe8f';
  ctx.fillRect(0, 0, w, h);

  // 4 sharp dark ebony points with cherry & ivory veneer lines
  const pts = 4;
  const step = w / pts;
  for (let i = 0; i < pts; i++) {
    const cx = i * step + step / 2;
    const drawPoint = (pad, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(cx - step * 0.44 - pad, h);
      ctx.lineTo(cx, h * 0.14 - pad * 2);
      ctx.lineTo(cx + step * 0.44 + pad, h);
      ctx.closePath();
      ctx.fill();
    };
    drawPoint(5, '#191412');
    drawPoint(2, '#8e2820');
    drawPoint(-1, '#efe7d6');
    drawPoint(-5, '#171110');
  }

  return finishTexture(c, true);
}

// Subtle mother-of-pearl iridescent diamond texture with routed hairline border
export function createDiamondInlayTexture() {
  const s = 128;
  const c = createCanvas(s, s);
  const ctx = c.getContext('2d');

  const grd = ctx.createLinearGradient(0, 0, s, s);
  grd.addColorStop(0, '#f4f0e4');
  grd.addColorStop(0.45, '#d6e3ea');
  grd.addColorStop(0.75, '#ebe2d6');
  grd.addColorStop(1, '#dce4df');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, s, s);

  return finishTexture(c, true);
}
