'use strict';
// Hexhold — background music and sound effects, played live by the browser: no sound files.
// Two pieces in an adventurous medieval style take turns, round and round: a flute melody over a
// lute, a soft drone and a frame drum, with a touch of hall reverb.
// Browsers only allow sound once the player has clicked or pressed a key on the page, so the
// music starts with the first touch. The on/off choice and the volume are remembered.

const Music = (() => {
  const KEY = 'hexhold-music';
  const pref = { on: true, vol: 0.4, fx: 0.5 };   // on: all sound; vol: music; fx: sound effects
  try { Object.assign(pref, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch (e) {} };

  // ---------------------------------------------------------------- the pieces
  // Melodies are written as note/length, lengths in eighth notes; r is a rest, | marks a bar.
  const PIECES = [
    { // "Island Expeditions": D dorian, a steady walking 4/4
      step: 60 / 104 / 2, bar: 8, tonic: 'Dm', drone: ['D2', 'A2'], end: 'D5',
      arp: [0, 1, 2, 1, 3, 1, 2, 1], drum: [1, 0, 0, .45, 0, 0, .7, 0],
      sec: {
        A: { chords: 'Dm C Dm G Dm C Am Dm', mel: `
          D5/2 E5/1 F5/1 A5/3 G5/1 | G5/2 F5/1 E5/1 C5/4 | D5/2 E5/1 F5/1 G5/2 A5/2 | B5/3 A5/1 G5/4 |
          A5/2 D6/2 C6/1 A5/1 G5/2 | E5/2 G5/2 C6/2 G5/2 | A5/2 G5/1 F5/1 E5/2 C5/2 | D5/6 r/2` },
        B: { chords: 'F C G Dm F C Am Dm', mel: `
          A5/2 C6/2 A5/1 G5/1 F5/2 | G5/2 E5/2 C5/2 E5/2 | D5/2 G5/2 B5/2 D6/2 | C6/1 B5/1 A5/2 F5/2 D5/2 |
          F5/2 A5/2 C6/3 A5/1 | G5/2 E5/1 G5/1 C6/4 | B5/2 A5/2 G5/2 E5/2 | D5/6 r/2` },
      },
    },
    { // "Seaward": A minor, a lilting 6/8 jig
      step: 60 / 72 / 3, bar: 6, tonic: 'Am', drone: ['A2', 'E3'], end: 'A5',
      arp: [0, 1, 2, 3, 2, 1], drum: [1, 0, .35, .7, 0, .35],
      sec: {
        A: { chords: 'Am G F E Am G Em Am', mel: `
          E5/2 A5/1 C6/2 B5/1 | A5/1 G5/1 B5/1 D6/2 B5/1 | C6/2 A5/1 F5/2 A5/1 | G#5/3 B5/2 E5/1 |
          A5/2 C6/1 E6/2 C6/1 | D6/2 B5/1 G5/2 B5/1 | C6/1 B5/1 A5/1 G5/2 E5/1 | A5/5 r/1` },
        B: { chords: 'F C G Am F Em E Am', mel: `
          F5/1 A5/1 C6/1 F6/2 E6/1 | E6/2 C6/1 G5/2 C6/1 | D6/2 B5/1 G5/2 D5/1 | E5/1 A5/1 C6/1 E6/3 |
          F6/2 E6/1 D6/2 C6/1 | B5/2 G5/1 E5/2 G5/1 | G#5/2 B5/1 E6/2 D6/1 | C6/1 B5/1 G#5/1 A5/3` },
      },
    },
  ];
  // the order of the sections: a quiet start, the tune low and alone, then the whole band
  const FORM = [
    { s: 'intro' }, { s: 'A', oct: -12 }, { s: 'A', drums: 1 }, { s: 'B', drums: 1 },
    { s: 'B', drums: 1, oct: -12 }, { s: 'A', drums: 1 }, { s: 'end' },
  ];

  const PC = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  const midi = n => { const m = /^([A-G]#?)(\d)$/.exec(n); return 12 * (+m[2] + 1) + PC[m[1]]; };
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const parseMel = s => s.trim().split(/\s+/).filter(t => t !== '|').map(t => {
    const [n, d] = t.split('/');
    return { m: n === 'r' ? null : midi(n), d: +d };
  });

  // turn a piece into a list of notes: {t: start in eighths, inst, m: midi note, d: length, v: loudness}
  function build(p) {
    const ev = [], add = (t, inst, m, d, v) => ev.push({ t, inst, m, d, v });
    let bar = 0;
    for (const f of FORM) {
      const sec = f.s === 'intro' ? { chords: [p.tonic, p.tonic] } : f.s === 'end' ? { chords: [p.tonic] } : p.sec[f.s];
      const chords = Array.isArray(sec.chords) ? sec.chords : sec.chords.split(' ');
      chords.forEach((c, i) => {
        const t0 = (bar + i) * p.bar;
        const [, root, minor] = /^([A-G]#?)(m?)$/.exec(c);
        let base = 48 + PC[root];                   // the chord's root, kept between G2 and F#3
        if (base > 54) base -= 12;
        const third = minor ? 3 : 4;
        const tones = [base + 7, base + 12, base + 12 + third, base + 19];
        if (f.s === 'end') {                        // a last strummed chord, and the tune comes home
          [base, base + 7, base + 12, base + 12 + third, base + 19].forEach((m, k) => add(t0 + k * .08, 'lute', m, p.bar, .8));
          add(t0, 'bass', base, p.bar, .9);
          add(t0, 'flute', midi(p.end), p.bar, .7);
          return;
        }
        add(t0, 'bass', base, p.bar / 2, .9);
        add(t0 + p.bar / 2, 'bass', base + (p.bar === 8 ? 7 : 0), p.bar / 2, .7);
        p.arp.forEach((k, j) => add(t0 + j, 'lute', tones[k], 2, j === 0 ? .9 : .55 + .1 * (j % 2)));
        if (f.drums) p.drum.forEach((v, j) => v && add(t0 + j, 'drum', 0, 1, v));
      });
      if (sec.mel) {
        let t = bar * p.bar;
        for (const n of parseMel(sec.mel)) { if (n.m != null) add(t, 'flute', n.m + (f.oct || 0), n.d, f.oct ? .65 : .85); t += n.d; }
      }
      bar += chords.length;
    }
    ev.sort((a, b) => a.t - b.t);
    return { ev, len: bar * p.bar };
  }

  // ---------------------------------------------------------------- the instruments
  let ctx = null, master = null, verb = null, noise = null, fx = null, fxVerb = null;

  function setup() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = pref.vol;
    master.connect(comp);
    // a hall: a few seconds of fading noise used as the reverb's echo
    const conv = ctx.createConvolver(), len = ctx.sampleRate * 2.6;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    conv.buffer = ir;
    verb = ctx.createGain();
    verb.gain.value = .32;
    verb.connect(conv); conv.connect(master);
    // sound effects have their own volume, and a smaller hall
    fx = ctx.createGain();
    fx.gain.value = pref.fx;
    fx.connect(comp);
    const conv2 = ctx.createConvolver();
    conv2.buffer = ir;
    fxVerb = ctx.createGain();
    fxVerb.gain.value = .18;
    fxVerb.connect(conv2); conv2.connect(fx);
    noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return true;
  }

  // a sound's last stop: straight to the speakers and a little into the hall
  function out(node, wet = 1) { node.connect(master); if (wet) { const s = ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(verb); } }
  function osc(type, f, t, stop) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(t); o.stop(stop); return o; }

  const VOICES = {
    flute(m, t, d, v) {                             // breathy, with a vibrato that grows in long notes
      const f = hz(m), end = t + d, g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 3200;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * .16, t + .05);
      g.gain.setValueAtTime(v * .14, Math.max(t + .05, end - .06));
      g.gain.linearRampToValueAtTime(0, end + .1);
      const a = osc('sine', f, t, end + .15), b = osc('triangle', f * 2, t, end + .15), bg = ctx.createGain();
      bg.gain.value = .12;
      const lfo = osc('sine', 5.2, t, end + .15), depth = ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(f * .006, t + Math.min(.4, d));
      lfo.connect(depth); depth.connect(a.frequency); depth.connect(b.frequency);
      a.connect(g); b.connect(bg); bg.connect(g); g.connect(lp);
      out(lp, .9);
    },
    lute(m, t, d, v) {                              // a plucked string: bright at first, then mellow
      const f = hz(m), g = ctx.createGain(), lp = ctx.createBiquadFilter(), ring = Math.max(.9, d);
      lp.type = 'lowpass'; lp.Q.value = 2;
      lp.frequency.setValueAtTime(2600, t);
      lp.frequency.exponentialRampToValueAtTime(500, t + .35);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * .07, t + .004);
      g.gain.exponentialRampToValueAtTime(.0005, t + ring);
      const a = osc('sawtooth', f, t, t + ring), b = osc('triangle', f, t, t + ring);
      a.detune.value = 4;
      a.connect(lp); b.connect(lp); lp.connect(g);
      out(g, .5);
    },
    bass(m, t, d, v) {
      const g = ctx.createGain(), lp = ctx.createBiquadFilter(), end = t + d;
      lp.type = 'lowpass'; lp.frequency.value = 700;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * .2, t + .015);
      g.gain.exponentialRampToValueAtTime(v * .08, t + .5);
      g.gain.linearRampToValueAtTime(0, end);
      const a = osc('triangle', hz(m), t, end + .05), b = osc('sine', hz(m) / 2, t, end + .05), bg = ctx.createGain();
      bg.gain.value = .5;
      a.connect(lp); b.connect(bg); bg.connect(lp); lp.connect(g);
      out(g, .15);
    },
    drum(m, t, d, v) {                              // a frame drum: a soft thump and a little skin
      const g = ctx.createGain(), o = osc('sine', 120, t, t + .4);
      o.frequency.exponentialRampToValueAtTime(52, t + .18);
      g.gain.setValueAtTime(v * .45, t);
      g.gain.exponentialRampToValueAtTime(.001, t + .35);
      o.connect(g); out(g, .25);
      const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
      n.buffer = noise; bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = .8;
      ng.gain.setValueAtTime(v * .07, t);
      ng.gain.exponentialRampToValueAtTime(.001, t + .09);
      n.connect(bp); bp.connect(ng); out(ng, .3);
      n.start(t); n.stop(t + .1);
    },
  };

  function drone(notes, t, dur) {                   // a low hum under the whole piece, like a hurdy-gurdy
    const g = ctx.createGain(), lp = ctx.createBiquadFilter(), end = t + dur;
    lp.type = 'lowpass'; lp.frequency.value = 480;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(.035, t + 3);
    g.gain.setValueAtTime(.035, end - 3);
    g.gain.linearRampToValueAtTime(0, end);
    for (const n of notes) for (const det of [-6, 6]) { const o = osc('sawtooth', hz(midi(n)), t, end + .1); o.detune.value = det; o.connect(lp); }
    lp.connect(g); out(g, .6);
  }

  // ---------------------------------------------------------------- sound effects
  // Short and soft on purpose: wood on wood, a rattle, a page, a coin, a small bell.
  function fxOut(node, wet) { node.connect(fx); if (wet) { const s = ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(fxVerb); } }
  function env(t, peak, decay, attack = .003) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(.0001, t + attack + decay);
    return g;
  }
  function noiseThrough(t, type, f, q, g, len) {
    const n = ctx.createBufferSource(), flt = ctx.createBiquadFilter();
    n.buffer = noise; flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    n.connect(flt); flt.connect(g); n.start(t); n.stop(t + len);
    return flt;
  }
  function knock(t, f, v, bright) {                 // a wooden piece set down on the table
    const body = osc('sine', f, t, t + .2), g = env(t, v, .11);
    body.frequency.exponentialRampToValueAtTime(f * .9, t + .1);
    body.connect(g); fxOut(g, .4);
    const ng = env(t, v * .5, .035, .001);
    noiseThrough(t, 'bandpass', bright, 1.2, ng, .06); fxOut(ng, .3);
  }
  function bell(t, f, v, ring = .9) {
    const a = osc('sine', f, t, t + ring + .1), g = env(t, v, ring);
    const b = osc('sine', f * 2.76, t, t + .4), gb = env(t, v * .22, .3);
    a.connect(g); b.connect(gb); fxOut(g, .8); fxOut(gb, .8);
  }
  function swish(t, f0, f1, len, v) {               // paper sliding: noise swept through a filter
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + len * .4);
    g.gain.linearRampToValueAtTime(0, t + len);
    const flt = noiseThrough(t, 'bandpass', f0, 1.5, g, len + .02);
    flt.frequency.exponentialRampToValueAtTime(f1, t + len);
    fxOut(g, .3);
  }
  function coin(t, v) { [2100, 2950, 4150].forEach((f, k) => { const o = osc('sine', f, t, t + .3), g = env(t, v / (k + 1), .22); o.connect(g); fxOut(g, .6); }); }

  const FX = {
    pick: t => { const o = osc('sine', 1150, t, t + .06), g = env(t, .05, .035); o.connect(g); fxOut(g, 0); },
    road: t => knock(t, 640, .16, 2900),
    village: t => { knock(t, 420, .19, 1900); knock(t + .045, 470, .1, 2300); },
    town: t => { knock(t, 370, .19, 1700); knock(t + .05, 420, .12, 2100); bell(t + .09, 880, .045); bell(t + .09, 1320, .03); },
    dice: t => { for (let k = 0; k < 8; k++) knock(t + k * .055 + Math.random() * .035, 950 + Math.random() * 700, .09 * (1 - k / 10), 3600); },
    // one die striking the wooden table: a short, bright clack, louder for a harder hit
    diceHit: (t, v = .5) => { knock(t, 1050 + Math.random() * 650, .035 + .09 * v, 3800 + Math.random() * 900); },
    card: t => swish(t, 700, 3200, .16, .14),
    steal: t => swish(t, 3000, 600, .2, .13),
    trade: t => { coin(t, .05); coin(t + .1, .04); },
    bandit: t => {
      const o = osc('sine', 95, t, t + .45), g = env(t, .22, .38, .006);
      o.frequency.exponentialRampToValueAtTime(42, t + .3);
      o.connect(g); fxOut(g, .4);
      const ng = env(t, .12, .2, .004);
      noiseThrough(t, 'lowpass', 380, .7, ng, .25); fxOut(ng, .3);
    },
    turn: t => { bell(t, 659.3, .05); bell(t + .15, 987.8, .045); },
    award: t => [784, 988, 1175].forEach((f, k) => bell(t + k * .11, f, .045)),
    win: t => [587.3, 740, 880, 1174.7].forEach((f, k) => {
      const end = k === 3 ? 1.6 : .5, o = osc('triangle', f, t + k * .13, t + k * .13 + end + .1), g = env(t + k * .13, .09, end, .01);
      o.connect(g); fxOut(g, .9);
    }),
  };
  // distant thunder: a long, low rumble that swells and fades
  FX.thunder = t => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(.16, t + .25);
    g.gain.linearRampToValueAtTime(.09, t + .7);
    g.gain.linearRampToValueAtTime(.12, t + 1);
    g.gain.exponentialRampToValueAtTime(.0001, t + 3.2);
    const n = ctx.createBufferSource(), flt = ctx.createBiquadFilter();
    n.buffer = loopNoise(); n.loop = true; flt.type = 'lowpass'; flt.frequency.value = 170; flt.Q.value = .6;
    n.connect(flt); flt.connect(g); n.start(t); n.stop(t + 3.3);
    fxOut(g, .5);
  };

  // ---------------------------------------------------------------- weather in the background
  // Rain patters, a storm roars low, fog and snow bring a soft wind. Quiet, under the effects volume.
  let loopBuf = null, amb = null, ambKind = 'clear';
  function loopNoise() {
    if (!loopBuf) {
      loopBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
      const d = loopBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return loopBuf;
  }
  const AMB = {
    rain:  [['bandpass', 2600, .45, .07], ['lowpass', 500, .7, .025]],
    storm: [['bandpass', 1900, .4, .08], ['lowpass', 320, .6, .07]],
    snow:  [['bandpass', 420, .9, .035]],
    fog:   [['bandpass', 380, .9, .03]],
  };
  function applyAmbience() {
    if (!ctx) return;
    const t = ctx.currentTime, want = pref.on ? ambKind : 'clear';
    if (amb && amb.kind === want) return;
    if (amb) {                                     // fade the old one out
      const old = amb;
      old.g.gain.setTargetAtTime(0, t, .8);
      setTimeout(() => old.src.forEach(s => { try { s.stop(); } catch (e) { /* already stopped */ } }), 4000);
      amb = null;
    }
    if (!AMB[want]) return;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(fx);
    const src = AMB[want].map(([type, f, q, v]) => {
      const n = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), lg = ctx.createGain();
      n.buffer = loopNoise(); n.loop = true; n.loopStart = Math.random();
      flt.type = type; flt.frequency.value = f; flt.Q.value = q; lg.gain.value = v;
      n.connect(flt); flt.connect(lg); lg.connect(g);
      n.start(t, Math.random() * 2);
      return n;
    });
    // the wind comes and goes
    if (want === 'snow' || want === 'fog' || want === 'storm') {
      const lfo = osc('sine', .09 + Math.random() * .05, t, t + 3600), depth = ctx.createGain();
      depth.gain.value = .35;
      lfo.connect(depth); depth.connect(g.gain);
      src.push(lfo);
    }
    g.gain.setTargetAtTime(1, t, 1.2);
    amb = { kind: want, g, src };
  }
  function ambience(kind) {
    kind = AMB[kind] ? kind : 'clear';
    if (kind === ambKind) return;
    ambKind = kind;
    applyAmbience();
  }

  const lastFx = {};
  function sfx(name, v) {
    if (!pref.on || !pref.fx || !ctx || ctx.state !== 'running' || !FX[name]) return;
    const t = ctx.currentTime;
    if (lastFx[name] && t - lastFx[name] < (name === 'diceHit' ? .03 : .08)) return;   // the same sound twice at once is just louder
    lastFx[name] = t;
    FX[name](t + .01, v);
  }

  // ---------------------------------------------------------------- playing
  let piece = Math.floor(Math.random() * PIECES.length), cur = null;
  function startPiece(at) {
    const p = PIECES[piece], b = build(p);
    cur = { p, ev: b.ev, i: 0, start: at, end: at + b.len * p.step };
    drone(p.drone, at, b.len * p.step + p.bar * p.step);
  }
  // every tenth of a second, line up the notes of the next half second
  function tick() {
    if (!ctx || ctx.state !== 'running') return;
    const ahead = ctx.currentTime + .5;
    if (!cur) startPiece(ctx.currentTime + .2);
    for (let guard = 0; guard < 4; guard++) {
      const { p, ev } = cur;
      while (cur.i < ev.length && cur.start + ev[cur.i].t * p.step < ahead) {
        const e = ev[cur.i++];
        VOICES[e.inst](e.m, cur.start + e.t * p.step, e.d * p.step, e.v);
      }
      if (cur.i < ev.length) break;
      const next = cur.end + p.bar * p.step + .8;    // let the last chord ring, then the other piece
      if (next > ahead) break;
      piece = (piece + 1) % PIECES.length;
      startPiece(next);
    }
  }
  setInterval(tick, 100);

  function play() {
    if (!pref.on) return;
    if (!ctx && !setup()) return;
    ctx.resume().then(() => { tick(); applyAmbience(); }).catch(() => {});
  }
  function pause() { if (ctx && ctx.state === 'running') ctx.suspend(); }

  // the first click or key press anywhere starts the music
  function unlock() {
    play();
    if (ctx || !pref.on) ['pointerdown', 'keydown'].forEach(ev => window.removeEventListener(ev, unlock, true));
  }
  ['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, unlock, true));

  // quiet while the page is in the background (another tab, phone locked); the tune waits
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else if (ctx) play(); });

  return {
    get on() { return pref.on; },
    get volume() { return pref.vol; },
    toggle() {
      pref.on = !pref.on; save();
      if (pref.on) play(); else pause();
    },
    setVolume(v) {
      pref.vol = Math.max(0, Math.min(1, +v || 0)); save();
      if (master) master.gain.setTargetAtTime(pref.vol, ctx.currentTime, .05);
      if (pref.vol > 0 && !pref.on) { pref.on = true; save(); play(); }
    },
    get fxVolume() { return pref.fx; },
    setFxVolume(v) {
      pref.fx = Math.max(0, Math.min(1, +v || 0)); save();
      if (fx) fx.gain.setTargetAtTime(pref.fx, ctx.currentTime, .05);
      if (pref.fx > 0 && !pref.on) { pref.on = true; save(); play(); }
    },
    sfx,
    ambience,
  };
})();
