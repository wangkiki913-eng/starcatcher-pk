import './style.css';
import { createAudioEngine } from './audio.js';
import { createSprites } from './sprites.js';
import {
  createPhysicsEngine,
  MAX_PARTICLES,
  ULTIMATE_CONFIG,
  ULTIMATE_CATCHES,
} from './physics.js';
import { createFaceTracker, computeCoverTransform } from './tracker.js';

const stageEl = document.getElementById('live-stage');
const canvas = document.getElementById('ar-canvas');
const ctx = canvas.getContext('2d', { alpha: false });
const videoEl = document.getElementById('webcam');

// Top & PK Battle Elements
const scoreValEl = document.getElementById('score-val');
const comboMiniEl = document.getElementById('combo-mini');
const myPkScoreEl = document.getElementById('my-pk-score');
const rivalPkScoreEl = document.getElementById('rival-pk-score');
const pkTimerEl = document.getElementById('pk-timer');
const pkBarMyEl = document.getElementById('pk-bar-my');

const comboBannerEl = document.getElementById('combo-banner');
const supernovaBannerEl = document.getElementById('supernova-banner');
const pkCountdownTextEl = document.getElementById('pk-countdown-text');
const energyWrapEl = document.getElementById('energy-bar-wrap');
const energyFillEl = document.getElementById('energy-fill');
const energyPctEl = document.getElementById('energy-pct');
const heatRowEl = document.getElementById('heat-row');
const heatLabelEl = document.getElementById('heat-label');

// Real ROI Monitor
const roiHudEl = document.getElementById('roi-hud');
const btnRoiToggle = document.getElementById('btn-roi-toggle');
const btnSound = document.getElementById('btn-sound');
const btnGuideReopen = document.getElementById('btn-guide-reopen');
const btnModeSwitch = document.getElementById('btn-mode-switch');
const hudFpsMini = document.getElementById('hud-fps-mini');
const hudFps = document.getElementById('hud-fps');
const hudInfer = document.getElementById('hud-infer');
const hudPool = document.getElementById('hud-pool');
const hudFace = document.getElementById('hud-face');
const barJaw = document.getElementById('bar-jaw');
const valJaw = document.getElementById('val-jaw');
const threshJaw = document.getElementById('thresh-jaw');
const roiUltStatusEl = document.getElementById('roi-ult-status');

// Danmaku & Bottom Controls
const danmakuListEl = document.getElementById('danmaku-list');
const btnFillEnergy = document.getElementById('btn-fill-energy');
const btnSimFan = document.getElementById('btn-sim-fan');

// Modals: Start -> 3-Step Tutorial -> PK Result
const startModalEl = document.getElementById('start-modal');
const btnStartCam = document.getElementById('btn-start-cam');
const btnStartSim = document.getElementById('btn-start-sim');
const startStatusEl = document.getElementById('start-status');

const tutorialModalEl = document.getElementById('tutorial-modal');
const btnTutStart = document.getElementById('btn-tut-start');

const pkResultModalEl = document.getElementById('pk-result-modal');
const resultBadgeEl = document.getElementById('result-badge');
const resultHeadlineEl = document.getElementById('result-headline');
const resMyScoreEl = document.getElementById('res-my-score');
const resRivalScoreEl = document.getElementById('res-rival-score');
const resMaxComboEl = document.getElementById('res-max-combo');
const resCaughtEl = document.getElementById('res-caught');
const resUltsEl = document.getElementById('res-ults');
const btnPkRematch = document.getElementById('btn-pk-rematch');
const btnPkReviewGuide = document.getElementById('btn-pk-review-guide');

threshJaw.style.left = `${Math.round(ULTIMATE_CONFIG.jawThreshold * 100)}%`;

// Stage & PK Match State Machine: 'setup' | 'tutorial' | 'countdown' | 'playing' | 'finished'
let stageW = 405;
let stageH = 720;
let gamePhase = 'setup';
const PK_DURATION_SEC = 60;
let pkTimeRemaining = PK_DURATION_SEC;
let rivalScore = 0;
let rivalTickTimer = 2.6;
let simFanOn = true;
let simFanTimer = 1.6;
// Simulated "gift rush": several viewers send gifts within ~2s (like a real PK peak).
let rushTimer = 12;
const rushPending = [];

