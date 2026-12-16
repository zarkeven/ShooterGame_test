// Procedural WebAudio sound: gunshots, explosions, footsteps, UI ticks. No asset files (the announcer's lines are
// base64 WAVs inside voicelines.js, made by tools/make-voice.js).
export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.7;
    this.noise = null;
    this.ring = null;
  }

  init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    this.duck = this.ctx.createBiquadFilter(); // low-pass used for flash/stun deafening
    this.duck.type = 'lowpass'; this.duck.frequency.value = 20000;
    this.duck.connect(this.master);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  setListener(pos, fwd) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }
  }

  out(pos) {
    // returns a node to connect sources to (spatialised when pos given)
    if (!pos) return this.duck;
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse';
    p.refDistance = 4; p.rolloffFactor = 0.9; p.maxDistance = 400;
    if (p.positionX) { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    else p.setPosition(pos.x, pos.y, pos.z);
    p.connect(this.duck);
    return p;
  }

  noiseBurst(dest, { t0 = 0, dur = 0.2, gain = 1, type = 'bandpass', freq = 1000, q = 1, attack = 0.001, decay = 0.1, sweepTo = null }) {
    const c = this.ctx, now = c.currentTime + t0;
    const src = c.createBufferSource(); src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, now + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gain, now + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);
    src.connect(f).connect(g).connect(dest);
    src.start(now, Math.random() * 1.5); src.stop(now + dur + attack + decay + 0.05);
  }

  tone(dest, { t0 = 0, freq = 100, to = null, dur = 0.1, gain = 0.5, type = 'sine' }) {
    const c = this.ctx, now = c.currentTime + t0;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, now);
    if (to) o.frequency.exponentialRampToValueAtTime(to, now + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(dest);
    o.start(now); o.stop(now + dur + 0.05);
  }

  gunshot(sound, pos = null, distant = false) {
    if (!this.ctx || !sound) return;
    const dest = this.out(pos);
    const p = sound.pitch || 1, b = sound.boom || 1;
    const sup = sound.suppressed;
    const vol = (sup ? 0.45 : 1) * (distant ? 0.9 : 1);
    switch (sound.type) {
      case 'knife':
        this.noiseBurst(dest, { freq: 3000, q: 2, gain: 0.25, decay: 0.12, sweepTo: 900 });
        return;
      case 'rocket':
        this.noiseBurst(dest, { freq: 600, q: 0.6, gain: 1.0, decay: 0.6, type: 'lowpass', sweepTo: 150 });
        this.noiseBurst(dest, { freq: 2500, q: 1, gain: 0.5, decay: 0.9, dur: 1.0 });
        this.tone(dest, { freq: 90, to: 40, dur: 0.4, gain: 0.8 });
        return;
      case 'gl':
        this.tone(dest, { freq: 160, to: 60, dur: 0.18, gain: 0.9 });
        this.noiseBurst(dest, { freq: 500, q: 1, gain: 0.5, decay: 0.12, type: 'lowpass' });
        return;
    }
    // crack (high, short)
    const crackF = (sound.type === 'smg' ? 2600 : sound.type === 'pistol' ? 2300 : sound.type === 'shotgun' ? 1500 : 2000) * p;
    this.noiseBurst(dest, { freq: sup ? crackF * 0.6 : crackF, q: 0.9, gain: 0.9 * vol, decay: sup ? 0.05 : 0.07 });
    // body (mid thump)
    this.noiseBurst(dest, { type: 'lowpass', freq: (sup ? 700 : 1400) * p, q: 0.7, gain: 0.95 * vol * b, decay: (sound.type === 'shotgun' ? 0.22 : 0.13) * b });
    // low boom
    this.tone(dest, { freq: 110 * p, to: 45, dur: 0.12 * b, gain: 0.7 * vol * b });
    // tail / reverb-ish
    if (!sup) this.noiseBurst(dest, { t0: 0.02, type: 'lowpass', freq: 900 * p, q: 0.5, gain: 0.22 * b, decay: 0.45 * b, dur: 0.5 });
    if (sound.type === 'magnum') this.noiseBurst(dest, { type: 'lowpass', freq: 500, gain: 0.6, decay: 0.35 });
  }

  explosion(pos, big = 1) {
    if (!this.ctx) return;
    const dest = this.out(pos);
    this.tone(dest, { freq: 70, to: 25, dur: 0.9 * big, gain: 1.0 });
    this.noiseBurst(dest, { type: 'lowpass', freq: 1800, q: 0.5, gain: 1.0, decay: 1.2 * big, dur: 1.3, sweepTo: 120 });
    this.noiseBurst(dest, { freq: 3000, q: 0.8, gain: 0.5, decay: 0.15 });
    this.noiseBurst(dest, { t0: 0.1, type: 'lowpass', freq: 400, gain: 0.4, decay: 1.6, dur: 1.8 });
  }

  flashbang(pos) {
    if (!this.ctx) return;
    const dest = this.out(pos);
    this.noiseBurst(dest, { freq: 4000, q: 0.4, gain: 1.0, decay: 0.25 });
    this.tone(dest, { freq: 120, to: 40, dur: 0.4, gain: 0.8 });
  }

  // tinnitus + muffle
  deafen(seconds, strength = 1) {
    if (!this.ctx) return;
    const c = this.ctx, now = c.currentTime;
    this.duck.frequency.cancelScheduledValues(now);
    this.duck.frequency.setValueAtTime(300 + (1 - strength) * 3000, now);
    this.duck.frequency.exponentialRampToValueAtTime(20000, now + seconds);
    const o = c.createOscillator(); o.frequency.value = 3600;
    const g = c.createGain(); g.gain.setValueAtTime(0.12 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    o.connect(g).connect(this.master); o.start(now); o.stop(now + seconds + 0.1);
  }

  smokeHiss(pos) {
    if (!this.ctx) return;
    const dest = this.out(pos);
    this.noiseBurst(dest, { freq: 5000, q: 0.5, gain: 0.25, attack: 0.2, decay: 3, dur: 3.3 });
  }

  // Announcer line (a base64 WAV from voicelines.js): decoded once, played straight to the master bus (not deafened by
  // flashes). fx: 'announcer' (generated speech: lower pitch, presence, drive, compression, a short room), 'dry' (a dry
  // recording: compression and a little room), 'none' (a designed line, as it is). A new line cuts off the last one.
  async voice(b64, fx = 'announcer', gain = 1) {
    if (!this.ctx || !b64) return;
    const c = this.ctx;
    this.voices ||= new Map();
    let buf = this.voices.get(b64);
    if (!buf) {
      const bin = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      buf = await c.decodeAudioData(bin.buffer);
      this.voices.set(b64, buf);
    }
    try { this.voiceSrc?.stop(); } catch { /* already ended */ }
    if (!this.voiceRoom) {           // ~0.7 s decaying noise: a big, dull room
      const len = Math.round(c.sampleRate * 0.7), ir = c.createBuffer(2, len, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
      this.voiceRoom = ir;
    }
    const src = c.createBufferSource(); src.buffer = buf;
    this.voiceSrc = src;
    const room = c.createConvolver(); room.buffer = this.voiceRoom;
    if (fx === 'none' || fx === 'dry') {
      const out = c.createGain(); out.gain.value = gain;
      if (fx === 'none') src.connect(out).connect(this.master);
      else {
        const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
        const wet = c.createGain(); wet.gain.value = 0.08;
        src.connect(comp).connect(out).connect(this.master);
        comp.connect(room).connect(wet).connect(this.master);
      }
      src.start();
      return;
    }
    src.playbackRate.value = 0.9;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110;
    const lo = c.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 220; lo.gain.value = 5;
    const pres = c.createBiquadFilter(); pres.type = 'peaking'; pres.frequency.value = 2600; pres.Q.value = 0.9; pres.gain.value = 5;
    const drive = c.createWaveShaper(), curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8); }
    drive.curve = curve;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.15;
    const out = c.createGain(); out.gain.value = 0.9 * gain;
    const wet = c.createGain(); wet.gain.value = 0.16;
    src.connect(hp).connect(lo).connect(pres).connect(drive).connect(comp).connect(out).connect(this.master);
    comp.connect(room).connect(wet).connect(this.master);
    src.start();
  }

  // match countdown tick (go = the last one, when it goes live)
  countdown(go = false) {
    if (!this.ctx) return;
    const d = this.master;
    if (go) { this.tone(d, { freq: 660, dur: 0.5, gain: 0.22, type: 'square' }); this.tone(d, { freq: 990, dur: 0.5, gain: 0.12, type: 'sine' }); return; }
    this.tone(d, { freq: 440, dur: 0.09, gain: 0.16, type: 'square' });
  }

  click(kind = 'mag') {
    if (!this.ctx) return;
    const d = this.duck;
    if (kind === 'dry') { this.noiseBurst(d, { freq: 4000, q: 3, gain: 0.3, decay: 0.03 }); return; }
    if (kind === 'mag') { this.noiseBurst(d, { freq: 1800, q: 4, gain: 0.35, decay: 0.05 }); this.tone(d, { freq: 300, dur: 0.05, gain: 0.15, type: 'square' }); return; }
    if (kind === 'bolt') { this.noiseBurst(d, { freq: 2500, q: 5, gain: 0.4, decay: 0.04 }); this.noiseBurst(d, { t0: 0.07, freq: 1700, q: 5, gain: 0.4, decay: 0.05 }); return; }
    if (kind === 'pump') { this.noiseBurst(d, { freq: 900, q: 3, gain: 0.45, decay: 0.07 }); this.noiseBurst(d, { t0: 0.18, freq: 1300, q: 3, gain: 0.45, decay: 0.06 }); return; }
    if (kind === 'shell') { this.noiseBurst(d, { freq: 1300, q: 5, gain: 0.3, decay: 0.05 }); return; }
    if (kind === 'equip') { this.noiseBurst(d, { freq: 1100, q: 2, gain: 0.2, decay: 0.08 }); return; }
    if (kind === 'pin') { this.noiseBurst(d, { freq: 5000, q: 8, gain: 0.25, decay: 0.05 }); this.tone(d, { freq: 2200, dur: 0.08, gain: 0.08 }); return; }
    if (kind === 'throw') { this.noiseBurst(d, { freq: 700, q: 1, gain: 0.25, decay: 0.15, sweepTo: 300 }); return; }
  }

  hitmarker(kind) {
    if (!this.ctx) return;
    const d = this.master;
    // every hit: a hard metallic tick (sharp high crack + short ringing body + a little low thump for weight)
    const tick = (g = 1) => {
      this.noiseBurst(d, { type: 'highpass', freq: 3800, q: 0.7, gain: 0.6 * g, attack: 0.0005, decay: 0.022, dur: 0.03 });
      this.noiseBurst(d, { freq: 2300, q: 7, gain: 0.45 * g, attack: 0.0005, decay: 0.06, dur: 0.065 });
      this.tone(d, { freq: 2000, to: 1550, dur: 0.045, gain: 0.08 * g, type: 'square' });
      this.tone(d, { freq: 240, to: 105, dur: 0.07, gain: 0.35 * g });
    };
    if (kind === 'kill') {
      // kill: a heavier crunch and thump, then a bright two-note chime you can't mistake for a hit
      tick(1.2);
      this.noiseBurst(d, { type: 'lowpass', freq: 1100, q: 1, gain: 0.55, attack: 0.001, decay: 0.09, dur: 0.1 });
      this.tone(d, { freq: 170, to: 55, dur: 0.16, gain: 0.6 });
      this.tone(d, { t0: 0.045, freq: 1760, dur: 0.3, gain: 0.16, type: 'sine' });
      this.tone(d, { t0: 0.045, freq: 2640, dur: 0.22, gain: 0.08, type: 'sine' });
      this.tone(d, { t0: 0.045, freq: 3520, dur: 0.12, gain: 0.04, type: 'triangle' });
      return;
    }
    tick(kind === 'head' ? 1.1 : 1);
    if (kind === 'head') {
      // headshot: the tick plus a high glassy "tink"
      this.tone(d, { freq: 3300, dur: 0.09, gain: 0.16, type: 'triangle' });
      this.noiseBurst(d, { type: 'highpass', freq: 7000, q: 1, gain: 0.3, attack: 0.0005, decay: 0.03, dur: 0.04 });
    }
  }

  impact(pos, surface) {
    if (!this.ctx) return;
    const dest = this.out(pos);
    this.noiseBurst(dest, { freq: 2200 + Math.random() * 1500, q: 2, gain: 0.25, decay: 0.05 });
  }

  footstep(pos = null, loud = 1) {
    if (!this.ctx) return;
    const dest = this.out(pos);
    this.noiseBurst(dest, { type: 'lowpass', freq: 500 + Math.random() * 200, q: 1, gain: 0.25 * loud, decay: 0.08 });
    this.tone(dest, { freq: 70, to: 50, dur: 0.06, gain: 0.15 * loud });
  }

  hurt() {
    if (!this.ctx) return;
    this.noiseBurst(this.duck, { type: 'lowpass', freq: 300, gain: 0.5, decay: 0.15 });
  }

  whiz(pos) {
    if (!this.ctx) return;
    const dest = this.out(pos);
    this.noiseBurst(dest, { freq: 3500, q: 6, gain: 0.25, decay: 0.08, sweepTo: 1500 });
  }
}
