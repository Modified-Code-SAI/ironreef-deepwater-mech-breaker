// Ironreef World: Naturalistic Procedural CanvasTexture Fallbacks for Ocean Flora & Fauna.

let _THREE = null;
try { _THREE = await import('three'); } catch (_) { _THREE = null; }

function makeCanvasTexture(canvas, threeLib = _THREE) {
  if (!canvas || !threeLib || !threeLib.CanvasTexture) return null;
  const tex = new threeLib.CanvasTexture(canvas);
  tex.colorSpace = threeLib.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createKelpFrondFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);

  const stalkGrad = ctx.createLinearGradient(0, size, 0, 0);
  stalkGrad.addColorStop(0.0, '#163b2f');
  stalkGrad.addColorStop(0.55, '#2b6b4c');
  stalkGrad.addColorStop(1.0, '#6db36c');
  ctx.strokeStyle = stalkGrad;
  ctx.lineWidth = size * 0.045;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size * 0.99);
  ctx.bezierCurveTo(size * 0.44, size * 0.68, size * 0.56, size * 0.34, size * 0.5, size * 0.04);
  ctx.stroke();

  for (let i = 0; i < 18; i++) {
    const t = i / 17, y = size * (0.94 - t * 0.88), side = i % 2 === 0 ? 1 : -1;
    const bladeLen = size * (0.30 + Math.sin(t * Math.PI * 0.9) * 0.16);
    const bladeWid = size * (0.046 + Math.sin(t * Math.PI) * 0.024);
    ctx.save();
    ctx.translate(size * 0.5, y);
    ctx.rotate(side * (0.28 + (i % 3) * 0.09 - t * 0.12));
    const bGrad = ctx.createLinearGradient(0, 0, side * bladeLen, 0);
    bGrad.addColorStop(0.0, '#1c563f'); bGrad.addColorStop(0.6, '#398a5b'); bGrad.addColorStop(1.0, '#85cc78');
    ctx.fillStyle = bGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(side * bladeLen * 0.35, -bladeWid * 1.15, side * bladeLen * 0.72, bladeWid * 0.85, side * bladeLen, -bladeWid * 0.25);
    ctx.bezierCurveTo(side * bladeLen * 0.65, bladeWid * 1.2, side * bladeLen * 0.28, bladeWid * 0.65, 0, bladeWid * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a3d977';
    ctx.beginPath();
    ctx.ellipse(side * size * 0.024, 0, size * 0.015, size * 0.011, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  return makeCanvasTexture(canvas, threeLib);
}

export function createSeagrassFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const blades = 9;
  for (let i = 0; i < blades; i++) {
    const f = i / (blades - 1), baseX = size * (0.14 + f * 0.72);
    const tipX = baseX + (f - 0.5) * size * 0.28, tipY = size * (0.06 + Math.abs(f - 0.5) * 0.26), baseW = size * 0.055;
    const grad = ctx.createLinearGradient(0, size, 0, tipY);
    grad.addColorStop(0.0, '#144234'); grad.addColorStop(0.5, '#2b7d59'); grad.addColorStop(1.0, '#6ed48d');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - baseW * 0.5, size);
    ctx.quadraticCurveTo(baseX - baseW * 0.2, size * 0.52, tipX, tipY);
    ctx.quadraticCurveTo(baseX + baseW * 0.45, size * 0.52, baseX + baseW * 0.5, size);
    ctx.closePath();
    ctx.fill();
  }
  return makeCanvasTexture(canvas, threeLib);
}

export function createSeaFanFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const drawBranch = (x, y, len, angle, width, depth) => {
    const ex = x + Math.cos(angle) * len, ey = y + Math.sin(angle) * len;
    ctx.strokeStyle = depth <= 1 ? '#f472b6' : depth === 2 ? '#fb7185' : '#ea580c';
    ctx.lineWidth = width; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    if (depth <= 0 || len < size * 0.035) return;
    drawBranch(ex, ey, len * 0.72, angle - 0.42, width * 0.72, depth - 1);
    drawBranch(ex, ey, len * 0.75, angle + 0.05, width * 0.70, depth - 1);
    drawBranch(ex, ey, len * 0.72, angle + 0.42, width * 0.72, depth - 1);
  };
  drawBranch(size * 0.5, size * 0.96, size * 0.24, -Math.PI * 0.5, size * 0.036, 4);
  return makeCanvasTexture(canvas, threeLib);
}

