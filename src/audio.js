/**
 * Zero-dependency WebAudio procedural synthesizer for AR live gift feedback.
 */
export function createAudioEngine() {
  let ctx = null;
  let muted = false;

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function unlock() {
    ensureContext();
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function playBounce(combo = 1) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const baseFreq = 360 + Math.min(combo, 12) * 34;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.48, now + 0.09);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  function playVortexSwallow() {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.16);

    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  function playSupernova() {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;

    // Sub-bass impact sweep
    const bass = audio.createOscillator();
    const bassGain = audio.createGain();
    bass.type = 'sawtooth';
    bass.frequency.setValueAtTime(170, now);
    bass.frequency.exponentialRampToValueAtTime(42, now + 0.45);
    bassGain.gain.setValueAtTime(0.22, now);
    bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    bass.connect(bassGain);
    bassGain.connect(audio.destination);
    bass.start(now);
    bass.stop(now + 0.5);

    // Shimmer chord
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const t = now + i * 0.04;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.44);
    }
  }

  function playGiftSpawn() {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.07);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  function playCountdownTick(isGo = false) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const freqs = isGo ? [523.25, 659.25, 1046.5] : [440];
    for (let i = 0; i < freqs.length; i++) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = isGo ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], now + i * 0.03);
      gain.gain.setValueAtTime(isGo ? 0.11 : 0.09, now + i * 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.03 + (isGo ? 0.28 : 0.12));
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now + i * 0.03);
      osc.stop(now + i * 0.03 + (isGo ? 0.3 : 0.14));
    }
  }

  function playPkFinish(isWin = true) {
    const audio = ensureContext();
    if (!audio) return;
    const now = audio.currentTime;
    const notes = isWin
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
      : [440, 392, 349.23, 329.63];
    for (let i = 0; i < notes.length; i++) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const t = now + i * 0.08;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t);
      gain.gain.setValueAtTime(0.1, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    }
  }

  return {
    unlock,
    setMuted,
    isMuted,
    playBounce,
    playVortexSwallow,
    playSupernova,
    playGiftSpawn,
    playCountdownTick,
    playPkFinish,
  };
}
