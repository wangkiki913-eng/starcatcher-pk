import { FilesetResolver, FaceLandmarker } from '@mediapipe/tasks-vision';

/**
 * Shared cover-fit projection so 16:9 / 4:3 webcams and 9:16 mobile cameras
 * align sub-pixel accurately with mirrored MediaPipe face landmarks.
 */
export function computeCoverTransform(videoW, videoH, canvasW, canvasH) {
  const scale = Math.max(canvasW / videoW, canvasH / videoH);
  const drawW = videoW * scale;
  const drawH = videoH * scale;
  const offsetX = (canvasW - drawW) * 0.5;
  const offsetY = (canvasH - drawH) * 0.5;
  return { scale, drawW, drawH, offsetX, offsetY };
}

export function createFaceTracker() {
  let faceLandmarker = null;
  let stream = null;
  let mode = 'idle'; // 'idle' | 'camera' | 'sim'
  let lastVideoTime = -1;
  let lastInferTimestamp = 0;
  const INFER_INTERVAL_MS = 33.3; // ~30Hz inference throttling

  // Raw target anchors updated at 30Hz (or pointer events in sim mode)
  const target = {
    faceDetected: false,
    crownX: 200,
    crownY: 220,
    crownRadius: 42,
    faceX: 200,
    faceY: 310,
    faceRadius: 64,
    mouthX: 200,
    mouthY: 350,
    browX: 200,
    browY: 275,
    headRoll: 0,
    jawOpen: 0,
    browInnerUp: 0,
    eyeBlink: 0,
  };

  // Smoothed 60Hz output read by physics & renderer
  const smoothed = {
    faceDetected: false,
    crownX: 200,
    crownY: 220,
    crownRadius: 42,
    faceX: 200,
    faceY: 310,
    faceRadius: 64,
    mouthX: 200,
    mouthY: 350,
    browX: 200,
    browY: 275,
    headRoll: 0,
    headVx: 0,
    headVy: 0,
    jawOpen: 0,
    browInnerUp: 0,
    eyeBlink: 0,
    inferenceMs: 0,
    mode: 'idle',
  };

  // Simulation mode inputs
  const simInput = {
    normX: 0.5,
    normY: 0.45,
    prevNormX: 0.5,
    jawDown: false,
    browPulseTimer: 0,
  };

  async function initModel(onProgress) {
    if (faceLandmarker) return faceLandmarker;

    const baseUrl = import.meta.env.BASE_URL || './';
    const wasmRoot = `${baseUrl}wasm`;
    const modelPath = `${baseUrl}models/face_landmarker.task`;

    onProgress?.('正在加载本地 WASM 视觉引擎...');
    const vision = await FilesetResolver.forVisionTasks(wasmRoot);

    onProgress?.('正在加载本地 FaceLandmarker 模型 (3.7MB)...');
    try {
      faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'GPU',
        },
        outputFaceBlendshapes: true,
        runningMode: 'VIDEO',
        numFaces: 1,
      });
    } catch {
      onProgress?.('GPU 委托不可用，自动切换 CPU 兼容模式...');
      faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: modelPath,
          delegate: 'CPU',
        },
        outputFaceBlendshapes: true,
        runningMode: 'VIDEO',
        numFaces: 1,
      });
    }
    return faceLandmarker;
  }

  async function startCamera(videoEl, onProgress) {
    await initModel(onProgress);

    onProgress?.('请求摄像头权限...');
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前浏览器环境不支持摄像头接口 (请确认 HTTPS 或 localhost)');
    }

    stopCamera(videoEl);
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
      audio: false,
    });

    videoEl.srcObject = stream;
    await new Promise((resolve) => {
      if (videoEl.readyState >= 2) {
        resolve();
      } else {
        videoEl.onloadedmetadata = () => resolve();
      }
    });
    await videoEl.play();

    mode = 'camera';
    smoothed.mode = 'camera';
    lastVideoTime = -1;
  }

  function stopCamera(videoEl) {
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    if (videoEl) {
      videoEl.srcObject = null;
    }
  }

  function startSimulation(canvasW, canvasH) {
    mode = 'sim';
    smoothed.mode = 'sim';
    target.faceDetected = true;
    smoothed.faceDetected = true;
    simInput.normX = 0.5;
    simInput.normY = 0.52;
    const cx = canvasW * 0.5;
    const cy = canvasH * 0.52;
    target.faceX = cx;
    target.faceY = cy;
    smoothed.faceX = cx;
    smoothed.faceY = cy;
    target.crownX = cx;
    target.crownY = cy - 92;
    smoothed.crownX = cx;
    smoothed.crownY = cy - 92;
  }

  function setSimPointer(normX, normY) {
    simInput.prevNormX = simInput.normX;
    simInput.normX = Math.max(0.08, Math.min(0.92, normX));
    simInput.normY = Math.max(0.18, Math.min(0.82, normY));
  }

  function setSimJaw(active) {
    simInput.jawDown = Boolean(active);
  }

  function triggerSimBrow() {
    simInput.browPulseTimer = 0.28;
  }

  function getBlendshapeScore(categories, name) {
    for (let i = 0; i < categories.length; i++) {
      if (categories[i].categoryName === name) return categories[i].score;
    }
    return 0;
  }

  function update(nowMs, dt, canvasW, canvasH, videoEl) {
    const safeDt = Math.min(dt, 0.05);

    if (mode === 'camera' && faceLandmarker && videoEl && videoEl.readyState >= 2) {
      if (
        nowMs - lastInferTimestamp >= INFER_INTERVAL_MS &&
        videoEl.currentTime !== lastVideoTime
      ) {
        lastInferTimestamp = nowMs;
        lastVideoTime = videoEl.currentTime;

        const t0 = performance.now();
        const result = faceLandmarker.detectForVideo(videoEl, nowMs);
        smoothed.inferenceMs = performance.now() - t0;

        if (result.faceLandmarks && result.faceLandmarks.length > 0) {
          const lm = result.faceLandmarks[0];
          const { drawW, drawH, offsetX, offsetY } = computeCoverTransform(
            videoEl.videoWidth || 1280,
            videoEl.videoHeight || 720,
            canvasW,
            canvasH
          );

          const mapX = (nx) => offsetX + (1 - nx) * drawW;
          const mapY = (ny) => offsetY + ny * drawH;

          // Key landmarks: 10 forehead top, 152 chin, 234/454 cheeks, 33/263 eye outer, 13/14 lips, 9 brow center
          const leftCheekX = mapX(lm[234].x);
          const leftCheekY = mapY(lm[234].y);
          const rightCheekX = mapX(lm[454].x);
          const rightCheekY = mapY(lm[454].y);

          const faceSpan = Math.hypot(rightCheekX - leftCheekX, rightCheekY - leftCheekY);
          const faceRadius = Math.max(36, faceSpan * 0.44);

          const eyeLX = mapX(lm[33].x);
          const eyeLY = mapY(lm[33].y);
          const eyeRX = mapX(lm[263].x);
          const eyeRY = mapY(lm[263].y);
          // Notice mirrored X flips left/right order
          const roll = Math.atan2(eyeLY - eyeRY, eyeLX - eyeRX);

          const foreheadX = mapX(lm[10].x);
          const foreheadY = mapY(lm[10].y);
          const noseX = mapX(lm[1].x);
          const noseY = mapY(lm[1].y);

          // Offset crown upward perpendicular to head tilt
          const upX = Math.sin(roll);
          const upY = -Math.cos(roll);

          target.faceDetected = true;
          target.faceX = noseX;
          target.faceY = noseY;
          target.faceRadius = faceRadius;
          target.crownX = foreheadX + upX * (faceRadius * 0.48);
          target.crownY = foreheadY + upY * (faceRadius * 0.48);
          target.crownRadius = Math.max(30, faceRadius * 0.72);

          target.mouthX = (mapX(lm[13].x) + mapX(lm[14].x)) * 0.5;
          target.mouthY = (mapY(lm[13].y) + mapY(lm[14].y)) * 0.5;

          target.browX = mapX(lm[9].x);
          target.browY = mapY(lm[9].y);
          target.headRoll = roll;

          if (result.faceBlendshapes && result.faceBlendshapes.length > 0) {
            const cats = result.faceBlendshapes[0].categories;
            target.jawOpen = getBlendshapeScore(cats, 'jawOpen');
            target.browInnerUp = getBlendshapeScore(cats, 'browInnerUp');
            const blinkL = getBlendshapeScore(cats, 'eyeBlinkLeft');
            const blinkR = getBlendshapeScore(cats, 'eyeBlinkRight');
            target.eyeBlink = (blinkL + blinkR) * 0.5;
          }
        } else {
          target.faceDetected = false;
        }
      }
    } else if (mode === 'sim') {
      simInput.browPulseTimer = Math.max(0, simInput.browPulseTimer - safeDt);
      const cx = simInput.normX * canvasW;
      const cy = simInput.normY * canvasH;
      const faceRadius = Math.max(48, canvasW * 0.14);

      target.faceDetected = true;
      target.faceX = cx;
      target.faceY = cy;
      target.faceRadius = faceRadius;
      target.crownX = cx;
      target.crownY = cy - faceRadius * 1.32;
      target.crownRadius = faceRadius * 0.78;
      target.mouthX = cx;
      target.mouthY = cy + faceRadius * 0.36;
      target.browX = cx;
      target.browY = cy - faceRadius * 0.36;
      target.headRoll = (simInput.normX - 0.5) * 0.55;
      target.jawOpen = simInput.jawDown ? 0.86 : 0.04;
      target.browInnerUp = simInput.browPulseTimer > 0 ? 0.92 : 0.05;
      target.eyeBlink = 0.02;
      smoothed.inferenceMs = null; // simulation mode runs no face model: nothing to measure
    }

    // Framerate-independent exponential smoothing (Lerp)
    const alpha = 1 - Math.exp(-18 * safeDt);
    const prevCrownX = smoothed.crownX;
    const prevCrownY = smoothed.crownY;

    if (!smoothed.faceDetected && target.faceDetected) {
      // Snap cleanly on first detection so crown doesn't fly in from corner
      Object.assign(smoothed, target);
      smoothed.headVx = 0;
      smoothed.headVy = 0;
    } else {
      smoothed.faceDetected = target.faceDetected;
      smoothed.crownX += (target.crownX - smoothed.crownX) * alpha;
      smoothed.crownY += (target.crownY - smoothed.crownY) * alpha;
      smoothed.crownRadius += (target.crownRadius - smoothed.crownRadius) * alpha;
      smoothed.faceX += (target.faceX - smoothed.faceX) * alpha;
      smoothed.faceY += (target.faceY - smoothed.faceY) * alpha;
      smoothed.faceRadius += (target.faceRadius - smoothed.faceRadius) * alpha;
      smoothed.mouthX += (target.mouthX - smoothed.mouthX) * alpha;
      smoothed.mouthY += (target.mouthY - smoothed.mouthY) * alpha;
      smoothed.browX += (target.browX - smoothed.browX) * alpha;
      smoothed.browY += (target.browY - smoothed.browY) * alpha;
      smoothed.headRoll += (target.headRoll - smoothed.headRoll) * alpha;
      smoothed.jawOpen += (target.jawOpen - smoothed.jawOpen) * 0.45;
      smoothed.browInnerUp += (target.browInnerUp - smoothed.browInnerUp) * 0.45;
      smoothed.eyeBlink += (target.eyeBlink - smoothed.eyeBlink) * 0.45;

      if (safeDt > 0.001) {
        smoothed.headVx = (smoothed.crownX - prevCrownX) / safeDt;
        smoothed.headVy = (smoothed.crownY - prevCrownY) / safeDt;
      }
    }

    return smoothed;
  }

  function getMode() {
    return mode;
  }

  return {
    initModel,
    startCamera,
    stopCamera,
    startSimulation,
    setSimPointer,
    setSimJaw,
    triggerSimBrow,
    update,
    getMode,
    state: smoothed,
  };
}