let comboTimer = null;
let ultBannerTimer = null;
let countdownHandle = null;

const DANMAKU_USERS = ['Kiki✨', 'Momo_LIVE', '星辰大海', 'CyberCat', 'Alex_SG', '小甜豆', 'Leo99', 'Luna🌙'];

function pushDanmaku(user, text, highlight = false) {
  const item = document.createElement('div');
  item.className = `danmaku-item${highlight ? ' highlight' : ''}`;
  const uSpan = document.createElement('span');
  uSpan.className = 'danmaku-user';
  uSpan.textContent = user;
  item.appendChild(uSpan);
  item.appendChild(document.createTextNode(text));
  danmakuListEl.appendChild(item);

  while (danmakuListEl.children.length > 5) {
    danmakuListEl.removeChild(danmakuListEl.firstChild);
  }
}

function formatTimer(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `PK ${mm}:${ss}`;
}

function updatePkBarUI() {
  const myScore = physics.state.score;
  myPkScoreEl.textContent = myScore.toLocaleString('en-US');
  rivalPkScoreEl.textContent = rivalScore.toLocaleString('en-US');
  pkTimerEl.textContent = formatTimer(pkTimeRemaining);
  pkTimerEl.classList.toggle('urgent', gamePhase === 'playing' && pkTimeRemaining <= 10);

  const total = myScore + rivalScore;
  const pct = total <= 0 ? 50 : Math.max(12, Math.min(88, (myScore / total) * 100));
  pkBarMyEl.style.width = `${pct.toFixed(1)}%`;
}

function updateScoreUI(score, combo, energy) {
  scoreValEl.textContent = score.toLocaleString('en-US');
  const caught = Math.min(ULTIMATE_CATCHES, Math.round(energy));
  energyFillEl.style.width = `${Math.round((caught / ULTIMATE_CATCHES) * 100)}%`;

  if (caught >= ULTIMATE_CATCHES) {
    energyWrapEl.classList.add('ready');
    energyPctEl.textContent = '大招就绪 · 张大嘴巴清屏!';
  } else {
    energyWrapEl.classList.remove('ready');
    energyPctEl.textContent = `接球 ${caught} / ${ULTIMATE_CATCHES} · 满了张嘴清屏`;
  }

  if (combo >= 2) {
    comboMiniEl.classList.remove('hidden');
    comboMiniEl.textContent = `x${combo}`;
    comboBannerEl.textContent = `COMBO x${combo}`;
    comboBannerEl.classList.remove('hidden');
    clearTimeout(comboTimer);
    comboTimer = setTimeout(() => {
      comboBannerEl.classList.add('hidden');
    }, 900);
  } else {
    comboMiniEl.classList.add('hidden');
  }

  updatePkBarUI();
}

const audio = createAudioEngine();
const sprites = createSprites();
const tracker = createFaceTracker();

const physics = createPhysicsEngine({
  sprites,
  audio,
  callbacks: {
    onScore(score, combo, energy) {
      updateScoreUI(score, combo, energy);
      if (combo > 0 && combo % 5 === 0) {
        const u = DANMAKU_USERS[Math.floor(Math.random() * DANMAKU_USERS.length)];
        pushDanmaku(u, `PK 手感拉满！达成 ${combo} 连击 🔥`, true);
      }
    },
    onEnergyReady() {
      updateScoreUI(physics.state.score, physics.state.combo, ULTIMATE_CATCHES);
      pushDanmaku('大招就绪', `🌀 已接满 ${ULTIMATE_CATCHES} 球！快张大嘴巴全屏吸球反杀！`, true);
    },
    onGift(kind, count, senderName) {
      const u = senderName || DANMAKU_USERS[Math.floor(Math.random() * DANMAKU_USERS.length)];
      const label =
        kind === 'rose'
          ? `送出 🌹 玫瑰 → 掉落 ${count} 颗礼球`
          : kind === 'star'
            ? `送出 ✨ 星币雨 → 掉落 ${count} 颗礼球`
            : `送出 🚀 火箭风暴 → 掉落 ${count} 颗礼球！`;
      pushDanmaku(u, label, kind === 'rocket');
    },
    onHeatChange(level, info) {
      heatRowEl.className = `heat-row lv${level}`;
      heatLabelEl.textContent = `礼物热度 · ${info.name}`;
      if (level === 2 && gamePhase === 'playing') {
        pushDanmaku('🔥 礼物雨', '全场在刷礼！掉球加速，同屏球变多', true);
      }
    },
    onUltimateStart() {
      supernovaBannerEl.classList.remove('hidden');
      clearTimeout(ultBannerTimer);
      ultBannerTimer = setTimeout(() => {
        supernovaBannerEl.classList.add('hidden');
      }, 1700);
    },
    onUltimateFinish(bonus, cleared, score, combo) {
      updateScoreUI(score, combo, physics.state.energy);
      pushDanmaku('🌀 张嘴吸屏清场', `吸入引爆 ${cleared} 颗礼球 +${bonus} PK 积分！`, true);
    },
  },
});

