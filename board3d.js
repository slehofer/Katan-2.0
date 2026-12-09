'use strict';
// Hexhold — the 3D table, island, pieces and dice, drawn with three.js.

const Board3D = (() => {
  const TOP = 0.2;            // height of a tile's top surface
  const SEA_Y = 0.035;
  const FRAME_IN = 6.55, FRAME_OUT = 7.35;
  let renderer, scene, camera, canvas;
  let islandGroup, pieceGroup, markGroup, fxGroup;
  const dice = [];             // { body, mesh }: the body moves, the mesh inside it turns the faces
  let waterTex, glintTex;
  let trayGroup, hemiLight, sunLight, fillLight, waterMat, shoreMat;
  let boardScale = 1;         // the frame, sea and boats grow for the big island
  const BIG_SCALE = 1.3;
  let builtKey = '', piecesKey = '';
  let W = 1, H = 1;
  const tileMeshes = [];
  const view = { theta: 0, phi: 0.88, zoom: 1, dist: 14, look: null };
  const marks = { list: [], kind: null, color: '#fff', hover: null, selected: null, key: '' };
  let flashes = [];           // { mesh, until }
  let diceAnim = null;
  const api = { ok: false, onClick: null, canOrbit: () => true };

  // ------------------------------------------------------------ small helpers
  function mulberry(a) {
    return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const matCache = new Map();
  function mat(color, o = {}) {
    const key = color + JSON.stringify(o);
    if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, ...o }));
    return matCache.get(key);
  }
  function mesh(geo, material, x = 0, y = 0, z = 0, shadow = true) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = shadow; m.receiveShadow = true;
    return m;
  }
  function shade(hex, f) {
    const c = new THREE.Color(hex);
    if (f < 0) c.multiplyScalar(1 + f); else c.lerp(new THREE.Color('#ffffff'), f);
    return '#' + c.getHexString();
  }
  function canvasTex(size, draw, repeat) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    if (repeat) t.repeat.set(repeat, repeat);
    return t;
  }
  function speckle(g, size, colors, count, rMin, rMax, alpha, rng) {
    for (let i = 0; i < count; i++) {
      const x = rng() * size, y = rng() * size, r = rMin + rng() * (rMax - rMin);
      g.globalAlpha = alpha * (0.4 + rng() * 0.6);
      g.fillStyle = colors[Math.floor(rng() * colors.length)];
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      // wrap around the edges so the texture tiles without seams
      if (x < rMax || y < rMax || x > size - rMax || y > size - rMax) {
        for (const [dx, dy] of [[size, 0], [-size, 0], [0, size], [0, -size]]) { g.beginPath(); g.arc(x + dx, y + dy, r, 0, Math.PI * 2); g.fill(); }
      }
    }
    g.globalAlpha = 1;
  }

  // ------------------------------------------------------------ textures
  function woodTexture(base, size, planks, seed) {
    const rng = mulberry(seed);
    return canvasTex(size, (g, s) => {
      const ph = s / planks;
      for (let p = 0; p < planks; p++) {
        const c = shade(base, (rng() - 0.5) * 0.12);
        g.fillStyle = c; g.fillRect(0, p * ph, s, ph);
        // grain: long, slightly wavy lines along the plank
        for (let k = 0; k < 70; k++) {
          const y0 = p * ph + rng() * ph, amp = 1 + rng() * 3, freq = 0.004 + rng() * 0.01, ph0 = rng() * 6;
          g.strokeStyle = rng() < 0.5 ? shade(c, -0.25 - rng() * 0.2) : shade(c, 0.08 + rng() * 0.1);
          g.globalAlpha = 0.18 + rng() * 0.3; g.lineWidth = 0.6 + rng() * 1.6;
          g.beginPath();
          for (let x = 0; x <= s; x += 8) { const y = y0 + Math.sin(x * freq + ph0) * amp; x ? g.lineTo(x, y) : g.moveTo(x, y); }
          g.stroke();
        }
        // a knot or two
        if (rng() < 0.7) {
          const kx = rng() * s, ky = p * ph + ph * (0.3 + rng() * 0.4);
          for (let r = 14; r > 1; r -= 2.5) {
            g.globalAlpha = 0.25; g.strokeStyle = shade(c, -0.45); g.lineWidth = 1.2;
            g.beginPath(); g.ellipse(kx, ky, r * 2.4, r * 0.8, 0, 0, Math.PI * 2); g.stroke();
          }
        }
        g.globalAlpha = 0.85; g.fillStyle = shade(base, -0.65); g.fillRect(0, p * ph, s, 2.5);  // gap between planks
        g.globalAlpha = 1;
      }
    });
  }
  function noiseTexture(base, colors, seed, extra) {
    const rng = mulberry(seed);
    return canvasTex(512, (g, s) => {
      g.fillStyle = base; g.fillRect(0, 0, s, s);
      speckle(g, s, colors, 900, 6, 28, 0.35, rng);
      speckle(g, s, colors, 2600, 1, 5, 0.5, rng);
      if (extra) extra(g, s, rng);
    });
  }
  let TERRAIN_MATS = null;
  // The terrain textures made in Blender (terrain.js, by tools/terrain.py): each covers one board unit.
  const TT = typeof TERRAIN_TEXTURES !== 'undefined' ? TERRAIN_TEXTURES : null;
  const ttCache = {};
  function ttex(key, colour = true) {
    if (!ttCache[key]) {
      const t = new THREE.TextureLoader().load(TT[key]);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      ttCache[key] = t;
    }
    return ttCache[key];
  }
  function ttMat(name, o = {}) {
    return new THREE.MeshStandardMaterial({ map: ttex(name), normalMap: ttex(name + 'N', false), normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.95, ...o });
  }
  function terrainMats() {
    if (TERRAIN_MATS) return TERRAIN_MATS;
    if (TT) {
      TERRAIN_MATS = {
        forest: ttMat('forest'), pasture: ttMat('grass'), fields: ttMat('grass'), hills: ttMat('clay'),
        mountains: ttMat('rock'), desert: ttMat('sand', { roughness: 1 }),
        basalt: ttMat('basalt'),                     // the mountains of the volcanic island
      };
      TERRAIN_MATS.side = terrainSide();
      return TERRAIN_MATS;
    }
    const top = (base, colors, seed, extra, o = {}) => new THREE.MeshStandardMaterial({ map: noiseTexture(base, colors, seed, extra), roughness: 0.95, ...o });
    TERRAIN_MATS = {
      forest: top('#35602c', ['#264a20', '#3f6f33', '#2c5225', '#4a5a2a', '#5b4a2c'], 11),
      pasture: top('#6fa83c', ['#82bd4a', '#5e9632', '#94c95a', '#6a9e38'], 12, (g, s, rng) => {
        g.strokeStyle = '#a5d66b'; g.globalAlpha = 0.35;
        for (let i = 0; i < 900; i++) { const x = rng() * s, y = rng() * s; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + rng() * 3 - 1.5, y - 4 - rng() * 5); g.stroke(); }
        g.globalAlpha = 1;
      }),
      fields: top('#d6ad45', ['#e3c062', '#c49635', '#d9b04c', '#b8862c'], 13, (g, s) => {
        for (let y = 0; y < s; y += 16) { g.fillStyle = 'rgba(120,80,20,0.22)'; g.fillRect(0, y, s, 4); g.fillStyle = 'rgba(255,240,170,0.15)'; g.fillRect(0, y + 7, s, 3); }
      }),
      hills: top('#b06038', ['#9a4f2c', '#c2703f', '#8a4426', '#a35a33', '#6f8f3a'], 14),
      mountains: top('#7c7a78', ['#6a6866', '#8e8c88', '#5d5b5a', '#9a9792', '#6e6a62'], 15, (g, s, rng) => {
        g.strokeStyle = 'rgba(40,38,36,0.45)';
        for (let i = 0; i < 40; i++) {
          let x = rng() * s, y = rng() * s; g.lineWidth = 1 + rng();
          g.beginPath(); g.moveTo(x, y);
          for (let k = 0; k < 5; k++) { x += rng() * 30 - 15; y += rng() * 30 - 15; g.lineTo(x, y); }
          g.stroke();
        }
      }),
      desert: top('#dbc188', ['#e6cf9a', '#cdb077', '#d9bd84', '#c4a46a'], 16, (g, s, rng) => {
        g.lineWidth = 2;
        for (let y = 0; y < s; y += 10) {
          g.strokeStyle = y % 20 ? 'rgba(255,245,215,0.3)' : 'rgba(150,115,60,0.25)';
          g.beginPath();
          for (let x = 0; x <= s; x += 16) { const yy = y + Math.sin(x * 0.03 + y * 0.2) * 4 + rng() * 1.5; x ? g.lineTo(x, yy) : g.moveTo(x, yy); }
          g.stroke();
        }
      }),
      side: terrainSide(),
    };
    return TERRAIN_MATS;
  }
  function terrainSide() {                         // the tiles' edges: layered earth
    return new THREE.MeshStandardMaterial({
      roughness: 1,
      map: canvasTex(256, (g, s) => {
        const rng = mulberry(17);
        g.fillStyle = '#6a4a2f'; g.fillRect(0, 0, s, s);
        for (let y = 0; y < s; y += 6 + rng() * 10) { g.fillStyle = shade('#6a4a2f', (rng() - 0.5) * 0.4); g.fillRect(0, y, s, 3 + rng() * 6); }
        speckle(g, s, ['#4f3621', '#82603f', '#5c4129'], 500, 1, 4, 0.5, rng);
      }),
    });
  }

  // a round token (number or harbour) with its top face drawn on a canvas
  function tokenTexture(draw) {
    return canvasTex(256, (g, s) => {
      const grd = g.createRadialGradient(s * 0.45, s * 0.4, s * 0.1, s / 2, s / 2, s / 2);
      grd.addColorStop(0, '#f6ead0'); grd.addColorStop(1, '#dcc8a0');
      g.fillStyle = grd; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(110,80,40,0.55)'; g.lineWidth = 6;
      g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 10, 0, Math.PI * 2); g.stroke();
      draw(g, s);
    });
  }
  const tokenTexCache = new Map();
  function numberTex(n) {
    if (!tokenTexCache.has(n)) {
      tokenTexCache.set(n, tokenTexture((g, s) => {
        const red = n === 6 || n === 8;
        g.fillStyle = red ? '#b3261e' : '#2e2216';
        g.font = `bold ${red ? 118 : 108}px Georgia, "Times New Roman", serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(n), s / 2, s * 0.44);
        const k = 6 - Math.abs(7 - n), gap = 20;
        for (let i = 0; i < k; i++) { g.beginPath(); g.arc(s / 2 + (i - (k - 1) / 2) * gap, s * 0.72, 6.5, 0, Math.PI * 2); g.fill(); }
      }));
    }
    return tokenTexCache.get(n);
  }
  function harborTex(type) {
    const key = 'h:' + type;
    if (!tokenTexCache.has(key)) {
      tokenTexCache.set(key, tokenTexture((g, s) => {
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = '#2e2216';
        g.font = 'bold 74px Georgia, serif';
        g.fillText(type === 'any' ? '3:1' : '2:1', s / 2, s * 0.33);
        g.font = '78px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
        g.fillText(type === 'any' ? '?' : RES_INFO[type].icon, s / 2, s * 0.68);
      }));
    }
    return tokenTexCache.get(key);
  }

  // ------------------------------------------------------------ setup
  function init(cv) {
    if (typeof THREE === 'undefined') return false;
    canvas = cv;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    } catch (e) { return false; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.autoClear = false;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#1a120b');
    scene.fog = new THREE.Fog('#1a120b', 26, 55);
    camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    view.look = new THREE.Vector3(0, 0, 0.35);

    // warm late-afternoon light: a low golden sun with long soft shadows, cool fill from the other side
    hemiLight = new THREE.HemisphereLight('#ffe6c4', '#3a271a', 0.85);
    scene.add(hemiLight);
    const sun = sunLight = new THREE.DirectionalLight('#ffd7a3', 2.85);
    sun.position.set(-8.5, 11.5, 6.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 44 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    scene.add(sun);
    const fill = fillLight = new THREE.DirectionalLight('#9db6ff', 0.4);
    fill.position.set(8, 6, -6);
    scene.add(fill);
    const rim = new THREE.DirectionalLight('#ffb98a', 0.35);    // a warm edge on the far side of things
    rim.position.set(4, 3, -9);
    scene.add(rim);

    // the wooden table
    buildTable();

    buildTray();
    islandGroup = new THREE.Group(); pieceGroup = new THREE.Group(); markGroup = new THREE.Group(); fxGroup = new THREE.Group();
    scene.add(islandGroup, pieceGroup, markGroup, fxGroup);
    buildDice();
    buildLife();
    buildWeather();
    attachControls();
    api.ok = true;
    requestAnimationFrame(loop);
    return true;
  }

  // The table: varnished planks with coffee rings, candle wax and scratches round the board, from
  // textures.js (made in Blender by tools/table.py). Without it, planks drawn on a canvas.
  const TABLE_SIZE = 90;            // TABLE_Y (the table top) is set with the dice below
  let stainSheet = null, frameWood = null;
  function buildTable() {
    const T = typeof TABLE_TEXTURES !== 'undefined' && TABLE_TEXTURES;
    const plane = (size, material) => {
      const m = mesh(new THREE.PlaneGeometry(size, size), material, 0, TABLE_Y, 0, false);
      m.rotation.x = -Math.PI / 2;
      scene.add(m);
      return m;
    };
    if (!T) {
      const table = plane(TABLE_SIZE, new THREE.MeshStandardMaterial({ map: woodTexture('#7b4b28', 1024, 5, 5), roughness: 0.62 }));
      table.material.map.repeat.set(11, 11);
      return;
    }
    const loader = new THREE.TextureLoader(), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const tex = (src, colour, repeat) => {
      const t = loader.load(src);
      if (colour) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = aniso;
      if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
      return t;
    };
    const rep = TABLE_SIZE / T.woodUnits;
    plane(TABLE_SIZE, new THREE.MeshStandardMaterial({
      map: tex(T.wood, true, rep), normalMap: tex(T.woodNormal, false, rep), roughnessMap: tex(T.woodRough, false, rep),
      roughness: 1, normalScale: new THREE.Vector2(0.6, 0.6),
    }));
    // the same planks, stained dark and polished, for the board's frame (its pieces carry their own uv)
    frameWood = new THREE.MeshStandardMaterial({
      map: tex(T.wood, true, 1), normalMap: tex(T.woodNormal, false, 1), roughnessMap: tex(T.woodRough, false, 1),
      color: '#a8988c', roughness: 0.75, normalScale: new THREE.Vector2(0.5, 0.5),
    });
    // the marks of many evenings of play, on a see-through sheet just above the planks
    const stains = plane(T.stainUnits, new THREE.MeshStandardMaterial({
      map: tex(T.stains, true), transparent: true, depthWrite: false, roughness: 0.75,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    }));
    stains.renderOrder = -1;
    stains.scale.set(boardScale, boardScale, 1);
    stainSheet = stains;
  }

  // the hexagonal board: wooden base, raised rim and the sea
  function hexShape(R, flat, hole) {
    const s = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = (60 * i + (flat ? 0 : -30)) * Math.PI / 180;
      i ? s.lineTo(R * Math.cos(a), R * Math.sin(a)) : s.moveTo(R * Math.cos(a), R * Math.sin(a));
    }
    if (hole) {
      const h = new THREE.Path();
      for (let i = 0; i < 6; i++) { const a = (60 * i) * Math.PI / 180; i ? h.lineTo(hole * Math.cos(a), hole * Math.sin(a)) : h.moveTo(hole * Math.cos(a), hole * Math.sin(a)); }
      s.holes.push(h);
    }
    return s;
  }
  function paintWater(g, s, colors) {
    const rng = mulberry(21);
    g.fillStyle = colors[0]; g.fillRect(0, 0, s, s);
    speckle(g, s, colors.slice(1), 500, 8, 30, 0.35, rng);
    if (TT) return;                                // the moving waves and ripples do the rest
    g.strokeStyle = 'rgba(210,240,255,0.35)';
    for (let i = 0; i < 160; i++) {
      const x = rng() * s, y = rng() * s, w = 8 + rng() * 22;
      g.lineWidth = 1 + rng() * 1.5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + w / 2, y - 3, x + w, y); g.stroke();
    }
  }

  // ------------------------------------------------------------ the sea
  // A finely divided hexagon of water whose surface rises and falls in small waves (several
  // crossing trains of them, worked out on the graphics card), calm at the beaches, with light
  // shallows near the land, white crests in rough weather and fine ripples drifting over it all.
  const SEA_STEP = 0.075;
  const seaU = { uTime: { value: 0 }, uAmp: { value: 0.006 }, uFoam: { value: 0.4 } };
  const WAVES = [[1, 0.25, 7.5, 1.6, 0.38], [-0.45, 1, 9.5, 1.9, 0.27], [0.7, -0.75, 13, 2.4, 0.18], [-1, -0.3, 18, 3.0, 0.11], [0.2, 1, 24, 3.6, 0.06]];
  let seaMesh = null, waterNormal = null;
  function seaGeometry() {
    const R = FRAME_IN + 0.3, A = R * Math.cos(Math.PI / 6), n = Math.ceil(2 * R / SEA_STEP);
    // the frame's corners point along x, so its sides face 30°, 90° and 150°
    const inside = (x, z) => [30, 90, 150].every(b => Math.abs(x * Math.cos(b * Math.PI / 180) + z * Math.sin(b * Math.PI / 180)) <= A + 1e-6);
    const pos = [], uv = [], idx = [], at = new Map();
    const vert = (i, j) => {
      const k = i * (n + 1) + j;
      if (!at.has(k)) {
        const x = -R + i * SEA_STEP, z = -R + j * SEA_STEP;
        at.set(k, pos.length / 3);
        pos.push(x, 0, z); uv.push(x / (2 * R) + 0.5, 0.5 - z / (2 * R));
      }
      return at.get(k);
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x0 = -R + i * SEA_STEP, z0 = -R + j * SEA_STEP, x1 = x0 + SEA_STEP, z1 = z0 + SEA_STEP;
      if (!inside(x0, z0) && !inside(x1, z0) && !inside(x0, z1) && !inside(x1, z1)) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
    g.setAttribute('shore', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(1), 1));
    g.setIndex(idx);
    return g;
  }
  function seaMaterial() {
    const m = new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.18, metalness: 0.1, vertexColors: true });
    waterNormal = ttex('seaN', false);
    waterNormal.repeat.set(20, 20);
    m.normalMap = waterNormal; m.normalScale = new THREE.Vector2(0.6, 0.6);
    const sum = WAVES.map(([dx, dz, k, w, a]) => {
      const l = Math.hypot(dx, dz);
      return `ph = dot(vec2(${(dx / l).toFixed(3)}, ${(dz / l).toFixed(3)}), wp) * ${k.toFixed(2)} + uTime * ${w.toFixed(2)};
        wh += ${a.toFixed(3)} * sin(ph); wd += ${(a * k).toFixed(3)} * cos(ph) * vec2(${(dx / l).toFixed(3)}, ${(dz / l).toFixed(3)});`;
    }).join('\n');
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, seaU);
      sh.vertexShader = 'attribute float shore;\nuniform float uTime;\nuniform float uAmp;\nvarying float vCrest;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', `
          vec2 wp = position.xz; float wh = 0.0, ph; vec2 wd = vec2(0.0);
          ${sum}
          float amp = uAmp * shore;
          vec3 objectNormal = normalize(vec3(-wd.x * amp * 9.0, 1.0, -wd.y * amp * 9.0));   // lit as if steeper: small waves that still catch the light
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(tangent.xyz);
          #endif`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position); transformed.y += wh * amp; vCrest = wh * shore;');
      sh.fragmentShader = 'uniform float uFoam;\nvarying float vCrest;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.97, 1.0), smoothstep(0.55, 0.92, vCrest) * uFoam);`);
    };
    return m;
  }
  // after the island is laid out: calm, light shallows near the land, deeper colour further out
  function shapeSea() {
    if (!seaMesh) return;
    const g = seaMesh.geometry, pos = g.attributes.position, col = g.attributes.color, shore = g.attributes.shore;
    const shallow = [1.2, 1.75, 1.55], deep = [0.78, 0.84, 0.95];
    const hexes = GEO.hexes;
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k) * boardScale, z = pos.getZ(k) * boardScale;
      let d = Infinity;
      for (const h of hexes) { const dd = (x - h.x) * (x - h.x) + (z - h.z) * (z - h.z); if (dd < d) d = dd; }
      d = Math.sqrt(d);
      const s = Math.min(1, Math.max(0, (d - 1.22) / 0.7)), c = Math.min(1, Math.max(0, (d - 1.05) / 1.6));
      shore.setX(k, s * s * (3 - 2 * s));
      const e = c * c * (3 - 2 * c);
      col.setXYZ(k, shallow[0] + (deep[0] - shallow[0]) * e, shallow[1] + (deep[1] - shallow[1]) * e, shallow[2] + (deep[2] - shallow[2]) * e);
    }
    shore.needsUpdate = true; col.needsUpdate = true;
  }
  // The frame as a joiner would make it: six boards mitred at the corners, each with its grain
  // running along its length, on a plinth whose grain runs round the sides. Each board takes a
  // stretch of one plank in the texture that has no seam or butt joint in it.
  function buildFrame() {
    const T = TABLE_TEXTURES, W = T.woodUnits, N = T.joints.length;
    const RO = FRAME_OUT - 0.04, RI = FRAME_IN, GAP = 0.006, H = 0.2, B = 0.04;
    const plankV = p => W * (1 - (p + 0.5) / N);                  // centre of plank p across the texture, in units
    const clearU = (p, len) => T.joints[p] * W + 0.4 + len / 2;   // a stretch starting just after the joint
    for (let i = 0; i < 6; i++) {
      const a0 = i * Math.PI / 3, a1 = a0 + Math.PI / 3, m = a0 + Math.PI / 6;
      const t = [-Math.sin(m), Math.cos(m)], n = [Math.cos(m), Math.sin(m)];
      const pt = (R, a, along) => [R * Math.cos(a) + t[0] * along, R * Math.sin(a) + t[1] * along];
      // pulled in a hair at each mitre so the joint shows as a fine dark line
      const pts = [pt(RO, a0, GAP), pt(RO, a1, -GAP), pt(RI, a1, -GAP), pt(RI, a0, GAP)];
      const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      const g = new THREE.ExtrudeGeometry(s, { depth: H, bevelEnabled: true, bevelThickness: B, bevelSize: B, bevelSegments: 3 });
      const p = (i * 3 + 1) % N, u0 = clearU(p, RO + 0.2), v0 = plankV(p), rmid = (RO + RI) / 2 * Math.cos(Math.PI / 6);
      const pos = g.attributes.position, uv = g.attributes.uv;
      for (let k = 0; k < pos.count; k++) {
        const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
        const along = x * t[0] + y * t[1], across = x * n[0] + y * n[1] - rmid;
        uv.setXY(k, (u0 + along) / W, (v0 + across + (z - H / 2) * 0.8) / W);
      }
      g.rotateX(-Math.PI / 2);
      trayGroup.add(mesh(g, frameWood));
    }
    // the plinth under the boards
    const base = new THREE.CylinderGeometry(FRAME_OUT, FRAME_OUT + 0.05, 0.32, 6, 1, false, Math.PI / 2);
    const uv = base.attributes.uv, pos = base.attributes.position, round = 2 * Math.PI * FRAME_OUT;
    const p = 2, u0 = T.joints[p] * W + 0.4, v0 = plankV(p);
    for (let k = 0; k < uv.count; k++) {
      if (Math.abs(base.attributes.normal.getY(k)) > 0.9) continue;  // the caps sit hidden under the frame and on the table
      uv.setXY(k, (u0 + uv.getX(k) * round * 0.25) / W, (v0 + pos.getY(k) * 1.5) / W);
    }
    trayGroup.add(mesh(base, frameWood, 0, -0.16, 0));
  }
  function buildTray() {
    trayGroup = new THREE.Group();          // frame, sea and cloud shadows: scaled up for the big island
    scene.add(trayGroup);
    if (frameWood) buildFrame();
    else {
      const walnut = new THREE.MeshStandardMaterial({ map: woodTexture('#4a2c17', 512, 4, 9), roughness: 0.5 });
      const base = mesh(new THREE.CylinderGeometry(FRAME_OUT, FRAME_OUT + 0.05, 0.32, 6, 1, false, Math.PI / 2), walnut, 0, -0.16, 0);
      trayGroup.add(base);
      const rimGeo = new THREE.ExtrudeGeometry(hexShape(FRAME_OUT - 0.04, true, FRAME_IN), { depth: 0.2, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 3 });
      rimGeo.rotateX(-Math.PI / 2);
      const rim = mesh(rimGeo, walnut, 0, 0, 0);
      trayGroup.add(rim);
    }
    waterTex = canvasTex(512, (g, s) => paintWater(g, s, THEME_LOOK.classic.water), 3);
    if (TT) {                                      // the moving sea
      waterMat = seaMaterial();
      seaMesh = new THREE.Mesh(seaGeometry(), waterMat);
      seaMesh.position.y = SEA_Y;
      seaMesh.receiveShadow = true;
      trayGroup.add(seaMesh);
      return;
    }
    waterMat = new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.22, metalness: 0.15 });
    const water = new THREE.Mesh(new THREE.CircleGeometry(FRAME_IN + 0.02, 6), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = SEA_Y;
    water.receiveShadow = true;
    trayGroup.add(water);
    // sunlight glinting on the waves: a second, see-through layer drifting the other way
    glintTex = canvasTex(512, (g, s) => {
      const rng = mulberry(77);
      g.strokeStyle = 'rgba(255,244,214,0.9)';
      for (let i = 0; i < 120; i++) {
        const x = rng() * s, y = rng() * s, w = 6 + rng() * 18;
        g.globalAlpha = 0.25 + rng() * 0.6;
        g.lineWidth = 0.8 + rng() * 1.4; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + w / 2, y + 2, x + w, y); g.stroke();
      }
    }, 2);
    const glint = new THREE.Mesh(new THREE.CircleGeometry(FRAME_IN + 0.02, 6), new THREE.MeshBasicMaterial({ map: glintTex, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    glint.rotation.x = -Math.PI / 2;
    glint.position.y = SEA_Y + 0.003;
    trayGroup.add(glint);
  }

  // ------------------------------------------------------------ island
  function build() {
    if (!api.ok || !S) return;
    const theme = THEME_LOOK[world.theme] ? world.theme : 'classic', look = THEME_LOOK[theme];
    const key = S.seed + ':' + theme + ':' + S.tiles.map(t => t.terrain[0] + t.num).join('') + ':' + S.harbors.map(h => h.edge + h.type).join('');
    if (key === builtKey) return;
    builtKey = key; piecesKey = '';
    islandGroup.clear(); tileMeshes.length = 0;
    setScale(GEO.big ? BIG_SCALE : 1);
    applyTheme(theme);
    const tm = terrainMats();
    const tileGeo = new THREE.ExtrudeGeometry(hexShape(0.935, false), { depth: TOP - 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
    tileGeo.rotateX(-Math.PI / 2);
    tileGeo.translate(0, 0.03, 0);
    // a sandy shore under the island
    const shore = new THREE.Mesh(hexShapeGeo(), shoreMat);
    islandGroup.add(shore);
    life.vents = [];
    GEO.hexes.forEach(h => {
      const t = S.tiles[h.id];
      const top = look.lava && t.terrain === 'mountains' && tm.basalt ? tm.basalt : tm[t.terrain];
      const tile = mesh(tileGeo, [top, tm.side], h.x, 0, h.z);
      tile.userData.hex = h.id;
      tile.rotation.y = (Math.floor(mulberry(S.seed + h.id)() * 6)) * Math.PI / 3; // vary the texture
      islandGroup.add(tile); tileMeshes.push(tile);
      const deco = scenery(t.terrain, mulberry(S.seed * 7 + h.id * 131), look);
      deco.position.set(h.x, TOP, h.z);
      islandGroup.add(deco);
      if (deco.userData.vent) life.vents.push({ at: deco.userData.vent.clone().add(deco.position), next: performance.now() + Math.random() * 2000 });
      if (t.num) {
        const tok = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.035, 40), [mat('#cdb487', { flatShading: false }), new THREE.MeshStandardMaterial({ map: numberTex(t.num), roughness: 0.7 }), mat('#cdb487')], h.x, TOP + 0.018, h.z);
        tok.rotation.y = Math.PI / 2;
        islandGroup.add(tok);
      }
    });
    S.harbors.forEach(hb => islandGroup.add(harbor(hb)));
    // surf lapping at the shore: two bands of foam that take turns
    life.foam = [[1.2, .0045], [1.29, .0035]].map(([R, y]) => {
      const m = new THREE.Mesh(hexShapeGeo(R, SEA_Y + y), new THREE.MeshBasicMaterial({ color: look.foam, transparent: true, opacity: .4, depthFunc: THREE.LessDepth }));
      islandGroup.add(m);
      return m;
    });
    // snow: a patchy white layer over the land (not the desert), faded in during winter
    const snowy = look.snow ? GEO.hexes.filter(h => S.tiles[h.id].terrain !== 'desert') : [];
    life.snow = snowy.length ? new THREE.Mesh(hexShapeGeo(0.95, TOP + 0.003, snowy, true), snowMat()) : null;
    if (life.snow) { life.snow.receiveShadow = true; life.snow.renderOrder = -2; islandGroup.add(life.snow); }
    // things that move: trees in the wind, grazing sheep, windmill sails
    life.sway = []; life.sheep = []; life.mills = [];
    islandGroup.traverse(o => {
      if (o.userData.sway !== undefined) life.sway.push(o);
      if (o.userData.sheep !== undefined) life.sheep.push(o);
      if (o.userData.mill !== undefined) life.mills.push(o);
    });
    shapeSea();
    worldSnap = true;                              // a new island starts in its season straight away
    setWorld(world);
    intro();
  }
  // the frame, the sea and everything on it grow for the big island
  function setScale(k) {
    if (k === boardScale) return;
    boardScale = k;
    diceShown = '';                              // the dice move out with the bigger frame
    trayGroup.scale.set(k, 1, k);
    if (stainSheet) stainSheet.scale.set(k, k, 1);  // the marks stay just outside the bigger frame
    const c = sunLight.shadow.camera, r = 12 * k;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r });
    c.updateProjectionMatrix();
    view.dist = fitDist();
    updateCamera();
  }
  // flat outline of the land grown by R (sand at 1.12, foam beyond it), sitting just above the water
  // (uv: texture coordinates in world units, for the snow)
  function hexShapeGeo(R = 1.12, y = SEA_Y + 0.006, hexes = GEO.hexes, uv = false) {
    const g = new THREE.BufferGeometry();
    const pos = [];
    hexes.forEach(h => {
      for (let i = 0; i < 6; i++) {
        const a0 = (60 * i - 30) * Math.PI / 180, a1 = (60 * (i + 1) - 30) * Math.PI / 180;
        pos.push(h.x, y, h.z, h.x + R * Math.cos(a1), y, h.z + R * Math.sin(a1), h.x + R * Math.cos(a0), y, h.z + R * Math.sin(a0));
      }
    });
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (uv) {
      const u = [];
      for (let k = 0; k < pos.length; k += 3) u.push(pos[k] * 0.35, pos[k + 2] * 0.35);
      g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    }
    g.computeVertexNormals();
    return g;
  }

  // points spread around a tile, clear of the number token and of the roads
  function spots(rng, n, rMin, rMax, gap) {
    const out = [];
    for (let tries = 0; out.length < n && tries < n * 40; tries++) {
      const a = rng() * Math.PI * 2, r = rMin + Math.sqrt(rng()) * (rMax - rMin);
      const p = [Math.cos(a) * r, Math.sin(a) * r];
      if (out.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > gap)) out.push(p);
    }
    return out;
  }
  const G = {}; // shared geometries
  function geo(name, make) { return G[name] || (G[name] = make()); }


  // ------------------------------------------------------------ meadows, farmland, mountains
  // A meadow: tufts of grass and drifts of wildflowers all over, a few bushes, sheep, a fence,
  // sometimes a pond with reeds or a lone tree.
  function meadow(g, rng, pick) {
    const ring = (n, rMin, rMax) => Array.from({ length: n }, () => {
      const a = rng() * Math.PI * 2, r = rMin + Math.sqrt(rng()) * (rMax - rMin);
      return [Math.cos(a) * r, Math.sin(a) * r];
    });
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    const tufts = new THREE.InstancedMesh(geo('tuft', () => new THREE.ConeGeometry(0.016, 0.05, 4).translate(0, 0.022, 0)), leaf('#5f9c36', 'crop'), 90);
    ring(90, 0.33, 0.78).forEach(([x, z], i) => {
      dummy.position.set(x, 0, z); dummy.rotation.set((rng() - 0.5) * 0.5, rng() * 6, (rng() - 0.5) * 0.5);
      dummy.scale.set(1, 0.6 + rng() * 0.8, 1); dummy.updateMatrix(); tufts.setMatrixAt(i, dummy.matrix);
      tufts.setColorAt(i, c.setScalar(0.75 + rng() * 0.45));
    });
    tufts.receiveShadow = true; g.add(tufts);
    const colours = ['#f7f4ea', '#f7f4ea', '#f4d43c', '#b98ee6', '#f29ac2'];
    const flowers = new THREE.InstancedMesh(geo('flower', () => new THREE.IcosahedronGeometry(0.009, 0)), leaf('#ffffff', 'flower'), 70);
    let k = 0;
    for (let d = 0; d < 7; d++) {                  // flowers grow in drifts
      const [cx, cz] = ring(1, 0.38, 0.7)[0], col = pick(colours);
      for (let i = 0; i < 10; i++, k++) {
        dummy.position.set(cx + (rng() - 0.5) * 0.16, 0.012 + rng() * 0.012, cz + (rng() - 0.5) * 0.16);
        dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(0.7 + rng() * 0.6); dummy.updateMatrix();
        flowers.setMatrixAt(k, dummy.matrix); flowers.setColorAt(k, c.set(col));
      }
    }
    g.add(flowers);
    for (const [x, z] of spots(rng, 3, 0.45, 0.7, 0.2)) {
      const bush = mesh(geo('bush', () => new THREE.IcosahedronGeometry(0.06, 0)), leaf(pick(['#5f9a35', '#4f8a2e']), 'broad'), x, 0.03, z);
      bush.scale.set(1.3, 0.75, 1.1); bush.rotation.y = rng() * 6; g.add(bush);
    }
    if (rng() < 0.4) {                             // a pond with a muddy edge and reeds
      const [px, pz] = spots(rng, 1, 0.48, 0.58, 0)[0], s = 0.09 + rng() * 0.03;
      const mud = mesh(geo('pondrim', () => new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2)), mat('#6b5a3a', { roughness: 1 }), px, 0.003, pz, false);
      mud.scale.set(s * 1.25, 1, s * 0.95); g.add(mud);
      const pond = mesh(geo('pond', () => new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2)), mat('#3d7896', { roughness: 0.12, metalness: 0.2, flatShading: false }), px, 0.005, pz, false);
      pond.scale.set(s * 1.05, 1, s * 0.78); g.add(pond);
      for (let i = 0; i < 7; i++) {
        const a = rng() * Math.PI * 2;
        const reed = mesh(geo('reed', () => new THREE.CylinderGeometry(0.003, 0.004, 0.06, 4).translate(0, 0.03, 0)), leaf('#6f8a3a', 'crop'), px + Math.cos(a) * s * 1.1, 0, pz + Math.sin(a) * s * 0.85);
        reed.rotation.set((rng() - 0.5) * 0.4, 0, (rng() - 0.5) * 0.4); reed.scale.y = 0.7 + rng() * 0.6; g.add(reed);
      }
    } else if (rng() < 0.6) {                      // a lone tree for the sheep to shelter under
      const [x, z] = spots(rng, 1, 0.5, 0.62, 0)[0], tree = new THREE.Group();
      tree.add(mesh(geo('trunk', () => new THREE.CylinderGeometry(0.016, 0.024, 0.08, 5)), mat('#5a3b22'), 0, 0.04, 0));
      tree.add(mesh(geo('crown', () => new THREE.IcosahedronGeometry(0.075, 0)), leaf('#4c7d34', 'broad'), 0, 0.14, 0));
      tree.scale.setScalar(1.15); tree.position.set(x, 0, z); tree.userData.sway = rng() * 6; g.add(tree);
    }
    for (const [x, z] of spots(rng, 4, 0.38, 0.66, 0.16)) {
      const sheep = new THREE.Group();
      const body = mesh(geo('wool', () => new THREE.IcosahedronGeometry(0.045, 1)), mat('#f1ede2'), 0, 0.055, 0);
      body.scale.set(1.45, 1, 1.05); sheep.add(body);
      sheep.add(mesh(geo('head', () => new THREE.IcosahedronGeometry(0.022, 0)), mat('#2c2824'), 0.068, 0.07, 0));
      for (const [lx, lz] of [[0.035, 0.02], [0.035, -0.02], [-0.035, 0.02], [-0.035, -0.02]]) sheep.add(mesh(geo('leg', () => new THREE.CylinderGeometry(0.007, 0.007, 0.03, 4)), mat('#2c2824'), lx, 0.015, lz));
      sheep.position.set(x, 0, z); sheep.rotation.y = rng() * 6; sheep.userData.sheep = rng() * 6;
      g.add(sheep);
    }
    const a = rng() * Math.PI * 2, fence = new THREE.Group();
    for (let i = 0; i < 4; i++) fence.add(mesh(geo('post', () => new THREE.BoxGeometry(0.014, 0.06, 0.014)), mat('#7a5634'), i * 0.07, 0.03, 0));
    fence.add(mesh(geo('rail', () => new THREE.BoxGeometry(0.22, 0.01, 0.01)), mat('#8a6440'), 0.105, 0.045, 0));
    fence.position.set(Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6); fence.rotation.y = -a + Math.PI / 2;
    g.add(fence);
  }

  // Farmland: a patchwork of fields round a clearing for the number, each with its own crop
  // (ripe wheat, young green shoots or fresh ploughed earth) and its rows running its own way,
  // grassy paths between them, a hedge here and there, and often a windmill.
  let CROPS = null;
  function cropMats() {
    if (CROPS) return CROPS;
    const make = (name, kind, h) => {
      const m = ttMat(name, { roughness: 1, normalScale: new THREE.Vector2(1.2, 1.2) });
      if (kind) leaves.set(m, { kind, base: new THREE.Color('#ffffff'), to: new THREE.Color('#ffffff') });
      return { m, h };
    };
    return (CROPS = { wheat: make('wheat', 'crop', 0.026), sprouts: make('sprouts', 'crop', 0.01), ploughed: make('ploughed', null, 0.005) });
  }
  const HEX_A = 0.84 * Math.cos(Math.PI / 6);      // the fields stop short of the tile's edge, clear of the roads
  const hexR = phi => HEX_A / Math.cos(phi - Math.round(phi / (Math.PI / 3)) * (Math.PI / 3));
  function parcel(a0, a1, rIn, crop, rowAngle) {
    const pts = [];
    for (let k = 0, n = Math.max(2, Math.ceil((a1 - a0) / 0.06)); k <= n; k++) { const p = a0 + (a1 - a0) * k / n, r = hexR(p); pts.push([Math.cos(p) * r, Math.sin(p) * r]); }
    for (let k = 0, n = Math.max(2, Math.ceil((a1 - a0) / 0.12)); k <= n; k++) { const p = a1 - (a1 - a0) * k / n; pts.push([Math.cos(p) * rIn, Math.sin(p) * rIn]); }
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const b = Math.min(0.006, crop.h * 0.4);
    const geom = new THREE.ExtrudeGeometry(shape, { depth: crop.h, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.8, bevelSegments: 1, curveSegments: 1 });
    geom.rotateX(-Math.PI / 2);
    geom.translate(0, b - 0.002, 0);
    // the texture's rows follow the field's own direction
    const pos = geom.attributes.position, uv = geom.attributes.uv, cs = Math.cos(rowAngle), sn = Math.sin(rowAngle);
    for (let k = 0; k < pos.count; k++) { const x = pos.getX(k), z = pos.getZ(k), y = pos.getY(k); uv.setXY(k, x * cs + z * sn, -x * sn + z * cs + y); }
    const m = new THREE.Mesh(geom, crop.m);
    m.castShadow = crop.h > 0.015; m.receiveShadow = true;
    return m;
  }
  function farmland(g, rng, pick) {
    const crops = cropMats();
    const n = 4 + Math.floor(rng() * 3), w = Array.from({ length: n }, () => 0.7 + rng() * 0.8), tot = w.reduce((a, b) => a + b, 0);
    let a = rng() * Math.PI * 2;
    const mill = rng() < 0.55 ? Math.floor(rng() * n) : -1;
    const gap = 0.05, rIn = 0.37;
    const kinds = ['wheat', 'wheat', 'sprouts', 'ploughed', 'wheat', 'sprouts'];
    w.forEach((wk, i) => {
      const a0 = a, a1 = a + wk / tot * Math.PI * 2;
      a = a1;
      if (i === mill) {                            // a windmill on its patch of grass, with a haystack
        const am = (a0 + a1) / 2, r = 0.6;
        g.add(windmill(rng, Math.cos(am) * r, Math.sin(am) * r, am));
        const hs = new THREE.Group();
        hs.add(mesh(geo('hay', () => new THREE.CylinderGeometry(0.05, 0.06, 0.06, 8)), mat('#c99a3c'), 0, 0.03, 0));
        hs.add(mesh(geo('haytop', () => new THREE.ConeGeometry(0.055, 0.06, 8)), mat('#d6a948'), 0, 0.09, 0));
        const ah = am + (a1 - a0) * 0.28;
        hs.position.set(Math.cos(ah) * 0.48, 0, Math.sin(ah) * 0.48); g.add(hs);
        return;
      }
      const crop = crops[kinds[(i + Math.floor(rng() * 2)) % kinds.length]];
      const row = (a0 + a1) / 2 + (rng() < 0.5 ? 0 : Math.PI / 2);
      g.add(parcel(a0 + gap / 2, a1 - gap / 2, rIn, crop, row));
      if (rng() < 0.35) {                          // a hedge along the path at this field's edge
        for (let r = 0.44; r < hexR(a1) - 0.04; r += 0.07) {
          const hb = mesh(geo('hedge', () => new THREE.IcosahedronGeometry(0.035, 0)), leaf(pick(['#3f6e2a', '#4a7a30']), 'broad'), Math.cos(a1) * r, 0.022, Math.sin(a1) * r);
          hb.scale.set(1, 0.8, 1); hb.rotation.y = rng() * 6; g.add(hb);
        }
      }
    });
  }
  function windmill(rng, x, z, facing) {
    const m = new THREE.Group();
    m.add(mesh(geo('millbody', () => new THREE.CylinderGeometry(0.045, 0.065, 0.2, 8)), mat('#e6ddca'), 0, 0.1, 0));
    m.add(mesh(geo('millroof', () => new THREE.ConeGeometry(0.058, 0.07, 8)), mat('#7a4a2e'), 0, 0.235, 0));
    m.add(mesh(geo('milldoor', () => new THREE.BoxGeometry(0.025, 0.04, 0.01)), mat('#5a3b22'), 0, 0.02, 0.06));
    const sails = new THREE.Group();
    sails.position.set(0, 0.19, 0.06);
    sails.add(mesh(geo('hub', () => new THREE.CylinderGeometry(0.01, 0.01, 0.02, 6).rotateX(Math.PI / 2)), mat('#4a3020'), 0, 0, 0));
    for (let k = 0; k < 4; k++) {
      const arm = new THREE.Group();
      arm.rotation.z = k * Math.PI / 2;
      arm.add(mesh(geo('spar', () => new THREE.BoxGeometry(0.006, 0.14, 0.004)), mat('#5a3b22'), 0, 0.07, 0));
      arm.add(mesh(geo('sail', () => new THREE.BoxGeometry(0.03, 0.1, 0.002)), mat('#efe6d2', { side: THREE.DoubleSide }), 0.018, 0.085, 0.003));
      sails.add(arm);
    }
    sails.rotation.z = rng() * 6;
    sails.userData.mill = 1;
    m.add(sails);
    m.position.set(x, 0, z);
    m.rotation.y = Math.PI / 2 - facing;               // sails facing outwards, towards the sea breeze
    return m;
  }

  // Mountains: rugged peaks built from a ring of ridges and gullies, rock on the slopes, scree
  // and grass at the foot, snow where it's high and not too steep. On the volcanic island, one
  // is a volcano: a broad cone with a crater full of lava and glowing flows down its sides.
  let rockMats = null, lavaMat = null;
  function peakMat(dark) {
    if (!rockMats) {
      // cover: a colour laid over the rock (snow, ash, grass, rust) and how much of it
      const make = n => {
        const m = new THREE.MeshStandardMaterial({ map: ttex(n), normalMap: ttex(n + 'N', false), vertexColors: true, flatShading: true, roughness: 0.92 });
        m.onBeforeCompile = sh => {
          sh.vertexShader = 'attribute vec4 cover;\nvarying vec4 vCover;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCover = cover;');
          sh.fragmentShader = 'varying vec4 vCover;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vCover.rgb, vCover.a);');
        };
        return m;
      };
      rockMats = { rock: make('rock'), basalt: make('basalt') };
    }
    return dark ? rockMats.basalt : rockMats.rock;
  }
  function getLava() {
    if (!lavaMat) {
      const t = new THREE.TextureLoader().load(TT.lava);   // its own copy, so the flows creep while the crater pool stays
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
      lavaMat = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 1.2, roughness: 0.55 });
      lavaMat.userData.pool = new THREE.MeshStandardMaterial({ map: ttex('lava'), emissiveMap: ttex('lava'), emissive: '#ffffff', emissiveIntensity: 1.4, roughness: 0.5 });
    }
    return lavaMat;
  }
  // the height of a peak at (x, z) from its centre, before it is carved round the number token
  function peakShape(rng, R, H, volcano) {
    const ridges = Array.from({ length: 5 }, (_, i) => [3 + i, (rng() - 0.5) * (volcano ? 0.12 : 0.34) / (1 + i * 0.4), rng() * 6]);
    const foot = Array.from({ length: 3 }, (_, i) => [2 + i, (rng() - 0.5) * 0.3, rng() * 6]);
    const wave = (list, th) => list.reduce((s, [k, a, p]) => s + a * Math.cos(k * th + p), 0);
    const tc = 0.2, D = 0.32;
    const height = (x, z) => {
      const th = Math.atan2(z, x), t = Math.hypot(x, z) / (R * (1 + wave(foot, th)));
      if (t >= 1) return 0;
      if (volcano) {
        if (t < tc) return H * (1 - D * (1 - (t / tc) * (t / tc)));          // the crater's bowl
        return H * Math.pow((1 - t) / (1 - tc), 1.7) * (1 + wave(ridges, th) * (t - tc) * 2);
      }
      const ridge = 1 + wave(ridges, th) * Math.min(1, t * 2.2);
      return H * Math.pow(1 - t, 1.35) * ridge;
    };
    return { height, foot: th => R * (1 + wave(foot, th)), tc };
  }
  // keep the number token clear, and the mountain on its tile
  function carve(px, pz, x, z, y) {
    let wx = px + x, wz = pz + z;
    const d = Math.hypot(wx, wz);
    if (d > 0.8) { wx *= 0.8 / d; wz *= 0.8 / d; }
    const k = Math.min(1, Math.max(0, (Math.hypot(wx, wz) - 0.3) / 0.14));
    return [wx, y * k * k * (3 - 2 * k), wz];
  }
  function peak(g, rng, px, pz, R, H, o) {
    const S = peakShape(rng, R, H, o.volcano), NR = o.volcano ? 14 : 9, NS = o.volcano ? 30 : 22;
    const P = [];
    for (let i = 0; i <= NR; i++) {
      P.push([]);
      for (let j = 0; j < NS; j++) {
        const th = j / NS * Math.PI * 2, t = i / NR, r = t * S.foot(th) * (i === NR ? 1.02 : 1);
        const x = Math.cos(th) * r, z = Math.sin(th) * r;
        let y = i === NR ? -0.006 : S.height(x, z);
        if (!o.volcano && i > 0 && i < NR) y += (rng() - 0.5) * H * 0.06;          // rough, broken rock
        P[i].push(carve(px, pz, x, z, y));
      }
    }
    const pos = [], col = [], cov = [], uv = [], top = o.volcano ? H : Math.max(...P.flat().map(p => p[1]));
    const tri = (a, b, c) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1;
      const slope = ny / nl, hf = (a[1] + b[1] + c[1]) / 3 / top, dist = Math.hypot((a[0] + b[0] + c[0]) / 3 - px, (a[2] + b[2] + c[2]) / 3 - pz) / R;
      const v = 0.85 + rng() * 0.3;
      const cc = [v, v, v];
      let cv = [0, 0, 0, 0];
      if (o.volcano) {
        if (dist < S.tc * 0.95) cc.fill(0.55);                                       // the crater's scorched inside
        else if (dist < S.tc + 0.1) cv = [0.42, 0.2, 0.12, 0.55];                     // a rusty, steaming rim
        else if (rng() < 0.2) cv = [0.36, 0.34, 0.32, 0.5];                           // streaks of pale ash
      } else if (hf < 0.16 && !o.dark) cv = [0.3, 0.38, 0.16, 0.5];                  // grass and scree at the foot
      else if (hf > 0.5 && slope > 0.18) cv = o.dark ? [0.4, 0.38, 0.36, 0.6] : [0.93, 0.95, 1.0, 0.92];   // snow, or ash on the dark island
      else if (hf > 0.38 && slope > 0.5) cv = o.dark ? [0.36, 0.34, 0.33, 0.4] : [0.9, 0.92, 0.97, 0.6];
      for (const p of [a, b, c]) {
        pos.push(p[0], p[1], p[2]); col.push(...cc); cov.push(...cv);
        uv.push((p[0] + p[1] * 0.7) * 1.6, (p[2] + p[1] * 0.7) * 1.6);
      }
    };
    for (let j = 0; j < NS; j++) {
      const j1 = (j + 1) % NS;
      tri(P[0][j], P[1][j1], P[1][j]);             // the summit (or the crater's floor)
      for (let i = 1; i < NR; i++) { tri(P[i][j], P[i][j1], P[i + 1][j]); tri(P[i][j1], P[i + 1][j1], P[i + 1][j]); }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geom.setAttribute('cover', new THREE.Float32BufferAttribute(cov, 4));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geom.computeVertexNormals();
    const m = new THREE.Mesh(geom, peakMat(o.dark));
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
    if (!o.volcano) return;
    // the crater's lava lake, and flows creeping down the slopes from notches in the rim
    const lavaM = getLava(), floor = H * (1 - 0.32) + 0.008;
    const pool = mesh(new THREE.CircleGeometry(S.foot(0) * S.tc * 0.78, 18).rotateX(-Math.PI / 2), lavaM.userData.pool, px, floor, pz, false);
    g.add(pool);
    const flows = 2 + Math.floor(rng() * 2);
    for (let f = 0; f < flows; f++) {
      const th0 = rng() * Math.PI * 2, wig = rng() * 6, end = 0.72 + rng() * 0.22;
      const vs = [], us = [], ids = [], N = 18;
      for (let s = 0; s <= N; s++) {
        const t = S.tc * 0.9 + (end - S.tc * 0.9) * s / N, th = th0 + Math.sin(t * 6 + wig) * 0.22 * t;
        const r = t * S.foot(th), cx = Math.cos(th) * r, cz = Math.sin(th) * r;
        const wdt = (0.022 + 0.05 * t) * (1 - Math.pow(s / N, 3) * 0.7), tx = -Math.sin(th) * wdt, tz = Math.cos(th) * wdt;
        for (const side of [-1, 1]) {
          const x = cx + tx * side, z = cz + tz * side;
          const [wx, wy, wz] = carve(px, pz, x, z, S.height(x, z));
          vs.push(wx, wy + 0.008, wz); us.push(side * wdt * 3, t * S.foot(th) * 3);   // the crust's cells keep their shape
        }
        if (s) { const b = (s - 1) * 2; ids.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(vs, 3));
      fg.setAttribute('uv', new THREE.Float32BufferAttribute(us, 2));
      fg.setIndex(ids); fg.computeVertexNormals();
      const flow = new THREE.Mesh(fg, lavaM);
      flow.material.side = THREE.DoubleSide;
      g.add(flow);
    }
    g.userData.vent = new THREE.Vector3(px, H + 0.03, pz);
  }
  function scenery(terrain, rng, look = THEME_LOOK.classic) {
    const g = new THREE.Group();
    const pick = a => a[Math.floor(rng() * a.length)];
    if (terrain === 'forest') {
      for (const [x, z] of spots(rng, look.trees === 'palm' ? 9 : 13, 0.36, 0.7, look.trees === 'palm' ? 0.17 : 0.13)) {
        const s = 0.8 + rng() * 0.55, tree = new THREE.Group();
        if (look.trees === 'palm') {
          // a palm: a leaning, ringed trunk and a crown of drooping fronds
          const lean = 0.25 + rng() * 0.2;
          for (let k = 0; k < 4; k++) {
            const seg = mesh(geo('palmseg', () => new THREE.CylinderGeometry(0.012, 0.016, 0.06, 5)), mat(k % 2 ? '#8a6a44' : '#7a5c3a'), Math.sin(lean) * k * 0.055, 0.03 + k * 0.055, 0);
            seg.rotation.z = -lean; tree.add(seg);
          }
          const top = new THREE.Vector3(Math.sin(lean) * 0.22, 0.23, 0);
          for (let k = 0; k < 6; k++) {
            const f = mesh(geo('frond', () => new THREE.ConeGeometry(0.035, 0.17, 4).rotateZ(Math.PI / 2).translate(0.085, 0, 0).scale(1, 0.25, 1)),
              leaf(pick(['#3f8a2e', '#4d9a35', '#367a28']), 'palm'), top.x, top.y, top.z);
            f.rotation.set(0, k * Math.PI / 3 + rng() * 0.4, -0.45 - rng() * 0.2);
            tree.add(f);
          }
          tree.add(mesh(geo('coco', () => new THREE.IcosahedronGeometry(0.014, 0)), mat('#5a4022'), top.x, top.y - 0.012, 0.012));
        } else {
          tree.add(mesh(geo('trunk', () => new THREE.CylinderGeometry(0.016, 0.024, 0.08, 5)), mat('#5a3b22'), 0, 0.04, 0));
          if (look.trees === 'pine' || rng() < 0.75) {
            const c = pick(look.trees === 'pine' ? ['#24481f', '#1f3f22', '#2a4a2a', '#2d5a27'] : ['#2d5a27', '#356b2c', '#24481f', '#3d7432', '#2a5030']);
            const tall = look.trees === 'pine' ? 1.25 : 1;
            tree.add(mesh(geo('cone1', () => new THREE.ConeGeometry(0.085, 0.15, 7)), leaf(c, 'conifer'), 0, 0.13, 0));
            const top = mesh(geo('cone2', () => new THREE.ConeGeometry(0.065, 0.13, 7)), leaf(shade(c, 0.06), 'conifer'), 0, 0.21 * tall, 0);
            top.scale.y = tall; tree.add(top);
          } else {
            tree.add(mesh(geo('crown', () => new THREE.IcosahedronGeometry(0.075, 0)), leaf(pick(['#4c7d34', '#5b8a3a', '#3f6e2d']), 'broad'), 0, 0.14, 0));
          }
        }
        tree.scale.setScalar(s); tree.position.set(x, 0, z); tree.rotation.y = rng() * 6; tree.userData.sway = rng() * 6;
        g.add(tree);
      }
    } else if (terrain === 'pasture' && TT) {
      meadow(g, rng, pick);
    } else if (terrain === 'fields' && TT) {
      farmland(g, rng, pick);
    } else if (terrain === 'pasture') {
      for (const [x, z] of spots(rng, 4, 0.4, 0.68, 0.18)) {
        const bush = mesh(geo('bush', () => new THREE.IcosahedronGeometry(0.06, 0)), leaf(pick(['#5f9a35', '#4f8a2e']), 'broad'), x, 0.03, z);
        bush.scale.set(1.3, 0.7, 1.1); g.add(bush);
      }
      for (const [x, z] of spots(rng, 4, 0.38, 0.66, 0.16)) {
        const sheep = new THREE.Group();
        const body = mesh(geo('wool', () => new THREE.IcosahedronGeometry(0.045, 1)), mat('#f1ede2'), 0, 0.055, 0);
        body.scale.set(1.45, 1, 1.05); sheep.add(body);
        sheep.add(mesh(geo('head', () => new THREE.IcosahedronGeometry(0.022, 0)), mat('#2c2824'), 0.068, 0.07, 0));
        for (const [lx, lz] of [[0.035, 0.02], [0.035, -0.02], [-0.035, 0.02], [-0.035, -0.02]]) sheep.add(mesh(geo('leg', () => new THREE.CylinderGeometry(0.007, 0.007, 0.03, 4)), mat('#2c2824'), lx, 0.015, lz));
        sheep.position.set(x, 0, z); sheep.rotation.y = rng() * 6; sheep.userData.sheep = rng() * 6;
        g.add(sheep);
      }
      // a short fence
      const a = rng() * Math.PI * 2, fence = new THREE.Group();
      for (let k = 0; k < 4; k++) fence.add(mesh(geo('post', () => new THREE.BoxGeometry(0.014, 0.06, 0.014)), mat('#7a5634'), k * 0.07, 0.03, 0));
      fence.add(mesh(geo('rail', () => new THREE.BoxGeometry(0.22, 0.01, 0.01)), mat('#8a6440'), 0.105, 0.045, 0));
      fence.position.set(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55); fence.rotation.y = -a + Math.PI / 2;
      g.add(fence);
    } else if (terrain === 'fields') {
      const rows = new THREE.Group();
      for (let k = -5; k <= 5; k++) {
        const off = k * 0.11, L = Math.sqrt(Math.max(0, 0.7 * 0.7 - off * off));
        const inner = Math.abs(off) < 0.36 ? Math.sqrt(0.36 * 0.36 - off * off) : 0;
        const segs = inner ? [[-L, -inner], [inner, L]] : [[-L, L]];
        for (const [x0, x1] of segs) {
          if (x1 - x0 < 0.05) continue;
          const row = mesh(new THREE.BoxGeometry(x1 - x0, 0.035, 0.05), leaf(pick(['#d9b443', '#cfa63a', '#e0bd52']), 'crop'), (x0 + x1) / 2, 0.018, off);
          rows.add(row);
        }
      }
      rows.rotation.y = rng() * Math.PI;
      g.add(rows);
      for (const [x, z] of spots(rng, 2, 0.45, 0.62, 0.3)) {
        const stack = new THREE.Group();
        stack.add(mesh(geo('hay', () => new THREE.CylinderGeometry(0.05, 0.06, 0.06, 8)), mat('#c99a3c'), 0, 0.05, 0));
        stack.add(mesh(geo('haytop', () => new THREE.ConeGeometry(0.055, 0.06, 8)), mat('#d6a948'), 0, 0.11, 0));
        stack.position.set(x, 0, z); g.add(stack);
      }
    } else if (terrain === 'hills') {
      for (const [x, z] of spots(rng, 4, 0.42, 0.62, 0.3)) {
        const m = mesh(geo('mound', () => new THREE.IcosahedronGeometry(0.17, 1)), mat(pick(['#a65a35', '#b8693d', '#93502e'])), x, 0, z);
        m.scale.set(1, 0.42, 0.9); m.rotation.y = rng() * 6; g.add(m);
      }
      const [kx, kz] = spots(rng, 1, 0.45, 0.6, 0)[0];
      const kiln = new THREE.Group();
      kiln.add(mesh(geo('kiln', () => new THREE.CylinderGeometry(0.06, 0.075, 0.11, 8)), mat('#8a3f28'), 0, 0.055, 0));
      kiln.add(mesh(geo('kilntop', () => new THREE.CylinderGeometry(0.02, 0.06, 0.05, 8)), mat('#6d3020'), 0, 0.135, 0));
      for (let k = 0; k < 6; k++) kiln.add(mesh(geo('brick', () => new THREE.BoxGeometry(0.04, 0.02, 0.02)), mat('#b4472c'), 0.1 + (k % 3) * 0.045 - (k > 2 ? 0.02 : 0), 0.01 + (k > 2 ? 0.02 : 0), 0.02));
      kiln.position.set(kx, 0, kz); kiln.rotation.y = rng() * 6;
      g.add(kiln);
    } else if (terrain === 'mountains' && TT) {
      const pts = spots(rng, 3, 0.47, 0.6, 0.34);
      if (look.lava) {                             // a volcano and a lesser dark peak beside it
        const [vx, vz] = pts[0];
        peak(g, rng, vx, vz, 0.52, 0.5 + rng() * 0.06, { volcano: true, dark: true });
        if (pts[1]) peak(g, rng, pts[1][0], pts[1][1], 0.24, 0.28 + rng() * 0.08, { dark: true });
      } else {
        pts.forEach(([x, z], n) => peak(g, rng, x, z, n ? 0.25 + rng() * 0.05 : 0.33, n ? 0.32 + rng() * 0.12 : 0.55 + rng() * 0.1, {}));
      }
      for (const [x, z] of spots(rng, 5, 0.36, 0.74, 0.1)) {
        const s = mesh(geo('rock', () => new THREE.DodecahedronGeometry(0.035, 0)), mat(look.lava ? '#3e3936' : '#7a766f'), x, 0.012, z);
        s.scale.set(0.6 + rng() * 0.8, 0.5 + rng() * 0.5, 0.6 + rng() * 0.8); s.rotation.y = rng() * 6; g.add(s);
      }
    } else if (terrain === 'mountains') {
      const volcano = look.lava ? Math.floor(rng() * 4) : -1;
      spots(rng, 4, 0.42, 0.62, 0.26).forEach(([x, z], n) => {
        const fire = n === volcano;
        const h = (fire ? 0.5 : 0.3 + rng() * 0.28), r = 0.17 + rng() * 0.08;
        const cg = new THREE.ConeGeometry(r, h, 6, 2);
        const pos = cg.attributes.position;
        for (let k = 0; k < pos.count; k++) if (pos.getY(k) < h / 2 - 0.001) { pos.setX(k, pos.getX(k) * (0.85 + rng() * 0.3)); pos.setZ(k, pos.getZ(k) * (0.85 + rng() * 0.3)); }
        cg.computeVertexNormals();
        const rock = look.lava ? ['#4a4440', '#3e3936', '#55504a'] : ['#76736f', '#6a6764', '#827e78'];
        const peak = mesh(cg, mat(pick(rock)), x, h / 2, z);
        peak.rotation.y = rng() * 6; g.add(peak);
        if (fire) {
          // a glowing crater at the top, and a thread of smoke rising from it
          const glow = mesh(new THREE.ConeGeometry(r * 0.3, h * 0.16, 6), mat('#ff6a2a', { emissive: '#ff4a10', emissiveIntensity: 1.6, roughness: 0.4 }), x, h * 0.93, z, false);
          glow.rotation.x = Math.PI; g.add(glow);
          g.userData.vent = new THREE.Vector3(x, h + 0.02, z);
        } else {
          const cap = mesh(new THREE.ConeGeometry(r * 0.38, h * 0.34, 6), mat(look.lava ? '#8a8580' : '#f3f3f0'), x, h * 0.85, z);
          cap.rotation.y = peak.rotation.y; g.add(cap);
        }
      });
      for (const [x, z] of spots(rng, 4, 0.36, 0.7, 0.1)) g.add(mesh(geo('rock', () => new THREE.DodecahedronGeometry(0.035, 0)), mat('#6f6b66'), x, 0.015, z));
    } else if (terrain === 'desert') {
      for (const [x, z] of spots(rng, 3, 0.42, 0.62, 0.3)) {
        const d = mesh(geo('dune', () => new THREE.IcosahedronGeometry(0.18, 1)), mat('#d7bb80'), x, -0.01, z);
        d.scale.set(1.4, 0.24, 0.8); d.rotation.y = rng() * 6; g.add(d);
      }
      for (const [x, z] of spots(rng, 3, 0.4, 0.68, 0.18)) {
        const c = new THREE.Group();
        c.add(mesh(geo('cactus', () => new THREE.CylinderGeometry(0.018, 0.02, 0.12, 6)), mat('#4f7a3a'), 0, 0.06, 0));
        const arm = mesh(geo('arm', () => new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6)), mat('#4f7a3a'), 0.025, 0.08, 0);
        c.add(arm);
        c.position.set(x, 0, z); c.rotation.y = rng() * 6; g.add(c);
      }
      for (const [x, z] of spots(rng, 3, 0.36, 0.7, 0.1)) g.add(mesh(geo('rock', () => new THREE.DodecahedronGeometry(0.035, 0)), mat('#a08460'), x, 0.012, z));
    }
    return g;
  }

  function harbor(hb) {
    const e = GEO.edges[hb.edge], land = GEO.hexes[e.hexes[0]];
    let nx = e.x - land.x, nz = e.z - land.z; const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
    const dx = e.x + nx * 0.68, dz = e.z + nz * 0.68;
    const g = new THREE.Group();
    const plank = mat('#8d6b46'), dark = mat('#5d4329');
    for (const v of [GEO.verts[e.a], GEO.verts[e.b]]) {
      const len = Math.hypot(dx - v.x, dz - v.z);
      const p = mesh(new THREE.BoxGeometry(len, 0.022, 0.07), plank, (v.x + dx) / 2, 0.075, (v.z + dz) / 2);
      p.rotation.y = -Math.atan2(dz - v.z, dx - v.x);
      g.add(p);
      for (const t of [0.3, 0.7]) g.add(mesh(geo('pile', () => new THREE.CylinderGeometry(0.014, 0.014, 0.1, 5)), dark, v.x + (dx - v.x) * t, 0.05, v.z + (dz - v.z) * t));
    }
    g.add(mesh(geo('dock', () => new THREE.CylinderGeometry(0.25, 0.27, 0.06, 18)), plank, dx, 0.07, dz));
    const tok = mesh(geo('htok', () => new THREE.CylinderGeometry(0.2, 0.2, 0.03, 36)), [mat('#cdb487', { flatShading: false }), new THREE.MeshStandardMaterial({ map: harborTex(hb.type), roughness: 0.7 }), mat('#cdb487')], dx, 0.115, dz);
    tok.rotation.y = Math.PI / 2;
    g.add(tok);
    return g;
  }

  // ------------------------------------------------------------ pieces
  function pieceMats(color, ghost) {
    const o = ghost ? { transparent: true, opacity: 0.6, depthWrite: false } : {};
    return {
      body: mat(color, { roughness: 0.5, ...o }),
      roof: mat(shade(color, -0.3), { roughness: 0.55, ...o }),
      trim: mat(shade(color, -0.5), { roughness: 0.6, ...o }),
    };
  }
  function roofGeo(w, h, d) {
    const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g;
  }
  // The pieces modelled in Blender (pieces.js, made by tools/pieces.py). Each part names its
  // material slot: body, roof and trim take the player's colour, the rest are the Bandit's own.
  const modelGeo = new Map();
  function modelPart(kind, i, part) {
    const key = kind + i;
    if (!modelGeo.has(key)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(part.p, 3));
      g.setIndex(part.i);
      g.computeVertexNormals();
      modelGeo.set(key, g);
    }
    return modelGeo.get(key);
  }
  function modelPiece(kind, color, ghost) {
    const parts = typeof PIECE_MODELS !== 'undefined' && PIECE_MODELS[kind];
    if (!parts) return null;
    const m = pieceMats(color || '#888', ghost), g = new THREE.Group();
    const o = ghost ? { transparent: true, opacity: 0.6, depthWrite: false } : {};
    const own = {
      dark: () => mat('#2b2724', { roughness: 0.6, flatShading: false, ...o }),
      shade: () => mat('#141110', { roughness: 0.9, flatShading: false, ...o }),
      eye: () => mat('#ffcf6a', { emissive: '#ffb53d', emissiveIntensity: 1.4, flatShading: false, ...o }),
    };
    parts.forEach((part, i) => {
      const material = m[part.m] || (own[part.m] ? own[part.m]() : m.body);
      g.add(mesh(modelPart(kind, i, part), material, 0, 0, 0, !ghost && part.m !== 'eye'));
    });
    return g;
  }
  function makePiece(kind, color, ghost) {
    const model = modelPiece(kind, color, ghost);
    if (model) return model;
    const m = pieceMats(color, ghost), g = new THREE.Group();
    const sh = !ghost;
    if (kind === 'road') {
      g.add(mesh(geo('road', () => new THREE.BoxGeometry(0.6, 0.085, 0.13)), m.body, 0, 0.0425, 0, sh));
    } else if (kind === 'village') {
      g.add(mesh(geo('vbody', () => new THREE.BoxGeometry(0.17, 0.12, 0.15)), m.body, 0, 0.06, 0, sh));
      const roof = mesh(geo('vroof', () => roofGeo(0.21, 0.1, 0.18)), m.roof, 0, 0.12, 0, sh);
      roof.rotation.y = Math.PI / 2; g.add(roof);
      g.add(mesh(geo('chim', () => new THREE.BoxGeometry(0.03, 0.07, 0.03)), m.trim, 0.05, 0.19, 0.04, sh));
      g.add(mesh(geo('door', () => new THREE.BoxGeometry(0.04, 0.06, 0.005)), m.trim, 0, 0.03, 0.077, false));
    } else if (kind === 'town') {
      g.add(mesh(geo('hall', () => new THREE.BoxGeometry(0.26, 0.12, 0.16)), m.body, -0.03, 0.06, 0, sh));
      g.add(mesh(geo('hroof', () => roofGeo(0.2, 0.09, 0.29)), m.roof, -0.03, 0.12, 0, sh).rotateY(Math.PI / 2));
      g.add(mesh(geo('chim', () => new THREE.BoxGeometry(0.03, 0.07, 0.03)), m.trim, -0.1, 0.17, 0.045, sh));
      g.add(mesh(geo('tower', () => new THREE.BoxGeometry(0.12, 0.27, 0.12)), m.body, 0.11, 0.135, 0, sh));
      const spire = mesh(geo('spire', () => new THREE.ConeGeometry(0.095, 0.13, 4)), m.roof, 0.11, 0.335, 0, sh);
      spire.rotation.y = Math.PI / 4; g.add(spire);
      g.add(mesh(geo('pole', () => new THREE.CylinderGeometry(0.005, 0.005, 0.09, 4)), m.trim, 0.11, 0.44, 0, false));
      g.add(mesh(geo('flag', () => new THREE.BoxGeometry(0.05, 0.03, 0.004)), m.body, 0.137, 0.465, 0, false));
      for (const z of [-0.081, 0.081]) g.add(mesh(geo('win', () => new THREE.BoxGeometry(0.03, 0.04, 0.004)), m.trim, 0.11, 0.2, z, false));
    } else if (kind === 'bandit') {
      const dm = mat('#2b2724', { roughness: 0.6, flatShading: false, ...(ghost ? { transparent: true, opacity: 0.6 } : {}) });
      const pts = [[0, 0], [0.12, 0], [0.12, 0.025], [0.095, 0.045], [0.09, 0.13], [0.075, 0.25], [0.07, 0.3], [0.088, 0.33], [0.055, 0.37], [0, 0.375]].map(([x, y]) => new THREE.Vector2(x, y));
      g.add(mesh(geo('bandit', () => new THREE.LatheGeometry(pts, 20)), dm, 0, 0, 0, sh));
      g.add(mesh(geo('bhead', () => new THREE.SphereGeometry(0.062, 16, 12)), dm, 0, 0.43, 0, sh));
    }
    return g;
  }
  const PIECE_SCALE = { village: 1.6, town: 1.55, bandit: 1.25 };
  function sized(obj, kind) { if (PIECE_SCALE[kind]) obj.scale.setScalar(PIECE_SCALE[kind]); return obj; }
  function placeAt(obj, t) {
    if (t.type === 'v') { const v = GEO.verts[t.id]; obj.position.set(v.x, TOP, v.z); }
    else if (t.type === 'e') {
      const e = GEO.edges[t.id], a = GEO.verts[e.a], b = GEO.verts[e.b];
      obj.position.set(e.x, TOP, e.z);
      obj.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    } else { const h = GEO.hexes[t.id]; obj.position.set(h.x, TOP, h.z - 0.42); }
    return obj;
  }

  // Pieces that are new since the last look drop onto the board with a little bounce (the Bandit
  // stomps). The first look at a game shows everything in place.
  let seenPieces = null, seenSeed = null;
  const drops = new Map();                         // piece key -> start time of its drop
  const CHIMNEY = { village: new THREE.Vector3(0.05, 0.245, 0.035), town: new THREE.Vector3(-0.13, 0.26, 0.04) };
  function syncPieces() {
    if (!api.ok || !S) return;
    const key = JSON.stringify([S.buildings, S.roads, S.bandit, S.players.map(p => p.color)]);
    if (key === piecesKey) return;
    piecesKey = key;
    pieceGroup.clear();
    life.chimneys = [];
    const now = performance.now(), fresh = S.seed === seenSeed && seenPieces, seen = new Set();
    const add = (obj, k) => {
      seen.add(k);
      obj.userData.baseY = obj.position.y;
      if (fresh && !seenPieces.has(k) && !drops.has(k)) drops.set(k, now);
      if (drops.has(k)) obj.userData.drop = { t0: drops.get(k), heavy: k[0] === 'b' };
      pieceGroup.add(obj);
      return obj;
    };
    for (const [e, o] of Object.entries(S.roads)) add(placeAt(makePiece('road', S.players[o].color), { type: 'e', id: +e }), 'e' + e);
    for (const [v, b] of Object.entries(S.buildings)) {
      const p = placeAt(sized(makePiece(b.kind, S.players[b.owner].color), b.kind), { type: 'v', id: +v });
      p.rotation.y = ((+v * 37) % 6) * Math.PI / 3 + 0.3;
      add(p, 'v' + v + b.kind);
      p.updateMatrixWorld(true);
      life.chimneys.push({ at: CHIMNEY[b.kind].clone().applyMatrix4(p.matrixWorld), next: now + Math.random() * 1500 });
    }
    add(placeAt(sized(makePiece('bandit'), 'bandit'), { type: 'h', id: S.bandit }), 'b' + S.bandit);
    seenPieces = seen; seenSeed = S.seed;
  }

  // ------------------------------------------------------------ a living world
  // Waves glinting, surf at the shore, trees in the wind, cloud shadows drifting over the island,
  // gulls, boats sailing round, smoke from the chimneys. All of it light enough for a phone.
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const life = { foam: [], sway: [], sheep: [], mills: [], chimneys: [], vents: [], snow: null, clouds: null, gulls: [], boats: [], smoke: [], rings: [], cloudTex: null, shake: 0 };
  let smokeTex = null;
  function softDot(size, inner, outer) {
    return canvasTex(size, (g, s) => {
      const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grd.addColorStop(0, inner); grd.addColorStop(1, outer);
      g.fillStyle = grd; g.fillRect(0, 0, s, s);
    });
  }
  function buildLife() {
    // cloud shadows: soft grey patches on a see-through layer that darkens what lies under it
    life.cloudTex = canvasTex(512, (g, s) => {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
      const rng = mulberry(5);
      for (let c = 0; c < 4; c++) {
        const cx = rng() * s, cy = rng() * s;
        for (let k = 0; k < 7; k++) {
          const x = cx + (rng() - 0.5) * 120, y = cy + (rng() - 0.5) * 70, r = 40 + rng() * 55;
          for (const [ox, oy] of [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]]) {   // wrap so the pattern tiles
            const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
            grd.addColorStop(0, 'rgba(150,150,165,0.55)'); grd.addColorStop(1, 'rgba(150,150,165,0)');
            g.fillStyle = grd; g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill();
          }
        }
      }
    }, 1);
    life.cloudTex.repeat.set(0.75, 0.75);
    const clouds = new THREE.Mesh(new THREE.CircleGeometry(FRAME_IN, 6), new THREE.MeshBasicMaterial({
      map: life.cloudTex, blending: THREE.MultiplyBlending, premultipliedAlpha: true, transparent: true, depthWrite: false, toneMapped: false,
    }));
    clouds.rotation.x = -Math.PI / 2;
    clouds.position.y = TOP + 0.004;
    clouds.renderOrder = -1;                       // before the glowing marks, so they stay bright
    life.clouds = clouds;
    trayGroup.add(clouds);

    // gulls circling over the sea
    const wingGeo = new THREE.BoxGeometry(0.16, 0.006, 0.05); wingGeo.translate(0.08, 0, 0);
    for (let k = 0; k < 3; k++) {
      const gull = new THREE.Group(), white = mat('#f4f1ea'), tip = mat('#4a4a4e');
      gull.add(mesh(geo('gullbody', () => new THREE.ConeGeometry(0.025, 0.13, 5).rotateX(Math.PI / 2)), white));
      const L = mesh(wingGeo, white), R = mesh(wingGeo, white);
      R.rotation.y = Math.PI;
      L.add(mesh(geo('gulltip', () => new THREE.BoxGeometry(0.04, 0.007, 0.05).translate(0.16, 0, 0)), tip));
      R.add(mesh(geo('gulltip', () => null), tip));
      gull.add(L, R);
      gull.userData = { L, R, r: 3 + k * 1.3, h: 1.4 + k * 0.35, speed: (0.16 + k * 0.05) * (k % 2 ? -1 : 1), a: k * 2.1, flap: k };
      scene.add(gull); life.gulls.push(gull);
    }

    // two small sailing boats on the open water between the island and the frame
    for (let k = 0; k < 2; k++) {
      const boat = new THREE.Group();
      const hullShape = new THREE.Shape();
      hullShape.moveTo(-0.16, 0); hullShape.lineTo(0.12, 0); hullShape.lineTo(0.2, 0.05); hullShape.lineTo(-0.18, 0.05); hullShape.closePath();
      const hull = mesh(geo('hull', () => new THREE.ExtrudeGeometry(hullShape, { depth: 0.09, bevelEnabled: false }).translate(0, -0.015, -0.045)), mat('#6b4a2c'));
      boat.add(hull);
      boat.add(mesh(geo('mast', () => new THREE.CylinderGeometry(0.006, 0.006, 0.3, 5)), mat('#4a3420'), 0, 0.18, 0));
      const sail = new THREE.Shape(); sail.moveTo(0, 0); sail.lineTo(0.15, 0); sail.lineTo(0, 0.24); sail.closePath();
      const sm = mesh(geo('sail', () => new THREE.ShapeGeometry(sail)), mat(k ? '#efe4cf' : '#e9d2b0', { side: THREE.DoubleSide }), 0.01, 0.07, 0);
      boat.add(sm);
      boat.userData = { a: k * Math.PI + 0.6, r: 5.45, speed: 0.045 * (k ? -1 : 1), bob: k * 1.7 };
      scene.add(boat); life.boats.push(boat);
    }
    smokeTex = softDot(64, 'rgba(235,232,226,1)', 'rgba(235,232,226,0)');
  }

  function puff(at) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, depthWrite: false, opacity: 0 }));
    sp.position.copy(at);
    sp.scale.setScalar(0.06);
    sp.userData = { t0: performance.now(), x: at.x, y: at.y, z: at.z, dx: (Math.random() - 0.3) * 0.08 };
    fxGroup.add(sp); life.smoke.push(sp);
  }
  function dustRing(x, z, big) {
    const m = new THREE.Mesh(geo('dust', () => new THREE.RingGeometry(0.08, 0.13, 28).rotateX(-Math.PI / 2)),
      new THREE.MeshBasicMaterial({ color: big ? '#e8dcc4' : '#f4ead6', transparent: true, opacity: 0.7, depthWrite: false }));
    m.position.set(x, TOP + 0.006, z);
    m.userData = { t0: performance.now(), big };
    fxGroup.add(m); life.rings.push(m);
  }

  // the camera sweeps in over the island when a game is first shown
  let introAnim = null;
  function intro() {
    if (reduceMotion) return;
    introAnim = { t0: performance.now(), dur: 2600, from: { theta: -1.1, phi: 0.36, zoom: 1.75 }, to: { theta: 0, phi: 0.88, zoom: 1 } };
  }
  function stopIntro() { introAnim = null; }

  function stepLife(now, dt) {
    const t = now / 1000;
    const waves = wCur.waves, wind = wCur.wind, bad = Math.min(1, Math.max(0, (waves - 1.3) / 1.5));   // bad: how stormy
    if (glintTex) { glintTex.offset.x -= dt * 0.017 * waves; glintTex.offset.y += dt * 0.011 * waves; }
    if (life.cloudTex) { life.cloudTex.offset.x += dt * 0.006; life.cloudTex.offset.y += dt * 0.0025; }
    life.foam.forEach((f, k) => { f.material.opacity = Math.min(0.6, (0.16 + 0.3 * Math.max(0, Math.sin(t * (1.15 + bad) + k * Math.PI))) * (0.7 + 0.3 * waves)); });
    for (const tr of life.sway) {
      const p = tr.userData.sway;
      tr.rotation.z = (Math.sin(t * (1.7 + bad) + p) * 0.045 + Math.sin(t * 0.6 + p * 2) * 0.02) * wind + bad * 0.05;
      tr.rotation.x = Math.sin(t * 1.3 + p * 1.5) * 0.03 * wind;
    }
    for (const sh of life.sheep) sh.rotation.y += Math.sin(t * 0.35 + sh.userData.sheep) * 0.0025;
    for (const g of life.gulls) {
      const u = g.userData;
      u.a += u.speed * dt;
      const away = Math.min(1, bad + wCur.rain * 0.6 + wCur.flakes * 0.7);   // gulls head off in bad weather
      const x = Math.cos(u.a) * u.r * boardScale * (1 + away * 2), z = Math.sin(u.a) * u.r * boardScale * (1 + away * 2);
      g.position.set(x, u.h + Math.sin(t * 0.8 + u.flap) * 0.12 + away * 4, z);
      g.visible = away < 0.95;
      g.rotation.set(0, -u.a + (u.speed > 0 ? 0 : Math.PI), u.speed > 0 ? -0.25 : 0.25);
      const flap = Math.sin(t * 6 + u.flap * 2) * (Math.sin(t * 0.5 + u.flap) > -0.3 ? 0.55 : 0.08);   // flap, then glide
      u.L.rotation.z = flap; u.R.rotation.z = flap;
    }
    for (const b of life.boats) {
      const u = b.userData;
      u.a += u.speed * dt;
      // in a storm the boats are safe in harbour: they slip away under the waves until it passes
      b.position.set(Math.cos(u.a) * u.r * boardScale, SEA_Y + 0.012 + Math.sin(t * 1.6 * waves + u.bob) * 0.008 * waves - bad * 0.45, Math.sin(u.a) * u.r * boardScale);
      b.visible = bad < 0.98;
      b.rotation.set(Math.sin(t * 1.3 * waves + u.bob) * 0.06 * waves, -u.a + (u.speed > 0 ? -Math.PI / 2 : Math.PI / 2), Math.sin(t * 1.1 + u.bob) * 0.04);
    }
    // chimney smoke
    for (const c of life.chimneys.concat(life.vents)) if (now > c.next) { c.next = now + 1300 + Math.random() * 900; if (!document.hidden && life.smoke.length < 90) puff(c.at); }
    life.smoke = life.smoke.filter(sp => {
      const u = sp.userData, k = (now - u.t0) / 2800;
      if (k >= 1) { fxGroup.remove(sp); sp.material.dispose(); return false; }
      sp.position.set(u.x + u.dx * k + Math.sin(k * 5 + u.x) * 0.02, u.y + k * 0.55, u.z + k * 0.05);
      sp.scale.setScalar(0.05 + k * 0.17);
      sp.material.opacity = (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85) * 0.34;
      return true;
    });
    // pieces dropping in
    for (const p of pieceGroup.children) {
      const d = p.userData.drop;
      if (!d) continue;
      const dur = d.heavy ? 700 : 560, fall = d.heavy ? 0.32 : 0.55, k = (now - d.t0) / dur;
      const base = p.userData.baseY, s = p.userData.scale0 || (p.userData.scale0 = p.scale.x);
      if (k >= 1) {
        p.position.y = base; p.scale.setScalar(s); delete p.userData.drop;
        continue;
      }
      if (k < fall) {
        const f = k / fall;
        p.position.y = base + (d.heavy ? 1.6 : 1) * (1 - f * f);
        p.scale.set(s * 0.96, s * 1.06, s * 0.96);
      } else {
        if (!d.landed) {
          d.landed = true;
          dustRing(p.position.x, p.position.z, d.heavy);
          if (d.heavy && !reduceMotion) life.shake = 0.28;
        }
        const f = (k - fall) / (1 - fall);
        p.position.y = base + Math.abs(Math.sin(f * Math.PI * 2)) * (1 - f) * (d.heavy ? 0.03 : 0.07);
        const sq = Math.sin(Math.min(1, f * 3) * Math.PI) * (1 - f) * (d.heavy ? 0.22 : 0.14);
        p.scale.set(s * (1 + sq), s * (1 - sq), s * (1 + sq));
      }
    }
    for (const [k, t0] of drops) if (now - t0 > 900) drops.delete(k);
    life.rings = life.rings.filter(m => {
      const k = (now - m.userData.t0) / (m.userData.big ? 750 : 520);
      if (k >= 1) { fxGroup.remove(m); m.material.dispose(); return false; }
      m.scale.setScalar(1 + k * (m.userData.big ? 4.5 : 2.6));
      m.material.opacity = 0.7 * (1 - k);
      return true;
    });
    // the camera
    if (introAnim) {
      const k = Math.min(1, (now - introAnim.t0) / introAnim.dur), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const { from: a, to: b } = introAnim;
      view.theta = a.theta + (b.theta - a.theta) * e; view.phi = a.phi + (b.phi - a.phi) * e; view.zoom = a.zoom + (b.zoom - a.zoom) * e;
      if (k >= 1) introAnim = null;
      updateCamera();
    } else if (api.celebrating && !reduceMotion) {
      view.theta += dt * 0.07;
      updateCamera();
    }
    if (life.shake > 0) {
      life.shake = Math.max(0, life.shake - dt);
      const a = life.shake * 0.12;
      updateCamera();
      camera.position.x += (Math.random() - 0.5) * a; camera.position.y += (Math.random() - 0.5) * a;
    }
  }

  // ------------------------------------------------------------ themes, seasons and weather
  // The island's theme sets the sea, sand and trees. The season tints the land and the leaves and
  // brings snow; the weather dims the sun, brings rain, snow, fog or a storm with lightning.
  // Changes fade in over a couple of seconds.
  const THEME_LOOK = {
    classic:  { water: ['#2d6f93', '#245f80', '#3a82a6', '#2a6889'], sand: '#d9c592', side: '#ffffff', foam: '#f4fbff', trees: 'mixed', snow: true },
    tropical: { water: ['#1f9fb2', '#188a9c', '#3cbccb', '#26a8b8'], sand: '#f3e7c4', side: '#fff0d8', foam: '#ffffff', trees: 'palm', snow: false },
    northern: { water: ['#2b566a', '#224a5c', '#36667c', '#2c5c70'], sand: '#aaa597', side: '#bdb8b4', foam: '#e6f0f4', trees: 'pine', snow: true },
    volcanic: { water: ['#22485f', '#1c3c50', '#2c5872', '#244d65'], sand: '#4a4440', side: '#6e625c', foam: '#dfe8ec', trees: 'mixed', snow: true, lava: true },
  };
  const SEASON_LOOK = {
    spring: { sun: '#fff0d8', sunI: 2.75, hemi: '#f2f0dc', hemiI: 0.9, tint: { forest: '#eaffe0', pasture: '#e4ffd0', fields: '#a8dc78', hills: '#f4ffe8' }, broad: ['#7cc04a', 0.35], conifer: null, crop: ['#86bf52', 0.7], snow: 0 },
    summer: { sun: '#ffd7a3', sunI: 2.85, hemi: '#ffe6c4', hemiI: 0.85, tint: {}, broad: null, conifer: null, snow: 0 },
    autumn: { sun: '#ffbe7a', sunI: 2.6, hemi: '#ffd8ac', hemiI: 0.82, tint: { forest: '#f0d8b0', pasture: '#f2dc9c', hills: '#fff0e0' }, broad: 'autumn', conifer: null, flower: ['#d8c08a', 0.6], snow: 0 },
    winter: { sun: '#e6eeff', sunI: 2.35, hemi: '#dde8f6', hemiI: 0.95, tint: { forest: '#c4cfd6', pasture: '#c8d2c8', fields: '#a49484', hills: '#cfc6c2', mountains: '#dde2ea', desert: '#ece6dc' }, broad: ['#6e5a46', 0.75], conifer: ['#e4ecf2', 0.35], crop: ['#d8d6d0', 0.8], flower: ['#dfe4e6', 0.9], snow: 1 },
  };
  const AUTUMN = ['#c9622a', '#d98c2b', '#b8452a', '#e0b040', '#a86a2a'];
  const WEATHER_LOOK = {
    clear: { sun: 1, hemi: 1, grey: 0, rain: 0, flakes: 0, fog: 0, wind: 1, waves: 1 },
    rain:  { sun: 0.42, hemi: 0.85, grey: 0.5, rain: 0.6, flakes: 0, fog: 0, wind: 1.6, waves: 1.6 },
    storm: { sun: 0.26, hemi: 0.66, grey: 0.65, rain: 1, flakes: 0, fog: 0, wind: 2.8, waves: 3 },
    fog:   { sun: 0.55, hemi: 1.0, grey: 0.45, rain: 0, flakes: 0, fog: 1, wind: 0.6, waves: 0.7 },
    snow:  { sun: 0.6, hemi: 1.0, grey: 0.35, rain: 0, flakes: 1, fog: 0, wind: 0.8, waves: 0.9 },
  };
  const GREY = new THREE.Color('#c0c8d4');
  let world = { theme: 'classic', season: 'summer', weather: 'clear' }, worldKey = '', worldSnap = true;
  // where the look is now (cur) and where it is heading (to)
  const mk = () => ({ sunC: new THREE.Color('#ffd7a3'), hemiC: new THREE.Color('#ffe6c4'), sunI: 2.85, hemiI: 0.85, snow: 0, rain: 0, flakes: 0, fog: 0, wind: 1, waves: 1, grey: 0 });
  const wCur = mk(), wTo = mk();
  const tintTo = {};                               // terrain -> colour its texture is multiplied by
  const leaves = new Map();                        // leaf material -> { kind, base colour, target colour }
  let bolt = 0, nextBolt = 0;

  function leaf(color, kind) {
    const m = mat(color);
    if (!leaves.has(m)) leaves.set(m, { kind, base: new THREE.Color(color), to: new THREE.Color(color) });
    return m;
  }
  let snowMaterial = null;
  function snowMat() {
    if (!snowMaterial) {
      const tex = canvasTex(256, (g, s) => {
        const rng = mulberry(31);
        g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, s, s);   // grey = thin snow, white = deep (an alpha map reads brightness)
        speckle(g, s, ['#ffffff'], 260, 6, 22, 0.9, rng);
        speckle(g, s, ['#ffffff'], 900, 1, 4, 1, rng);
      }, 1);
      tex.colorSpace = THREE.NoColorSpace;
      snowMaterial = new THREE.MeshStandardMaterial({ color: '#f6f9ff', alphaMap: tex, transparent: true, opacity: 0, roughness: 0.9, depthWrite: false });
    }
    return snowMaterial;
  }
  function applyTheme(theme) {
    const look = THEME_LOOK[theme];
    if (applyTheme.cur === theme) return;
    applyTheme.cur = theme;
    paintWater(waterTex.image.getContext('2d'), waterTex.image.width, look.water);
    waterTex.needsUpdate = true;
    if (!shoreMat) shoreMat = new THREE.MeshStandardMaterial({ color: look.sand, roughness: 1 });
    shoreMat.color.set(look.sand);
    terrainMats().side.color.set(look.side);
  }

  // the page tells us the theme, season and weather on every redraw
  function setWorld(w) {
    if (!api.ok) return;
    const key = JSON.stringify(w);
    if (key === worldKey && !worldSnap) return;
    worldKey = key; world = w;
    const look = THEME_LOOK[w.theme] || THEME_LOOK.classic;
    const sl = !look.snow && w.season === 'winter' ? SEASON_LOOK.spring : SEASON_LOOK[w.season] || SEASON_LOOK.summer;
    const wl = WEATHER_LOOK[w.weather] || WEATHER_LOOK.clear;
    wTo.sunC.set(sl.sun).lerp(GREY, wl.grey); wTo.hemiC.set(sl.hemi).lerp(GREY, wl.grey * 0.6);
    wTo.sunI = sl.sunI * wl.sun; wTo.hemiI = sl.hemiI * wl.hemi;
    wTo.snow = look.snow ? sl.snow : 0;
    Object.assign(wTo, { rain: reduceMotion ? 0 : wl.rain, flakes: reduceMotion ? 0 : wl.flakes, fog: wl.fog, wind: wl.wind, waves: wl.waves, grey: wl.grey });
    for (const t of Object.keys(TERRAIN)) tintTo[t] = new THREE.Color(sl.tint[t] || '#ffffff');
    let n = 0;
    for (const [, L] of leaves) {
      const rule = sl[L.kind] || null;
      L.to.copy(L.base);
      if (rule === 'autumn') L.to.lerp(new THREE.Color(AUTUMN[n++ % AUTUMN.length]), 0.8);
      else if (rule) L.to.lerp(new THREE.Color(rule[0]), rule[1]);
    }
  }

  // rain streaks, snowflakes and drifting fog banks
  const RAIN_N = 900, FLAKE_N = 650, FOG_N = 13;
  let rain, flakes, fogBanks = [];
  function buildWeather() {
    const rp = new Float32Array(RAIN_N * 6);
    rain = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#c8d8ec', transparent: true, opacity: 0.4, depthWrite: false }));
    rain.geometry.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rain.frustumCulled = false;
    for (let i = 0; i < RAIN_N; i++) dropAt(rp, i, Math.random() * 5);
    rain.geometry.setDrawRange(0, 0);
    scene.add(rain);
    const fp = new Float32Array(FLAKE_N * 3);
    for (let i = 0; i < FLAKE_N; i++) { const [x, z] = randXZ(); fp.set([x, TOP + Math.random() * 4, z], i * 3); }
    flakes = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ map: softDot(32, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)'), size: 0.075, transparent: true, opacity: 0, depthWrite: false }));
    flakes.geometry.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    flakes.frustumCulled = false;
    flakes.geometry.setDrawRange(0, 0);
    scene.add(flakes);
    const fogTex = softDot(128, 'rgba(236,240,244,1)', 'rgba(236,240,244,0)');
    for (let k = 0; k < FOG_N; k++) {
      const m = new THREE.Mesh(geo('fogbank', () => new THREE.PlaneGeometry(6.5, 4.5).rotateX(-Math.PI / 2)), new THREE.MeshBasicMaterial({ map: fogTex, transparent: true, opacity: 0, depthWrite: false }));
      m.userData = { x: (Math.random() - 0.5) * 14, z: (Math.random() - 0.5) * 11, y: 0.25 + Math.random() * 0.5, v: 0.12 + Math.random() * 0.12 };
      m.visible = false;
      scene.add(m); fogBanks.push(m);
    }
  }
  function randXZ() { const R = FRAME_IN * boardScale * 1.05, a = Math.random() * Math.PI * 2, r = R * Math.sqrt(Math.random()); return [Math.cos(a) * r, Math.sin(a) * r]; }
  function dropAt(arr, i, y) {
    const [x, z] = randXZ();
    arr.set([x, TOP + y, z, x - 0.04, TOP + y + 0.24, z], i * 6);
  }

  function stepWorld(now, dt) {
    if (!rain) return;
    const f = worldSnap ? 1 : 1 - Math.exp(-dt * 1.4);
    worldSnap = false;
    wCur.sunC.lerp(wTo.sunC, f); wCur.hemiC.lerp(wTo.hemiC, f);
    for (const k of ['sunI', 'hemiI', 'snow', 'rain', 'flakes', 'fog', 'wind', 'waves', 'grey']) wCur[k] += (wTo[k] - wCur[k]) * f;
    const tm = terrainMats();
    for (const t of Object.keys(tintTo)) tm[t].color.lerp(tintTo[t], f);
    for (const [m, L] of leaves) m.color.lerp(L.to, f);
    if (snowMaterial) snowMaterial.opacity = wCur.snow * 0.92;
    // lightning: a double flicker every so often in a storm, thunder a moment later
    if (world.weather === 'storm' && !reduceMotion) {
      if (!nextBolt) nextBolt = now + 3000 + Math.random() * 5000;
      if (now > nextBolt) {
        nextBolt = now + 7000 + Math.random() * 9000;
        bolt = 1;
        setTimeout(() => { bolt = Math.max(bolt, 0.8); }, 140);
        setTimeout(() => api.onThunder && api.onThunder(), 500 + Math.random() * 1200);
      }
    } else nextBolt = 0;
    bolt = Math.max(0, bolt - dt * 7);
    sunLight.color.copy(wCur.sunC); sunLight.intensity = wCur.sunI + bolt * 3;
    hemiLight.color.copy(wCur.hemiC); hemiLight.intensity = wCur.hemiI + bolt * 2.2;
    fillLight.intensity = 0.4 * (0.6 + 0.4 * wCur.hemiI / 0.85);
    // rain
    const rp = rain.geometry.attributes.position.array, nr = Math.round(RAIN_N * wCur.rain);
    if (nr > 0) {
      const fall = dt * (6 + wCur.wind), drift = dt * 0.3 * wCur.wind;
      for (let i = 0; i < nr; i++) {
        const o = i * 6;
        rp[o + 1] -= fall; rp[o + 4] -= fall; rp[o] -= drift; rp[o + 3] -= drift;
        if (rp[o + 1] < TOP) dropAt(rp, i, 4 + Math.random());
      }
      rain.geometry.attributes.position.needsUpdate = true;
      rain.material.opacity = 0.18 + 0.27 * wCur.rain;
    }
    rain.geometry.setDrawRange(0, nr * 2);
    // snowflakes
    const fp = flakes.geometry.attributes.position.array, nf = Math.round(FLAKE_N * Math.min(1, wCur.flakes * 1.2));
    if (nf > 0) {
      const t = now / 1000;
      for (let i = 0; i < nf; i++) {
        const o = i * 3;
        fp[o + 1] -= dt * (0.32 + (i % 7) * 0.03);
        fp[o] += Math.sin(t * 0.7 + i) * dt * 0.12; fp[o + 2] += Math.cos(t * 0.5 + i * 1.3) * dt * 0.08;
        if (fp[o + 1] < TOP) { const [x, z] = randXZ(); fp[o] = x; fp[o + 1] = TOP + 3.5 + Math.random(); fp[o + 2] = z; }
      }
      flakes.geometry.attributes.position.needsUpdate = true;
    }
    flakes.material.opacity = Math.min(1, wCur.flakes * 1.1);
    flakes.geometry.setDrawRange(0, nf);
    // fog banks drifting across
    for (const m of fogBanks) {
      const u = m.userData, op = wCur.fog * 0.62;
      m.visible = op > 0.01;
      if (!m.visible) continue;
      u.x += u.v * dt;
      const R = 8 * boardScale;
      if (u.x > R) { u.x = -R; u.z = (Math.random() - 0.5) * 11 * boardScale; }
      m.position.set(u.x, TOP + u.y, u.z);
      m.material.opacity = op * Math.min(1, (R - Math.abs(u.x)) / 2);
    }
  }

  // ------------------------------------------------------------ highlight marks
  const hexRingGeo = () => geo('hexring', () => { const g = new THREE.TorusGeometry(0.93, 0.03, 4, 6); g.rotateZ(Math.PI / 6); g.rotateX(Math.PI / 2); return g; });
  function setMarks(o) {
    if (!api.ok) return;
    const key = JSON.stringify([o.list, o.kind, o.color, o.hover, o.selected]);
    if (key === marks.key) return;
    Object.assign(marks, o, { key });
    markGroup.clear();
    const glow = new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.85, depthWrite: false });
    for (const t of o.list) {
      if (sameTarget(t, o.hover)) continue;
      let m;
      if (t.type === 'v') {
        m = new THREE.Mesh(geo('vmark', () => new THREE.TorusGeometry(0.1, 0.022, 6, 24).rotateX(Math.PI / 2)), glow);
      } else if (t.type === 'e') {
        m = new THREE.Mesh(geo('emark', () => new THREE.BoxGeometry(0.5, 0.025, 0.06)), glow);
      } else {
        m = new THREE.Mesh(geo('hmark', () => new THREE.TorusGeometry(0.42, 0.025, 6, 40).rotateX(Math.PI / 2)), glow);
      }
      placeAt(m, t);
      if (t.type === 'h') { const h = GEO.hexes[t.id]; m.position.set(h.x, TOP + 0.05, h.z); }
      else m.position.y = TOP + 0.03;
      m.userData.pulse = true;
      markGroup.add(m);
    }
    if (o.hover) {
      const p = placeAt(sized(makePiece(o.kind, o.color, true), o.kind), o.hover);
      if (o.kind === 'village' || o.kind === 'town') p.rotation.y = 0.3;
      markGroup.add(p);
    }
    if (o.selected !== null && o.selected !== undefined) {
      const h = GEO.hexes[o.selected];
      const ring = new THREE.Mesh(hexRingGeo(), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }));
      ring.position.set(h.x, TOP + 0.01, h.z);
      markGroup.add(ring);
    }
  }
  function flash(hexIds, blocked) {
    if (!api.ok) return;
    const until = performance.now() + 2600;
    const add = (id, color) => {
      const h = GEO.hexes[id];
      const ring = new THREE.Mesh(hexRingGeo(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false }));
      ring.position.set(h.x, TOP + 0.015, h.z);
      fxGroup.add(ring); flashes.push({ mesh: ring, until });
    };
    hexIds.forEach(id => add(id, '#ffd54a'));
    if (blocked !== null && blocked !== undefined) add(blocked, '#ff4a3a');
  }

  // ------------------------------------------------------------ dice: thrown onto the table beside the board
  // Two rounded dice with sunken pips. A throw is worked out first with a small rigid-body
  // simulation (bouncing off the table and the board's frame, and off each other), then played
  // back. The faces are turned inside each die so that the side that ends up on top is the
  // number the game rolled.
  const DIE = 0.52, DIE_H = DIE / 2, TABLE_Y = -0.32;
  const FACE_NORMAL = { 1: [0, 1, 0], 6: [0, -1, 0], 2: [1, 0, 0], 5: [-1, 0, 0], 3: [0, 0, 1], 4: [0, 0, -1] };
  const PIP_POS = { 1: [[1, 1]], 2: [[0, 0], [2, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]], 6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]] };
  const UP = new THREE.Vector3(0, 1, 0);
  let diceGroup, diceShown = '';
  // a cube with rounded edges: most of the vertices sit in the narrow rounded band
  function roundedBoxGeo(size, r) {
    const seg = 10, h = size / 2 - r;
    const remap = k => (k <= 3 ? -size / 2 + (k / 3) * r : k >= 7 ? h + ((k - 7) / 3) * r : -h + ((k - 3) / 4) * 2 * h);
    const remap01 = u => (remap(Math.round(u * seg)) + size / 2) / size;
    const g = new THREE.BoxGeometry(size, size, size, seg, seg, seg);
    const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const v = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
    const toK = x => Math.round((x + size / 2) / size * seg);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.set(remap(toK(v.x)), remap(toK(v.y)), remap(toK(v.z)));
      c.set(Math.max(-h, Math.min(h, v.x)), Math.max(-h, Math.min(h, v.y)), Math.max(-h, Math.min(h, v.z)));
      d.subVectors(v, c);
      if (d.lengthSq() > 1e-12) { d.normalize(); v.copy(c).addScaledVector(d, r); nor.setXYZ(i, d.x, d.y, d.z); }
      pos.setXYZ(i, v.x, v.y, v.z);
      uv.setXY(i, remap01(uv.getX(i)), remap01(uv.getY(i)));
    }
    return g;
  }
  function dieFaces(body, pip, rim) {
    return [2, 5, 1, 6, 3, 4].map(n => {
      const draw = bump => (g, s) => {
        g.fillStyle = bump ? '#ffffff' : body; g.fillRect(0, 0, s, s);
        if (!bump) {                                 // a faint sheen, lighter in the middle of the face
          const grd = g.createRadialGradient(s * .45, s * .4, s * .05, s / 2, s / 2, s * .75);
          grd.addColorStop(0, 'rgba(255,255,255,0.10)'); grd.addColorStop(1, 'rgba(0,0,0,0.10)');
          g.fillStyle = grd; g.fillRect(0, 0, s, s);
        }
        const pr = s * (n === 1 ? 0.105 : 0.082);
        for (const [cx, cy] of PIP_POS[n]) {
          const x = s * (0.25 + cx * 0.25), y = s * (0.25 + cy * 0.25);
          if (bump) {                                // a dish: deepest in the middle
            const grd = g.createRadialGradient(x, y, 0, x, y, pr * 1.08);
            grd.addColorStop(0, '#000'); grd.addColorStop(0.75, '#333'); grd.addColorStop(1, '#fff');
            g.fillStyle = grd;
          } else {
            const grd = g.createRadialGradient(x - pr * .25, y - pr * .3, pr * .1, x, y, pr);
            grd.addColorStop(0, pip[0]); grd.addColorStop(1, pip[1]);
            g.fillStyle = grd;
          }
          g.beginPath(); g.arc(x, y, pr, 0, Math.PI * 2); g.fill();
          if (!bump) {                               // the lit lower rim of the hollow
            g.strokeStyle = rim; g.lineWidth = s * 0.012;
            g.beginPath(); g.arc(x, y, pr * 0.93, Math.PI * 0.05, Math.PI * 0.95); g.stroke();
          }
        }
      };
      const map = canvasTex(256, draw(false)); map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
      const bumpMap = canvasTex(256, draw(true)); bumpMap.colorSpace = THREE.NoColorSpace; bumpMap.wrapS = bumpMap.wrapT = THREE.ClampToEdgeWrapping;
      return new THREE.MeshPhysicalMaterial({ map, bumpMap, bumpScale: 2.2, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.18 });
    });
  }
  function buildDice() {
    diceGroup = new THREE.Group();
    diceGroup.visible = false;
    scene.add(diceGroup);
    const geo = roundedBoxGeo(DIE, DIE * 0.14);
    const looks = [dieFaces('#f4eee0', ['#1b1714', '#3a332c'], 'rgba(255,255,255,0.55)'),
      dieFaces('#a3161c', ['#fbf6ea', '#d9d0bd'], 'rgba(60,0,0,0.6)')];
    for (let k = 0; k < 2; k++) {
      const body = new THREE.Group(), m = new THREE.Mesh(geo, looks[k]);
      m.castShadow = true; m.receiveShadow = true;
      body.add(m); diceGroup.add(body);
      dice.push({ body, mesh: m });
    }
  }
  // the local direction of face n, and a turn of the faces that puts face n where "local" points
  const faceVec = n => new THREE.Vector3(...FACE_NORMAL[n]);
  function faceTurn(n, local) { return new THREE.Quaternion().setFromUnitVectors(faceVec(n), local); }
  // which of the body's six sides points most nearly up
  function upSide(q) {
    let best = null, by = -2;
    for (const n of [1, 2, 3, 4, 5, 6]) { const w = faceVec(n).applyQuaternion(q); if (w.y > by) { by = w.y; best = n; } }
    return best;
  }

  // Where on the table the dice should land: beside the frame, in a part of the screen that the
  // panels leave free. Directions are taken from the camera: right, left, the far side, near corners.
  function diceSpot() {
    // during the opening fly-over, judge from where the camera is heading
    if (!introAnim) return spotFromView();
    const keep = { theta: view.theta, phi: view.phi, zoom: view.zoom };
    Object.assign(view, introAnim.to); updateCamera();
    try { return spotFromView(); } finally { Object.assign(view, keep); updateCamera(); }
  }
  function spotFromView() {
    const right = new THREE.Vector3(Math.cos(view.theta), 0, -Math.sin(view.theta));
    const toCam = new THREE.Vector3(Math.sin(view.theta), 0, Math.cos(view.theta));
    const free = { x0: insets.left + 24, x1: W - insets.right - 24, y0: insets.top + 24, y1: H - insets.bottom - 24 };
    const A = FRAME_OUT * boardScale * Math.cos(Math.PI / 6);
    let best = null, bestBad = Infinity;
    camera.updateMatrixWorld();
    for (const deg of [0, 18, -18, 180, 162, 198, 40, 140, -90, -65, -115]) {
      const a = deg * Math.PI / 180;
      const dir = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(toCam, Math.sin(a));
      // just outside the frame in that direction (its sides are nearer than its corners)
      let m = 0;
      for (let i = 0; i < 6; i++) { const b = Math.PI / 6 + i * Math.PI / 3; m = Math.max(m, dir.x * Math.cos(b) + dir.z * Math.sin(b)); }
      const at = dir.clone().multiplyScalar(A / m + 0.85).setY(TABLE_Y);
      const [x, y] = toScreen(at);
      const bad = Math.max(0, free.x0 - x) + Math.max(0, x - free.x1) + Math.max(0, free.y0 - y) + Math.max(0, y - free.y1);
      if (bad === 0) return { at, dir, toCam };
      if (bad < bestBad) { bestBad = bad; best = { at, dir, toCam }; }
    }
    return best;
  }

  // ---- the throw, worked out ahead of time
  const DT = 1 / 120, GRAV = 55, MAX_T = 2.6;
  const INV_I = 6 / (DIE * DIE);                     // a solid cube of mass 1: I = size² / 6 about any axis
  const CORNERS = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORNERS.push(new THREE.Vector3(x, y, z).multiplyScalar(DIE_H * 0.94));
  function frameWall(p) {                            // the nearest side of the hexagonal frame, from outside
    const A = FRAME_OUT * boardScale * Math.cos(Math.PI / 6);
    let n = null, dmax = -Infinity;
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3, nx = Math.cos(a), nz = Math.sin(a), d = p.x * nx + p.z * nz;
      if (d > dmax) { dmax = d; n = new THREE.Vector3(nx, 0, nz); }
    }
    return { n, gap: dmax - A };
  }
  function simulate(spot) {
    const side = spot.dir.clone().cross(UP).normalize();
    const bodies = [0, 1].map(k => {
      const off = (k ? 1 : -1) * (0.32 + Math.random() * 0.12);
      const p = spot.at.clone().addScaledVector(spot.dir, 2.9 + Math.random() * 0.5).addScaledVector(side, off).addScaledVector(spot.toCam, 0.5);
      p.y = TABLE_Y + 1.3 + Math.random() * 0.5;
      const aim = spot.at.clone().addScaledVector(side, off * 0.6 + (Math.random() - 0.5) * 0.6);
      const v = aim.sub(p).setY(0).normalize().multiplyScalar(8 + Math.random() * 3);
      v.y = 1 + Math.random() * 1.5;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3));
      const w = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(20 + Math.random() * 12);
      return { p, v, q, w, still: 0, frames: [] };
    });
    const hits = [];
    const r = new THREE.Vector3(), vel = new THREE.Vector3(), tmp = new THREE.Vector3(), wq = new THREE.Quaternion();
    const impulse = (b, at, J) => { b.v.add(J); b.w.addScaledVector(tmp.crossVectors(at, J), INV_I); };
    let t = 0;
    for (; t < MAX_T; t += DT) {
      const late = t > 1.2 ? 1 + (t - 1.2) * 5 : 1;   // a die still wobbling at the end is calmed down
      for (const b of bodies) {
        if (b.asleep) continue;
        b.v.y -= GRAV * DT;
        b.p.addScaledVector(b.v, DT);
        wq.set(b.w.x * DT / 2, b.w.y * DT / 2, b.w.z * DT / 2, 0).multiply(b.q);
        b.q.set(b.q.x + wq.x, b.q.y + wq.y, b.q.z + wq.z, b.q.w + wq.w).normalize();
        // the table
        let depth = 0, touching = 0, flat = 0;
        for (const c0 of CORNERS) {
          r.copy(c0).applyQuaternion(b.q);
          const cy = b.p.y + r.y;
          if (cy < TABLE_Y + 0.006) flat++;
          if (cy >= TABLE_Y) continue;
          touching++;
          depth = Math.max(depth, TABLE_Y - cy);
          vel.crossVectors(b.w, r).add(b.v);
          if (vel.y >= 0) continue;
          if (vel.y < -2.5) hits.push({ t, v: Math.min(1, -vel.y / 12) });
          const e = vel.y < -1.2 ? 0.38 : 0;
          const rn = tmp.crossVectors(r, UP).lengthSq();
          const j = -(1 + e) * vel.y / (1 + INV_I * rn);
          impulse(b, r, new THREE.Vector3(0, j, 0));
          vel.crossVectors(b.w, r).add(b.v);
          const vt = new THREE.Vector3(vel.x, 0, vel.z), sp = vt.length();
          if (sp > 1e-5) {
            vt.divideScalar(sp);
            const rt = tmp.crossVectors(r, vt).lengthSq();
            const jt = Math.min(0.4 * j, sp / (1 + INV_I * rt));
            impulse(b, r, vt.multiplyScalar(-jt));
          }
        }
        if (depth) b.p.y += depth;
        if (touching) { b.w.multiplyScalar(1 - Math.min(0.9, 1.6 * late * DT)); b.v.x *= 1 - Math.min(0.9, 0.9 * late * DT); b.v.z *= 1 - Math.min(0.9, 0.9 * late * DT); }
        // the frame of the board
        const fw = frameWall(b.p), reach = DIE_H * 1.15;
        if (fw.gap < reach && b.p.y < TABLE_Y + 0.62 + DIE_H) {
          b.p.addScaledVector(fw.n, reach - fw.gap);
          const vn = b.v.dot(fw.n);
          if (vn < 0) {
            b.v.addScaledVector(fw.n, -1.45 * vn);
            b.w.add(tmp.crossVectors(fw.n, UP).multiplyScalar(vn * 2.5));
            if (vn < -2) hits.push({ t, v: Math.min(1, -vn / 10) });
          }
        }
        // lying flat and hardly moving: it goes to sleep (no more tiny jitter on the table)
        b.still = flat >= 4 && b.v.length() < 0.2 && b.w.length() < 0.8 ? b.still + 1 : 0;
        if (b.still > 8) { b.asleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
      }
      // the two dice against each other (as balls: they only meet briefly)
      const [a, c] = bodies, dvec = tmp.subVectors(c.p, a.p), dist = dvec.length(), min = DIE * 1.08;
      if (dist < min && dist > 1e-6) {
        const n = dvec.divideScalar(dist).clone();
        a.p.addScaledVector(n, -(min - dist) / 2); c.p.addScaledVector(n, (min - dist) / 2);
        const rel = c.v.clone().sub(a.v).dot(n);
        if (rel < 0) {
          a.v.addScaledVector(n, rel * 0.75); c.v.addScaledVector(n, -rel * 0.75);
          a.asleep = c.asleep = false; a.still = c.still = 0;
          if (rel < -1.5) hits.push({ t, v: Math.min(1, -rel / 10) });
        }
      }
      for (const b of bodies) b.frames.push([b.p.clone(), b.q.clone()]);
      if (bodies.every(b => b.asleep)) break;
    }
    // settle exactly flat on the table over the last few frames
    for (const b of bodies) {
      const last = b.frames[b.frames.length - 1], up = upSide(last[1]);
      const flat = new THREE.Quaternion().setFromUnitVectors(faceVec(up).applyQuaternion(last[1]), UP).multiply(last[1]);
      const N = Math.min(14, b.frames.length);
      for (let i = 0; i < N; i++) {
        const f = b.frames[b.frames.length - N + i], s = (i + 1) / N;
        f[1].slerp(flat, s);
        f[0].y += (TABLE_Y + DIE_H - f[0].y) * s;
      }
      b.up = up;
    }
    return { bodies, hits, dur: bodies[0].frames.length * DT * 1000 };
  }

  // show a roll lying on the table (when loading a game, or a roll that happened elsewhere unseen)
  function showDice(d) {
    if (!dice.length || diceAnim) return;
    if (!d) { diceGroup.visible = false; return; }
    diceGroup.visible = true;
    const key = d.join(',');
    if (key === diceShown) return;
    diceShown = key;
    const spot = diceSpot();
    const side = spot.dir.clone().cross(UP).normalize();
    d.forEach((n, k) => {
      const { body, mesh: m } = dice[k];
      body.position.copy(spot.at).addScaledVector(side, (k ? 1 : -1) * 0.42).addScaledVector(spot.dir, k ? 0.15 : -0.1);
      body.position.y = TABLE_Y + DIE_H;
      body.quaternion.setFromAxisAngle(UP, Math.random() * Math.PI * 2);
      m.quaternion.copy(faceTurn(n, faceVec(1)));
    });
  }
  function roll(d, done) {
    if (!api.ok) { done(); return; }
    const spot = diceSpot();
    const sim = simulate(spot);
    sim.bodies.forEach((b, k) => dice[k].mesh.quaternion.copy(faceTurn(d[k], faceVec(b.up))));
    diceGroup.visible = true;
    diceShown = d.join(',');
    diceAnim = { t0: performance.now(), sim, done, hit: 0 };
    stepDice(diceAnim.t0);
  }
  function stepDice(now) {
    if (!diceAnim) return;
    const { sim } = diceAnim, t = Math.max(0, now - diceAnim.t0);   // a frame's time can be a little before the throw began
    const i = Math.min(sim.bodies[0].frames.length - 1, Math.floor(t / (DT * 1000)));
    sim.bodies.forEach((b, k) => { const [p, q] = b.frames[i]; dice[k].body.position.copy(p); dice[k].body.quaternion.copy(q); });
    while (diceAnim.hit < sim.hits.length && sim.hits[diceAnim.hit].t * 1000 <= t) {
      const h = sim.hits[diceAnim.hit++];
      if (api.onDiceHit) api.onDiceHit(h.v);
    }
    if (t >= sim.dur) { const cb = diceAnim.done; diceAnim = null; cb(); }
  }
  // where the dice lie on screen (CSS pixels from the canvas' corner), for the result label
  function diceScreen() {
    if (!dice.length || !diceGroup.visible) return null;
    const mid = dice[0].body.position.clone().add(dice[1].body.position).multiplyScalar(0.5);
    mid.y += DIE;
    return toScreen(mid);
  }

  // ------------------------------------------------------------ camera & input
  // the camera distance at which the whole board (its frame corners) fits on screen
  function fitDist() {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, R = FRAME_OUT * boardScale;
      for (const y of [0.26, -0.32]) pts.push(new THREE.Vector3(R * Math.cos(a), y, R * Math.sin(a)));
    }
    // the free part of the screen, between the floating panels, in -1..1 screen units
    const m = 0.03;
    const xMin = -1 + 2 * insets.left / W + m, xMax = 1 - 2 * insets.right / W - m;
    const yMin = -1 + 2 * insets.bottom / H + m, yMax = 1 - 2 * insets.top / H - m;
    // fitted for where the camera is heading: not the steep angle of the opening fly-over
    const keep = { zoom: view.zoom, theta: view.theta, phi: view.phi };
    view.zoom = 1;
    if (introAnim) { view.theta = introAnim.to.theta; view.phi = introAnim.to.phi; }
    let lo = 2, hi = 160;
    for (let k = 0; k < 32; k++) {
      view.dist = (lo + hi) / 2;
      updateCamera();
      camera.updateMatrixWorld();
      const fits = pts.every(p => {
        const q = p.clone().project(camera);
        return q.z < 1 && q.x >= xMin && q.x <= xMax && q.y >= yMin && q.y <= yMax;
      });
      if (fits) hi = view.dist; else lo = view.dist;
    }
    Object.assign(view, keep);
    return hi;
  }
  const ZOOM_MIN = 0.3, ZOOM_MAX = 1.8;
  function zoomBy(f) { stopIntro(); view.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.zoom * f)); updateCamera(); }
  function updateCamera() {
    const d = view.dist * view.zoom, L = view.look;
    camera.position.set(L.x + d * Math.sin(view.phi) * Math.sin(view.theta), L.y + d * Math.cos(view.phi), L.z + d * Math.sin(view.phi) * Math.cos(view.theta));
    camera.lookAt(L);
    // the fog hides the far end of the table; keep it behind the board however far the camera is
    if (scene.fog) { scene.fog.near = d + 4; scene.fog.far = d + 33; }
  }
  // Space taken by panels floating over the map (CSS pixels). The board is centred in what is left.
  const wanted = { top: 0, bottom: 0, left: 0, right: 0 };   // as the page asked
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };   // as used, after keeping room for the board
  function setInsets(o) {
    let changed = false;
    for (const k of ['top', 'bottom', 'left', 'right']) {
      const v = Math.max(0, Math.round(o[k] || 0));
      if (v !== wanted[k]) { wanted[k] = v; changed = true; }
    }
    if (changed) resize();
  }
  function resize() {
    if (!api.ok) return;
    const r = canvas.parentElement.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    renderer.setSize(W, H, false);
    // keep at least 40% of the screen free, even when panels are large on a small screen
    const shrinkY = Math.min(1, (H * 0.6) / Math.max(1, wanted.top + wanted.bottom));
    const shrinkX = Math.min(1, (W * 0.6) / Math.max(1, wanted.left + wanted.right));
    insets.top = wanted.top * shrinkY; insets.bottom = wanted.bottom * shrinkY;
    insets.left = wanted.left * shrinkX; insets.right = wanted.right * shrinkX;
    camera.aspect = W / H;
    // shift the picture so the board's centre sits in the middle of the free area
    camera.setViewOffset(W, H, (insets.right - insets.left) / 2, (insets.bottom - insets.top) / 2, W, H);
    camera.updateProjectionMatrix();
    view.dist = fitDist();
    updateCamera();
  }
  function resetView() { stopIntro(); view.theta = 0; view.phi = 0.88; view.zoom = 1; view.dist = fitDist(); updateCamera(); }
  function attachControls() {
    let down = null;
    canvas.addEventListener("pointerdown", stopIntro);
    canvas.addEventListener('pointerdown', e => {
      if (!api.canOrbit()) return;
      down = { x: e.clientX, y: e.clientY, theta: view.theta, phi: view.phi, moved: false, id: e.pointerId };
    });
    window.addEventListener('pointermove', e => {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) > 5) { down.moved = true; canvas.setPointerCapture && canvas.setPointerCapture(down.id); canvas.style.cursor = 'grabbing'; }
      if (down.moved) {
        view.theta = down.theta - dx * 0.006;
        view.phi = Math.min(1.2, Math.max(0.28, down.phi - dy * 0.005));
        updateCamera();
      }
    });
    window.addEventListener('pointerup', e => {
      if (!down) return;
      const d = down; down = null; canvas.style.cursor = '';
      if (!d.moved && api.onClick && e.target === canvas) {
        const r = canvas.getBoundingClientRect();
        api.onClick(e.clientX - r.left, e.clientY - r.top);
      }
    });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      stopIntro();
      // Firefox reports lines or pages instead of pixels; a trackpad pinch arrives with ctrlKey
      const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      zoomBy(Math.exp(Math.max(-100, Math.min(100, dy)) * (e.ctrlKey ? 0.01 : 0.0015)));
    }, { passive: false });
  }

  // screen position of a target, in CSS pixels relative to the canvas
  function worldOf(t) {
    if (t.type === 'v') { const v = GEO.verts[t.id]; return new THREE.Vector3(v.x, TOP, v.z); }
    if (t.type === 'e') { const e = GEO.edges[t.id]; return new THREE.Vector3(e.x, TOP, e.z); }
    const h = GEO.hexes[t.id]; return new THREE.Vector3(h.x, TOP, h.z);
  }
  function toScreen(p) { const q = p.clone().project(camera); return [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H]; }
  // The target closest to a screen point. "generous" is for carrying a piece: then the nearest
  // glowing spot wins even when the piece is let go in the middle of a tile.
  function nearest(x, y, list, generous) {
    if (!api.ok || !list.length) return null;
    let best = null, bestD = Infinity;
    for (const t of list) {
      const w = worldOf(t), [sx, sy] = toScreen(w);
      // how big one tile-unit looks here on screen
      const [ux, uy] = toScreen(w.clone().add(new THREE.Vector3(1, 0, 0)));
      const [vx, vy] = toScreen(w.clone().add(new THREE.Vector3(0, 0, 1)));
      const unit = Math.max(Math.hypot(ux - sx, uy - sy), Math.hypot(vx - sx, vy - sy));
      const lim = unit * (generous ? 1.1 : (t.type === 'v' ? 0.42 : t.type === 'e' ? 0.36 : 0.85));
      const d = Math.hypot(sx - x, sy - y);
      if (d < lim && d < bestD) { best = t; bestD = d; }
    }
    return best;
  }
  const ray = new THREE.Raycaster();
  function hexAt(x, y) {
    if (!api.ok) return null;
    ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, -(y / H) * 2 + 1), camera);
    const hit = ray.intersectObjects(tileMeshes, false)[0];
    return hit ? hit.object.userData.hex : null;
  }

  // ------------------------------------------------------------ piece icons for the supply tray
  let iconRenderer = null, iconScene, iconCam;
  const iconCache = new Map();
  function iconFor(kind, color) {
    const key = kind + color;
    if (iconCache.has(key)) return iconCache.get(key);
    if (!api.ok) return '';
    if (!iconRenderer) {
      iconRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      iconRenderer.setSize(160, 128, false);
      iconRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      iconScene = new THREE.Scene();
      iconScene.add(new THREE.HemisphereLight('#ffffff', '#554433', 1.2));
      const l = new THREE.DirectionalLight('#fff0dd', 2.2); l.position.set(-2, 4, 3); iconScene.add(l);
      iconCam = new THREE.PerspectiveCamera(30, 1.25, 0.1, 20);
    }
    const piece = makePiece(kind, color || '#888');
    if (kind === 'road') piece.rotation.y = 0.5;
    else piece.rotation.y = 0.55;
    iconScene.add(piece);
    const size = kind === 'road' ? 0.62 : kind === 'town' ? 0.74 : kind === 'bandit' ? 0.62 : 0.42;
    const cy = kind === 'road' ? 0.03 : kind === 'town' ? 0.29 : kind === 'bandit' ? 0.24 : 0.11;
    iconCam.position.set(0, cy + size * 0.9, size * 1.7);
    iconCam.lookAt(0, cy, 0);
    iconRenderer.render(iconScene, iconCam);
    const url = iconRenderer.domElement.toDataURL();
    iconScene.remove(piece);
    iconCache.set(key, url);
    return url;
  }

  // ------------------------------------------------------------ frame loop
  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (waterTex) { waterTex.offset.x += dt * 0.012 * wCur.waves; waterTex.offset.y += dt * 0.006 * wCur.waves; }
    if (seaMesh) {                                 // the waves grow with the weather; white crests only when it blows
      const w = wCur.waves;
      seaU.uTime.value = reduceMotion ? 0 : now / 1000 * (0.75 + 0.25 * w);
      seaU.uAmp.value = 0.0055 * (0.6 + 0.4 * w);
      seaU.uFoam.value = Math.min(0.8, 0.12 + 0.22 * (w - 1));
      waterNormal.offset.x -= dt * 0.018 * w; waterNormal.offset.y += dt * 0.011 * w;
    }
    if (lavaMat) {                                 // lava creeping down the volcano, glowing unevenly
      lavaMat.map.offset.y += dt * 0.035;
      lavaMat.emissiveIntensity = 1.15 + 0.2 * Math.sin(now / 430) + 0.1 * Math.sin(now / 170);
    }
    for (const m of life.mills) m.rotation.z -= dt * (0.5 + 0.45 * wCur.wind);
    const pulse = 0.55 + 0.45 * Math.sin(now / 260);
    markGroup.children.forEach(m => { if (m.userData.pulse) { m.material.opacity = 0.35 + 0.6 * pulse; } });
    flashes = flashes.filter(f => {
      const left = f.until - now;
      if (left <= 0) { fxGroup.remove(f.mesh); return false; }
      f.mesh.material.opacity = Math.min(1, left / 900) * (0.65 + 0.35 * Math.sin(now / 120));
      return true;
    });
    stepWorld(now, dt);
    stepLife(now, dt);
    stepDice(now);

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    renderer.clear();
    renderer.render(scene, camera);
  }

  // where a board spot is on the page, in CSS pixels
  function screenOf(t) { const r = canvas.getBoundingClientRect(), [x, y] = toScreen(worldOf(t)); return [r.left + x, r.top + y]; }
  function celebrate(on) { api.celebrating = !!on; }
  // a read-only look at the moving parts, for testing
  function status() {
    const drop = pieceGroup.children.find(p => p.userData.drop);
    return { pieces: pieceGroup.children.length, dropping: pieceGroup.children.filter(p => p.userData.drop).length, dropY: drop ? +drop.position.y.toFixed(3) : null,
      smoke: life.smoke.length, chimneys: life.chimneys.length, rings: life.rings.length, foam: life.foam.length, sway: life.sway.length, gulls: life.gulls.length, boats: life.boats.length,
      intro: !!introAnim, shake: life.shake, celebrating: !!api.celebrating,
      world: { ...world }, scale: boardScale, hexes: GEO.hexes.length, rain: rain ? rain.geometry.drawRange.count / 2 : 0, flakes: flakes ? flakes.geometry.drawRange.count : 0,
      fog: +wCur.fog.toFixed(2), snow: snowMaterial ? +snowMaterial.opacity.toFixed(2) : 0, sunI: +sunLight.intensity.toFixed(2), vents: life.vents.length, leaves: leaves.size,
      dice: diceGroup.visible ? dice.map(d => ({ up: upSide(d.body.quaternion.clone().multiply(d.mesh.quaternion)), y: +d.body.position.y.toFixed(3), r: +Math.hypot(d.body.position.x, d.body.position.z).toFixed(2) })) : null, rolling: !!diceAnim };
  }

  return Object.assign(api, { setWorld, status, screenOf, celebrate, init, build, syncPieces, setMarks, flash, roll, showDice, diceScreen, resize, setInsets, resetView, zoomBy, nearest, hexAt, iconFor, isRolling: () => !!diceAnim });
})();