export function createDeepFloraFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const stalks = 7;
  for (let i = 0; i < stalks; i++) {
    const f = (i / (stalks - 1)) - 0.5, bx = size * (0.5 + f * 0.34), tx = size * (0.5 + f * 0.78), ty = size * (0.12 + Math.abs(f) * 0.28);
    const stGrad = ctx.createLinearGradient(bx, size, tx, ty);
    stGrad.addColorStop(0.0, '#2a2622'); stGrad.addColorStop(0.68, '#78716c'); stGrad.addColorStop(1.0, '#a8a29e');
    ctx.strokeStyle = stGrad; ctx.lineWidth = size * 0.044; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(bx, size * 0.98); ctx.quadraticCurveTo(bx + f * size * 0.14, size * 0.54, tx, ty); ctx.stroke();
    const plumeGrad = ctx.createRadialGradient(tx, ty, 2, tx, ty, size * 0.068);
    plumeGrad.addColorStop(0.0, '#fda4af'); plumeGrad.addColorStop(0.55, '#9f1239'); plumeGrad.addColorStop(1.0, 'rgba(159, 18, 57, 0)');
    ctx.fillStyle = plumeGrad; ctx.beginPath(); ctx.arc(tx, ty, size * 0.068, 0, Math.PI * 2); ctx.fill();
  }
  return makeCanvasTexture(canvas, threeLib);
}

export function createReefFishFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0.0, '#0f3d56'); grad.addColorStop(0.32, '#22d3ee'); grad.addColorStop(0.68, '#fde047'); grad.addColorStop(1.0, '#f59e0b');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, size, size);
  const vGrad = ctx.createLinearGradient(0, 0, 0, size);
  vGrad.addColorStop(0.0, 'rgba(15, 23, 42, 0.45)'); vGrad.addColorStop(0.45, 'rgba(248, 250, 252, 0.08)'); vGrad.addColorStop(1.0, 'rgba(226, 232, 240, 0.55)');
  ctx.fillStyle = vGrad; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
  for (let i = 0; i < 5; i++) ctx.fillRect(size * (0.20 + i * 0.13), 0, size * 0.038, size);
  ctx.fillStyle = '#090d16'; ctx.beginPath(); ctx.arc(size * 0.14, size * 0.42, size * 0.032, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(size * 0.132, size * 0.408, size * 0.011, 0, Math.PI * 2); ctx.fill();
  return makeCanvasTexture(canvas, threeLib);
}

export function createMedusaJellyfishFallbackTexture(size = 512, threeLib = _THREE) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5, cy = size * 0.30, rx = size * 0.34, ry = size * 0.22;
  const bellGrad = ctx.createRadialGradient(cx, cy - ry * 0.2, rx * 0.08, cx, cy, rx);
  bellGrad.addColorStop(0.0, 'rgba(224, 242, 254, 0.85)'); bellGrad.addColorStop(0.45, 'rgba(96, 165, 250, 0.58)');
  bellGrad.addColorStop(0.82, 'rgba(139, 92, 246, 0.42)'); bellGrad.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
  ctx.fillStyle = bellGrad;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2); ctx.quadraticCurveTo(cx, cy + ry * 0.35, cx - rx, cy); ctx.closePath(); ctx.fill();
  for (let i = 0; i < 6; i++) {
    const sx = cx + (i - 2.5) * size * 0.085;
    const tGrad = ctx.createLinearGradient(sx, cy, sx, size * 0.94);
    tGrad.addColorStop(0.0, 'rgba(147, 197, 253, 0.45)'); tGrad.addColorStop(0.6, 'rgba(167, 139, 250, 0.22)'); tGrad.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
    ctx.strokeStyle = tGrad; ctx.lineWidth = size * (0.012 + (i % 2) * 0.006); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sx, cy + ry * 0.1);
    ctx.bezierCurveTo(sx - size * 0.04, size * 0.55, sx + size * 0.04, size * 0.74, sx + (i % 2 === 0 ? -1 : 1) * size * 0.03, size * 0.92);
    ctx.stroke();
  }
  return makeCanvasTexture(canvas, threeLib);
}