// --- Single-Screen 2-Rule Pre-Game Onboarding ---
function openTutorial() {
  clearTimeout(countdownHandle);
  gamePhase = 'tutorial';
  physics.setPlaying(false);
  pkResultModalEl.classList.add('hidden');
  startModalEl.classList.add('hidden');
  pkCountdownTextEl.classList.add('hidden');
  tutorialModalEl.classList.remove('hidden');
}

function beginPkCountdown() {
  tutorialModalEl.classList.add('hidden');
  pkResultModalEl.classList.add('hidden');
  physics.resetMatch();
  physics.setPlaying(false);
  rivalScore = 0;
  pkTimeRemaining = PK_DURATION_SEC;
  updateScoreUI(0, 0, 0);

  gamePhase = 'countdown';
  const steps = ['3', '2', '1', 'PK GO!'];
  let idx = 0;

  function tickStep() {
    if (gamePhase !== 'countdown') return;
    const label = steps[idx];
    pkCountdownTextEl.textContent = label;
    pkCountdownTextEl.classList.remove('hidden');
    void pkCountdownTextEl.offsetWidth;
    audio.playCountdownTick(idx === steps.length - 1);

    idx += 1;
    if (idx < steps.length) {
      countdownHandle = setTimeout(tickStep, 650);
    } else {
      countdownHandle = setTimeout(() => {
        pkCountdownTextEl.classList.add('hidden');
        startPkMatch();
      }, 550);
    }
  }
  tickStep();
}

function startPkMatch() {
  gamePhase = 'playing';
  pkTimeRemaining = PK_DURATION_SEC;
  rivalTickTimer = 2.6;
  simFanTimer = 1.2;
  rushTimer = 10 + Math.random() * 4;
  rushPending.length = 0;
  physics.setPlaying(true);
  pushDanmaku('PK 裁判', '⚔️ 60 秒 1v1 PK 正式开始！观众送礼掉球，用头接球连击！', true);
  if (simFanOn) {
    physics.triggerGiftPack('rose', stageW, 'Kiki✨');
  }
}

function finishPkMatch() {
  gamePhase = 'finished';
  physics.setPlaying(false);
  pkTimeRemaining = 0;
  updatePkBarUI();

  const myScore = physics.state.score;
  const isWin = myScore >= rivalScore;
  audio.playPkFinish(isWin);

  resultBadgeEl.textContent = isWin ? '🏆 PK 胜利 · VICTORY' : '🔥 惜败 · 下局反杀';
  resultHeadlineEl.textContent = isWin
    ? `领先模拟对手 ${(myScore - rivalScore).toLocaleString('en-US')} 分获胜！`
    : `仅差 ${(rivalScore - myScore).toLocaleString('en-US')} 分，再来一局！`;
  resMyScoreEl.textContent = myScore.toLocaleString('en-US');
  resRivalScoreEl.textContent = rivalScore.toLocaleString('en-US');
  resMaxComboEl.textContent = `${physics.state.maxCombo}`;
  resCaughtEl.textContent = `${physics.state.orbsCaught}`;
  resUltsEl.textContent = `${physics.state.ultimatesUsed} 次`;

  pkResultModalEl.classList.remove('hidden');
}

