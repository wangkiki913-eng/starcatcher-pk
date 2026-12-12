/**
 * Pre-Allocated Object Pool Physics Engine for 1v1 Live PK Rhythm Mini-Game (星礼对决 · StarCatcher PK):
 * 1) Gift-driven orb drops: orbs ONLY spawn when viewers send gifts. The gift decides the orb
 *    size: small gift (rose) -> small, fast orb that is hard to catch; big gift (rocket) -> big,
 *    slow orb worth more points. Orbs are released one at a time; the more gifts arrive in a
 *    short time (gift heat), the faster they drop and the more uncaught orbs may fall at once.
 * 2) Catch = absorb: an orb that touches the crown FROM ABOVE (orb centre higher than the
 *    crown centre) is caught once, then shrinks into the crown and disappears. An orb that has
 *    already dropped below the crown cannot be caught by sweeping the crown into it, and the
 *    face does not catch. No bounce, no second hit.
 * 3) Suction crown: every ULTIMATE_CATCHES caught orbs IN A ROW, the crown upgrades by itself
 *    into a suction crown (one miss resets the count to 0) for
 *    suction crown for SUCTION_CONFIG.durationSec. Orbs inside its range are pulled
 *    in by a visible wind and caught automatically for SUCTION_CONFIG.pointMult x points. Same action as before
 *    (move the head), just a bigger catch range: no extra gesture to learn.
 */

import { drawCrown, drawSuctionWind } from './sprites.js';

export const MAX_PARTICLES = 300;
export const MAX_ORBS = 45;
export const MAX_SHOCKWAVES = 4;
export const MAX_FLOATING_TEXTS = 24;
// Charge needed for the suction crown = number of caught orbs (misses do not reset charge).
export const ULTIMATE_CATCHES = 30;
// Gift heat: every gifted orb adds 1 heat, heat decays with HEAT_DECAY_SEC.
// More gifts in a short time -> shorter drop interval and more uncaught orbs on screen.
export const HEAT_DECAY_SEC = 5;
export const HEAT_LEVELS = [
  { name: '普通', minHeat: 0, intervalSec: 0.55, maxFalling: 4 },
  { name: '热闹', minHeat: 9, intervalSec: 0.35, maxFalling: 6 },
  { name: '礼物雨', minHeat: 18, intervalSec: 0.2, maxFalling: 9 },
];
// Kept for reference / tests: the slowest (base) release interval and on-screen cap.
export const DROP_INTERVAL_SEC = HEAT_LEVELS[0].intervalSec;
export const MAX_FALLING_ORBS = HEAT_LEVELS[HEAT_LEVELS.length - 1].maxFalling;
// A caught orb shrinks into the crown within this time, then disappears.
export const ABSORB_SEC = 0.22;

export const SUCTION_CONFIG = {
  durationSec: 6,
  pointMult: 2,
  rangeScale: 0.42, // suction range radius = rangeScale x stage width (at least 3.5x crown radius)
};

// Gift size decides orb size: bigger gift -> bigger, slower, higher-value orb.
export const GIFT_PRESETS = {
  rose: { label: '小球', points: 20, radius: 15, gravityScale: 1.12, count: 2 },
  star: { label: '中球', points: 50, radius: 24, gravityScale: 0.96, count: 4 },
  rocket: { label: '大球', points: 120, radius: 36, gravityScale: 0.8, count: 6 },
};

const RHYTHM_LANES = [0.16, 0.3, 0.44, 0.58, 0.72, 0.86];

