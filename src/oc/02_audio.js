/* =====================================================================
 * THE OVERGROWN CITY  --  02_audio.js
 * Procedural Web Audio sound + music engine.
 *
 * - No audio files, no libraries, no network. Everything is synthesized.
 * - Fully deterministic: a seeded mulberry32 PRNG drives every random
 *   choice (no Math.random, no Date anywhere).
 * - The whole module lives in one IIFE and publishes a single global:
 *   `const AudioSys = (() => { ... })();`
 *   plus `window.__audio` (the analyser tap used by the game/dev tools).
 *
 * Signal graph
 * ------------
 *   voices ─┬─ sfxBus ────────────┐
 *           ├─ musicBus ──────────┤
 *           ├─ ambBus ────────────┼─▶ master ─▶ compressor ─▶ analyser ─▶ out
 *           └─ loopBus ───────────┘                 │
 *                                     sendBus ─▶ delay ─▶ master   (space)
 * ===================================================================== */

const AudioSys = (() => {
  'use strict';

  /* =================================================================
   * 1. Tunables
   * ================================================================= */
  const SEED_DEFAULT   = 12345;
  const MASTER_VOL     = 0.9;      // master gain when not muted
  const MUTE_RAMP      = 0.05;     // s / mute & unmute ramp
  const MAX_VOICES     = 24;       // hard cap on simultaneous voices
  const SFX_PER_TICK   = 8;        // max sound effects started per 1/60 s
  const SCHED_AHEAD    = 0.35;     // s of audio scheduled ahead of the clock
  const AREA_FADE      = 1.5;      // s cross-fade between areas
  const NOISE_SECONDS  = 2;        // length of the shared noise buffer
  const MUSIC_BUS_GAIN = 0.21;
  const SFX_BUS_GAIN   = 1.0;
  const AMB_BUS_GAIN   = 0.8;
  const LOOP_BUS_GAIN  = 0.5;

  const AREA_NAMES  = ['canopy', 'ruin', 'tunnel', 'flooded', 'crystal', 'temple', 'boss'];
  const DEFAULT_AREA = 'canopy';

  /* =================================================================
   * 2. Deterministic PRNG (mulberry32)
   * ================================================================= */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  let rngState = SEED_DEFAULT;
  let rng = mulberry32(SEED_DEFAULT);

  /** Re-seed the generator (game can call this on a new run). */
  function reseed(n) {
    rngState = (n >>> 0);
    rng = mulberry32(rngState);
    return rngState;
  }

  const rnd      = () => rng();                                    // [0,1)
  const rrange  = (a, b) => a + (b - a) * rng();                   // [a,b)
  const rint    = (a, b) => Math.floor(a + (b - a + 1) * rng());   // [a,b] inclusive
  const rpick   = (arr) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];

  /* =================================================================
   * 3. Small helpers
   * ================================================================= */
  const clamp  = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const clamp01 = (v) => clamp(v, 0, 1);
  const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

  /** Semitone offset of a (possibly negative / out of range) scale degree. */
  function scaleSemi(scale, deg) {
    const n = scale.length;
    const i = ((deg % n) + n) % n;
    return scale[i] + 12 * Math.floor(deg / n);
  }

  /* =================================================================
   * 4. Mutable state
   * ================================================================= */
  let ctx = null, master = null, comp = null, analyser = null;
  let busSfx = null, busMusic = null, busAmb = null, busLoop = null;
  let sendBus = null, delayNode = null, delayFb = null, delayOut = null;
  let sfxSend = null, musicSend = null, ambSend = null, loopSend = null;
  let noiseBuf = null;

  let started = false;
  let muted   = false;
  let area    = DEFAULT_AREA;
  let rain    = 0;
  let wet     = 0;
  let night   = 0;

  /* public tap - the object identity never changes, only its fields */
  const api = { ctx: null, master: null, analyser: null };
  if (typeof window !== 'undefined') window.__audio = api;   // analyser tap for the game / dev tools

  /* voice bookkeeping */
  let voiceEnds = [];

  /* sound-effect budget: at most SFX_PER_TICK starts per 1/60 s window */
  let sfxWindowStart = -1;
  let sfxCount = 0;

  /* music scheduler state */
  const music = {
    step: 0,             // absolute step counter
    nextTime: 0,         // ctx time of the next step to schedule
    chordIndex: 0,       // index into the current area's progression
    arpPos: 0,           // position inside the arpeggio figure
    density: 1,          // long-form density (changes every few bars)
    melody: null,        // { notes, cursor, startStep, startTime }
    nextMelodyStep: 0,
    pending: null        // { area, at } delayed area switch
  };

  /* ambience event timers */
  const ambNext = {};
  let nextWobble = 0;

  /* =================================================================
   * 5. Graph construction
   * ================================================================= */
  function buildGraph(c) {
    master = c.createGain();
    master.gain.value = muted ? 0 : MASTER_VOL;

    comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;   // gentle bus glue
    comp.knee.value = 16;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;

    analyser = c.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.7;

    master.connect(comp);
    comp.connect(analyser);
    analyser.connect(c.destination);

    busSfx   = c.createGain(); busSfx.gain.value   = SFX_BUS_GAIN;
    busMusic = c.createGain(); busMusic.gain.value = MUSIC_BUS_GAIN;
    busAmb   = c.createGain(); busAmb.gain.value   = AMB_BUS_GAIN;
    busLoop  = c.createGain(); busLoop.gain.value  = LOOP_BUS_GAIN;
    busSfx.connect(master); busMusic.connect(master);
    busAmb.connect(master); busLoop.connect(master);

    /* --- global feedback delay ("space") ------------------------- */
    sendBus = c.createGain();
    sendBus.gain.value = 0.05 + wet * 0.95;

    delayNode = c.createDelay(2.0);
    delayNode.delayTime.value = 0.33;

    const fbFilter = c.createBiquadFilter();
    fbFilter.type = 'lowpass';
    fbFilter.frequency.value = 2600;   // damp the repeats so they darken

    delayFb = c.createGain(); delayFb.gain.value = 0.36;
    delayOut = c.createGain(); delayOut.gain.value = 0.5;

    sendBus.connect(delayNode);
    delayNode.connect(fbFilter);
    fbFilter.connect(delayFb);
    delayFb.connect(delayNode);
    delayNode.connect(delayOut);
    delayOut.connect(master);

    /* per-bus echo sends */
    sfxSend   = c.createGain(); sfxSend.gain.value   = 0.10;
    musicSend = c.createGain(); musicSend.gain.value = 0.14;
    ambSend   = c.createGain(); ambSend.gain.value   = 0.12;
    loopSend  = c.createGain(); loopSend.gain.value  = 0.10;
    sfxSend.connect(sendBus); musicSend.connect(sendBus);
    ambSend.connect(sendBus); loopSend.connect(sendBus);

    busSfx.connect(sfxSend); busMusic.connect(musicSend);
    busAmb.connect(ambSend); busLoop.connect(loopSend);
  }

  /** 2 s of white noise, generated from its own seeded stream so that
   *  building the buffer never perturbs the gameplay PRNG sequence. */
  function buildNoiseBuffer(c) {
    const len = Math.floor(c.sampleRate * NOISE_SECONDS);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    const r = mulberry32((SEED_DEFAULT ^ 0x9E3779B9) >>> 0);
    for (let i = 0; i < len; i++) data[i] = r() * 2 - 1;
    return buf;
  }

  /* =================================================================
   * 6. Voice budget
   * ================================================================= */
  function allocVoice(dur) {
    if (!ctx) return false;
    const now = ctx.currentTime;
    let w = 0;
    for (let i = 0; i < voiceEnds.length; i++) {
      if (voiceEnds[i] > now) voiceEnds[w++] = voiceEnds[i];
    }
    voiceEnds.length = w;
    if (voiceEnds.length >= MAX_VOICES) return false;
    voiceEnds.push(now + dur + 0.15);
    return true;
  }

  /* =================================================================
   * 7. Low level voice helpers
   * ================================================================= */
  function makePanner(pan) {
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan || 0, -1, 1);
      return p;
    }
    return ctx.createGain();
  }

  function loopingNoise(rate) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = rate || 1;
    return src;
  }

  /** A single oscillator voice with an optional glide and release tail. */
  function tone(t, dur, o) {
    const vol = o.vol || 0;
    if (vol <= 0.0001 || !ctx) return;
    dur = Math.max(dur, 0.02);
    const atk = o.attack === undefined ? 0.005 : o.attack;

    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, o.freq), t);
    if (o.freqTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqTo), t + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.max(0.001, atk));
    if (o.rel) {
      const rs = clamp(t + dur - o.rel, t + atk + 0.005, t + dur - 0.005);
      g.gain.setValueAtTime(vol, rs);
      g.gain.linearRampToValueAtTime(0, t + dur);
    } else {
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }

    const p = makePanner(o.pan);
    osc.connect(g); g.connect(p); p.connect(o.dest || busSfx);
    if (o.send) {
      const sg = ctx.createGain(); sg.gain.value = o.send;
      p.connect(sg); sg.connect(sendBus);
    }
    osc.start(t);
    osc.stop(t + dur + 0.03);
    osc.onended = () => { try { g.disconnect(); p.disconnect(); } catch (e) { /* noop */ } };
  }

  /** A filtered noise burst; the workhorse for impacts, splashes, wind. */
  function noise(t, dur, o) {
    const vol = o.vol || 0;
    if (vol <= 0.0001 || !ctx) return;
    dur = Math.max(dur, 0.02);
    const atk = o.attack === undefined ? 0.002 : o.attack;

    const src = loopingNoise(o.rate);
    const f = ctx.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(Math.max(40, o.freq), t);
    f.Q.value = o.q === undefined ? 1 : o.q;
    if (o.sweepTo) {
      f.frequency.exponentialRampToValueAtTime(Math.max(40, o.sweepTo), t + dur);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.max(0.001, atk));
    if (o.rel) {
      const rs = clamp(t + dur - o.rel, t + atk + 0.005, t + dur - 0.005);
      g.gain.setValueAtTime(vol, rs);
      g.gain.linearRampToValueAtTime(0, t + dur);
    } else {
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }

    const p = makePanner(o.pan);
    src.connect(f); f.connect(g); g.connect(p); p.connect(o.dest || busSfx);
    if (o.send) {
      const sg = ctx.createGain(); sg.gain.value = o.send;
      p.connect(sg); sg.connect(sendBus);
    }
    src.start(t, rnd() * (NOISE_SECONDS - 0.05));
    src.stop(t + dur + 0.03);
    src.onended = () => { try { g.disconnect(); p.disconnect(); } catch (e) { /* noop */ } };
  }

  /* =================================================================
   * 8. Instruments (the three synthesised voices)
   * ================================================================= */

  /** Marimba: sine fundamental + 4th harmonic partial, fast decay. */
  function marimba(t, freq, dur, vol, dest, opts) {
    const o = opts || {};
    const partial = o.partial === undefined ? 0.22 : o.partial;
    const decay = o.bell ? 2.4 : 1.0;   // "bell-like" long decay for crystal

    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.value = freq;

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = freq * 4;

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0, t);
    g1.gain.linearRampToValueAtTime(vol, t + 0.004);
    g1.gain.exponentialRampToValueAtTime(0.0001, t + dur * decay);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0, t);
    g2.gain.linearRampToValueAtTime(vol * partial, t + 0.002);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + dur * decay * 0.45);

    o1.connect(g1); o2.connect(g2);
    g1.connect(dest); g2.connect(dest);
    o1.start(t); o2.start(t);
    o1.stop(t + dur * decay + 0.05);
    o2.stop(t + dur * decay * 0.45 + 0.05);
    o1.onended = () => { try { g1.disconnect(); g2.disconnect(); } catch (e) { /* noop */ } };
  }

  /** Flute: triangle, slow attack, 5 Hz vibrato, a whisper of breath. */
  function flute(t, freq, dur, vol, dest) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;

    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.value = 5;
    const vibAmt = ctx.createGain();
    vibAmt.gain.value = freq * 0.006;
    vib.connect(vibAmt);
    vibAmt.connect(osc.frequency);

    const atk = Math.min(0.14, dur * 0.3);
    const rel = Math.min(0.3, dur * 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + atk);
    const rs = clamp(t + dur - rel, t + atk + 0.01, t + dur - 0.005);
    g.gain.setValueAtTime(vol, rs);
    g.gain.linearRampToValueAtTime(0, t + dur);
    osc.connect(g); g.connect(dest);

    // breath
    const ns = loopingNoise(1);
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = freq * 1.7;
    nf.Q.value = 1.1;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(vol * 0.07, t + atk);
    ng.gain.setValueAtTime(vol * 0.07, rs);
    ng.gain.linearRampToValueAtTime(0, t + dur);
    ns.connect(nf); nf.connect(ng); ng.connect(dest);

    osc.start(t); vib.start(t); ns.start(t, rnd() * 1.5);
    osc.stop(t + dur + 0.05);
    vib.stop(t + dur + 0.05);
    ns.stop(t + dur + 0.05);
    osc.onended = () => { try { g.disconnect(); ng.disconnect(); } catch (e) { /* noop */ } };
  }

  /** Pad: 2-3 detuned saws per note through a slow lowpass. */
  function padChord(t, freqs, dur, vol, dest, cutoff) {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff * 0.55, t);
    flt.frequency.linearRampToValueAtTime(cutoff, t + Math.min(1.6, dur * 0.45));
    flt.frequency.linearRampToValueAtTime(cutoff * 0.7, t + dur);
    flt.Q.value = 0.7;

    const g = ctx.createGain();
    const atk = Math.min(1.5, dur * 0.4);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + atk);
    const rs = clamp(t + dur - Math.min(1.6, dur * 0.45), t + atk + 0.01, t + dur - 0.01);
    g.gain.setValueAtTime(vol, rs);
    g.gain.linearRampToValueAtTime(0, t + dur);

    flt.connect(g); g.connect(dest);

    const oscs = [];
    for (let i = 0; i < freqs.length; i++) {
      for (let d = 0; d < 2; d++) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = freqs[i] * Math.pow(2, (d === 0 ? -6 : 6) / 1200);
        const og = ctx.createGain();
        og.gain.value = 0.25;
        o.connect(og); og.connect(flt);
        o.start(t); o.stop(t + dur + 0.05);
        oscs.push(o);
      }
    }
    oscs[0].onended = () => { try { flt.disconnect(); g.disconnect(); } catch (e) { /* noop */ } };
  }

  /* =================================================================
   * 9. Sound effects
   * ================================================================= */
  const SFX = {

    /* --- footsteps ------------------------------------------------ */
    step_stone(t, v, p, pan) {
      tone(t, 0.11, { type: 'sine', freq: 165 * p, freqTo: 78 * p, vol: 0.16 * v, pan, attack: 0.002 });
      noise(t, 0.075, { type: 'bandpass', freq: 1450 * p, q: 1.2, vol: 0.15 * v, pan, attack: 0.001 });
    },
    step_moss(t, v, p, pan) {
      noise(t, 0.14, { type: 'lowpass', freq: 640 * p, q: 0.8, vol: 0.21 * v, pan, attack: 0.006 });
      tone(t, 0.09, { type: 'sine', freq: 112 * p, freqTo: 62 * p, vol: 0.08 * v, pan, attack: 0.004 });
    },
    step_water(t, v, p, pan) {
      noise(t, 0.17, { type: 'bandpass', freq: 880 * p, sweepTo: 2000 * p, q: 0.7, vol: 0.17 * v, pan, attack: 0.004 });
      tone(t, 0.1, { type: 'sine', freq: 300 * p, freqTo: 640 * p, vol: 0.09 * v, pan, attack: 0.003 });
    },

    /* --- movement ------------------------------------------------- */
    jump(t, v, p, pan) {
      tone(t, 0.13, { type: 'triangle', freq: 300 * p, freqTo: 640 * p, vol: 0.16 * v, pan, attack: 0.006 });
      noise(t, 0.05, { type: 'highpass', freq: 1800 * p, vol: 0.05 * v, pan });
    },
    land(t, v, p, pan) {
      tone(t, 0.17, { type: 'sine', freq: 150 * p, freqTo: 58 * p, vol: 0.24 * v, pan, attack: 0.002 });
      noise(t, 0.1, { type: 'lowpass', freq: 900 * p, vol: 0.13 * v, pan, attack: 0.001 });
    },
    wall_jump(t, v, p, pan) {
      tone(t, 0.11, { type: 'triangle', freq: 360 * p, freqTo: 700 * p, vol: 0.14 * v, pan, attack: 0.004 });
      noise(t, 0.09, { type: 'bandpass', freq: 2200 * p, q: 1.4, vol: 0.09 * v, pan, attack: 0.002 });
    },

    /* --- staff ---------------------------------------------------- */
    swing(t, v, p, pan) {
      noise(t, 0.24, { type: 'bandpass', freq: 1100 * p, sweepTo: 3600 * p, q: 2.4, vol: 0.30 * v, pan, attack: 0.03 });
      noise(t, 0.2, { type: 'bandpass', freq: 3000 * p, sweepTo: 900 * p, q: 2.0, vol: 0.11 * v, pan, attack: 0.02 });
    },
    hit(t, v, p, pan) {
      tone(t, 0.16, { type: 'square', freq: 240 * p, freqTo: 55 * p, vol: 0.30 * v, pan, attack: 0.001 });
      tone(t + 0.004, 0.24, { type: 'sine', freq: 120 * p, freqTo: 44 * p, vol: 0.32 * v, pan, attack: 0.001 });
      noise(t, 0.14, { type: 'highpass', freq: 900 * p, q: 0.7, vol: 0.3 * v, pan, attack: 0.001 });
      noise(t, 0.03, { type: 'highpass', freq: 4200 * p, q: 0.5, vol: 0.2 * v, pan, attack: 0.0005 });
    },
    kill(t, v, p, pan) {
      tone(t, 0.24, { type: 'square', freq: 170 * p, freqTo: 38 * p, vol: 0.33 * v, pan, attack: 0.001 });
      tone(t + 0.004, 0.3, { type: 'sine', freq: 95 * p, freqTo: 34 * p, vol: 0.36 * v, pan, attack: 0.001 });
      tone(t + 0.01, 0.2, { type: 'sawtooth', freq: 300 * p, freqTo: 70 * p, vol: 0.1 * v, pan, attack: 0.001 });
      noise(t, 0.28, { type: 'bandpass', freq: 1500 * p, sweepTo: 380 * p, q: 0.9, vol: 0.3 * v, pan, attack: 0.001 });
      noise(t + 0.02, 0.06, { type: 'highpass', freq: 3200 * p, vol: 0.16 * v, pan });
    },
    hurt(t, v, p, pan) {
      tone(t, 0.3, { type: 'triangle', freq: 430 * p, freqTo: 165 * p, vol: 0.24 * v, pan, attack: 0.005, rel: 0.16 });
      tone(t, 0.26, { type: 'square', freq: 210 * p, freqTo: 120 * p, vol: 0.1 * v, pan, attack: 0.005 });
      noise(t, 0.14, { type: 'bandpass', freq: 1200 * p, q: 1.6, vol: 0.1 * v, pan, attack: 0.003 });
    },

    /* --- pickups / abilities -------------------------------------- */
    pickup(t, v, p, pan) {
      const base = 523.25 * p;                       // C5
      const steps = [1, 1.26, 1.5];                  // C - E - G
      for (let i = 0; i < 3; i++) {
        tone(t + i * 0.075, 0.26, {
          type: 'sine', freq: base * steps[i], vol: 0.13 * v,
          pan: pan + (i - 1) * 0.15, attack: 0.004
        });
        tone(t + i * 0.075, 0.12, {
          type: 'sine', freq: base * steps[i] * 2, vol: 0.045 * v, pan: pan, attack: 0.003
        });
      }
    },
    relic(t, v, p, pan) {
      const base = 392 * p;                          // G4
      const chord = [1, 1.25, 1.5, 2];
      for (let i = 0; i < chord.length; i++) {
        tone(t, 3.4 - i * 0.25, {
          type: 'sine', freq: base * chord[i], vol: 0.085 * v,
          pan: pan * (i % 2 ? 0.7 : -0.7), attack: 0.3, rel: 1.1, send: 0.3
        });
        tone(t + 0.05 * i, 2.6 - i * 0.2, {
          type: 'triangle', freq: base * chord[i] * 2, vol: 0.035 * v,
          pan: pan * (i % 2 ? -0.6 : 0.6), attack: 0.5, rel: 1.0, send: 0.3
        });
      }
      // sparkles
      for (let i = 0; i < 11; i++) {
        const st = t + 0.2 + i * 0.32 + rnd() * 0.13;
        tone(st, rrange(0.5, 1.0), {
          type: 'sine', freq: rrange(1250, 3800) * p, vol: 0.038 * v,
          pan: rrange(-0.9, 0.9), attack: 0.004, send: 0.35
        });
      }
    },
    plume(t, v, p, pan) {
      // airy rising shimmer
      noise(t, 2.4, { type: 'bandpass', freq: 700 * p, sweepTo: 5200 * p, q: 1.6, vol: 0.16 * v, pan, attack: 0.35, rel: 0.7, send: 0.3 });
      tone(t, 2.3, { type: 'sine', freq: 220 * p, freqTo: 900 * p, vol: 0.09 * v, pan, attack: 0.5, rel: 0.8, send: 0.25 });
      for (let i = 0; i < 9; i++) {
        const st = t + 0.25 + i * 0.24 + rnd() * 0.1;
        tone(st, rrange(0.4, 0.9), {
          type: 'sine', freq: rrange(900, 3200) * p, vol: 0.032 * v,
          pan: rrange(-0.9, 0.9), attack: 0.006, send: 0.32
        });
      }
    },
    shrine(t, v, p, pan) {
      const base = 261.63 * p;                        // C4
      const chord = [1, 1.2, 1.5, 2];
      for (let i = 0; i < chord.length; i++) {
        tone(t + i * 0.04, 2.2, {
          type: 'sine', freq: base * chord[i], vol: 0.085 * v,
          pan: pan * (i % 2 ? 0.5 : -0.5), attack: 0.45, rel: 1.1, send: 0.22
        });
      }
      tone(t + 0.5, 1.6, { type: 'triangle', freq: base * 4, vol: 0.02 * v, pan, attack: 0.4, rel: 0.9, send: 0.25 });
    },

    /* --- grapple --------------------------------------------------- */
    grapple_fire(t, v, p, pan) {
      noise(t, 0.07, { type: 'bandpass', freq: 2600 * p, sweepTo: 5200 * p, q: 2.2, vol: 0.2 * v, pan, attack: 0.001 });
      noise(t, 0.025, { type: 'highpass', freq: 3800 * p, vol: 0.14 * v, pan });
      tone(t, 0.06, { type: 'square', freq: 900 * p, freqTo: 1800 * p, vol: 0.05 * v, pan, attack: 0.001 });
    },
    grapple_latch(t, v, p, pan) {
      const f = 2100 * p;
      const parts = [1, 1.51, 2.19, 3.07];
      for (let i = 0; i < parts.length; i++) {
        tone(t, 0.5 - i * 0.07, {
          type: 'sine', freq: f * parts[i], vol: (0.11 / (i + 1)) * v,
          pan, attack: 0.001, send: 0.3
        });
      }
      noise(t, 0.05, { type: 'highpass', freq: 5000 * p, vol: 0.1 * v, pan });
    },
    grapple_release(t, v, p, pan) {
      noise(t, 0.16, { type: 'bandpass', freq: 2800 * p, sweepTo: 700 * p, q: 1.2, vol: 0.34 * v, pan, attack: 0.004 });
      tone(t, 0.1, { type: 'triangle', freq: 1500 * p, freqTo: 520 * p, vol: 0.16 * v, pan, attack: 0.002 });
      tone(t + 0.03, 0.05, { type: 'square', freq: 620 * p, freqTo: 380 * p, vol: 0.05 * v, pan, attack: 0.001 });
    },
    grapple_miss(t, v, p, pan) {
      tone(t, 0.14, { type: 'square', freq: 340 * p, freqTo: 190 * p, vol: 0.09 * v, pan, attack: 0.001 });
      noise(t, 0.1, { type: 'lowpass', freq: 1400 * p, vol: 0.11 * v, pan, attack: 0.001 });
    },

    /* --- world ----------------------------------------------------- */
    lever(t, v, p, pan) {
      noise(t, 0.12, { type: 'lowpass', freq: 900 * p, vol: 0.2 * v, pan, attack: 0.001 });
      tone(t, 0.2, { type: 'square', freq: 190 * p, freqTo: 120 * p, vol: 0.11 * v, pan, attack: 0.002 });
      tone(t + 0.05, 0.18, { type: 'sine', freq: 420 * p, freqTo: 330 * p, vol: 0.05 * v, pan, attack: 0.002 });
    },
    gate(t, v, p, pan) {
      noise(t, 0.8, { type: 'bandpass', freq: 620 * p, sweepTo: 1500 * p, q: 1.6, vol: 0.17 * v, pan, attack: 0.08, rel: 0.25 });
      tone(t, 0.8, { type: 'sawtooth', freq: 62 * p, freqTo: 48 * p, vol: 0.07 * v, pan, attack: 0.1, rel: 0.3 });
      for (let i = 0; i < 5; i++) {
        noise(t + 0.1 + i * 0.14, 0.06, { type: 'bandpass', freq: rrange(900, 2200) * p, q: 3, vol: 0.07 * v, pan: rrange(-0.4, 0.4) });
      }
    },
    crumble(t, v, p, pan) {
      for (let i = 0; i < 14; i++) {
        const st = t + rnd() * 0.46;
        noise(st, rrange(0.03, 0.09), {
          type: 'bandpass', freq: rrange(500, 2600) * p, q: rrange(1, 4),
          vol: rrange(0.05, 0.13) * v, pan: rrange(-0.7, 0.7)
        });
      }
      tone(t, 0.4, { type: 'sine', freq: 90 * p, freqTo: 50 * p, vol: 0.1 * v, pan, attack: 0.01 });
    },
    'break'(t, v, p, pan) {
      tone(t, 0.3, { type: 'sine', freq: 120 * p, freqTo: 45 * p, vol: 0.24 * v, pan, attack: 0.002 });
      for (let i = 0; i < 7; i++) {
        const st = t + rnd() * 0.26;
        noise(st, rrange(0.06, 0.2), {
          type: 'bandpass', freq: rrange(400, 3200) * p, q: rrange(0.8, 3),
          vol: rrange(0.08, 0.22) * v, pan: rrange(-0.8, 0.8)
        });
      }
      for (let i = 0; i < 4; i++) {
        tone(t + 0.02 + rnd() * 0.2, rrange(0.1, 0.25), {
          type: 'triangle', freq: rrange(180, 900) * p, vol: 0.04 * v, pan: rrange(-0.8, 0.8)
        });
      }
    },
    splash(t, v, p, pan) {
      noise(t, 0.55, { type: 'bandpass', freq: 1600 * p, sweepTo: 420 * p, q: 0.7, vol: 0.26 * v, pan, attack: 0.006, rel: 0.2 });
      noise(t + 0.02, 0.3, { type: 'highpass', freq: 2600 * p, vol: 0.14 * v, pan, attack: 0.004 });
      tone(t, 0.22, { type: 'sine', freq: 240 * p, freqTo: 70 * p, vol: 0.13 * v, pan, attack: 0.004 });
      for (let i = 0; i < 6; i++) {
        tone(t + 0.05 + rnd() * 0.4, 0.07, {
          type: 'sine', freq: rrange(500, 1400) * p, vol: 0.035 * v, pan: rrange(-0.7, 0.7)
        });
      }
    },

    /* --- creatures ------------------------------------------------ */
    beetle(t, v, p, pan) {
      const n = rint(7, 11);
      for (let i = 0; i < n; i++) {
        const st = t + i * rrange(0.018, 0.036);
        tone(st, 0.024, { type: 'square', freq: rrange(1700, 2900) * p, freqTo: rrange(900, 1400) * p, vol: 0.13 * v, pan: pan + rrange(-0.25, 0.25), attack: 0.001 });
        noise(st, 0.022, { type: 'bandpass', freq: rrange(2600, 4600) * p, q: 4, vol: 0.26 * v, pan: pan + rrange(-0.25, 0.25) });
      }
      tone(t, 0.08, { type: 'square', freq: 320 * p, freqTo: 250 * p, vol: 0.11 * v, pan });
    },
    bat(t, v, p, pan) {
      const n = rint(2, 4);
      for (let i = 0; i < n; i++) {
        const st = t + i * rrange(0.08, 0.16);
        const f = rrange(3200, 4600) * p;
        tone(st, 0.05, { type: 'sine', freq: f, freqTo: f * 1.4, vol: 0.075 * v, pan: pan + rrange(-0.3, 0.3), attack: 0.004 });
        tone(st, 0.035, { type: 'sine', freq: f * 1.9, freqTo: f * 0.8, vol: 0.03 * v, pan, attack: 0.003 });
      }
    },
    snake(t, v, p, pan) {
      noise(t, 0.55, { type: 'bandpass', freq: 1500 * p, sweepTo: 3600 * p, q: 1.1, vol: 0.17 * v, pan, attack: 0.05, rel: 0.2 });
      noise(t + 0.04, 0.45, { type: 'highpass', freq: 3200 * p, vol: 0.07 * v, pan, attack: 0.08 });
    },

    /* --- statues --------------------------------------------------- */
    statue_wake(t, v, p, pan) {
      tone(t, 1.6, { type: 'sawtooth', freq: 42 * p, freqTo: 30 * p, vol: 0.16 * v, pan, attack: 0.3, rel: 0.7 });
      tone(t, 1.4, { type: 'sine', freq: 58 * p, freqTo: 44 * p, vol: 0.12 * v, pan, attack: 0.25, rel: 0.6 });
      noise(t, 1.4, { type: 'bandpass', freq: 420 * p, sweepTo: 1100 * p, q: 1.4, vol: 0.14 * v, pan, attack: 0.35, rel: 0.5 });
      for (let i = 0; i < 4; i++) {
        noise(t + 0.2 + i * 0.3, 0.12, { type: 'bandpass', freq: rrange(700, 2000) * p, q: 3, vol: 0.07 * v, pan: rrange(-0.6, 0.6) });
      }
    },
    statue_step(t, v, p, pan) {
      tone(t, 0.45, { type: 'sine', freq: 72 * p, freqTo: 30 * p, vol: 0.34 * v, pan, attack: 0.002 });
      tone(t, 0.3, { type: 'square', freq: 110 * p, freqTo: 40 * p, vol: 0.09 * v, pan, attack: 0.002 });
      noise(t, 0.2, { type: 'lowpass', freq: 700 * p, vol: 0.16 * v, pan, attack: 0.001 });
    },
    statue_throw(t, v, p, pan) {
      noise(t, 0.3, { type: 'bandpass', freq: 900 * p, sweepTo: 2600 * p, q: 1.4, vol: 0.17 * v, pan, attack: 0.08 });
      tone(t + 0.22, 0.2, { type: 'square', freq: 200 * p, freqTo: 70 * p, vol: 0.13 * v, pan, attack: 0.002 });
      noise(t + 0.22, 0.16, { type: 'lowpass', freq: 1100 * p, vol: 0.15 * v, pan, attack: 0.001 });
    },

    /* --- boss ------------------------------------------------------ */
    boss_roar(t, v, p, pan) {
      tone(t, 1.5, { type: 'sawtooth', freq: 80 * p, freqTo: 145 * p, vol: 0.17 * v, pan, attack: 0.12, rel: 0.6 });
      tone(t + 0.25, 1.2, { type: 'sawtooth', freq: 140 * p, freqTo: 62 * p, vol: 0.13 * v, pan, attack: 0.1, rel: 0.5 });
      tone(t, 1.4, { type: 'sine', freq: 55 * p, freqTo: 38 * p, vol: 0.16 * v, pan, attack: 0.15, rel: 0.6 });
      noise(t, 1.3, { type: 'bandpass', freq: 700 * p, sweepTo: 1800 * p, q: 1.1, vol: 0.15 * v, pan, attack: 0.2, rel: 0.5 });
    },
    boss_shard(t, v, p, pan) {
      const f = rrange(1500, 2600) * p;
      tone(t, 1.1, { type: 'sine', freq: f, vol: 0.085 * v, pan, attack: 0.002, send: 0.3 });
      tone(t, 0.7, { type: 'sine', freq: f * 2.43, vol: 0.04 * v, pan, attack: 0.002, send: 0.3 });
      tone(t, 0.4, { type: 'sine', freq: f * 4.07, vol: 0.02 * v, pan, attack: 0.002 });
    },
    boss_slam(t, v, p, pan) {
      tone(t, 0.9, { type: 'sine', freq: 78 * p, freqTo: 26 * p, vol: 0.4 * v, pan, attack: 0.002 });
      tone(t, 0.5, { type: 'square', freq: 150 * p, freqTo: 45 * p, vol: 0.11 * v, pan, attack: 0.001 });
      noise(t, 0.55, { type: 'lowpass', freq: 2600 * p, sweepTo: 260 * p, q: 0.8, vol: 0.28 * v, pan, attack: 0.001 });
      noise(t, 0.06, { type: 'highpass', freq: 3400 * p, vol: 0.14 * v, pan });
    },
    boss_die(t, v, p, pan) {
      tone(t, 3.4, { type: 'sine', freq: 70 * p, freqTo: 22 * p, vol: 0.36 * v, pan, attack: 0.05, rel: 1.4 });
      tone(t, 3.0, { type: 'sawtooth', freq: 58 * p, freqTo: 20 * p, vol: 0.14 * v, pan, attack: 0.1, rel: 1.2 });
      noise(t, 3.2, { type: 'lowpass', freq: 1800 * p, sweepTo: 160 * p, q: 0.7, vol: 0.24 * v, pan, attack: 0.03, rel: 1.1 });
      for (let i = 0; i < 12; i++) {
        const st = t + 0.25 + rnd() * 2.9;
        tone(st, rrange(0.25, 0.8), {
          type: 'sine', freq: rrange(900, 3000) * p, vol: 0.032 * v,
          pan: rrange(-0.9, 0.9), attack: 0.003, send: 0.3
        });
      }
    },

    /* --- world effects --------------------------------------------- */
    explosion(t, v, p, pan) {
      tone(t, 0.6, { type: 'sine', freq: 90 * p, freqTo: 28 * p, vol: 0.38 * v, pan, attack: 0.002 });
      noise(t, 0.75, { type: 'lowpass', freq: 4200 * p, sweepTo: 200 * p, q: 0.7, vol: 0.34 * v, pan, attack: 0.002 });
      noise(t, 0.08, { type: 'highpass', freq: 2600 * p, vol: 0.2 * v, pan });
      noise(t + 0.06, 0.5, { type: 'lowpass', freq: 700 * p, vol: 0.14 * v, pan, attack: 0.02 });
    },
    thunder(t, v, p, pan) {
      noise(t, 0.1, { type: 'highpass', freq: 1200 * p, vol: 0.3 * v, pan, attack: 0.001 });
      noise(t, 0.09, { type: 'bandpass', freq: 3600 * p, q: 1.2, vol: 0.2 * v, pan });
      noise(t + 0.09, 1.8, { type: 'lowpass', freq: 900 * p, sweepTo: 140 * p, q: 0.7, vol: 0.3 * v, pan, attack: 0.02, rel: 0.9 });
      tone(t + 0.09, 1.7, { type: 'sine', freq: 62 * p, freqTo: 30 * p, vol: 0.2 * v, pan, attack: 0.03, rel: 0.8 });
    },
    drip(t, v, p, pan) {
      const f = rrange(700, 1500) * p;
      tone(t, 0.16, { type: 'sine', freq: f * 0.7, freqTo: f * 1.7, vol: 0.15 * v, pan, attack: 0.001, send: 0.55 });
      noise(t, 0.03, { type: 'highpass', freq: 3000 * p, vol: 0.035 * v, pan, send: 0.4 });
    },
    ui(t, v, p, pan) {
      tone(t, 0.06, { type: 'sine', freq: 1250 * p, vol: 0.11 * v, pan, attack: 0.002 });
    },
    death(t, v, p, pan) {
      tone(t, 1.3, { type: 'triangle', freq: 440 * p, freqTo: 78 * p, vol: 0.2 * v, pan, attack: 0.01, rel: 0.5 });
      tone(t, 1.2, { type: 'square', freq: 220 * p, freqTo: 60 * p, vol: 0.06 * v, pan, attack: 0.01, rel: 0.5 });
      noise(t + 0.05, 0.8, { type: 'lowpass', freq: 1200 * p, sweepTo: 200 * p, vol: 0.08 * v, pan, attack: 0.05 });
    },
    checkpoint(t, v, p, pan) {
      const base = 659.25 * p;                        // E5
      tone(t, 0.9, { type: 'sine', freq: base, vol: 0.1 * v, pan, attack: 0.004, send: 0.25 });
      tone(t + 0.16, 1.3, { type: 'sine', freq: base * 1.5, vol: 0.1 * v, pan: pan * 0.6, attack: 0.004, send: 0.3 });
      tone(t + 0.16, 1.0, { type: 'triangle', freq: base * 3, vol: 0.028 * v, pan, attack: 0.006, send: 0.3 });
      tone(t, 1.8, { type: 'sine', freq: base * 0.5, vol: 0.06 * v, pan, attack: 0.3, rel: 0.9, send: 0.2 });
    }
  };

  /* =================================================================
   * 10. Sustained loops (grapple whirr, waterfall)
   * ================================================================= */
  const loops = {
    grapple: { on: false, gain: null, nodes: [] },
    waterfall: { on: false, gain: null, nodes: [] }
  };

  function buildGrappleLoop() {
    const g = ctx.createGain();
    g.gain.value = 0;

    const carrier = ctx.createOscillator();
    carrier.type = 'sawtooth';
    carrier.frequency.value = 190;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 850;
    bp.Q.value = 2.2;

    const tick = ctx.createOscillator();
    tick.type = 'square';
    tick.frequency.value = 42;
    const tickDepth = ctx.createGain();
    tickDepth.gain.value = 0.5;

    const vca = ctx.createGain();
    vca.gain.value = 0.5;

    carrier.connect(bp); bp.connect(vca);
    tick.connect(tickDepth); tickDepth.connect(vca.gain);
    vca.connect(g);

    const ns = loopingNoise(1);
    const nbp = ctx.createBiquadFilter();
    nbp.type = 'bandpass';
    nbp.frequency.value = 2200;
    nbp.Q.value = 2.5;
    const ng = ctx.createGain();
    ng.gain.value = 0.35;
    ns.connect(nbp); nbp.connect(ng); ng.connect(g);

    g.connect(busLoop);
    carrier.start(); tick.start(); ns.start();
    return { gain: g, nodes: [carrier, tick, ns] };
  }

  function buildWaterfallLoop() {
    const g = ctx.createGain();
    g.gain.value = 0;

    const ns = loopingNoise(1);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 600;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 5200;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 0.27;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 1400;
    lfo.connect(lfoG); lfoG.connect(lp.frequency);

    ns.connect(hp); hp.connect(lp); lp.connect(g);
    g.connect(busLoop);
    ns.start(); lfo.start();
    return { gain: g, nodes: [ns, lfo] };
  }

  /* =================================================================
   * 11. Ambience beds
   * ================================================================= */
  const beds = {};

  /** A gain node modulated by a DC offset + LFO (so the level never
   *  goes negative) - used for buzzing / swelling ambience. */
  function makeTrem(rate, lfoType) {
    const node = ctx.createGain();
    node.gain.value = 0;
    const dc = ctx.createConstantSource();
    dc.offset.value = 0;
    dc.start();
    const lfo = ctx.createOscillator();
    lfo.type = lfoType || 'sine';
    lfo.frequency.value = rate;
    lfo.start();
    const depth = ctx.createGain();
    depth.gain.value = 0;
    lfo.connect(depth);
    depth.connect(node.gain);
    dc.connect(node.gain);
    return {
      node, dc, depth, lfo,
      set(v, t, ramp, frac) {
        const f = frac === undefined ? 0.38 : frac;
        dc.offset.cancelScheduledValues(t);
        dc.offset.setValueAtTime(dc.offset.value, t);
        dc.offset.linearRampToValueAtTime(v * (1 - f), t + ramp);
        depth.gain.cancelScheduledValues(t);
        depth.gain.setValueAtTime(depth.gain.value, t);
        depth.gain.linearRampToValueAtTime(v * f, t + ramp);
      },
      setDepth(frac, t) {
        depth.gain.setTargetAtTime(frac, t, 0.5);
      }
    };
  }

  function plainBed(srcChain) {
    const g = ctx.createGain();
    g.gain.value = 0;
    srcChain(g);
    g.connect(busAmb);
    return {
      node: g,
      set(v, t, ramp) {
        g.gain.cancelScheduledValues(t);
        g.gain.setValueAtTime(g.gain.value, t);
        g.gain.linearRampToValueAtTime(v, t + ramp);
      },
      setDepth() { /* no-op */ }
    };
  }

  function buildBeds() {
    /* rain: soft hiss ------------------------------------------------ */
    beds.rainHiss = plainBed((out) => {
      const src = loopingNoise(1);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1300;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7600;
      src.connect(hp); hp.connect(lp); lp.connect(out);
      src.start();
    });

    /* rain: patter with a slow random wobble ------------------------- */
    {
      const tr = makeTrem(0.55);
      const src = loopingNoise(1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2700; bp.Q.value = 0.9;
      src.connect(bp); bp.connect(tr.node); tr.node.connect(busAmb);
      src.start();
      beds.rainPatter = tr;
    }

    /* day insects: cicada-like buzz in swells ------------------------ */
    {
      const tr = makeTrem(6.2, 'triangle');
      const src = loopingNoise(1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 4700; bp.Q.value = 9;
      const bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass'; bp2.frequency.value = 5400; bp2.Q.value = 14;
      const g2 = ctx.createGain(); g2.gain.value = 0.45;
      src.connect(bp); bp.connect(tr.node);
      src.connect(bp2); bp2.connect(g2); g2.connect(tr.node);
      tr.node.connect(busAmb);
      src.start();
      beds.cicada = tr;
    }

    /* night insects: crickets ----------------------------------------- */
    {
      const tr = makeTrem(10.5, 'square');
      const src = loopingNoise(1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 4400; bp.Q.value = 15;
      const bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass'; bp2.frequency.value = 5200; bp2.Q.value = 22;
      const g2 = ctx.createGain(); g2.gain.value = 0.4;
      src.connect(bp); bp.connect(tr.node);
      src.connect(bp2); bp2.connect(g2); g2.connect(tr.node);
      tr.node.connect(busAmb);
      src.start();
      beds.cricket = tr;
    }

    /* deep air / drone ------------------------------------------------ */
    beds.air = plainBed((out) => {
      const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 55;
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 82.5;
      const og = ctx.createGain(); og.gain.value = 0.5;
      const src = loopingNoise(1);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220;
      const ng = ctx.createGain(); ng.gain.value = 0.35;
      o1.connect(out); o2.connect(og); og.connect(out);
      src.connect(lp); lp.connect(ng); ng.connect(out);
      o1.start(); o2.start(); src.start();
    });

    /* slow water lapping ---------------------------------------------- */
    {
      const tr = makeTrem(0.33);
      const src = loopingNoise(1);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1000; bp.Q.value = 0.8;
      const g2 = ctx.createGain(); g2.gain.value = 0.5;
      src.connect(lp); lp.connect(tr.node);
      src.connect(bp); bp.connect(g2); g2.connect(tr.node);
      tr.node.connect(busAmb);
      src.start();
      beds.water = tr;
    }

    /* crystal shimmer -------------------------------------------------- */
    {
      const tr = makeTrem(0.9);
      const src = loopingNoise(1);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 7000; bp.Q.value = 3;
      const g2 = ctx.createGain(); g2.gain.value = 0.4;
      src.connect(bp); bp.connect(tr.node);
      bp.connect(g2); g2.connect(tr.node);
      tr.node.connect(busAmb);
      src.start();
      beds.shimmer = tr;
    }
  }

  /* Per-area bed levels. */
  const AREA_BEDS = {
    canopy:  { cicada: 0.090, cricket: 0.000, air: 0.020, water: 0.000, shimmer: 0.000 },
    ruin:    { cicada: 0.050, cricket: 0.000, air: 0.040, water: 0.000, shimmer: 0.000 },
    tunnel:  { cicada: 0.000, cricket: 0.010, air: 0.070, water: 0.000, shimmer: 0.000 },
    flooded: { cicada: 0.000, cricket: 0.000, air: 0.050, water: 0.120, shimmer: 0.000 },
    crystal: { cicada: 0.000, cricket: 0.010, air: 0.020, water: 0.000, shimmer: 0.070 },
    temple:  { cicada: 0.000, cricket: 0.000, air: 0.055, water: 0.000, shimmer: 0.015 },
    boss:    { cicada: 0.000, cricket: 0.000, air: 0.060, water: 0.000, shimmer: 0.000 }
  };

  function bedTargets() {
    const b = AREA_BEDS[area] || AREA_BEDS[DEFAULT_AREA];
    const outdoor = (area === 'canopy' || area === 'ruin');
    return {
      rainHiss:   rain * 0.050,
      rainPatter: rain * 0.040,
      cicada:     b.cicada * (1 - night * 0.8),
      cricket:    b.cricket * 0.5 + night * (outdoor ? 0.050 : 0.012),
      air:        b.air,
      water:      b.water,
      shimmer:    b.shimmer
    };
  }

  function updateBeds(when, force) {
    if (!started || !ctx) return;
    const t = when === undefined ? ctx.currentTime : when;
    const tgt = bedTargets();
    for (const key in tgt) {
      const bed = beds[key];
      if (!bed) continue;
      if (!force && Math.abs(tgt[key] - (bed.target || 0)) < 1e-4) continue;
      bed.target = tgt[key];
      const ramp = (key === 'rainHiss' || key === 'rainPatter') ? 0.5 : AREA_FADE;
      bed.set(tgt[key], t, ramp, key === 'rainPatter' ? 0.45 : undefined);
    }
  }

  /* Slow random wobble on the rain patter amplitude. */
  function wobbleBeds(now) {
    const bed = beds.rainPatter;
    if (!bed || !bed.target) return;
    bed.setDepth(bed.target * rrange(0.2, 0.42), now);
  }

  /* =================================================================
   * 12. Ambience events (scheduled from tick)
   * ================================================================= */
  const BIRD_SPECIES = [
    { notes: [3, 5], freq: [2600, 3600], dur: [0.05, 0.09], glide: 1.18 },  // warbler
    { notes: [2, 3], freq: [2000, 2600], dur: [0.12, 0.2],  glide: 1.3  },  // whistle
    { notes: [2, 4], freq: [3600, 4500], dur: [0.04, 0.07], glide: 1.12 },  // trill
    { notes: [1, 2], freq: [1800, 2400], dur: [0.25, 0.42], glide: 0.82 }   // raptor
  ];

  function birdChirp(t) {
    const sp = rpick(BIRD_SPECIES);
    const count = rint(sp.notes[0], sp.notes[1]);
    let tt = t;
    for (let i = 0; i < count; i++) {
      const f = rrange(sp.freq[0], sp.freq[1]);
      const d = rrange(sp.dur[0], sp.dur[1]);
      const up = rnd() < 0.6;
      tone(tt, d, {
        type: 'sine', freq: f, freqTo: up ? f * sp.glide : f / sp.glide,
        vol: 0.085 * rrange(0.7, 1.25), pan: rrange(-0.95, 0.95), attack: 0.006, dest: busAmb
      });
      tt += d * rrange(0.95, 1.3);
    }
  }

  function farBat(t) {
    const n = rint(2, 4);
    for (let i = 0; i < n; i++) {
      const st = t + i * rrange(0.08, 0.18);
      const f = rrange(2600, 4000);
      tone(st, 0.06, { type: 'sine', freq: f, freqTo: f * 1.35, vol: 0.045, pan: rrange(-0.9, 0.9), attack: 0.005, send: 0.3, dest: busAmb });
    }
  }

  function crystalPing(t) {
    const f = rpick([1568, 1760, 2093, 2349, 3136]);
    tone(t, rrange(1.4, 2.6), { type: 'sine', freq: f, vol: 0.05, pan: rrange(-0.95, 0.95), attack: 0.005, send: 0.45, dest: busAmb });
    tone(t, 1.2, { type: 'sine', freq: f * 1.41, vol: 0.018, pan: rrange(-0.95, 0.95), attack: 0.006, send: 0.45, dest: busAmb });
  }

  function ambDrip(t) {
    const f = rrange(700, 1500);
    tone(t, 0.16, { type: 'sine', freq: f * 0.7, freqTo: f * 1.7, vol: 0.12, pan: rrange(-0.9, 0.9), attack: 0.001, send: 0.55, dest: busAmb });
    noise(t, 0.03, { type: 'highpass', freq: 3000, vol: 0.028, pan: rrange(-0.9, 0.9), send: 0.4, dest: busAmb });
  }

  /** Schedule one ambience event of the given kind when its timer is due. */
  function ambTick(now, key, interval, fn) {
    let next = ambNext[key];
    if (next === undefined) {
      ambNext[key] = now + rrange(0.2, 1.6);
      return;
    }
    if (now >= next) {
      fn(Math.max(next, now + 0.02));
      const iv = Math.max(0.05, interval);
      ambNext[key] = now + iv * rrange(0.6, 1.5);
    }
  }

  function scheduleAmbience(now) {
    switch (area) {
      case 'canopy':
      case 'ruin': {
        const rate = (area === 'canopy' ? 0.40 : 0.20) * (1 - night * 0.85);
        ambTick(now, 'bird', 1 / Math.max(0.06, rate), birdChirp);
        break;
      }
      case 'tunnel':
        if (wet > 0.3) ambTick(now, 'drip', 2.5 / (0.6 + wet * 0.9), ambDrip);
        ambTick(now, 'batfar', 22, farBat);
        break;
      case 'flooded':
        ambTick(now, 'drip', 1.6 / (0.5 + wet), ambDrip);
        break;
      case 'crystal':
        ambTick(now, 'ping', 7.5, crystalPing);
        break;
      case 'temple':
        ambTick(now, 'drip', 9, ambDrip);
        break;
      default:
        break;   // boss: music only
    }
  }

  function resetAmbTimers() {
    for (const k in ambNext) delete ambNext[k];
  }

  /* =================================================================
   * 13. Music engine
   * ================================================================= */
  const MUSIC_AREAS = {
    canopy: {
      bpm: 92, stepDiv: 2, root: 62,
      scale: [0, 2, 4, 6, 7, 9, 11],                 // D Lydian
      prog: [[0, 4, 7], [7, 11, 14], [2, 5, 9], [9, 13, 16]],
      stepsPerChord: 8, phraseSteps: 16,
      arpProb: 0.92, arpFig: [0, 1, 2, 1], arpOct: 0,
      marimbaGain: 0.24, fluteGain: 0.20, padGain: 0.075, padCutoff: 1700, padOct: -1,
      useFlute: true, fluteLong: false, bell: false, pulse: false, sendBoost: 0
    },
    ruin: {
      bpm: 84, stepDiv: 2, root: 57,
      scale: [0, 2, 3, 5, 7, 9, 10],                 // A Dorian
      prog: [[0, 3, 7], [5, 9, 12], [7, 10, 14], [0, 3, 7]],
      stepsPerChord: 8, phraseSteps: 16,
      arpProb: 0.55, arpFig: [0, 2, 1], arpOct: 0,
      marimbaGain: 0.19, fluteGain: 0.22, padGain: 0.08, padCutoff: 1400, padOct: -1,
      useFlute: true, fluteLong: false, bell: false, pulse: false, sendBoost: 0.02
    },
    tunnel: {
      bpm: 72, stepDiv: 2, root: 50,
      scale: [0, 2, 3, 5, 7, 8, 10],                 // D minor
      prog: [[0, 3, 7], [9, 12, 16], [0, 3, 7], [10, 14, 17]],
      stepsPerChord: 16, phraseSteps: 24,
      arpProb: 0.34, arpFig: [0], arpOct: 0,
      marimbaGain: 0.19, fluteGain: 0.10, padGain: 0.11, padCutoff: 820, padOct: -1,
      useFlute: true, fluteRare: true, fluteLong: true, bell: false, pulse: false, sendBoost: 0.1
    },
    flooded: {
      bpm: 66, stepDiv: 2, root: 52,
      scale: [0, 2, 3, 5, 7, 8, 10],                 // E minor
      prog: [[0, 3, 7], [7, 10, 14], [0, 3, 7], [5, 8, 12]],
      stepsPerChord: 12, phraseSteps: 24,
      arpProb: 0.48, arpFig: [0, 2, 1, 2], arpOct: 0,
      marimbaGain: 0.20, fluteGain: 0.11, padGain: 0.115, padCutoff: 1050, padOct: -1,
      useFlute: true, fluteRare: true, fluteLong: true, bell: false, pulse: false, sendBoost: 0.16
    },
    crystal: {
      bpm: 78, stepDiv: 2, root: 60,
      scale: [0, 2, 4, 6, 7, 9, 11],                 // Lydian shimmer
      prog: [[0, 4, 7], [5, 9, 12], [2, 6, 9], [7, 11, 14]],
      stepsPerChord: 8, phraseSteps: 16,
      arpProb: 0.8, arpFig: [0, 1, 2, 1], arpOct: 1,
      marimbaGain: 0.16, fluteGain: 0.17, padGain: 0.08, padCutoff: 2800, padOct: -1,
      padExtra: 2, useFlute: true, fluteLong: false, bell: true, pulse: false, sendBoost: 0.1
    },
    temple: {
      bpm: 60, stepDiv: 2, root: 50,
      scale: [0, 1, 3, 5, 7, 8, 10],                 // D Phrygian
      prog: [[0, 3, 7], [8, 12, 15], [5, 8, 12], [10, 14, 17]],
      stepsPerChord: 16, phraseSteps: 32,
      arpProb: 0.58, arpFig: [0, 0, 1], arpOct: 0,
      marimbaGain: 0.20, fluteGain: 0.21, padGain: 0.12, padCutoff: 760, padOct: -1,
      useFlute: true, fluteLong: true, bell: false, pulse: false, sendBoost: 0.08
    },
    boss: {
      bpm: 132, stepDiv: 4, root: 50,
      scale: [0, 2, 3, 5, 7, 8, 10],                 // D minor
      prog: [[0, 3, 7], [8, 12, 15], [0, 3, 7], [5, 8, 12]],
      stepsPerChord: 8, phraseSteps: 16,
      arpProb: 0.95, arpFig: [0, 0, 1, 2], arpOct: 0,
      marimbaGain: 0.17, fluteGain: 0, padGain: 0.10, padCutoff: 640, padOct: -1,
      useFlute: false, fluteLong: false, bell: false, pulse: true, sendBoost: 0
    }
  };

  function currentChord(cfg) {
    return cfg.prog[((music.chordIndex % cfg.prog.length) + cfg.prog.length) % cfg.prog.length];
  }

  /** Scale-degree indices that belong to the current chord. */
  function chordScaleIndices(cfg) {
    const chord = currentChord(cfg);
    const out = [];
    for (let i = 0; i < chord.length; i++) {
      const si = cfg.scale.indexOf(((chord[i] % 12) + 12) % 12);
      if (si >= 0 && out.indexOf(si) < 0) out.push(si);
    }
    return out;
  }

  function snapToChord(deg, cfg) {
    const idxs = chordScaleIndices(cfg);
    if (!idxs.length) return null;
    const n = cfg.scale.length;
    let best = null, bestDist = 1e9;
    for (let i = 0; i < idxs.length; i++) {
      const k = Math.round((deg - idxs[i]) / n);
      const cand = idxs[i] + k * n;
      const dist = Math.abs(cand - deg);
      if (dist < bestDist) { bestDist = dist; best = cand; }
    }
    return bestDist <= 2 ? best : null;
  }

  function walkMelodyDeg(deg, cfg) {
    let d = deg + rpick([-2, -1, -1, 0, 1, 1, 2]);
    if (rnd() < 0.12) d += rpick([-3, 3]);
    d = Math.max(0, Math.min(cfg.scale.length * 2 - 1, d));
    if (rnd() < 0.55) {
      const s = snapToChord(d, cfg);
      if (s !== null) d = s;
    }
    return d;
  }

  /** Build one melodic phrase (list of notes in eighth-step offsets). */
  function makeMelody(cfg, stepDur) {
    const notes = [];
    const total = cfg.phraseSteps;
    let deg = rint(0, cfg.scale.length - 1);
    let step = 0;
    while (step < total) {
      const dur = rpick([1, 1, 1, 2, 2, 3]);
      if (rnd() < 0.7 * music.density) {
        deg = walkMelodyDeg(deg, cfg);
        notes.push({ step, dur: dur * stepDur, deg });
      }
      step += dur + (rnd() < 0.2 ? 1 : 0);
    }
    return { notes, cursor: 0, startStep: music.step, startTime: 0 };
  }

  function schedulePad(t, cfg, stepDur) {
    const chord = currentChord(cfg);
    const dur = cfg.stepsPerChord * stepDur * 1.06;
    const freqs = [];
    for (let i = 0; i < chord.length; i++) {
      freqs.push(midiToFreq(cfg.root + chord[i] + cfg.padOct * 12));
    }
    if (cfg.padExtra) freqs.push(midiToFreq(cfg.root + cfg.padExtra + cfg.padOct * 12));
    if (!allocVoice(dur)) return;
    padChord(t, freqs, dur, cfg.padGain, busMusic, cfg.padCutoff);
  }

  function scheduleMusicStep(t, cfg, stepDur) {
    /* --- chord change + pad -------------------------------------- */
    if (music.step % cfg.stepsPerChord === 0) {
      music.chordIndex += (rnd() < 0.18) ? 2 : 1;
      if (music.chordIndex % 8 === 0) {
        music.density = rrange(0.55, 1.25);   // long-form density change
        music.arpPos = 0;
      }
      schedulePad(t, cfg, stepDur);
    }

    /* --- marimba arpeggio ---------------------------------------- */
    if (rnd() < cfg.arpProb * music.density) {
      const chord = currentChord(cfg);
      const fig = cfg.arpFig;
      const ci = fig[music.arpPos % fig.length];
      music.arpPos++;
      const semi = chord[ci % chord.length] + cfg.arpOct * 12;
      const dur = Math.min(stepDur * 2.2, cfg.bell ? 1.6 : 0.85);
      if (allocVoice(dur)) {
        marimba(t, midiToFreq(cfg.root + semi), dur,
          cfg.marimbaGain * rrange(0.85, 1.15), busMusic,
          { bell: cfg.bell, partial: cfg.bell ? 0.3 : 0.22 });
      }
    }

    /* --- boss pulse ---------------------------------------------- */
    if (cfg.pulse && music.step % cfg.stepDiv === 0) {
      const dur = 0.35;
      if (allocVoice(dur)) {
        tone(t, dur, { type: 'sine', freq: 55, freqTo: 34, vol: 0.45, attack: 0.002, pan: 0, dest: busMusic });
        noise(t, 0.06, { type: 'lowpass', freq: 500, vol: 0.14, attack: 0.001, dest: busMusic });
      }
    }

    /* --- flute melody -------------------------------------------- */
    if (cfg.useFlute && (!cfg.fluteRare || rnd() < 0.22)) {
      if (!music.melody) {
        if (music.step >= music.nextMelodyStep) {
          const m = makeMelody(cfg, stepDur);
          m.startTime = t;
          music.melody = m;
        }
      } else {
        const m = music.melody;
        while (m.cursor < m.notes.length && m.startStep + m.notes[m.cursor].step <= music.step) {
          const n = m.notes[m.cursor++];
          const noteTime = Math.max(m.startTime + n.step * stepDur, t);
          const dur = n.dur * (cfg.fluteLong ? 1.5 : 1);
          if (allocVoice(dur)) {
            flute(noteTime, midiToFreq(cfg.root + 12 + scaleSemi(cfg.scale, n.deg)),
              Math.max(0.2, dur), cfg.fluteGain * rrange(0.85, 1.1), busMusic);
          }
        }
        if (m.cursor >= m.notes.length) {
          music.melody = null;
          music.nextMelodyStep = music.step + rint(2, 6);
        }
      }
    }
  }

  function musicSchedule(now) {
    const cfg = MUSIC_AREAS[area] || MUSIC_AREAS[DEFAULT_AREA];
    const stepDur = 60 / cfg.bpm / cfg.stepDiv;
    if (music.nextTime < now - 0.25) music.nextTime = now + 0.03;
    let guard = 0;
    while (music.nextTime < now + SCHED_AHEAD && guard++ < 96) {
      const t = Math.max(music.nextTime, now + 0.005);
      scheduleMusicStep(t, cfg, stepDur);
      music.nextTime += stepDur;
      music.step++;
    }
  }

  /** Switch the music to a new area (called when the cross-fade ends). */
  function applyMusicArea(name) {
    const cfg = MUSIC_AREAS[name];
    music.step = 0;
    music.chordIndex = 0;
    music.arpPos = 0;
    music.density = 1;
    music.melody = null;
    music.nextMelodyStep = 0;
    music.nextTime = ctx.currentTime + 0.05;
    const t = ctx.currentTime;
    busMusic.gain.cancelScheduledValues(t);
    busMusic.gain.setValueAtTime(busMusic.gain.value, t);
    busMusic.gain.linearRampToValueAtTime(MUSIC_BUS_GAIN, t + 0.8);
    const send = 0.14 + (cfg.sendBoost || 0);
    musicSend.gain.cancelScheduledValues(t);
    musicSend.gain.setValueAtTime(musicSend.gain.value, t);
    musicSend.gain.linearRampToValueAtTime(send, t + AREA_FADE);
  }

  /* =================================================================
   * 14. Public API
   * ================================================================= */
  function start() {
    if (started) { resume(); return api; }
    if (typeof window === 'undefined') return api;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return api;

    let c;
    try { c = new AC(); } catch (e) { return api; }
    ctx = c;

    try {
      noiseBuf = buildNoiseBuffer(ctx);
      buildGraph(ctx);
      buildBeds();
      started = true;
      api.ctx = ctx;
      api.master = master;
      api.analyser = analyser;
      music.nextTime = ctx.currentTime + 0.1;
      updateBeds(ctx.currentTime, true);
    } catch (e) {
      started = false;
      return api;
    }
    resume();
    return api;
  }

  function resume() {
    if (!ctx || !ctx.resume) return false;
    try {
      if (ctx.state === 'suspended') {
        const p = ctx.resume();
        /* resume() rejects if the context may not start (or if it is an
           offline context) - swallow it so the game never sees an
           unhandled rejection. */
        if (p && typeof p.catch === 'function') p.catch(function () { /* noop */ });
        return true;
      }
    } catch (e) { /* noop */ }
    return false;
  }

  function isStarted() { return started; }

  function setMuted(m) {
    muted = !!m;
    if (!started || !ctx || !master) return muted;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(muted ? 0 : MASTER_VOL, now + MUTE_RAMP);
    return muted;
  }

  function toggleMute() { return setMuted(!muted); }
  function isMuted() { return muted; }

  function setArea(name) {
    const a = (typeof name === 'string' && AREA_NAMES.indexOf(name) >= 0) ? name : DEFAULT_AREA;
    if (a === area && started) return area;
    area = a;
    if (!started || !ctx) return area;

    const now = ctx.currentTime;
    resetAmbTimers();

    /* fade the old music out, swap the material, fade the new one in */
    busMusic.gain.cancelScheduledValues(now);
    busMusic.gain.setValueAtTime(busMusic.gain.value, now);
    busMusic.gain.linearRampToValueAtTime(0, now + 0.7);
    music.pending = { area: a, at: now + 0.7 };

    updateBeds(now, true);
    return area;
  }

  function setRain(v) {
    rain = clamp01(typeof v === 'number' ? v : 0);
    updateBeds(ctx ? ctx.currentTime : 0, true);
    return rain;
  }

  function setWet(v) {
    wet = clamp01(typeof v === 'number' ? v : 0);
    if (!started || !ctx) return wet;
    const now = ctx.currentTime;
    sendBus.gain.cancelScheduledValues(now);
    sendBus.gain.setValueAtTime(sendBus.gain.value, now);
    sendBus.gain.linearRampToValueAtTime(0.05 + wet * 0.95, now + 0.6);
    return wet;
  }

  function setNight(v) {
    night = clamp01(typeof v === 'number' ? v : 0);
    updateBeds(ctx ? ctx.currentTime : 0, true);
    return night;
  }

  /** Start / stop a sustained loop. Idempotent. */
  function loop(name, on) {
    if (!started || !ctx) return false;
    const def = loops[name];
    if (!def) return false;
    const want = !!on;
    if (want === def.on) return def.on;

    const now = ctx.currentTime;
    if (want) {
      const built = name === 'grapple' ? buildGrappleLoop() : buildWaterfallLoop();
      def.gain = built.gain;
      def.nodes = built.nodes;
      def.on = true;
      def.gain.gain.setValueAtTime(0, now);
      def.gain.gain.linearRampToValueAtTime(name === 'grapple' ? 0.55 : 0.32, now + 0.04);
    } else {
      def.on = false;
      const g = def.gain;
      const nodes = def.nodes;
      if (g) {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + 0.08);
      }
      for (let i = 0; i < nodes.length; i++) {
        try { nodes[i].stop(now + 0.12); } catch (e) { /* already stopped */ }
      }
      def.gain = null;
      def.nodes = [];
    }
    return def.on;
  }

  /** One-shot sound effect. Never throws. */
  function sfx(name, opts) {
    if (!started || !ctx || !noiseBuf) return false;
    if (typeof name !== 'string') return false;
    const fn = SFX[name];
    if (!fn) return false;

    /* budget: at most SFX_PER_TICK starts per 1/60 s window */
    const now = ctx.currentTime;
    if (sfxWindowStart < 0 || now - sfxWindowStart >= 1 / 60) {
      sfxWindowStart = now;
      sfxCount = 0;
    }
    if (sfxCount >= SFX_PER_TICK) return false;
    sfxCount++;

    const o = opts || {};
    const vol = clamp(typeof o.vol === 'number' ? o.vol : 1, 0, 4);
    const pitch = clamp(typeof o.pitch === 'number' ? o.pitch : 1, 0.25, 4);
    const pan = clamp(typeof o.pan === 'number' ? o.pan : 0, -1, 1);
    if (vol <= 0) return false;

    try {
      fn(now + 0.005, vol, pitch, pan);
    } catch (e) {
      return false;
    }
    return true;
  }

  /** Called once per simulation frame (60 Hz). */
  function tick(frame) {
    if (!started || !ctx) return false;
    const now = ctx.currentTime;

    if (music.pending && now >= music.pending.at) {
      const a = music.pending.area;
      music.pending = null;
      applyMusicArea(a);
    }

    musicSchedule(now);
    scheduleAmbience(now);

    if (now >= nextWobble) {
      nextWobble = now + rrange(0.4, 1.1);
      wobbleBeds(now);
    }
    updateBeds(now, false);
    return true;
  }

  return {
    start: start,
    resume: resume,
    isStarted: isStarted,
    isMuted: isMuted,
    setMuted: setMuted,
    toggleMute: toggleMute,
    tick: tick,
    setArea: setArea,
    setRain: setRain,
    setWet: setWet,
    setNight: setNight,
    sfx: sfx,
    loop: loop,
    reseed: reseed,
    api: api
  };
})();

/* The same object is also reachable as window.AudioSys, so consumers can use
   either AudioSys.x() or window.AudioSys.x(). (Assigned out here because the
   const binding is still in its temporal dead zone while the IIFE runs.) */
if (typeof window !== 'undefined') window.AudioSys = AudioSys;