function resizeCanvas() {
  const rect = stageEl.getBoundingClientRect();
  stageW = Math.max(300, Math.round(rect.width));
  stageH = Math.max(480, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(stageW * dpr);
  canvas.height = Math.round(stageH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();
updatePkBarUI();

function renderStageBackground() {
  const mode = tracker.getMode();
  if (mode === 'camera' && videoEl.readyState >= 2) {
    const vw = videoEl.videoWidth || 1280;
    const vh = videoEl.videoHeight || 720;
    const { drawW, drawH, offsetX, offsetY } = computeCoverTransform(vw, vh, stageW, stageH);

    ctx.save();
    ctx.translate(stageW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(videoEl, stageW - offsetX - drawW, offsetY, drawW, drawH);
    ctx.restore();

    const vig = ctx.createLinearGradient(0, 0, 0, stageH);
    vig.addColorStop(0, 'rgba(7, 8, 14, 0.44)');
    vig.addColorStop(0.22, 'rgba(7, 8, 14, 0.04)');
    vig.addColorStop(0.75, 'rgba(7, 8, 14, 0.08)');
    vig.addColorStop(1, 'rgba(7, 8, 14, 0.56)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, stageW, stageH);
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, stageH);
    bg.addColorStop(0, '#0f1326');
    bg.addColorStop(0.5, '#13162a');
    bg.addColorStop(1, '#090b14');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, stageW, stageH);

    ctx.save();
    ctx.strokeStyle = 'rgba(37, 244, 238, 0.06)';
    ctx.lineWidth = 1;
    const step = 42;
    for (let x = step; x < stageW; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, stageH);
      ctx.stroke();
    }
    for (let y = step; y < stageH; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(stageW, y);
      ctx.stroke();
    }

    if (mode === 'sim') {
      const ts = tracker.state;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ts.faceX, ts.faceY, ts.faceRadius * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(37, 244, 238, 0.8)';
      ctx.beginPath();
      ctx.arc(ts.faceX - 16, ts.browY + 12, 4, 0, Math.PI * 2);
      ctx.arc(ts.faceX + 16, ts.browY + 12, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = ts.jawOpen > ULTIMATE_CONFIG.jawThreshold ? '#25F4EE' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(
        ts.mouthX,
        ts.mouthY,
        14,
        ts.jawOpen > ULTIMATE_CONFIG.jawThreshold ? 13 : 3,
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }
    ctx.restore();
  }
}

let lastFrameMs = performance.now();
let fpsAccum = 0;
let fpsFrames = 0;
let currentFps = 60;
let lastHudUpdateMs = 0;

function loop(nowMs) {
  const dt = (nowMs - lastFrameMs) / 1000;
  lastFrameMs = nowMs;
  // Physics uses a clamped step for stability; FPS and the PK clock use real elapsed time,
  // so a slow device shows its real frame rate and a 60s match lasts 60s. (A tab paused in
  // the background for more than 1s does not drain the clock.)
  const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
  const wallDt = Math.min(Math.max(dt, 0), 1);

  fpsAccum += wallDt;
  fpsFrames += 1;
  if (fpsAccum >= 0.4) {
    currentFps = Math.round(fpsFrames / fpsAccum);
    fpsAccum = 0;
    fpsFrames = 0;
  }

  // PK Match Countdown & Gift-Driven Simulated Audience / Rival Pacing
  if (gamePhase === 'playing') {
    pkTimeRemaining -= wallDt;
    if (pkTimeRemaining <= 0) {
      finishPkMatch();
    } else {
      // Simulated rival score pacing (explicitly labeled 模拟对手)
      rivalTickTimer -= safeDt;
      if (rivalTickTimer <= 0) {
        rivalTickTimer = 2.4 + Math.random() * 1.6;
        rivalScore += Math.round(35 + Math.random() * 75);
        updatePkBarUI();
      }

      // Optional simulated audience gifting (orbs are still released one by one by the dispenser)
      if (simFanOn) {
        // Steady trickle: one viewer gift every 2-3s
        simFanTimer -= safeDt;
        if (simFanTimer <= 0) {
          simFanTimer = 2.0 + Math.random() * 1.0;
          if (physics.getQueuedDropCount() < 8) {
            const r = Math.random();
            const kind = r < 0.6 ? 'rose' : r < 0.88 ? 'star' : 'rocket';
            physics.triggerGiftPack(kind, stageW);
          }
        }
        // Gift rush every 14-18s: 4-5 viewers gift within ~2s -> heat level "礼物雨"
        rushTimer -= safeDt;
        if (rushTimer <= 0) {
          rushTimer = 14 + Math.random() * 4;
          const n = 4 + Math.floor(Math.random() * 2);
          for (let i = 0; i < n; i++) {
            const r = Math.random();
            rushPending.push({ at: i * (0.25 + Math.random() * 0.2), kind: r < 0.4 ? 'rose' : r < 0.75 ? 'star' : 'rocket' });
          }
        }
        for (let i = rushPending.length - 1; i >= 0; i--) {
          rushPending[i].at -= safeDt;
          if (rushPending[i].at <= 0) {
            physics.triggerGiftPack(rushPending[i].kind, stageW);
            rushPending.splice(i, 1);
          }
        }
      }
    }
  }

  const trackerState = tracker.update(nowMs, safeDt, stageW, stageH, videoEl);
  physics.update(safeDt, stageW, stageH, trackerState);

  renderStageBackground();
  physics.render(ctx, stageW, stageH, trackerState);

  if (nowMs - lastHudUpdateMs >= 140) {
    lastHudUpdateMs = nowMs;
    hudFpsMini.textContent = `${currentFps}`;
    hudFps.textContent = `${currentFps} FPS`;
    hudInfer.textContent = trackerState.inferenceMs == null ? '模拟模式无推理' : `${trackerState.inferenceMs.toFixed(1)} ms`;
    hudPool.textContent = `${physics.state.activeParticles}/${MAX_PARTICLES}`;

    if (tracker.getMode() === 'sim') {
      hudFace.textContent = 'SIM MODE';
    } else if (tracker.getMode() === 'camera') {
      hudFace.textContent = trackerState.faceDetected ? 'FACE LOCKED' : 'SEARCHING';
    } else {
      hudFace.textContent = 'STANDBY';
    }

    barJaw.style.width = `${Math.min(100, Math.round(trackerState.jawOpen * 100))}%`;
    valJaw.textContent = trackerState.jawOpen.toFixed(2);

    if (physics.state.vortexClearTimer > 0) {
      roiUltStatusEl.textContent = `🌀 黑洞吸屏中 (${physics.state.vortexClearTimer.toFixed(1)}s)`;
    } else if (physics.state.energy >= ULTIMATE_CATCHES) {
      roiUltStatusEl.textContent =
        physics.state.jawHoldTimer > 0.02
          ? `张嘴蓄力 ${physics.state.jawHoldTimer.toFixed(2)}s / ${ULTIMATE_CONFIG.jawHoldSec}s`
          : `⚡ ${ULTIMATE_CATCHES}/${ULTIMATE_CATCHES} 大招就绪！张大嘴巴清屏`;
    } else {
      roiUltStatusEl.textContent = `大招充能 ${physics.state.energy}/${ULTIMATE_CATCHES}（未满时张嘴无效 · 阈值 ${ULTIMATE_CONFIG.jawThreshold}）`;
    }

    if (gamePhase === 'playing') {
      pkTimerEl.textContent = formatTimer(pkTimeRemaining);
      pkTimerEl.classList.toggle('urgent', pkTimeRemaining <= 10);
    }
  }

  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// --- UI Events ---
btnRoiToggle.addEventListener('click', () => {
  roiHudEl.classList.toggle('collapsed');
});

btnSound.addEventListener('click', () => {
  const muted = audio.setMuted(!audio.isMuted());
  btnSound.textContent = muted ? '🔇' : '🔊';
});

btnGuideReopen.addEventListener('click', () => {
  if (tracker.getMode() !== 'idle') openTutorial();
});

btnModeSwitch.addEventListener('click', () => {
  clearTimeout(countdownHandle);
  gamePhase = 'setup';
  physics.setPlaying(false);
  tracker.stopCamera(videoEl);
  tutorialModalEl.classList.add('hidden');
  pkResultModalEl.classList.add('hidden');
  startStatusEl.textContent = '选择体验模式，或重新开启摄像头';
  startModalEl.classList.remove('hidden');
});

document.querySelectorAll('.gift-btn[data-gift]').forEach((btn) => {
  btn.addEventListener('click', () => {
    audio.unlock();
    if (gamePhase !== 'playing') {
      pushDanmaku('提示', '请先看完玩法引导并开始 PK 倒计时再送礼掉球哦！', false);
      return;
    }
    physics.triggerGiftPack(btn.dataset.gift, stageW);
  });
});

// "满能测试" is a developer shortcut: only shown with ?debug=1 so reviewers cannot skip the 30-catch rule
const DEBUG_MODE = new URLSearchParams(location.search).has('debug');
if (!DEBUG_MODE) btnFillEnergy.style.display = 'none';
if (DEBUG_MODE) window.__pk = { physics, tracker }; // test hook, debug only

btnFillEnergy.addEventListener('click', () => {
  audio.unlock();
  physics.fillEnergyMax();
  if (gamePhase === 'playing') {
    physics.triggerGiftPack('star', stageW, '测试观众');
  }
});

btnSimFan.addEventListener('click', () => {
  simFanOn = !simFanOn;
  btnSimFan.classList.toggle('active', simFanOn);
  if (!simFanOn) rushPending.length = 0;
  pushDanmaku(
    '系统提示',
    simFanOn ? '已开启模拟观众送礼（将定时送礼掉球）' : '已关闭模拟观众送礼（仅手动点击礼物才掉球）',
    false
  );
});

btnTutStart.addEventListener('click', () => {
  audio.unlock();
  beginPkCountdown();
});

btnPkRematch.addEventListener('click', () => {
  audio.unlock();
  beginPkCountdown();
});

btnPkReviewGuide.addEventListener('click', () => {
  openTutorial();
});

btnStartCam.addEventListener('click', async () => {
  audio.unlock();
  btnStartCam.disabled = true;
  btnStartSim.disabled = true;
  try {
    await tracker.startCamera(videoEl, (msg) => {
      startStatusEl.textContent = msg;
    });
    openTutorial();
  } catch (err) {
    startStatusEl.textContent = `摄像头启动失败：${err?.message || err}（可点击下方模拟模式体验）`;
  } finally {
    btnStartCam.disabled = false;
    btnStartSim.disabled = false;
  }
});

btnStartSim.addEventListener('click', () => {
  audio.unlock();
  tracker.startSimulation(stageW, stageH);
  openTutorial();
});

// Simulation mode pointer & keyboard controls (Mouse = move head/crown, Space / Left-Click = open mouth;
// opening the mouth only fires the ultimate once ULTIMATE_CATCHES orbs are caught)
canvas.addEventListener('pointermove', (e) => {
  if (tracker.getMode() !== 'sim') return;
  const rect = canvas.getBoundingClientRect();
  tracker.setSimPointer((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
});

canvas.addEventListener('pointerdown', (e) => {
  if (tracker.getMode() !== 'sim' || gamePhase !== 'playing') return;
  const rect = canvas.getBoundingClientRect();
  tracker.setSimPointer((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  tracker.setSimJaw(true);
});

window.addEventListener('pointerup', () => {
  if (tracker.getMode() === 'sim') tracker.setSimJaw(false);
});

window.addEventListener('keydown', (e) => {
  if (tracker.getMode() !== 'sim') return;
  if (e.code === 'Space') {
    e.preventDefault();
    tracker.setSimJaw(true);
  }
});

window.addEventListener('keyup', (e) => {
  if (tracker.getMode() === 'sim' && e.code === 'Space') {
    tracker.setSimJaw(false);
  }
});

pushDanmaku('演示系统', '欢迎来到《星礼对决 · 1v1 主播 PK》演示直播间（对手与送礼为演示模拟数据）✨', true);
