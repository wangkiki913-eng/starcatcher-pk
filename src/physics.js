/**
 * Pre-Allocated Object Pool Physics Engine for 1v1 Live PK Rhythm Mini-Game (星礼对决 · StarCatcher PK):
 * 1) Gift-driven orb drops: orbs ONLY spawn when viewers send gifts. Orbs are released one at
 *    a time; the more gifts arrive in a short time (gift heat), the faster they drop and the
 *    more uncaught orbs may fall at once (HEAT_LEVELS).
 * 2) Crown / head elastic collision. Each orb is counted ONCE (first contact); later bounces
 *    of the same orb are physics only and never add combo, score or charge.
 * 3) Ultimate: catch ULTIMATE_CATCHES orbs to fully charge, then open mouth
 *    (jawOpen > 0.42 held >= 0.18s) -> full-screen vortex clear (3x points).
 *    Opening the mouth before full charge does nothing.
 */

import { drawCrown } from './sprites.js';

export const MAX_PARTICLES = 300;
export const MAX_ORBS = 45;
export const MAX_SHOCKWAVES = 4;
export const MAX_FLOATING_TEXTS = 24;
// Charge needed for the ultimate = number of caught orbs (misses do not reset charge).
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
// A caught orb bounces off the crown, then fades out so the screen stays clean.
const CAUGHT_ORB_LIFETIME_SEC = 1.1;

export const ULTIMATE_CONFIG = {
  jawThreshold: 0.42,
  jawHoldSec: 0.18,
  vortexDurationSec: 1.55,
};

