'use strict';
// Hexhold — background music and sound effects, played live by the browser: no sound files.
// Two pieces in an adventurous medieval style take turns, round and round: a recorder melody with
// little grace notes over a plucked lute (a modelled string, not an oscillator), a hurdy-gurdy
// drone and a frame drum with jingles, played a little unevenly, as people do, in a stone hall.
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
      step: 60 / 104 / 2, bar: 8, tonic: 'Dm', drone: ['D2', 'A2'], end: 'D5', mode: [2, 4, 5, 7, 9, 11, 0],
      arp: [0, 1, 2, 1, 3, 1, 2, 1], drum: [1, 0, 0, .45, 0, 0, .7, 0], jingle: [0, 0, .6, 0, 0, 0, .6, .25],
      sec: {
        A: { chords: 'Dm C Dm G Dm C Am Dm', mel: `
          D5/2 E5/1 F5/1 A5/3 G5/1 | G5/2 F5/1 E5/1 C5/4 | D5/2 E5/1 F5/1 G5/2 A5/2 | B5/3 A5/1 G5/4 |
          A5/2 D6/2 C6/1 A5/1 G5/2 | E5/2 G5/2 C6/2 G5/2 | A5/2 G5/1 F5/1 E5/2 C5/2 | D5/6 r/2` },
        B: { chords: 'F C G Dm F C Am Dm', mel: `
          A5/2 C6/2 A5/1 G5/1 F5/2 | G5/2 E5/2 C5/2 E5/2 | D5/2 G5/2 B5/2 D6/2 | C6/1 B5/1 A5/2 F5/2 D5/2 |
          F5/2 A5/2 C6/3 A5/1 | G5/2 E5/1 G5/1 C6/4 | B5/2 A5/2 G5/2 E5/2 | D5/6 r/2` },
      },
    },
    { // "Seaward": A aeolian, a lilting 6/8 jig (no raised G#: the old modes cadence on G to A)
      step: 60 / 72 / 3, bar: 6, tonic: 'Am', drone: ['A2', 'E3'], end: 'A5', mode: [9, 11, 0, 2, 4, 5, 7],
      arp: [0, 1, 2, 3, 2, 1], drum: [1, 0, .35, .7, 0, .35], jingle: [0, 0, 0, .55, 0, .2],
      sec: {
        A: { chords: 'Am G F Em Am G Em Am', mel: `
          E5/2 A5/1 C6/2 B5/1 | A5/1 G5/1 B5/1 D6/2 B5/1 | C6/2 A5/1 F5/2 A5/1 | G5/3 B5/2 E5/1 |
          A5/2 C6/1 E6/2 C6/1 | D6/2 B5/1 G5/2 B5/1 | C6/1 B5/1 A5/1 G5/2 E5/1 | A5/5 r/1` },
        B: { chords: 'F C G Am F Em G Am', mel: `
          F5/1 A5/1 C6/1 F6/2 E6/1 | E6/2 C6/1 G5/2 C6/1 | D6/2 B5/1 G5/2 D5/1 | E5/1 A5/1 C6/1 E6/3 |
          F6/2 E6/1 D6/2 C6/1 | B5/2 G5/1 E5/2 G5/1 | G5/2 B5/1 D6/2 B5/1 | C6/1 B5/1 G5/1 A5/3` },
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
    // players are never exactly on the grid: a few milliseconds early or late, a little louder or softer
    const loose = { lute: .035, bass: .02, flute: .025, drum: .02, jingle: .04 };
    const ev = [], add = (t, inst, m, d, v) => ev.push({
      t: Math.max(0, t + (Math.random() - .5) * (loose[inst] || 0)), inst, m, d, v: v * (.88 + Math.random() * .2),
    });
    const upper = m => { let u = m + 1; while (!p.mode.includes(u % 12)) u++; return u; };
    // a long melody note now and then starts with a quick turn to the note above (a mordent)
    const tune = (t, m, d, v) => {
      if (d >= 3 && Math.random() < .35) {
        add(t, 'flute', m, .25, v * .9); add(t + .25, 'flute', upper(m), .25, v * .8); add(t + .5, 'flute', m, d - .5, v);
      } else add(t, 'flute', m, d, v);
    };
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
        if (f.drums) {
          p.drum.forEach((v, j) => v && add(t0 + j, 'drum', v >= .9 ? 1 : 0, 1, v));   // 1: the deep stroke, 0: a light tap
          p.jingle.forEach((v, j) => v && add(t0 + j, 'jingle', 0, 1, v));
        }
      });
      if (sec.mel) {
        let t = bar * p.bar;
        for (const n of parseMel(sec.mel)) { if (n.m != null) tune(t, n.m + (f.oct || 0), n.d, f.oct ? .65 : .85); t += n.d; }
      }
      bar += chords.length;
    }
    ev.sort((a, b) => a.t - b.t);
    return { ev, len: bar * p.bar };
  }

  // ---------------------------------------------------------------- the instruments
  let ctx = null, master = null, verb = null, noise = null, fx = null, fxVerb = null;
  let mix = null, luteBus = null, recWave = null, gurdyWave = null;

  function setup() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.gain.value = pref.vol;
    master.connect(comp);
    mix = ctx.createGain();                         // the band, brought up to the loudness of the old synth sound
    mix.gain.value = 1.6;
    mix.connect(master);
    // a stone hall: a few seconds of fading noise as the echo, growing darker as it fades,
    // after a short gap while the sound travels to the walls
    const conv = ctx.createConvolver(), len = ctx.sampleRate * 2.6, gap = Math.round(ctx.sampleRate * .018);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = gap; i < len; i++) {
        const k = i / len;
        lp += (.75 - .65 * k) * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.pow(1 - k, 3) * 1.6;
      }
    }
    conv.buffer = ir;
    verb = ctx.createGain();
    verb.gain.value = .32;
    verb.connect(conv); conv.connect(mix);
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
    // the lute's wooden body: every string goes through the same resonances
    luteBus = ctx.createGain();
    let node = luteBus;
    for (const [type, f, q, gain] of [['highpass', 75, .7, 0], ['peaking', 210, 1.2, 5], ['peaking', 520, 1.5, 3], ['peaking', 2400, 1, -3], ['lowpass', 4200, .7, 0]]) {
      const b = ctx.createBiquadFilter();
      b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = gain;
      node.connect(b); node = b;
    }
    out(node, .55);
    // a recorder: a round fundamental with a little of the odd overtones, and almost no even ones
    recWave = wave([1, .07, .2, .03, .07, .01, .025]);
    // a hurdy-gurdy string: bowed by a wheel, so rich in overtones, rolled off at the top
    gurdyWave = (wave(Array.from({ length: 24 }, (_, i) => Math.pow(i + 1, -.85) * (i % 2 ? .8 : 1))));
    return true;
  }
  function wave(amps) {
    const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
    amps.forEach((a, i) => { im[i + 1] = a; });
    return ctx.createPeriodicWave(re, im);
  }

  // A plucked string (Karplus–Strong): a burst of noise circulating in a delay line one period
  // long, softened a little on every pass, so it starts bright and mellows as it rings, like gut
  // strings. Worked out once per note (two takes each, so repeats differ) and kept.
  const strings = new Map();
  function pluck(m, take) {
    const key = m * 2 + take;
    if (strings.has(key)) return strings.get(key);
    const sr = ctx.sampleRate, f = hz(m), N = Math.max(2, Math.floor(sr / f - .5));
    const ring = Math.min(3.2, Math.max(1.2, 3.2 - (m - 40) * .06)), len = Math.round(sr * ring);
    const buf = ctx.createBuffer(1, len, sr), y = buf.getChannelData(0);
    const exc = new Float32Array(N), pickAt = Math.max(1, Math.round(N * .14));
    let e = 0, mean = 0, peak = 0;
    for (let i = 0; i < N; i++) { e += .55 * ((Math.random() * 2 - 1) - e); exc[i] = e; }
    for (let i = N - 1; i >= pickAt; i--) exc[i] -= .85 * exc[i - pickAt];   // plucked near the bridge
    for (let i = 0; i < N; i++) mean += exc[i] / N;
    for (let i = 0; i < N; i++) { exc[i] -= mean; peak = Math.max(peak, Math.abs(exc[i])); }
    const rho = Math.pow(10, -3 / (ring * f));                              // fades by 60 dB over the ring
    for (let i = 0; i < len; i++) {
      y[i] = i < N ? exc[i] / peak : rho * .5 * (y[i - N] + (i > N ? y[i - N - 1] : 0));
    }
    const s = { buf, rate: f * (N + .5) / sr, ring };                     // the rate trims the pitch exactly
    strings.set(key, s);
    return s;
  }
  function string(m, t, d, v, damp) {
    const s = pluck(m, Math.random() < .5 ? 0 : 1), src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = s.buf; src.playbackRate.value = s.rate;
    const stop = t + Math.min(s.ring / s.rate, damp ? d + .15 : s.ring);
    g.gain.setValueAtTime(v, t);
    g.gain.setValueAtTime(v, stop - .12);
    g.gain.linearRampToValueAtTime(0, stop);
    src.connect(g); g.connect(luteBus);
    src.start(t); src.stop(stop + .02);
  }

  // a sound's last stop: straight to the speakers and a little into the hall
  function out(node, wet = 1) { node.connect(mix); if (wet) { const s = ctx.createGain(); s.gain.value = wet; node.connect(s); s.connect(verb); } }
  function osc(type, f, t, stop) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(t); o.stop(stop); return o; }

  const VOICES = {
    flute(m, t, d, v) {                             // a recorder: a soft chiff, breath in the tone, late vibrato
      const f = hz(m), end = t + d, g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 4800;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v * .13, t + .03);
      g.gain.linearRampToValueAtTime(v * .11, t + Math.min(.25, d));
      g.gain.setValueAtTime(v * .11, Math.max(t + .03, end - .05));
      g.gain.linearRampToValueAtTime(0, end + .07);
      const o = ctx.createOscillator();
      o.setPeriodicWave(recWave);
      o.frequency.setValueAtTime(f * .99, t);             // the note settles onto its pitch
      o.frequency.exponentialRampToValueAtTime(f, t + .04);
      o.start(t); o.stop(end + .12);
      if (d > .35) {
        const lfo = osc('sine', 4.6 + Math.random() * .8, t, end + .12), depth = ctx.createGain();
        depth.gain.setValueAtTime(0, t + .25);
        depth.gain.linearRampToValueAtTime(f * .0035, t + Math.min(.8, d));
        lfo.connect(depth); depth.connect(o.frequency);
      }
      o.connect(g);
      // breath: noise tuned to the note, and a little air on top
      const br = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), bg = ctx.createGain();
      br.buffer = noise; br.loop = true; br.loopStart = Math.random() * .3;
      bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 7;
      bg.gain.value = .5;
      br.connect(bp); bp.connect(bg); bg.connect(g);
      const air = ctx.createBiquadFilter(), ag = ctx.createGain();
      air.type = 'highpass'; air.frequency.value = 5000; ag.gain.value = .03;
      br.connect(air); air.connect(ag); ag.connect(g);
      br.start(t, Math.random() * .3); br.stop(end + .12);
      g.connect(lp);
      out(lp, .85);
      const cg = env(t, v * .035, .035, .002);           // the chiff as the air first catches the edge
      noiseThrough(t, 'bandpass', Math.min(f * 3, 9000), 2, cg, .06);
      cg.connect(lp);
    },
    lute(m, t, d, v) { string(m, t, d, v * .2, false); },
    bass(m, t, d, v) { string(m, t, d, v * .3, true); },  // the low course, damped when the bass moves
    drum(m, t, d, v) {                              // a frame drum: a deep stroke near the middle, light taps at the rim
      if (m) {
        [[82, 70, .32, .5], [131, 122, .16, .2], [197, 190, .08, .08]].forEach(([f0, f1, len, a]) => {
          const o = osc('sine', f0, t, t + len + .05), g = env(t, v * a, len, .002);
          o.frequency.exponentialRampToValueAtTime(f1, t + len);
          o.connect(g); out(g, .3);
        });
        const ng = env(t, v * .12, .03, .001);
        noiseThrough(t, 'lowpass', 500, .7, ng, .05); out(ng, .2);
      } else {
        const o = osc('sine', 245, t, t + .1), g = env(t, v * .12, .06, .001);
        o.connect(g); out(g, .3);
        const ng = env(t, v * .1, .05, .001);
        noiseThrough(t, 'bandpass', 1900, 1.1, ng, .07); out(ng, .3);
      }
    },
    jingle(m, t, d, v) {                            // the little cymbals in the drum's frame
      for (let k = 0; k < 3; k++) {
        const tt = t + k * .011 + Math.random() * .007, g = env(tt, v * .035 / Math.sqrt(k + 1), .11, .001);
        noiseThrough(tt, 'bandpass', 6800 + Math.random() * 1800, 3.5, g, .14); out(g, .45);
      }
    },
  };

  function drone(notes, t, dur) {                   // a hurdy-gurdy hum under the whole piece
    const g = ctx.createGain(), lp = ctx.createBiquadFilter(), pk = ctx.createBiquadFilter(), end = t + dur;
    lp.type = 'lowpass'; lp.frequency.value = 1300;
    pk.type = 'peaking'; pk.frequency.value = 650; pk.Q.value = 1.1; pk.gain.value = 5;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(.022, t + 3);
    g.gain.setValueAtTime(.022, end - 3);
    g.gain.linearRampToValueAtTime(0, end);
    // the wheel never turns quite evenly: a slight, slow wander in pitch and a faint pulse
    const wobble = ctx.createGain();
    wobble.gain.value = 1;
    const pulse = osc('sine', 4.3, t, end + .1), pd = ctx.createGain();
    pd.gain.value = .06; pulse.connect(pd); pd.connect(wobble.gain);
    for (const n of notes) {
      const f = hz(midi(n)), o = ctx.createOscillator();
      o.setPeriodicWave(gurdyWave); o.frequency.value = f; o.start(t); o.stop(end + .1);
      const drift = osc('sine', .17 + Math.random() * .1, t, end + .1), dd = ctx.createGain();
      dd.gain.value = f * .0015; drift.connect(dd); dd.connect(o.frequency);
      o.connect(wobble);
    }
    wobble.connect(pk); pk.connect(lp); lp.connect(g); out(g, .6);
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
