import * as THREE from 'three';

function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Rich woven tournament green baize felt texture with subtle overhead vignette & markings
export function createFeltTexture() {
  const w = 1024;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  // Base classic championship green gradient (slightly warmer under center lamp)
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, w * 0.58);
  grad.addColorStop(0, '#148454');
  grad.addColorStop(0.55, '#0f6d45');
  grad.addColorStop(1, '#094a2f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine cloth weave / nap noise
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < data.length; i += 4) {
    const px = (i / 4) % w;
    const py = Math.floor(i / 4 / w);
    const weave = ((px + py) % 2 === 0 ? 2 : -2);
    const grain = (rand() - 0.5) * 14 + weave;
    data[i] = Math.max(0, Math.min(255, data[i] + grain * 0.7));
    data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + grain));
    data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + grain * 0.75));
  }
  ctx.putImageData(imgData, 0, 0);

  // Subtle headstring (baulk) line at x = 0.25 * w
  const headX = w * 0.25;
  ctx.strokeStyle = 'rgba(235, 245, 238, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(headX, 0);
  ctx.lineTo(headX, h);
  ctx.stroke();

  // Head spot
  ctx.fillStyle = 'rgba(235, 245, 238, 0.34)';
  ctx.beginPath();
  ctx.arc(headX, h * 0.5, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Foot spot
  const footX = w * 0.75;
  ctx.beginPath();
  ctx.arc(footX, h * 0.5, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(15, 20, 18, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Subtle faint center spot
  ctx.fillStyle = 'rgba(235, 245, 238, 0.14)';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 3, 0, Math.PI * 2);
  ctx.fill();

  // Slight edge darkening along cushions
  ctx.strokeStyle = 'rgba(4, 24, 15, 0.45)';
  ctx.lineWidth = 28;
  ctx.strokeRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Rich walnut / mahogany wood grain texture for rails and aprons
export function createWoodTexture() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#472515';
  ctx.fillRect(0, 0, w, h);

  let seed = 8831;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < h; y++) {
    const wave = Math.sin(y * 0.09) * 0.5 + Math.sin(y * 0.23) * 0.35 + (rand() - 0.5) * 0.25;
    const tone = wave * 18;
    const r = Math.max(0, Math.min(255, 76 + tone * 1.1));
    const g = Math.max(0, Math.min(255, 39 + tone * 0.65));
    const b = Math.max(0, Math.min(255, 21 + tone * 0.42));
    ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.fillRect(0, y, w, 1);
  }

  // Subtle darker grain streaks
  for (let i = 0; i < 65; i++) {
    ctx.strokeStyle = `rgba(22, 9, 4, ${0.08 + rand() * 0.14})`;
    ctx.lineWidth = 1 + rand() * 2.5;
    ctx.beginPath();
    let y = rand() * h;
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 32) {
      y += (rand() - 0.5) * 6;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = 4;
  return tex;
}

// Dark lounge hardwood / parquet floor
export function createFloorTexture() {
  const w = 512;
  const h = 512;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#181412';
  ctx.fillRect(0, 0, w, h);

  const plankH = 64;
  const plankW = 256;
  let seed = 1307;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let row = 0; row < h / plankH; row++) {
    const offset = (row % 2) * (plankW / 2);
    for (let col = -1; col <= w / plankW; col++) {
      const x = col * plankW + offset;
      const y = row * plankH;
      const shade = Math.floor(20 + rand() * 16);
      ctx.fillStyle = `rgb(${shade + 8}, ${shade + 2}, ${shade - 2})`;
      ctx.fillRect(x + 1, y + 1, plankW - 2, plankH - 2);

      // Subtle grain line
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        const gy = y + 6 + rand() * (plankH - 12);
        ctx.beginPath();
        ctx.moveTo(x + 2, gy);
        ctx.lineTo(x + plankW - 2, gy);
        ctx.stroke();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

// High-resolution equirectangular pool ball texture (0 = cue ball, 1-7 solids, 8 black, 9-15 stripes)
export function createBallTexture(def) {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');

  if (def.id === 0) {
    // Ivory cue ball with faint realistic sheen and tiny classic red pro-cup dots
    ctx.fillStyle = '#f5f1e6';
    ctx.fillRect(0, 0, w, h);

    // Subtle red training dots (6 dots at orthogonal faces for spin readability!)
    ctx.fillStyle = 'rgba(195, 36, 36, 0.72)';
    const dotR = 7;
    const drawDot = (u, v) => {
      ctx.beginPath();
      ctx.arc(u * w, v * h, dotR, 0, Math.PI * 2);
      ctx.fill();
    };
    drawDot(0.25, 0.5);
    drawDot(0.75, 0.5);
    drawDot(0.0, 0.5);
    drawDot(1.0, 0.5);
    drawDot(0.5, 0.5);
    drawDot(0.5, 0.14);
    drawDot(0.5, 0.86);
  } else if (def.stripe) {
    // Cream-white base with crisp center colored stripe band
    ctx.fillStyle = '#f5f1e6';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = def.color;
    const bandTop = h * 0.25;
    const bandH = h * 0.5;
    ctx.fillRect(0, bandTop, w, bandH);

    // Subtle glossy rim bevel on stripe border
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, bandTop, w, 2);
    ctx.fillRect(0, bandTop + bandH - 2, w, 2);
  } else {
    // Solid ball color
    ctx.fillStyle = def.color;
    ctx.fillRect(0, 0, w, h);
  }

  // Number circles on opposite sides of equator (u = 0.25 and u = 0.75)
  if (def.id > 0) {
    const drawBadge = (cx, cy) => {
      const r = 34;
      ctx.fillStyle = '#f7f4eb';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Thin crisp outline on white circle
      ctx.strokeStyle = def.id === 8 ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Ball number
      ctx.fillStyle = '#121212';
      ctx.font = 'bold 40px "Inter", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(def.id), cx, cy + 1.5);

      // Underline for 6 and 9
      if (def.id === 6 || def.id === 9) {
        ctx.fillStyle = '#121212';
        ctx.fillRect(cx - 10, cy + 19, 20, 3.2);
      }
    };

    drawBadge(w * 0.25, h * 0.5);
    drawBadge(w * 0.75, h * 0.5);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
