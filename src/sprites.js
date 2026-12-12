/**
 * Offscreen Sprite Cache: pre-renders 3D glass-neon gift orbs, the AR crown,
 * and radial stardust sparks once at startup to eliminate per-frame shadowBlur cost.
 */

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function buildOrbSprite({ size = 128, coreColor, rimColor, glowColor, icon }) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5;
  const cy = size * 0.5;
  const r = size * 0.32;

  // Outer neon aura (baked once, zero per-frame shadowBlur)
  const aura = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, size * 0.49);
  aura.addColorStop(0, glowColor);
  aura.addColorStop(0.65, rimColor);
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
  ctx.fill();

  // Translucent 3D glass sphere body
  const body = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.34, r * 0.08, cx, cy, r);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.28, coreColor);
  body.addColorStop(0.82, rimColor);
  body.addColorStop(1, 'rgba(10, 12, 24, 0.92)');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Inner bright rim stroke
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1.2, 0, Math.PI * 2);
  ctx.stroke();

  // Top-left glass specular crescent
  ctx.save();
  ctx.translate(cx - r * 0.34, cy - r * 0.36);
  ctx.rotate(-0.65);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.34, r * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Center emblem
  ctx.font = `${Math.round(size * 0.33)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(icon, cx, cy + 2);

  return c;
}

function buildCrownSprite() {
  const w = 260;
  const h = 160;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const cx = w * 0.5;
  const baseY = h * 0.78;

  // Ambient halo behind crown
  const halo = ctx.createRadialGradient(cx, h * 0.48, 14, cx, h * 0.48, 120);
  halo.addColorStop(0, 'rgba(37, 244, 238, 0.55)');
  halo.addColorStop(0.55, 'rgba(254, 44, 85, 0.25)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.ellipse(cx, h * 0.48, 122, 68, 0, 0, Math.PI * 2);
  ctx.fill();

  // Floating celestial ring
  ctx.save();
  ctx.strokeStyle = 'rgba(37, 244, 238, 0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(cx, baseY - 46, 86, 16, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Crown silhouette path
  const grad = ctx.createLinearGradient(cx - 72, baseY - 62, cx + 72, baseY);
  grad.addColorStop(0, '#25F4EE');
  grad.addColorStop(0.5, '#FFD700');
  grad.addColorStop(1, '#FE2C55');

  ctx.beginPath();
  ctx.moveTo(cx - 64, baseY);
  ctx.lineTo(cx - 76, baseY - 46);
  ctx.lineTo(cx - 34, baseY - 24);
  ctx.lineTo(cx, baseY - 66);
  ctx.lineTo(cx + 34, baseY - 24);
  ctx.lineTo(cx + 76, baseY - 46);
  ctx.lineTo(cx + 64, baseY);
  ctx.closePath();

  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.stroke();

  // Crown jewels
  const tips = [
    [cx - 76, baseY - 46, '#25F4EE', 6],
    [cx, baseY - 66, '#FFD700', 8],
    [cx + 76, baseY - 46, '#FE2C55', 6],
  ];
  for (const [tx, ty, color, rad] of tips) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(tx, ty, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(tx - rad * 0.25, ty - rad * 0.25, rad * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  return c;
}

function buildSparkSprite(rgbaInner, rgbaOuter) {
  const size = 48;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const half = size * 0.5;
  const g = ctx.createRadialGradient(half, half, 1, half, half, half);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.28, rgbaInner);
  g.addColorStop(0.7, rgbaOuter);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(half, half, half, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

export function createSprites() {
  return {
    rose: buildOrbSprite({
      coreColor: 'rgba(254, 44, 85, 0.92)',
      rimColor: 'rgba(255, 107, 157, 0.65)',
      glowColor: 'rgba(254, 44, 85, 0.55)',
      icon: '🌹',
    }),
    star: buildOrbSprite({
      coreColor: 'rgba(255, 215, 0, 0.92)',
      rimColor: 'rgba(37, 244, 238, 0.62)',
      glowColor: 'rgba(255, 215, 0, 0.55)',
      icon: '✨',
    }),
    rocket: buildOrbSprite({
      coreColor: 'rgba(37, 244, 238, 0.92)',
      rimColor: 'rgba(138, 43, 226, 0.68)',
      glowColor: 'rgba(37, 244, 238, 0.58)',
      icon: '🚀',
    }),
    crown: buildCrownSprite(),
    sparkCyan: buildSparkSprite('rgba(37, 244, 238, 0.95)', 'rgba(37, 244, 238, 0.2)'),
    sparkPink: buildSparkSprite('rgba(254, 44, 85, 0.95)', 'rgba(254, 44, 85, 0.2)'),
    sparkGold: buildSparkSprite('rgba(255, 215, 0, 0.95)', 'rgba(255, 215, 0, 0.2)'),
  };
}

/**
 * Crown drawn on top of the host's head (pre-rendered sprite, no per-frame shadowBlur).
 * - Base sits on the head top; rotates with head roll.
 * - Pops and flashes on every catch; pulses a cyan-pink glow while it is a suction crown.
 */
export function drawCrown(ctx, sprites, x, y, radius, roll, hitFlash, suctionOn, timeSec) {
  const sprite = sprites.crown;
  const pop = 1 + hitFlash * 0.12;
  const w = radius * 2.7 * pop;
  const h = w * (sprite.height / sprite.width);
  const bob = -Math.sin(hitFlash * Math.PI) * radius * 0.12;

  ctx.save();
  ctx.translate(x, y + radius * 0.25 + bob);
  ctx.rotate(roll);

  if (suctionOn) {
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 7);
    const g = sprites.sparkPink;
    const gs = w * (1.25 + pulse * 0.2);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.35 + pulse * 0.35;
    ctx.drawImage(g, -gs * 0.5, -h * 0.55 - gs * 0.35, gs, gs * 0.7);
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.globalAlpha = 1;
  // sprite base line is at 78% of its height
  ctx.drawImage(sprite, -w * 0.5, -h * 0.78, w, h);

  if (hitFlash > 0.08) {
    const cSz = radius * (0.9 + hitFlash * 0.8);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = hitFlash;
    ctx.drawImage(sprites.sparkGold, -cSz * 0.5, -h * 0.62 - cSz * 0.5, cSz, cSz);
  }
  ctx.restore();
}

/**
 * Wind of the suction crown: visible gusts spiral in from the edge of the suction range and
 * pour into the crown, with dust carried along and a swirling intake right at the crown.
 * Drawn under the crown so the wind looks like it goes into it. No allocation per frame.
 * - range: suction radius in px; radius: crown radius in px
 * - t: seconds since the suction started; left: remaining share of the suction time (1 -> 0)
 * The swirl turns the same way as the pull in physics.js (angle decreases while moving in).
 */
const WIND_STREAMS = 7;
const WIND_GUSTS = 2;
const WIND_SEG = 14;
const WIND_TAIL = 0.34;
const WIND_SWIRL = 2.3;
const WIND_MOTES = 42;

export function drawSuctionWind(ctx, x, y, range, radius, t, left, total) {
  const fade = Math.max(0, Math.min(1, (1 - left) * total * 5, left * total)); // 0.2 s in, 1 s out
  if (fade <= 0) return;
  const cy = y - radius * 0.2; // visual centre of the crown
  const inner = radius * 0.3;
  const scale = Math.max(0.6, radius / 60);
  const rAt = (s) => inner + (range - inner) * Math.pow(1 - s, 1.35);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt';

  // air pulled toward the crown: a soft disc and a faint edge so the host sees the range
  const g = ctx.createRadialGradient(x, cy, radius * 0.5, x, cy, range);
  g.addColorStop(0, `rgba(120, 240, 255, ${0.2 * fade})`);
  g.addColorStop(1, 'rgba(120, 240, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, cy, range, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = `rgba(160, 245, 255, ${0.22 * fade})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, cy, range, 0, Math.PI * 2);
  ctx.stroke();

  // gusts: streaks that travel inward along spirals, bright at the head, thin near the crown
  for (let i = 0; i < WIND_STREAMS; i++) {
    const base = (i / WIND_STREAMS) * Math.PI * 2 - t * 0.5;
    for (let k = 0; k < WIND_GUSTS; k++) {
      const head = (t * 0.62 + k / WIND_GUSTS + i * 0.37) % 1;
      for (let j = 0; j < WIND_SEG; j++) {
        const s1 = head - WIND_TAIL * (1 - (j + 1) / WIND_SEG);
        if (s1 <= 0) continue;
        const s0 = Math.max(0, head - WIND_TAIL * (1 - j / WIND_SEG));
        const r0 = rAt(s0);
        const r1 = rAt(s1);
        const a0 = base - s0 * WIND_SWIRL;
        const a1 = base - s1 * WIND_SWIRL;
        const nearCrown = Math.min(1, (1 - s1) * 4);
        ctx.globalAlpha = fade * nearCrown * (0.12 + 0.6 * ((j + 1) / WIND_SEG));
        ctx.strokeStyle = j > WIND_SEG - 4 ? '#E8FEFF' : '#7DEFFF';
        ctx.lineWidth = scale * (1.2 + 4.2 * (1 - s1));
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a0) * r0, cy + Math.sin(a0) * r0);
        ctx.lineTo(x + Math.cos(a1) * r1, cy + Math.sin(a1) * r1);
        ctx.stroke();
      }
    }
  }

  // dust carried by the wind
  ctx.fillStyle = '#FFF6C8';
  for (let m = 0; m < WIND_MOTES; m++) {
    const s = (t * 0.75 + m * 0.6180339) % 1;
    const a = m * 2.39996 - t * 0.5 - s * WIND_SWIRL;
    const r = rAt(s);
    ctx.globalAlpha = fade * Math.min(1, s * 6) * Math.min(1, (1 - s) * 5) * 0.8;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r, cy + Math.sin(a) * r, scale * (1 + 1.6 * (1 - s)), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineCap = 'round';
  // intake: a tight whirl and a glow where the wind enters the crown
  const glow = ctx.createRadialGradient(x, cy, 0, x, cy, radius * 1.7);
  glow.addColorStop(0, `rgba(220, 255, 255, ${0.45 * fade})`);
  glow.addColorStop(1, 'rgba(120, 240, 255, 0)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, cy, radius * 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#CFFBFF';
  for (let k = 0; k < 3; k++) {
    const rr = radius * (1.55 - k * 0.38);
    const rot = -t * (5 + k * 2.5);
    ctx.globalAlpha = fade * (0.35 + k * 0.15);
    ctx.lineWidth = scale * (2.4 - k * 0.5);
    for (let h = 0; h < 2; h++) {
      const st = rot + h * Math.PI;
      ctx.beginPath();
      ctx.ellipse(x, cy, rr, rr * 0.5, 0, st, st + 1.5);
      ctx.stroke();
    }
  }
  ctx.restore();
}