const GIFT_PRESETS = {
  rose: { points: 20, radius: 26, gravityScale: 0.88, count: 2 },
  star: { points: 50, radius: 29, gravityScale: 0.95, count: 4 },
  rocket: { points: 100, radius: 32, gravityScale: 1.02, count: 6 },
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
      hitCooldown: 0,
      energized: false,
      caughtAge: 0,
    };
  }

  const particles = new Array(MAX_PARTICLES);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particles[i] = {
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 16,
      kind: 0,
    };
  }

  const shockwaves = new Array(MAX_SHOCKWAVES);
  for (let i = 0; i < MAX_SHOCKWAVES; i++) {
    shockwaves[i] = {
      active: false,
      x: 0,
      y: 0,
      radius: 0,
      maxRadius: 600,
      alpha: 1,
      colorKind: 0,
    };
  }

  const floatingTexts = new Array(MAX_FLOATING_TEXTS);
  for (let i = 0; i < MAX_FLOATING_TEXTS; i++) {
    floatingTexts[i] = {
      active: false,
      x: 0,
      y: 0,
      vy: -60,
      life: 0,
      maxLife: 0.9,
      text: '',
      color: '#FFD700',
    };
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
    ultimatesUsed: 0,
    energy: 0, // caught orbs toward the ultimate, 0..ULTIMATE_CATCHES
    heatLevel: 0, // index into HEAT_LEVELS
    maxFallingSeen: 0, // peak number of uncaught orbs on screen (test hook)
    hitArcFlash: 0,
    jawHoldTimer: 0,
    vortexClearTimer: 0,
    vortexClearedCount: 0,
    vortexBonusTotal: 0,
    vortexPhase: 0,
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
      spawnParticle(
        x,
        y,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        14 + Math.random() * 18,
        0.38 + Math.random() * 0.42,
        kind
      );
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
    const preset = GIFT_PRESETS[type] || GIFT_PRESETS.rose;
    for (let i = 0; i < MAX_ORBS; i++) {
      const o = orbs[i];
      if (!o.active) {
        const laneX =
          laneNorm !== null
            ? laneNorm * canvasW
            : RHYTHM_LANES[laneCursor++ % RHYTHM_LANES.length] * canvasW;
        const jitterX = (Math.random() - 0.5) * 26;
        o.active = true;
        o.type = type in GIFT_PRESETS ? type : 'rose';
        o.radius = preset.radius;
        o.points = preset.points;
        o.gravityScale = preset.gravityScale;
        o.x = Math.max(preset.radius + 14, Math.min(canvasW - preset.radius - 14, laneX + jitterX));
        o.y = -preset.radius - 8;
        o.vx = (canvasW * 0.5 - o.x) * 0.16;
        o.vy = 55 + Math.random() * 35;
        o.angle = Math.random() * Math.PI * 2;
        o.spin = (Math.random() - 0.5) * 2.8;
        o.hitCooldown = 0;
        o.energized = false;
        o.caughtAge = 0;
        return true;
      }
    }
    return false;
  }

  /** Queue the orbs of one gift; update() releases them one at a time. */
  function triggerGiftPack(kind, canvasW, senderName = null) {
    if (!state.playing) return;
    audio.playGiftSpawn();
    const preset = GIFT_PRESETS[kind] || GIFT_PRESETS.rose;
    const total = preset.count;
    const startLane = Math.floor(Math.random() * RHYTHM_LANES.length);

    for (let i = 0; i < total; i++) {
      const orbType =
        kind === 'rocket' ? (i % 3 === 0 ? 'rocket' : i % 3 === 1 ? 'star' : 'rose') : kind;
      dropQueue.push({
        type: orbType,
        canvasW,
        laneNorm: RHYTHM_LANES[(startLane + i) % RHYTHM_LANES.length],
      });
    }
    heat += total;
    callbacks?.onGift?.(kind, total, senderName);
  }

  function getQueuedDropCount() {
    return dropQueue.length;
  }

  function fillEnergyMax() {
    state.energy = ULTIMATE_CATCHES;
    callbacks?.onEnergyReady?.();
  }

  function setPlaying(active) {
    state.playing = Boolean(active);
    if (!active) {
      dropQueue.length = 0;
      dropCooldown = 0;
      heat = 0;
      setHeatLevel(0);
      state.jawHoldTimer = 0;
      state.vortexClearTimer = 0;
      for (let i = 0; i < MAX_ORBS; i++) orbs[i].active = false;
    }
  }

  function setHeatLevel(level) {
    if (level === heatLevel) return;
    heatLevel = level;
    state.heatLevel = level;
    callbacks?.onHeatChange?.(level, HEAT_LEVELS[level]);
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
    state.ultimatesUsed = 0;
    state.energy = 0;
    state.hitArcFlash = 0;
    state.jawHoldTimer = 0;
    state.vortexClearTimer = 0;
    state.vortexClearedCount = 0;
    state.vortexBonusTotal = 0;
    state.screenFlash = 0;
    state.activeOrbs = 0;
    state.activeParticles = 0;
  }

  function collideOrbWithCircle(o, cx, cy, cr, headVx, headVy, isCrown) {
    const dx = o.x - cx;
    const dy = o.y - cy;
    const minDist = o.radius + cr;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist || distSq < 0.0001) return false;

    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;

    const overlap = minDist - dist + 1.5;
    o.x += nx * overlap;
    o.y += ny * overlap;

    const rvx = o.vx - headVx * 0.45;
    const rvy = o.vy - headVy * 0.45;
    const velAlongNormal = rvx * nx + rvy * ny;

    if (velAlongNormal < 0) {
      const restitution = isCrown ? 0.88 : 0.78;
      const impulse = -(1 + restitution) * velAlongNormal;
      o.vx += impulse * nx + headVx * 0.45;
      o.vy += impulse * ny + headVy * 0.45;
    }

    if (ny < 0.25) {
      o.vy = Math.min(o.vy, -295 - Math.random() * 75);
    }
    o.spin += nx * 3.5;

    // Count each orb only on its FIRST contact (re-bounces are physics only)
    if (!o.energized) {
      o.energized = true;
      o.caughtAge = 0;
      state.orbsCaught += 1;
      state.combo += 1;
      state.hitArcFlash = 1.0;
      if (state.combo > state.maxCombo) state.maxCombo = state.combo;

      const wasReady = state.energy >= ULTIMATE_CATCHES;
      if (!wasReady && state.vortexClearTimer <= 0) {
        state.energy = Math.min(ULTIMATE_CATCHES, state.energy + 1);
      }

      const mult = 1 + Math.min(state.combo - 1, 12) * 0.25;
      const gained = Math.round(o.points * mult);
      state.score += gained;

      const contactX = cx + nx * cr;
      const contactY = cy + ny * cr;
      spawnBurst(contactX, contactY, isCrown ? 16 : 10, 90, 280, isCrown ? 2 : 0);
      spawnFloatingText(contactX, contactY - 12, `+${gained}`, isCrown ? '#FFD700' : '#25F4EE');
      audio.playBounce(state.combo);
      callbacks?.onScore?.(state.score, state.combo, state.energy);

      if (!wasReady && state.energy >= ULTIMATE_CATCHES) {
        callbacks?.onEnergyReady?.();
      }
    }
    return true;
  }

  function startMouthVacuumClear(mouthX, mouthY, canvasW, canvasH) {
    state.energy = 0;
    state.jawHoldTimer = 0;
    state.vortexClearTimer = ULTIMATE_CONFIG.vortexDurationSec;
    state.vortexClearedCount = 0;
    state.vortexBonusTotal = 180;
    state.score += 180;
    state.ultimatesUsed += 1;
    state.screenFlash = 1;

    spawnShockwave(mouthX, mouthY, Math.max(canvasW, canvasH) * 0.95, 2);
    spawnShockwave(mouthX, mouthY, Math.max(canvasW, canvasH) * 0.72, 0);
    spawnBurst(mouthX, mouthY, 36, 160, 480, 0);
    spawnFloatingText(mouthX, mouthY - 26, '🌀 张嘴黑洞吸屏!', '#25F4EE');
    audio.playSupernova();
    callbacks?.onUltimateStart?.();
    callbacks?.onScore?.(state.score, state.combo, 0);
  }

  function finishMouthVacuumClear(mouthX, mouthY) {
    // Detonate any straggler orbs still flying in so the screen is 100% cleared
    for (let i = 0; i < MAX_ORBS; i++) {
      const o = orbs[i];
      if (!o.active) continue;
      if (o.energized) {
        // Already scored on its first crown contact: clear it without scoring again.
        o.active = false;
        continue;
      }
      state.vortexClearedCount += 1;
      const orbBonus = o.points * 3;
      state.vortexBonusTotal += orbBonus;
      state.score += orbBonus;
      state.combo += 1;
      state.orbsCaught += 1;
      if (state.combo > state.maxCombo) state.maxCombo = state.combo;
      spawnBurst(o.x, o.y, 14, 110, 340, 2);
      spawnFloatingText(o.x, o.y, `💥+${orbBonus}`, '#FFD700');
      o.active = false;
    }
    callbacks?.onUltimateFinish?.(
      state.vortexBonusTotal,
      state.vortexClearedCount,
      state.score,
      state.combo
    );
    callbacks?.onScore?.(state.score, state.combo, state.energy);
  }

  function update(dt, canvasW, canvasH, trackerState) {
    const safeDt = Math.min(dt, 0.05);
    elapsed += safeDt;
    state.screenFlash = Math.max(0, state.screenFlash - safeDt * 2.8);
    state.hitArcFlash = Math.max(0, state.hitArcFlash - safeDt * 3.6);
    state.vortexPhase += safeDt * 8.5;

    const faceActive = trackerState.faceDetected;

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

    // 3. Ultimate gate: full charge (ULTIMATE_CATCHES caught orbs) AND jawOpen > 0.42 held >= 0.18s
    if (state.playing && faceActive && state.vortexClearTimer <= 0) {
      if (state.energy >= ULTIMATE_CATCHES && trackerState.jawOpen > ULTIMATE_CONFIG.jawThreshold) {
        state.jawHoldTimer += safeDt;
        if (state.jawHoldTimer >= ULTIMATE_CONFIG.jawHoldSec) {
          startMouthVacuumClear(trackerState.mouthX, trackerState.mouthY, canvasW, canvasH);
        }
      } else {
        state.jawHoldTimer = Math.max(0, state.jawHoldTimer - safeDt * 3.0);
      }
    } else if (!faceActive || !state.playing) {
      state.jawHoldTimer = 0;
    }

    // 4. Active Full-Screen Black-Hole Mouth Vacuum Clear Countdown
    const vortexActive = state.playing && state.vortexClearTimer > 0;
    if (vortexActive) {
      state.vortexClearTimer -= safeDt;
      if (state.vortexClearTimer <= 0) {
        state.vortexClearTimer = 0;
        finishMouthVacuumClear(trackerState.mouthX, trackerState.mouthY);
      }
    }

    const gravity = 330;
    const vortexSwallowDist = 44;
    let activeOrbCount = 0;

    for (let i = 0; i < MAX_ORBS; i++) {
      const o = orbs[i];
      if (!o.active) continue;
      activeOrbCount += 1;

      if (o.hitCooldown > 0) o.hitCooldown -= safeDt;

      // Caught orbs fade out shortly after their bounce
      if (o.energized && !vortexActive) {
        o.caughtAge += safeDt;
        if (o.caughtAge >= CAUGHT_ORB_LIFETIME_SEC) {
          spawnBurst(o.x, o.y, 6, 40, 140, 2);
          o.active = false;
          activeOrbCount -= 1;
          continue;
        }
      }

      if (vortexActive && faceActive) {
        // FULL-SCREEN BLACK-HOLE VACUUM SUCTION into host's mouth!
        const dx = trackerState.mouthX - o.x;
        const dy = trackerState.mouthY - o.y;
        const dist = Math.hypot(dx, dy);

        if (dist < vortexSwallowDist) {
          o.active = false;
          activeOrbCount -= 1;
          // An orb already caught by the crown was scored once; swallowing it adds nothing.
          if (o.energized) continue;
          state.vortexClearedCount += 1;
          state.orbsCaught += 1;
          state.combo += 1;
          if (state.combo > state.maxCombo) state.maxCombo = state.combo;
          const gained = o.points * 3;
          state.vortexBonusTotal += gained;
          state.score += gained;

          spawnBurst(trackerState.mouthX, trackerState.mouthY, 16, 100, 320, 0);
          spawnFloatingText(trackerState.mouthX, trackerState.mouthY - 18, `🌀+${gained}`, '#25F4EE');
          audio.playVortexSwallow();
          callbacks?.onScore?.(state.score, state.combo, state.energy);
          continue;
        }

        if (dist > 1) {
          const nx = dx / dist;
          const ny = dy / dist;
          const pullAccel = 2600 + (600 / Math.max(dist, 50)) * 220;
          const swirlAccel = 920;
          o.vx += (nx * pullAccel - ny * swirlAccel) * safeDt;
          o.vy += (ny * pullAccel + nx * swirlAccel) * safeDt;
          o.vx *= 0.94;
          o.vy *= 0.94;
        }
      } else {
        // Standard rhythm drop gravity
        o.vy += gravity * o.gravityScale * safeDt;
      }

      o.x += o.vx * safeDt;
      o.y += o.vy * safeDt;
      o.angle += o.spin * safeDt;

      // Soft side wall bounce
      if (o.x - o.radius < 8) {
        o.x = 8 + o.radius;
        o.vx = Math.abs(o.vx) * 0.78;
      } else if (o.x + o.radius > canvasW - 8) {
        o.x = canvasW - 8 - o.radius;
        o.vx = -Math.abs(o.vx) * 0.78;
      }

      // Crown & Face Rigid-Body Elastic Collision (when not in black-hole clear)
      if (state.playing && faceActive && !vortexActive) {
        const hitCrown = collideOrbWithCircle(
          o,
          trackerState.crownX,
          trackerState.crownY,
          trackerState.crownRadius,
          trackerState.headVx,
          trackerState.headVy,
          true
        );
        if (!hitCrown) {
          collideOrbWithCircle(
            o,
            trackerState.faceX,
            trackerState.faceY,
            trackerState.faceRadius,
            trackerState.headVx,
            trackerState.headVy,
            false
          );
        }
      }

      // Despawn below stage
      if (o.y - o.radius > canvasH + 30) {
        o.active = false;
        activeOrbCount -= 1;
        if (!o.energized && state.combo > 0) {
          state.combo = 0;
          callbacks?.onScore?.(state.score, state.combo, state.energy);
        }
      }
    }

    // Update particles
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

    // Update shockwaves
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const sw = shockwaves[i];
      if (!sw.active) continue;
      sw.radius += 1250 * safeDt;
      sw.alpha = Math.max(0, 1 - sw.radius / sw.maxRadius);
      if (sw.radius >= sw.maxRadius) sw.active = false;
    }

    // Update floating score texts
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

  function render(ctx, canvasW, canvasH, trackerState) {
    const faceActive = trackerState.faceDetected;
    const vortexActive = state.playing && state.vortexClearTimer > 0;
    const ultimateReady = state.energy >= ULTIMATE_CATCHES;

    // 1. Crown on top of the head (the catch surface)
    if (faceActive) {
      drawCrown(
        ctx,
        sprites,
        trackerState.crownX,
        trackerState.crownY,
        trackerState.crownRadius,
        trackerState.headRoll,
        state.hitArcFlash,
        ultimateReady,
        elapsed
      );

      // Black-Hole Cyan-Pink Swirling Mouth Vortex during Ultimate Clear
      if (vortexActive) {
        ctx.save();
        ctx.translate(trackerState.mouthX, trackerState.mouthY);
        ctx.globalCompositeOperation = 'lighter';

        const pulse = 1 + Math.sin(state.vortexPhase * 2.4) * 0.14;
        const rOuter = 66 * pulse;

        ctx.rotate(state.vortexPhase);
        ctx.strokeStyle = 'rgba(37, 244, 238, 0.92)';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, rOuter, 0, Math.PI * 1.45);
        ctx.stroke();

        ctx.rotate(-state.vortexPhase * 1.8);
        ctx.strokeStyle = 'rgba(254, 44, 85, 0.9)';
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(0, 0, rOuter * 0.66, 0.4, Math.PI * 1.65);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
        ctx.lineWidth = 1.6;
        for (let arm = 0; arm < 4; arm++) {
          const a = (arm * Math.PI) / 2 + state.vortexPhase * 0.6;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10);
          ctx.quadraticCurveTo(
            Math.cos(a + 0.6) * rOuter * 0.85,
            Math.sin(a + 0.6) * rOuter * 0.85,
            Math.cos(a + 1.1) * rOuter * 1.45,
            Math.sin(a + 1.1) * rOuter * 1.45
          );
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 2. Active Gift Orbs
    for (let i = 0; i < MAX_ORBS; i++) {
      const o = orbs[i];
      if (!o.active) continue;
      const sprite = sprites[o.type] || sprites.rose;
      const drawSize = o.radius * 3.12;
      ctx.save();
      if (o.energized) ctx.globalAlpha = Math.max(0, 1 - o.caughtAge / CAUGHT_ORB_LIFETIME_SEC);
      ctx.translate(o.x, o.y);
      ctx.rotate(o.angle);
      ctx.drawImage(sprite, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);
      ctx.restore();
    }

    // 3. Additive Particles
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

    // 4. Full-Screen Shockwaves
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

    // 5. Screen flash on Ultimate start
    if (state.screenFlash > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(37, 244, 238, ${state.screenFlash * 0.18})`;
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.restore();
    }

    // 6. Floating score popups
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
