'use strict';
// Hexhold — background music and sound effects.
// The music is four medieval tracks by RandomMind (CC0, from OpenGameArt), in music/, played in a
// shuffled order, round and round. The sound effects and the weather are made live by the browser.
// Browsers only allow sound once the player has clicked or pressed a key on the page, so the
// music starts with the first touch. The on/off choice and the volume are remembered.

const Music = (() => {
  const KEY = 'hexhold-music';
  const pref = { on: true, vol: 0.4, fx: 0.5 };   // on: all sound; vol: music; fx: sound effects
  try { Object.assign(pref, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch (e) {} };

  // ---------------------------------------------------------------- the music
  const TRACKS = ['the-bards-tale', 'minstrel-dance', 'the-old-tower-inn', 'kings-feast'].map(n => `music/${n}.mp3`);
  let song = null, songGain = null, order = [], fade = null;
  // the slider's 0..1 as a loudness: steeper up to the usual setting (0.4), and full only at the very end
  const songVolume = () => Math.min(pref.vol * 1.5, 0.6 + (pref.vol - 0.4) / 1.5);
  // iPhones and iPads ignore a page that sets an audio element's volume, so there the music goes
  // through a gain of our own. (Not from a file:// page, where the browser would silence it.)
  const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
  function setLevel(v) { if (songGain) songGain.gain.value = v; else if (song) song.volume = v; }
  function shuffle() {                              // a new order, never starting with the track just heard
    const last = order[order.length - 1];
    do {
      order = TRACKS.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    } while (TRACKS.length > 1 && order[0] === last);
  }
  function fadeIn(secs) {                           // ease the music in rather than starting it at full
    clearInterval(fade);
    const t0 = performance.now();
    setLevel(0);
    fade = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / (secs * 1000));
      setLevel(songVolume() * k);
      if (k >= 1) clearInterval(fade);
    }, 50);
  }
  let failures = 0;
  function nextSong() {
    if (!order.length) shuffle();
    const src = TRACKS[order.shift()];
    if (song) { song.src = src; return; }           // the same player for every track: a phone lets only one the player has started go on by itself
    song = new Audio(src);
    song.preload = 'auto';
    if (IOS && ctx && location.protocol !== 'file:') {
      try {
        const node = ctx.createMediaElementSource(song);
        songGain = ctx.createGain();
        node.connect(songGain); songGain.connect(ctx.destination);
        if (navigator.audioSession) navigator.audioSession.type = 'playback';   // as before: the ring/silent switch doesn't mute the music
      } catch (e) { songGain = null; }
    }
    song.addEventListener('ended', () => { failures = 0; setTimeout(() => { if (pref.on && !document.hidden) { nextSong(); startSong(); } }, 1500); });
    // a track that can't be played (missing file, no codec): try the next, but don't spin forever
    song.addEventListener('error', () => { if (++failures < TRACKS.length) { nextSong(); if (pref.on) startSong(); } });
  }
  function startSong() {
    if (!song) nextSong();
    fadeIn(song.currentTime ? 1 : 2.5);
    song.play().catch(() => {});
  }

  // ---------------------------------------------------------------- the sound effects' setup
  let ctx = null, noise = null, fx = null, fxVerb = null;

  function setup() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    // a small hall: a second or two of fading noise as the echo, growing darker as it fades
    const len = ctx.sampleRate * 2.6, gap = Math.round(ctx.sampleRate * .018);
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
    // sound effects have their own volume
    fx = ctx.createGain();
    fx.gain.value = pref.fx;
    fx.connect(comp);
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    fxVerb = ctx.createGain();
    fxVerb.gain.value = .18;
    fxVerb.connect(conv); conv.connect(fx);
    noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return true;
  }
  function osc(type, f, t, stop) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(t); o.stop(stop); return o; }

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
  function play() {
    if (!pref.on) return;
    if (!ctx) setup();
    if (ctx) ctx.resume().then(applyAmbience).catch(() => {});
    startSong();
  }
  function pause() {
    if (ctx && ctx.state === 'running') ctx.suspend();
    clearInterval(fade);
    if (song) song.pause();
  }

  // The first click, tap or key press anywhere starts the sound. A phone doesn't count a finger
  // going down as permission, only one lifted again, so keep trying until everything really plays.
  const UNLOCK = ['pointerdown', 'pointerup', 'click', 'keydown'];
  function unlock() {
    if (!pref.on) return;
    const playing = song && !song.paused, live = !ctx || ctx.state === 'running';
    if (playing && live) { UNLOCK.forEach(ev => window.removeEventListener(ev, unlock, true)); return; }
    if (!ctx) setup();
    if (ctx && ctx.state !== 'running') ctx.resume().then(applyAmbience).catch(() => {});
    if (!playing) startSong();
  }
  UNLOCK.forEach(ev => window.addEventListener(ev, unlock, true));

  // quiet while the page is in the background (another tab, phone locked); the track waits
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else if (ctx || song) play(); });

  return {
    get on() { return pref.on; },
    get volume() { return pref.vol; },
    toggle() {
      pref.on = !pref.on; save();
      if (pref.on) play(); else pause();
    },
    setVolume(v) {
      pref.vol = Math.max(0, Math.min(1, +v || 0)); save();
      clearInterval(fade); setLevel(songVolume());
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