export function createPhysicsEngine({ sprites, audio, callbacks }) {
  // Pre-allocated pools (zero per-frame object allocation)
  const orbs = new Array(MAX_ORBS);
  for (let i = 0; i < MAX_ORBS; i++) {
    orbs[i] = {
      active: false,
      type: 'rose',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 26,
      angle: 0,
      spin: 0,
      points: 20,
      gravityScale: 1,
      energized: false, // true once caught: the orb is scored and shrinks into the crown
      caughtAge: 0,
    };
  }

  const particles = new Array(MAX_PARTICLES);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particles[i] = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 16, kind: 0 };
  }

  const shockwaves = new Array(MAX_SHOCKWAVES);
  for (let i = 0; i < MAX_SHOCKWAVES; i++) {
    shockwaves[i] = { active: false, x: 0, y: 0, radius: 0, maxRadius: 600, alpha: 1, colorKind: 0 };
  }

  const floatingTexts = new Array(MAX_FLOATING_TEXTS);
  for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
    floatingTexts[i] = { active: false, x: 0, y: 0, vy: -60, life: 0, maxLife: 0.9, text: '', color: '#FFD700' };
  }

  // Rate-limited drop dispenser (interval and on-screen cap follow the gift heat level)
  const dropQueue = [];
  let dropCooldown = 0;
  let heat = 0;
  let heatLevel = 0;
  let laneCursor = 0;
  let elapsed = 0;

  const state = {
    playing: false,
    score: 0,
    combo: 0,
    maxCombo: 0,
    orbsCaught: 0,
    orbsMissed: 0,
    ultimatesUsed: 0, // how many times the suction crown was activated
    energy: 0, // orbs caught in a row toward the suction crown, 0..ULTIMATE_CATCHES; a miss resets it
    heatLevel: 0, // index into HEAT_LEVELS
    maxFallingSeen: 0, // peak number of uncaught orbs on screen (test hook)
    hitArcFlash: 0,
    suctionTimer: 0, // > 0 while the suction crown is active
    suctionRange: 0,
    suctionCaught: 0,
    suctionPoints: 0,
    windTime: 0, // seconds since the current suction started (drives the wind animation)
    activeParticles: 0,
    activeOrbs: 0,
    screenFlash: 0,
  };

  function spawnParticle(x, y, vx, vy, size, maxLife, kind) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) {
        p.active = true;
        p.x = x;
        p.y = y;
        p.vx = vx;
        p.vy = vy;
        p.size = size;
        p.life = maxLife;
        p.maxLife = maxLife;
        p.kind = kind;
        return;
      }
    }
  }

  function spawnBurst(x, y, count, speedMin, speedMax, preferredKind = -1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const kind = preferredKind >= 0 ? preferredKind : i % 3;
      spawnParticle(x, y, Math.cos(a) * spd, Math.sin(a) * spd, 14 + Math.random() * 18, 0.38 + Math.random() * 0.42, kind);
    }
  }

  function spawnShockwave(x, y, maxRadius, colorKind = 0) {
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = shockwaves[i];
      if (!sw.active) {
        sw.active = true;
        sw.x = x;
        sw.y = y;
        sw.radius = 16;
        sw.maxRadius = maxRadius;
        sw.alpha = 1;
        sw.colorKind = colorKind;
        return;
      }
    }
  }

  function spawnFloatingText(x, y, text, color = '#FFD700') {
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      const ft = floatingTexts[i];
      if (!ft.active) {
        ft.active = true;
        ft.x = x;
        ft.y = y;
        ft.vy = -78;
        ft.life = 0.85;
        ft.maxLife = 0.85;
        ft.text = text;
        ft.color = color;
        return;
      }
    }
  }

  function spawnOrb(type, canvasW, laneNorm = null) {
    const key = type in GIFT_PRESETS ? type : 'rose';
    const preset = GIFT_PRESETS[key];
    for (let i = 0; i < MAX_ORBS; i++) {
      const o = orbs[i];
      if (!o.active) {
        const laneX =
          laneNorm !== null ? laneNorm * canvasW : RHYTHM_LANES[laneCursor++ % RHYTHM_LANES.length] * canvasW;
        const jitterX = (Math.random() - 0.5) * 26;
        o.active = true;
        o.type = key;
        o.radius = preset.radius;
        o.points = preset.points;
        o.gravityScale = preset.gravityScale;
        o.x = Math.max(preset.radius + 14, Math.min(canvasW - preset.radius - 14, laneX + jitterX));
        o.y = -preset.radius - 8;
        o.vx = (canvasW * 0.5 - o.x) * 0.16;
        o.vy = 55 + Math.random() * 35;
        o.angle = Math.random() * Math.PI * 2;
        o.spin = (Math.random() - 0.5) * 2.8;
        o.energized = false;
        o.caughtAge = 0;
        return true;
      }
    }
    return false;
  }

  /** Queue the orbs of one gift (all the same size as the gift); update() releases them one at a time. */
  function triggerGiftPack(kind, canvasW, senderName = null) {
    if (!state.playing) return;
    audio.playGiftSpawn();
    const key = kind in GIFT_PRESETS ? kind : 'rose';
    const total = GIFT_PRESETS[key].count;
    const startLane = Math.floor(Math.random() * RHYTHM_LANES.length);
    for (let i = 0; i < total; i++) {
      dropQueue.push({ type: key, canvasW, laneNorm: RHYTHM_LANES[(startLane + i) % RHYTHM_LANES.length] });
    }
    heat += total;
    callbacks?.onGift?.(key, total, senderName);
  }

  function getQueuedDropCount() {
    return dropQueue.length;
  }

  function setHeatLevel(level) {
    if (level === heatLevel) return;
    heatLevel = level;
    state.heatLevel = level;
    callbacks?.onHeatChange?.(level, HEAT_LEVELS[level]);
  }

  function setPlaying(active) {
    state.playing = Boolean(active);
    if (!active) {
      dropQueue.length = 0;
      dropCooldown = 0;
      heat = 0;
      setHeatLevel(0);
      state.suctionTimer = 0;
      for (let i = 0; i < MAX_ORBS; i++) orbs[i].active = false;
    }
  }

  function resetMatch() {
    dropQueue.length = 0;
    dropCooldown = 0;
    heat = 0;
    setHeatLevel(0);
    state.maxFallingSeen = 0;
    for (let i = 0; i < MAX_ORBS; i++) orbs[i].active = false;
    for (let i = 0; i < MAX_PARTICLES; i++) particles[i].active = false;
    for (let i = 0; i < MAX_SHOCKWAVES; i++) shockwaves[i].active = false;
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) floatingTexts[i].active = false;
    state.score = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.orbsCaught = 0;
    state.orbsMissed = 0;
    state.ultimatesUsed = 0;
    state.energy = 0;
    state.hitArcFlash = 0;
    state.suctionTimer = 0;
    state.suctionCaught = 0;
    state.suctionPoints = 0;
    state.screenFlash = 0;
    state.activeOrbs = 0;
    state.activeParticles = 0;
  }

  // Pending suction start: set when the charge fills during a frame, applied once per frame.
  let suctionPending = false;

  function startSuction(crownX, crownY, crownRadius, canvasW, canvasH) {
    suctionPending = false;
    state.energy = 0;
    state.suctionTimer = SUCTION_CONFIG.durationSec;
    state.windTime = 0;
    state.suctionRange = Math.max(canvasW * SUCTION_CONFIG.rangeScale, crownRadius * 3.5);
    state.suctionCaught = 0;
    state.suctionPoints = 0;
    state.ultimatesUsed += 1;
    state.screenFlash = 1;
    spawnShockwave(crownX, crownY, Math.max(canvasW, canvasH) * 0.8, 2);
    spawnBurst(crownX, crownY, 30, 140, 420, 0);
    spawnFloatingText(crownX, crownY - 40, '🌀 吸力皇冠!', '#25F4EE');
    audio.playSupernova();
    callbacks?.onUltimateStart?.(SUCTION_CONFIG.durationSec);
    callbacks?.onScore?.(state.score, state.combo, state.energy);
  }

  function finishSuction() {
    state.suctionTimer = 0;
    callbacks?.onUltimateFinish?.(state.suctionPoints, state.suctionCaught, state.score, state.combo);
    callbacks?.onScore?.(state.score, state.combo, state.energy);
  }

  /** Debug shortcut (?debug=1): fill the charge, the crown upgrades on the next frame. */
  function fillEnergyMax() {
    if (state.suctionTimer > 0) return;
    state.energy = ULTIMATE_CATCHES;
    suctionPending = true;
  }

  /** Catch an orb once: score it, charge the crown, then let it shrink into the crown. */
  function catchOrb(o, x, y, bySuction) {
    o.energized = true;
    o.caughtAge = 0;
    o.vx = 0;
    o.vy = 0;
    state.orbsCaught += 1;
    state.combo += 1;
    state.hitArcFlash = 1.0;
    if (state.combo > state.maxCombo) state.maxCombo = state.combo;

    const mult = (1 + Math.min(state.combo - 1, 12) * 0.25) * (bySuction ? SUCTION_CONFIG.pointMult : 1);
    const gained = Math.round(o.points * mult);
    state.score += gained;

    if (bySuction) {
      state.suctionCaught += 1;
      state.suctionPoints += gained;
      spawnBurst(x, y, 10, 80, 240, 0);
      spawnFloatingText(x, y - 14, `🌀+${gained}`, '#25F4EE');
      audio.playVortexSwallow();
    } else {
      // Charge only outside the suction phase; a full charge upgrades the crown automatically.
      if (state.suctionTimer <= 0) {
        state.energy = Math.min(ULTIMATE_CATCHES, state.energy + 1);
        if (state.energy >= ULTIMATE_CATCHES) suctionPending = true;
      }
      spawnBurst(x, y, o.radius > 30 ? 18 : 12, 90, 280, 2);
      spawnFloatingText(x, y - 12, `+${gained}`, '#FFD700');
      audio.playBounce(state.combo);
    }
    callbacks?.onScore?.(state.score, state.combo, state.energy);
  }

  let canvasW0 = 400;
  /** A missed orb breaks the streak: combo and the charge (catches in a row) go back to 0. */
  function registerMiss(x, canvasH) {
    state.orbsMissed += 1;
    const chargeLost = state.suctionTimer <= 0 && !suctionPending && state.energy > 0;
    if (state.combo === 0 && !chargeLost) return;
    state.combo = 0;
    if (chargeLost) {
      state.energy = 0;
      spawnFloatingText(Math.max(70, Math.min(x, canvasW0 - 70)), canvasH - 90, '漏接 · 充能清零', '#FE2C55');
    }
    callbacks?.onScore?.(state.score, state.combo, state.energy);
  }

  function touches(o, cx, cy, cr) {
    const dx = o.x - cx;
    const dy = o.y - cy;
    const minDist = o.radius + cr;
    return dx * dx + dy * dy < minDist * minDist;
  }

  function update(dt, canvasW, canvasH, trackerState) {
    canvasW0 = canvasW;
    const safeDt = Math.min(dt, 0.05);
    elapsed += safeDt;
    state.screenFlash = Math.max(0, state.screenFlash - safeDt * 2.8);
    state.hitArcFlash = Math.max(0, state.hitArcFlash - safeDt * 3.6);

    const faceActive = trackerState.faceDetected;
    const cx = trackerState.crownX;
    const cy = trackerState.crownY;
    const cr = trackerState.crownRadius;

    // 1. Gift heat: decays over time; level up at once, level down with a small margin
    //    (hysteresis) so the drop rate does not flicker between two levels.
    heat *= Math.exp(-safeDt / HEAT_DECAY_SEC);
    let target = 0;
    for (let l = HEAT_LEVELS.length - 1; l > 0; l--) {
      const need = HEAT_LEVELS[l].minHeat - (l <= heatLevel ? 2 : 0);
      if (heat >= need) {
        target = l;
        break;
      }
    }
    setHeatLevel(target);

    // 2. Rate-limited dispenser: one orb per level interval, and wait while the level's
    //    max number of uncaught orbs is already falling.
    let falling = 0;
    for (let i = 0; i < MAX_ORBS; i++) if (orbs[i].active && !orbs[i].energized) falling += 1;
    if (state.playing && dropQueue.length > 0) {
      dropCooldown -= safeDt;
      const lvl = HEAT_LEVELS[heatLevel];
      if (dropCooldown <= 0 && falling < lvl.maxFalling) {
        const next = dropQueue.shift();
        if (spawnOrb(next.type, next.canvasW || canvasW, next.laneNorm)) falling += 1;
        dropCooldown = lvl.intervalSec;
      }
    } else {
      dropCooldown = Math.max(0, dropCooldown - safeDt);
    }
    if (falling > state.maxFallingSeen) state.maxFallingSeen = falling;

    // 3. Suction crown: starts by itself once the charge is full; runs for durationSec.
    if (state.playing && suctionPending && state.suctionTimer <= 0) {
      startSuction(cx, cy, cr, canvasW, canvasH);
    }
    const suctionActive = state.playing && state.suctionTimer > 0;
    if (suctionActive) {
      state.windTime += safeDt;
      state.suctionTimer -= safeDt;
      if (state.suctionTimer <= 0) finishSuction();
    }

    const gravity = 330;
    let activeOrbCount = 0;

    for (let i = 0; i < MAX_ORBS; i++) {
      const o = orbs[i];
      if (!o.active) continue;
      activeOrbCount += 1;

      // Caught orbs shrink into the crown, then disappear (no bounce, never scored again)
      if (o.energized) {
        o.caughtAge += safeDt;
        const k = 1 - Math.exp(-28 * safeDt);
        o.x += (cx - o.x) * k;
        o.y += (cy - o.y) * k;
        o.angle += o.spin * 3 * safeDt;
        if (o.caughtAge >= ABSORB_SEC) {
          o.active = false;
          activeOrbCount -= 1;
        }
        continue;
      }

      o.vy += gravity * o.gravityScale * safeDt;

      // Suction: orbs inside the range are pulled toward the crown with a slight swirl
      let inSuction = false;
      if (suctionActive && faceActive) {
        const dx = cx - o.x;
        const dy = cy - o.y;
        const dist = Math.hypot(dx, dy);
        if (dist < state.suctionRange && dist > 1) {
          inSuction = true;
          const nx = dx / dist;
          const ny = dy / dist;
          const pull = 2400 + (1 - dist / state.suctionRange) * 2600;
          o.vx += (nx * pull - ny * 520) * safeDt;
          o.vy += (ny * pull + nx * 520) * safeDt;
          o.vx *= 0.93;
          o.vy *= 0.93;
        }
      }

      o.x += o.vx * safeDt;
      o.y += o.vy * safeDt;
      o.angle += o.spin * safeDt;

      // Soft side walls
      if (o.x - o.radius < 8) {
        o.x = 8 + o.radius;
        o.vx = Math.abs(o.vx) * 0.78;
      } else if (o.x + o.radius > canvasW - 8) {
        o.x = canvasW - 8 - o.radius;
        o.vx = -Math.abs(o.vx) * 0.78;
      }

      // Catch: only the top of the crown catches. The orb centre must be higher than the crown
      // centre when they touch, so an orb that already fell past the crown is never caught by
      // moving the crown into it from above or from the side. The face does not catch.
      // While the suction wind is on, orbs inside its range are pulled in from any side.
      if (state.playing && faceActive) {
        if (inSuction ? touches(o, cx, cy, cr * 1.25) : o.y < cy && touches(o, cx, cy, cr)) {
          catchOrb(o, o.x, o.y, inSuction);
          continue;
        }
      }

      // Missed: below the stage. Resets the combo and the in-a-row charge for the suction crown.
      if (o.y - o.radius > canvasH + 30) {
        o.active = false;
        activeOrbCount -= 1;
        registerMiss(o.x, canvasH);
      }
    }

    // Particles
    let activeParticleCount = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.life -= safeDt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      activeParticleCount += 1;
      p.vy += 240 * safeDt;
      p.vx *= 0.985;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
    }

    // Shockwaves
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = shockwaves[i];
      if (!sw.active) continue;
      sw.radius += 1250 * safeDt;
      sw.alpha = Math.max(0, 1 - sw.radius / sw.maxRadius);
      if (sw.radius >= sw.maxRadius) sw.active = false;
    }

    // Floating score texts
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      const ft = floatingTexts[i];
      if (!ft.active) continue;
      ft.life -= safeDt;
      if (ft.life <= 0) {
        ft.active = false;
        continue;
      }
      ft.y += ft.vy * safeDt;
    }

    state.activeOrbs = activeOrbCount;
    state.activeParticles = activeParticleCount;
  }

  function drawOrbs(ctx, caughtOnes) {
    for (let i = 0; i < MAX_ORBS; i++) {
      const o = orbs[i];
      if (!o.active || o.energized !== caughtOnes) continue;
      const sprite = sprites[o.type] || sprites.rose;
      let drawSize = o.radius * 3.12;
      ctx.save();
      if (o.energized) {
        const t = Math.min(1, o.caughtAge / ABSORB_SEC);
        drawSize *= 1 - 0.85 * t;
        ctx.globalAlpha = 1 - t * 0.7;
      }
      ctx.translate(o.x, o.y);
      ctx.rotate(o.angle);
      ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
    }
  }

  function render(ctx, canvasW, canvasH, trackerState) {
    const faceActive = trackerState.faceDetected;
    const suctionActive = state.playing && state.suctionTimer > 0;
    const cx = trackerState.crownX;
    const cy = trackerState.crownY;

    // 1. Suction wind: gusts spiral in from the range edge and pour into the crown
    if (faceActive && suctionActive) {
      drawSuctionWind(ctx, cx, cy, state.suctionRange, trackerState.crownRadius, state.windTime,
        state.suctionTimer / SUCTION_CONFIG.durationSec, SUCTION_CONFIG.durationSec);
    }

    // 2. Caught orbs shrink into the crown: drawn under it so they look absorbed
    drawOrbs(ctx, true);

    // 3. Crown on top of the head (the catch surface); glowing while the suction wind is on
    if (faceActive) {
      drawCrown(ctx, sprites, cx, cy, trackerState.crownRadius, trackerState.headRoll, state.hitArcFlash, suctionActive, elapsed);
    }

    // 4. Falling gift orbs
    drawOrbs(ctx, false);

    // 5. Additive particles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      const sp = p.kind === 0 ? sprites.sparkCyan : p.kind === 1 ? sprites.sparkPink : sprites.sparkGold;
      const sz = p.size * (0.45 + alpha * 0.65);
      ctx.drawImage(sp, p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
    }

    // 6. Shockwaves
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = shockwaves[i];
      if (!sw.active) continue;
      ctx.globalAlpha = sw.alpha * 0.88;
      ctx.strokeStyle = sw.colorKind === 2 ? '#FFD700' : sw.colorKind === 1 ? '#FE2C55' : '#25F4EE';
      ctx.lineWidth = 3 + sw.alpha * 7;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // 7. Screen flash when the crown upgrades
    if (state.screenFlash > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(37, 244, 238, ${state.screenFlash * 0.18})`;
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.restore();
    }

    // 8. Floating score popups
    for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
      const ft = floatingTexts[i];
      if (!ft.active) continue;
      const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(7, 8, 13, 0.85)';
      ctx.lineWidth = 4;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  return {
    state,
    orbs, // read-only access for the debug test hook
    spawnOrb,
    triggerGiftPack,
    getQueuedDropCount,
    fillEnergyMax,
    setPlaying,
    resetMatch,
    update,
    render,
  };
}
