(() => {
// Local WebAudio synth for THERMAL THIEF. No audio files, no network.
// Wind follows airspeed; every game event has a small synthesized voice.
function createAudio() {
  let ctx = null;
  let windGain = null;
  let windFilter = null;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 480;
    windFilter.Q.value = 0.7;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    source.connect(windFilter).connect(windGain).connect(ctx.destination);
    source.start();
    return true;
  }

  function tone(freq, dur, type, gain, slideTo) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  return {
    unlock() { ensure(); },
    setWind(speedKmh, inThermal) {
      if (!ctx || !windGain) return;
      const target = Math.min(0.16, Math.max(0.015, (speedKmh - 34) / 620)) + (inThermal ? 0.03 : 0);
      windGain.gain.setTargetAtTime(target, ctx.currentTime, 0.18);
      windFilter.frequency.setTargetAtTime(320 + speedKmh * 6 + (inThermal ? 260 : 0), ctx.currentTime, 0.2);
    },
    play(eventType) {
      if (!ctx) return;
      if (eventType === 'ring') { tone(880, 0.16, 'sine', 0.12); tone(1320, 0.22, 'sine', 0.08); }
      else if (eventType === 'steal') tone(520, 0.4, 'triangle', 0.14, 980);
      else if (eventType === 'gate') tone(392, 0.3, 'triangle', 0.12, 784);
      else if (eventType === 'storm-hit' || eventType === 'rock-hit') tone(120, 0.35, 'sawtooth', 0.16, 55);
      else if (eventType === 'delivery') { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.28, 'triangle', 0.12), i * 110)); }
      else if (eventType === 'ballast') tone(300, 0.25, 'sine', 0.1, 620);
      else if (eventType === 'victory') { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.4, 'triangle', 0.13), i * 140)); }
      else if (eventType === 'defeat') tone(330, 0.9, 'triangle', 0.14, 110);
      else if (eventType === 'achievement') tone(1568, 0.2, 'sine', 0.07);
    },
  };
}

window.ThermalThiefAudio = { createAudio };

})();
