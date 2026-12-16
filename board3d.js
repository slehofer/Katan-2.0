'use strict';
// Hexhold — the 3D table, island, pieces and dice, drawn with three.js.

const Board3D = (() => {
  const TOP = 0.2;            // height of a tile's top surface
  const SEA_Y = 0.035;
  const FRAME_IN = 6.55, FRAME_OUT = 7.35;
  let renderer, scene, camera, canvas;
  let islandGroup, pieceGroup, markGroup, fxGroup;
  const dice = [];             // { body, mesh }: the body moves, the mesh inside it turns the faces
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
  function terrainMats() {
    if (TERRAIN_MATS) return TERRAIN_MATS;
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

  // ------------------------------------------------------------ land tiles modelled low-poly in Blender
  // tiles.js (by tools/tiles.py) holds each tile as faceted meshes with a colour per triangle: its ground
  // (with rocks and spires built in), any lava, and where its props stand (ears of wheat, bushes, flowers,
  // toadstools, stones...), which are drawn as instanced meshes.
  const TM = typeof TILE_MODELS !== 'undefined' ? TILE_MODELS : null;
  const PM = typeof PROP_MODELS !== 'undefined' ? PROP_MODELS : null;
  const TILE_R = 0.935;
  const tileCache = {}, propGeos = {};
  const tileMats = [];                             // [material, terrain]: tinted with the seasons
  const snowU = { value: 0 };
  function tileVariants(terrain, look) {
    if (!TM) return [];
    const pre = (terrain === 'mountains' && look.lava ? 'volcano' : terrain) + '_';
    return Object.keys(TM).filter(k => k.startsWith(pre)).sort();
  }
  // a mesh from tools/tiles.py: every triangle its own three vertices, so each facet keeps its colour
  function facetGeo(d) {
    const pos = new Float32Array(d.i.length * 3), col = new Float32Array(d.i.length * 3);
    const c = new THREE.Color();
    for (let t = 0; t < d.i.length; t++) {
      const v = d.i[t] * 3;
      pos[t * 3] = d.p[v]; pos[t * 3 + 1] = d.p[v + 1]; pos[t * 3 + 2] = d.p[v + 2];
      c.setHex(d.c[Math.floor(t / 3)], THREE.SRGBColorSpace);
      col[t * 3] = c.r; col[t * 3 + 1] = c.g; col[t * 3 + 2] = c.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();                      // unshared vertices: these are the facets' own normals
    return g;
  }
  function propGeo(kind) { return propGeos[kind] || (propGeos[kind] = facetGeo(PM[kind])); }
  function tileModel(key) {
    if (tileCache[key]) return tileCache[key];
    const d = TM[key], ground = facetGeo(d.ground);
    // a skirt from the rim down into the tile's body, so no gap shows from the side
    const r = d.rim, n = r.length / 3, side = [];
    for (let k = 0; k < n; k++) {
      const a = k * 3, b = ((k + 1) % n) * 3;
      side.push(r[a], r[a + 1], r[a + 2], r[a], -0.03, r[a + 2], r[b], r[b + 1], r[b + 2],
        r[b], r[b + 1], r[b + 2], r[a], -0.03, r[a + 2], r[b], -0.03, r[b + 2]);
    }
    const skirt = new THREE.BufferGeometry();
    skirt.setAttribute('position', new THREE.Float32BufferAttribute(side, 3));
    skirt.computeVertexNormals();
    return (tileCache[key] = { key, d, ground, skirt, lava: d.lava ? facetGeo(d.lava) : null, tall: d.tall });
  }
  // a material for faceted things on a tile: vertex colours, tinted with the season, and snow settling
  // on whatever faces up (in patches, more of it higher up)
  function tileMaterial(terrain, snowy = true) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    if (snowy) m.onBeforeCompile = sh => {
      sh.uniforms.uSnow = snowU;
      sh.vertexShader = 'varying vec3 vSnowP;\nvarying float vUp;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          wp = modelMatrix * wp;
          vSnowP = wp.xyz;
          vec3 nn = objectNormal;
          #ifdef USE_INSTANCING
            nn = mat3(instanceMatrix) * nn;
          #endif
          vUp = normalize(mat3(modelMatrix) * nn).y;
        }`);
      sh.fragmentShader = 'uniform float uSnow;\nvarying vec3 vSnowP;\nvarying float vUp;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 q = vSnowP.xz * 6.0;
          float pat = 0.5 + 0.25 * sin(q.x * 2.3 + sin(q.y * 1.7) * 2.0) + 0.25 * sin(q.y * 2.9 + sin(q.x * 1.3) * 2.0);
          // drifts on flat ground (about half of it), deep snow higher up, none on steep sides
          float s = uSnow * smoothstep(0.58, 0.72, vUp * 0.5 + pat * 0.6 - 0.25 + max(0.0, vSnowP.y - 0.3) * 1.6) * smoothstep(0.35, 0.6, vUp);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), clamp(s, 0.0, 0.88));
        }`);
    };
    tileMats.push([m, terrain]);
    return m;
  }
  // everything on a tile, in the tile's own (unturned) space: ground, lava and props
  function tileLand(model, terrain, side) {
    const g = new THREE.Group(), d = model.d, snowy = terrain !== 'desert';
    const ground = mesh(model.ground, tileMaterial(terrain, snowy));
    ground.castShadow = model.tall;
    // A ground that throws shadows (the mounds of the hills, the spires of the mountains) also falls
    // in its own shadow map, and its flat parts then shade themselves in fine stripes ("shadow
    // acne"). Only the sides turned away from the sun go into the map: the mounds still cast
    // their shadows, the flat ground no longer shades itself.
    if (model.tall) ground.material.shadowSide = THREE.BackSide;
    g.add(ground, mesh(model.skirt, side, 0, 0, 0, false));
    if (model.lava) {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: new THREE.Color('#ff4a0a'), emissiveIntensity: 0.9, flatShading: true });
      m.userData.lava = true; tileMats.push([m, null]);
      g.add(mesh(model.lava, m, 0, 0, 0, false));
    }
    if (PM) {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
      const pm = tileMaterial(terrain, snowy);
      for (const [kind, list] of Object.entries(d.props)) {
        if (!PM[kind]) continue;
        const im = new THREE.InstancedMesh(propGeo(kind), pm, list.length);
        list.forEach(([x, y, z, turn, size, col], i) => {
          m4.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, turn), new THREE.Vector3(size, size, size));
          im.setMatrixAt(i, m4);
          im.setColorAt(i, c.setHex(col, THREE.SRGBColorSpace));
        });
        im.castShadow = kind !== 'tuft' && kind !== 'flower'; im.receiveShadow = true;
        g.add(im);
      }
    }
    return g;
  }
  // how high the ground is under the number token
  function tileHeight(model) { return model ? model.d.pad : 0; }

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
    renderer.setPixelRatio(pixelRatio());
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.autoClear = false;

    scene = new THREE.Scene();
    scene.background = new THREE.Color('#1a120b');
    scene.fog = new THREE.Fog('#1a120b', 26, 55);
    camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    view.look = LOOK0.clone();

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
  // ------------------------------------------------------------ the sea
  // Low-poly water: a grid of flat facets whose corners rise and fall in a few crossing trains of waves
  // (worked out on the graphics card), so the facets tilt and catch the light as they move. Calm at
  // the beaches, light shallows round the land, deeper blue further out, and a ring of white foam
  // cells along the shore that come and go; white crests out at sea when it blows.
  const SEA_STEP = 0.17;
  const seaU = { uTime: { value: 0 }, uAmp: { value: 0.02 }, uFoam: { value: 0.4 } };
  const WAVES = [[1, 0.25, 4.2, 1.3, 0.45], [-0.45, 1, 5.6, 1.6, 0.32], [0.7, -0.75, 7.4, 2.0, 0.23]];
  let seaMesh = null;
  function seaGeometry() {
    const R = FRAME_IN + 0.3, A = R * Math.cos(Math.PI / 6), n = Math.ceil(2 * R / SEA_STEP);
    // the frame's corners point along x, so its sides face 30°, 90° and 150°
    const inside = (x, z) => [30, 90, 150].every(b => Math.abs(x * Math.cos(b * Math.PI / 180) + z * Math.sin(b * Math.PI / 180)) <= A + 1e-6);
    const rng = mulberry(5), jit = [];
    for (let k = 0; k < (n + 1) * (n + 1) * 2; k++) jit.push((rng() - 0.5) * SEA_STEP * 0.5);
    const P = (i, j) => {                          // the grid's corners, nudged so the facets aren't all alike
      const k = (i * (n + 1) + j) * 2, edge = i === 0 || j === 0 || i === n || j === n;
      return [-R + i * SEA_STEP + (edge ? 0 : jit[k]), -R + j * SEA_STEP + (edge ? 0 : jit[k + 1])];
    };
    const pos = [], rnd = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x0 = -R + i * SEA_STEP, z0 = -R + j * SEA_STEP, x1 = x0 + SEA_STEP, z1 = z0 + SEA_STEP;
      if (!inside(x0, z0) && !inside(x1, z0) && !inside(x0, z1) && !inside(x1, z1)) continue;
      const a = P(i, j), b = P(i + 1, j), c = P(i, j + 1), d = P(i + 1, j + 1);
      const tris = (i + j) % 2 ? [[a, c, b], [b, c, d]] : [[a, c, d], [a, d, b]];
      for (const tri of tris) {
        const r = rng();
        for (const [x, z] of tri) { pos.push(x, 0, z); rnd.push(r); }
      }
    }
    const g = new THREE.BufferGeometry(), N = pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
    g.setAttribute('shore', new THREE.Float32BufferAttribute(new Float32Array(N).fill(1), 1));
    g.setAttribute('foam', new THREE.Float32BufferAttribute(new Float32Array(N), 1));
    g.setAttribute('rnd', new THREE.Float32BufferAttribute(rnd, 1));
    return g;
  }
  function seaMaterial() {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.32, metalness: 0.05, vertexColors: true, flatShading: true });
    const sum = WAVES.map(([dx, dz, k, w, a]) => {
      const l = Math.hypot(dx, dz);
      return `ph = dot(vec2(${(dx / l).toFixed(3)}, ${(dz / l).toFixed(3)}), wp) * ${k.toFixed(2)} + uTime * ${w.toFixed(2)};
        wh += ${a.toFixed(3)} * sin(ph);`;
    }).join('\n');
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, seaU);
      sh.vertexShader = 'attribute float shore;\nattribute float foam;\nattribute float rnd;\nuniform float uTime;\nuniform float uAmp;\nvarying float vCrest;\nvarying float vFoam;\nvarying float vRnd;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', `
          vec2 wp = position.xz; float wh = 0.0, ph;
          ${sum}
          vec3 transformed = vec3(position); transformed.y += wh * uAmp * shore;
          vCrest = wh * shore; vFoam = foam; vRnd = rnd;`);
      sh.fragmentShader = 'uniform float uFoam;\nuniform float uTime;\nvarying float vCrest;\nvarying float vFoam;\nvarying float vRnd;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          float lap = 0.55 + 0.45 * sin(uTime * 1.4 - vRnd * 6.2831);          // each cell of surf comes and goes
          float surf = step(vRnd * 0.85 + 0.15, vFoam * lap);
          float crest = step(0.86, vCrest) * step(vRnd, uFoam);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.98, 1.0), max(surf, crest) * 0.92);`);
    };
    return m;
  }
  // after the island is laid out: calm, light shallows near the land, deeper colour further out,
  // and foam along the shore. Colours go per facet, so the water reads as cells.
  function shapeSea() {
    if (!seaMesh) return;
    const g = seaMesh.geometry, pos = g.attributes.position, col = g.attributes.color, shore = g.attributes.shore, foam = g.attributes.foam, rnd = g.attributes.rnd;
    const look = THEME_LOOK[applyTheme.cur] || THEME_LOOK.classic;
    const deep = new THREE.Color(look.water[0]), shallow = new THREE.Color(look.water[2]).lerp(new THREE.Color('#9fe6f0'), 0.45), c = new THREE.Color();
    const hexes = GEO.hexes;
    const dist = (x, z) => {
      let d = Infinity;
      for (const h of hexes) { const dd = (x - h.x) * (x - h.x) + (z - h.z) * (z - h.z); if (dd < d) d = dd; }
      return Math.sqrt(d);
    };
    for (let k = 0; k < pos.count; k++) {
      const s = Math.min(1, Math.max(0, (dist(pos.getX(k) * boardScale, pos.getZ(k) * boardScale) - 1.2) / 0.8));
      shore.setX(k, s * s * (3 - 2 * s));
    }
    for (let k = 0; k < pos.count; k += 3) {
      const x = (pos.getX(k) + pos.getX(k + 1) + pos.getX(k + 2)) / 3 * boardScale, z = (pos.getZ(k) + pos.getZ(k + 1) + pos.getZ(k + 2)) / 3 * boardScale;
      const d = dist(x, z), r = rnd.getX(k);
      const e = Math.min(1, Math.max(0, (d - 1.1 + (r - 0.5) * 0.35) / 1.5));   // ragged edge between shallow and deep
      c.copy(shallow).lerp(deep, e * e * (3 - 2 * e)).multiplyScalar(0.94 + r * 0.12);
      const f = Math.min(1, Math.max(0, 1 - (d - 1.1) / 0.32));
      for (let v = 0; v < 3; v++) { col.setXYZ(k + v, c.r, c.g, c.b); foam.setX(k + v, f); }
    }
    shore.needsUpdate = true; col.needsUpdate = true; foam.needsUpdate = true;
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
    waterMat = seaMaterial();
    seaMesh = new THREE.Mesh(seaGeometry(), waterMat);
    seaMesh.position.y = SEA_Y;
    seaMesh.receiveShadow = true;
    trayGroup.add(seaMesh);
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
    const tileGeo = new THREE.ExtrudeGeometry(hexShape(TILE_R, false), { depth: TOP - 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 });
    const noLid = new THREE.MeshBasicMaterial({ visible: false });   // a sculpted surface takes the lid's place
    tileMats.length = 0;
    tileGeo.rotateX(-Math.PI / 2);
    tileGeo.translate(0, 0.03, 0);
    // a sandy shore under the island
    const shore = new THREE.Mesh(hexShapeGeo(), shoreMat);
    islandGroup.add(shore);
    life.vents = [];
    GEO.hexes.forEach(h => {
      const t = S.tiles[h.id];
      const vr = mulberry(S.seed + h.id), rot = Math.floor(vr() * 6) * Math.PI / 3;   // vary the look
      const vars = tileVariants(t.terrain, look), model = vars.length ? tileModel(vars[Math.floor(vr() * vars.length)]) : null;
      const top = tm[t.terrain];
      const tile = mesh(tileGeo, [model ? noLid : top, tm.side], h.x, 0, h.z);
      tile.userData.hex = h.id;
      tile.rotation.y = rot;
      islandGroup.add(tile); tileMeshes.push(tile);
      if (model) {
        const land = tileLand(model, t.terrain, tm.side);
        land.position.y = TOP;
        tile.add(land);
      }
      const srng = mulberry(S.seed * 7 + h.id * 131);
      const deco = model ? tileScenery(t.terrain, srng, look, model, rot) : scenery(t.terrain, srng, look);
      deco.position.set(h.x, TOP, h.z);
      islandGroup.add(deco);
      if (deco.userData.vent) life.vents.push({ at: deco.userData.vent.clone().add(deco.position), next: performance.now() + Math.random() * 2000 });
      if (t.num) {
        const tok = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.035, 40), [mat('#cdb487', { flatShading: false }), new THREE.MeshStandardMaterial({ map: numberTex(t.num), roughness: 0.7 }), mat('#cdb487')], h.x, TOP + 0.018 + tileHeight(model), h.z);
        tok.rotation.y = Math.PI / 2;
        islandGroup.add(tok);
      }
    });
    S.harbors.forEach(hb => islandGroup.add(harbor(hb)));
    // surf lapping at the shore: two bands of foam that take turns (the low-poly sea has its own)
    life.foam = seaMesh ? [] : [[1.2, .0045], [1.29, .0035]].map(([R, y]) => {
      const m = new THREE.Mesh(hexShapeGeo(R, SEA_Y + y), new THREE.MeshBasicMaterial({ color: look.foam, transparent: true, opacity: .4, depthFunc: THREE.LessDepth }));
      islandGroup.add(m);
      return m;
    });
    // snow: a patchy white layer over the land (not the desert), faded in during winter
    const snowy = look.snow && !TM ? GEO.hexes.filter(h => S.tiles[h.id].terrain !== 'desert') : [];   // sculpted tiles take snow in their own material
    life.snow = snowy.length ? new THREE.Mesh(hexShapeGeo(0.95, TOP + 0.003, snowy, true), snowMat()) : null;
    if (life.snow) { life.snow.receiveShadow = true; life.snow.renderOrder = -2; islandGroup.add(life.snow); }
    // things that move: trees in the wind, grazing sheep, windmill sails
    life.sway = []; life.sheep = []; life.mills = [];
    islandGroup.traverse(o => {
      if (o.userData.sway !== undefined) life.sway.push(o);
      if (o.userData.sheep !== undefined) life.sheep.push(o);
      if (o.userData.mill !== undefined) life.mills.push(o);
    });
    mergeStill(islandGroup);
    shapeSea();
    worldSnap = true;                              // a new island starts in its season straight away
    setWorld(world);
    warmUp();
    intro();
  }
  // Most of the island never moves: rocks, fields, hills, number tokens, harbours. Drawn mesh by
  // mesh that is hundreds of draw calls a frame (and as many again for the shadows), which is
  // what made slower computers stutter. After a build they are merged into one mesh per material.
  // Trees and sheep (they move) and the tiles (they are clicked) stay as they are.
  let mergedGeos = [];
  function mergeStill(root) {
    mergedGeos.forEach(g => g.dispose()); mergedGeos = [];
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert();
    const skip = new Set(tileMeshes);
    for (const o of [...life.sway, ...life.sheep]) o.traverse(c => skip.add(c));
    const buckets = new Map();
    root.traverse(o => {
      if (!o.isMesh || o.isInstancedMesh || skip.has(o) || o.renderOrder) return;
      for (let a = o; a; a = a.parent) if (!a.visible) return;
      const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.some(m => m.transparent) || g.attributes.tangent || Object.keys(g.morphAttributes).length || g.drawRange.start || g.drawRange.count !== Infinity) return;
      const total = g.index ? g.index.count : g.attributes.position.count;
      const parts = Array.isArray(o.material)
        ? g.groups.map(gr => [gr.start, Math.min(gr.count, total - gr.start), o.material[gr.materialIndex]]).filter(p => p[2])
        : [[0, total, o.material]];
      const names = Object.keys(g.attributes).sort().join();
      for (const [start, count, m] of parts) {
        const key = m.uuid + '|' + names + '|' + o.castShadow + o.receiveShadow;
        if (!buckets.has(key)) buckets.set(key, { m, names: Object.keys(g.attributes), shadow: [o.castShadow, o.receiveShadow], list: [] });
        buckets.get(key).list.push({ o, start, count });
      }
    });
    // a mesh goes only if every part of it joins others (a number token's own face keeps it whole)
    for (let again = true; again;) {
      again = false;
      const stay = new Set();
      for (const b of buckets.values()) if (b.list.length < 2) b.list.forEach(e => stay.add(e.o));
      for (const b of buckets.values()) {
        const n = b.list.length;
        b.list = b.list.filter(e => !stay.has(e.o));
        if (b.list.length !== n && b.list.length) again = true;
      }
    }
    const M = new THREE.Matrix4(), N = new THREE.Matrix3(), v = new THREE.Vector3(), done = new Set();
    for (const b of buckets.values()) {
      if (b.list.length < 2) continue;
      const verts = b.list.reduce((n, e) => n + e.o.geometry.attributes.position.count, 0);
      const tris = b.list.reduce((n, e) => n + e.count, 0);
      const out = {};
      for (const name of b.names) out[name] = new Float32Array(verts * b.list[0].o.geometry.attributes[name].itemSize);
      const index = verts > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
      let vo = 0, io = 0;
      for (const { o, start, count } of b.list) {
        const g = o.geometry, n = g.attributes.position.count;
        M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
        for (const name of b.names) {
          const at = g.attributes[name], k = at.itemSize, dst = out[name];
          for (let i = 0; i < n; i++) {
            if (name === 'position') { v.fromBufferAttribute(at, i).applyMatrix4(M); dst.set([v.x, v.y, v.z], (vo + i) * 3); }
            else if (name === 'normal') { v.fromBufferAttribute(at, i).applyMatrix3(N).normalize(); dst.set([v.x, v.y, v.z], (vo + i) * 3); }
            else for (let c = 0; c < k; c++) dst[(vo + i) * k + c] = at.getComponent(i, c);
          }
        }
        const flip = M.determinant() < 0;          // a mirrored piece: keep its triangles facing out
        for (let t = 0; t < count; t += 3) {
          const a = start + t, ix = j => (g.index ? g.index.getX(j) : j) + vo;
          index[io++] = ix(a); index[io++] = ix(flip ? a + 2 : a + 1); index[io++] = ix(flip ? a + 1 : a + 2);
        }
        vo += n;
        done.add(o);
      }
      const merged = new THREE.BufferGeometry();
      for (const name of b.names) merged.setAttribute(name, new THREE.BufferAttribute(out[name], b.list[0].o.geometry.attributes[name].itemSize));
      merged.setIndex(new THREE.BufferAttribute(index, 1));
      mergedGeos.push(merged);
      const m = new THREE.Mesh(merged, b.m);
      [m.castShadow, m.receiveShadow] = b.shadow;
      root.add(m);
    }
    for (const o of done) o.parent.remove(o);
  }
  // Have the graphics card prepare every shader now, not at the moment something first shows up
  // (the dice at the first roll): preparing one can take a noticeable moment on some computers.
  function warmUp() {
    const was = diceGroup.visible, at = dice.map(d => d.body.position.clone());
    diceGroup.visible = true;
    dice.forEach(d => d.body.position.set(0, TABLE_Y - 3, 0));   // under the table: drawn, but not seen
    renderer.render(scene, camera);
    dice.forEach((d, k) => d.body.position.copy(at[k]));
    diceGroup.visible = was;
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


  // ------------------------------------------------------------ trees, animals and things on the land
  // The trees modelled in Blender (trees.js, by tools/trees.py): occlusion baked into vertex colours,
  // which the leaf colour of the season multiplies.
  const TREES = typeof TREE_MODELS !== 'undefined' ? TREE_MODELS : null;
  const treeGeos = {};
  function treeGeo(kind, i, part) {
    const k = kind + i + part;
    if (!treeGeos[k]) {
      const d = TREES[kind][i][part], g = new THREE.BufferGeometry(), c = [];
      for (const v of d.c) c.push(v / 255, v / 255, v / 255);
      g.setAttribute('position', new THREE.Float32BufferAttribute(d.p, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      g.setIndex(d.i);
      treeGeos[k] = g.toNonIndexed();
      treeGeos[k].computeVertexNormals();
    }
    return treeGeos[k];
  }
  // a tree for the island's look: a leaning palm, a pine, a spruce or a broad-leaved tree
  function makeTree(rng, look, pick) {
    const s = 0.8 + rng() * 0.55, tree = new THREE.Group();
    if (TREES) {
      const kind = look.trees === 'palm' ? 'palm' : look.trees === 'pine' ? 'pine' : rng() < 0.68 ? 'spruce' : 'broad';
      const i = Math.floor(rng() * TREES[kind].length), vc = { vertexColors: true };
      const green = kind === 'palm' ? pick(['#4f9a36', '#5aa83c', '#46902f']) : kind === 'broad' ? pick(['#6aa040', '#78a846', '#5c9436'])
        : pick(['#3a6a32', '#41763a', '#335f2e', '#467a38']);
      tree.add(mesh(treeGeo(kind, i, 'trunk'), mat(kind === 'palm' ? '#9a7a52' : '#76553a', vc)));
      tree.add(mesh(treeGeo(kind, i, 'leaf'), leaf(green, kind === 'broad' ? 'broad' : kind === 'palm' ? 'palm' : 'conifer', vc)));
      tree.scale.setScalar(0.8 + rng() * 0.4); tree.rotation.y = rng() * 6; tree.userData.sway = rng() * 6;
      return tree;
    }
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
    tree.scale.setScalar(s); tree.rotation.y = rng() * 6; tree.userData.sway = rng() * 6;
    return tree;
  }
  // a sheep (now and then a black one); it faces +x. The head and legs are kept so it can graze and walk.
  function makeSheep(rng) {
    const sheep = new THREE.Group(), black = rng() < 0.15;
    const body = mesh(geo('wool', () => new THREE.IcosahedronGeometry(0.045, 1)), mat(black ? '#3a3532' : '#f1ede2'), 0, 0.055, 0);
    body.scale.set(1.45, 1, 1.05); sheep.add(body);
    const head = mesh(geo('head', () => new THREE.IcosahedronGeometry(0.022, 0)), mat('#2c2824'), 0.068, 0.07, 0);
    sheep.add(head);
    const legs = [[0.035, 0.02], [0.035, -0.02], [-0.035, 0.02], [-0.035, -0.02]].map(([lx, lz]) => {
      const leg = mesh(geo('leg', () => new THREE.CylinderGeometry(0.007, 0.007, 0.03, 4).translate(0, -0.015, 0)), mat('#2c2824'), lx, 0.03, lz);
      sheep.add(leg); return leg;
    });
    sheep.rotation.y = rng() * 6; sheep.userData.sheep = rng() * 6;
    sheep.userData.parts = { body, head, legs };
    return sheep;
  }
  // how high the ground is at (x, z) on a tile, in its own space (a coarse grid from tools/tiles.py)
  function groundAt(model, x, z) {
    const hg = model.d.hg, n = 25, f = v => Math.min(n - 1.001, Math.max(0, (v + 0.94) / 1.88 * (n - 1)));
    const fx = f(x), fz = f(z), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, o = j * n + i;
    return ((hg[o] * (1 - u) + hg[o + 1] * u) * (1 - v) + (hg[o + n] * (1 - u) + hg[o + n + 1] * u) * v) / 1000;
  }
  // a sheep's day: graze a while, amble to a new patch near its spot, graze again
  function stepSheep(sh, dt, t) {
    const u = sh.userData, w = u.walk, p = u.parts;
    if (!w) { sh.rotation.y += Math.sin(t * 0.35 + u.sheep) * 0.0025; return; }
    w.timer -= dt;
    if (w.state === 'graze') {
      p.head.position.y += ((0.042 + Math.sin(t * 3 + u.sheep) * 0.003) - p.head.position.y) * Math.min(1, dt * 4);   // head down, nibbling
      p.legs.forEach(l => { l.rotation.z *= 0.8; });
      if (w.timer <= 0) {
        const a = w.rng() * Math.PI * 2, r = 0.02 + w.rng() * 0.07;
        w.tx = w.home[0] + Math.cos(a) * r; w.tz = w.home[1] + Math.sin(a) * r;
        w.state = 'walk';
      }
    } else {
      const dx = w.tx - sh.position.x, dz = w.tz - sh.position.z, d = Math.hypot(dx, dz);
      let turn = -Math.atan2(dz, dx) - sh.rotation.y;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      sh.rotation.y += turn * Math.min(1, dt * 3);
      p.head.position.y += (0.072 - p.head.position.y) * Math.min(1, dt * 5);
      if (Math.abs(turn) < 0.6) {
        const step = Math.min(d, 0.028 * dt);
        sh.position.x += dx / d * step; sh.position.z += dz / d * step;
        const swing = Math.sin(t * 14 + u.sheep) * 0.5;
        p.legs.forEach((l, k) => { l.rotation.z = (k === 0 || k === 3 ? swing : -swing); });
        p.body.position.y = 0.055 + Math.abs(Math.sin(t * 14 + u.sheep)) * 0.004;
      }
      if (d < 0.004) { w.state = 'graze'; w.timer = 2 + w.rng() * 6; p.body.position.y = 0.055; }
    }
    sh.position.y = groundAt(w.model, sh.position.x, sh.position.z);
  }
  function makeKiln(rng) {
    const kiln = new THREE.Group();
    kiln.add(mesh(geo('kiln', () => new THREE.CylinderGeometry(0.06, 0.075, 0.11, 10)), mat('#8a3f28'), 0, 0.055, 0));
    kiln.add(mesh(geo('kilntop', () => new THREE.CylinderGeometry(0.02, 0.06, 0.05, 10)), mat('#6d3020'), 0, 0.135, 0));
    for (let k = 0; k < 6; k++) kiln.add(mesh(geo('brick', () => new THREE.BoxGeometry(0.04, 0.02, 0.02)), mat('#b4472c'), 0.1 + (k % 3) * 0.045 - (k > 2 ? 0.02 : 0), 0.01 + (k > 2 ? 0.02 : 0), 0.02));
    kiln.rotation.y = rng() * 6;
    return kiln;
  }
  function makeCactus(rng) {
    const c = new THREE.Group();
    if (PM) {                                       // the one modelled in Blender, flower and all
      c.add(mesh(propGeo('cactus'), mat('#ffffff', { vertexColors: true })));
      c.scale.setScalar(1.1 + rng() * 0.4); c.rotation.y = rng() * 6;
      return c;
    }
    c.add(mesh(geo('cactus', () => new THREE.CylinderGeometry(0.018, 0.02, 0.12, 7)), mat('#4f7a3a'), 0, 0.06, 0));
    c.add(mesh(geo('arm', () => new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6)), mat('#4f7a3a'), 0.025, 0.08, 0));
    c.rotation.y = rng() * 6;
    return c;
  }
  // What stands on a tile and moves, or depends on the island's look: trees, sheep, a kiln, cacti. The
  // model names the spots for them (x, ground height, z, in the tile's own space); the group is turned
  // with the tile.
  function tileScenery(terrain, rng, look, model, rot) {
    const g = new THREE.Group(), pick = a => a[Math.floor(rng() * a.length)], d = model.d;
    g.rotation.y = rot;
    const c = Math.cos(rot), s = Math.sin(rot);
    const spotsOf = () => (d.spots || []).slice().sort(() => rng() - 0.5);
    const put = (o, [x, y, z], sink = 0) => { o.position.set(x, y - sink, z); g.add(o); return o; };
    if (terrain === 'forest') {
      const palm = look.trees === 'palm';
      (d.trees || []).filter((p, i) => !palm || i % 2 === 0).forEach(p => put(makeTree(rng, look, pick), p, 0.004));
    } else if (terrain === 'pasture') {
      spotsOf().slice(0, 5 + Math.floor(rng() * 3)).forEach(p => {
        const sh = put(makeSheep(rng), p);
        sh.userData.walk = { model, home: [p[0], p[2]], state: 'graze', timer: rng() * 5, rng: mulberry(Math.floor(rng() * 1e9)), tx: p[0], tz: p[2] };
      });
    } else if (terrain === 'hills') {
      const sp = spotsOf();
      if (sp[0]) put(makeKiln(rng), sp[0]);
    } else if (terrain === 'desert') {
      spotsOf().slice(0, 4).forEach(p => put(makeCactus(rng), p, 0.004));
    }
    if (d.vent) {                               // smoke from the crater
      const [x, h, z] = d.vent;
      g.userData.vent = new THREE.Vector3(x * c + z * s, h + 0.02, -x * s + z * c);
    }
    return g;
  }
  function scenery(terrain, rng, look = THEME_LOOK.classic) {
    const g = new THREE.Group();
    const pick = a => a[Math.floor(rng() * a.length)];
    if (terrain === 'forest') {
      for (const [x, z] of spots(rng, look.trees === 'palm' ? 9 : 13, 0.36, 0.7, look.trees === 'palm' ? 0.17 : 0.13)) {
        const tree = makeTree(rng, look, pick);
        tree.position.set(x, 0, z); g.add(tree);
      }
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
    const wall = '#' + new THREE.Color('#f1e4cc').lerp(new THREE.Color(color), 0.22).getHexString();   // plaster with a hint of the colour
    return {
      body: mat(color, { roughness: 0.5, ...o }),
      roof: mat(color, { roughness: 0.6, ...o }),
      trim: mat(shade(color, -0.5), { roughness: 0.6, ...o }),
      accent: mat(shade(color, -0.3), { roughness: 0.6, ...o }),
      wall: mat(wall, { roughness: 0.85, ...o }),
    };
  }
  function roofGeo(w, h, d) {
    const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g;
  }
  // The pieces modelled in Blender (pieces.js, made by tools/pieces.py). Each part names its
  // material slot: body, roof, trim, accent and wall come from the player's colour; wood, stone,
  // doors, lit windows and flower boxes keep their own, as do the Bandit's.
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
      wood: () => mat('#5e3f26', { roughness: 0.85, ...o }),
      stone: () => mat('#a7a196', { roughness: 0.95, ...o }),
      door: () => mat('#7a4a28', { roughness: 0.8, ...o }),
      window: () => mat('#ffd77a', { emissive: '#ffae3d', emissiveIntensity: 0.55, roughness: 0.4, ...o }),
      flower: () => mat('#e2493b', { roughness: 0.8, ...o }),
      leaf: () => mat('#4f8f34', { roughness: 0.8, ...o }),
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
  const CHIMNEY = { village: new THREE.Vector3(0.05, 0.27, -0.036), town: new THREE.Vector3(-0.135, 0.365, -0.045) };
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
  const LOOK0 = new THREE.Vector3(0, 0, 0.35);       // where the camera looks unless the board is dragged aside
  function intro() {
    view.look.copy(LOOK0);
    if (reduceMotion) return;
    introAnim = { t0: performance.now(), dur: 2600, from: { theta: -1.1, phi: 0.36, zoom: 1.75 }, to: { theta: 0, phi: restPhi(), zoom: 1 } };
  }
  function stopIntro() { introAnim = null; }

  function stepLife(now, dt) {
    const t = now / 1000;
    const waves = wCur.waves, wind = wCur.wind, bad = Math.min(1, Math.max(0, (waves - 1.3) / 1.5));   // bad: how stormy
    if (life.cloudTex) { life.cloudTex.offset.x += dt * 0.006; life.cloudTex.offset.y += dt * 0.0025; }
    life.foam.forEach((f, k) => { f.material.opacity = Math.min(0.6, (0.16 + 0.3 * Math.max(0, Math.sin(t * (1.15 + bad) + k * Math.PI))) * (0.7 + 0.3 * waves)); });
    for (const tr of life.sway) {
      const p = tr.userData.sway;
      tr.rotation.z = (Math.sin(t * (1.7 + bad) + p) * 0.045 + Math.sin(t * 0.6 + p * 2) * 0.02) * wind + bad * 0.05;
      tr.rotation.x = Math.sin(t * 1.3 + p * 1.5) * 0.03 * wind;
    }
    for (const sh of life.sheep) stepSheep(sh, Math.min(dt, 0.1), t);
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
      if (a.look) view.look.lerpVectors(a.look, b.look, e);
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
    spring: { sun: '#fff0d8', sunI: 2.75, hemi: '#f2f0dc', hemiI: 0.9, tint: { forest: '#eaffe0', pasture: '#e4ffd0', fields: '#f4f8dc', hills: '#f4ffe8' }, broad: ['#7cc04a', 0.35], conifer: null, crop: ['#86bf52', 0.7], snow: 0 },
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

  function leaf(color, kind, o = {}) {
    const m = mat(color, o);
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
    for (const [m, t] of tileMats) if (t) m.color.lerp(tintTo[t], f);
    snowU.value = wCur.snow;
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
    const keep = { theta: view.theta, phi: view.phi, zoom: view.zoom }, look = view.look.clone(), to = introAnim.to;
    Object.assign(view, { theta: to.theta, phi: to.phi, zoom: to.zoom }); if (to.look) view.look.copy(to.look); updateCamera();
    try { return spotFromView(); } finally { Object.assign(view, keep); view.look.copy(look); updateCamera(); }
  }
  function spotFromView() {
    const right = new THREE.Vector3(Math.cos(view.theta), 0, -Math.sin(view.theta));
    const toCam = new THREE.Vector3(Math.sin(view.theta), 0, Math.cos(view.theta));
    const m = Math.min(48, W * 0.1);                 // the dice spread out a little around the spot
    const free = { x0: insets.left + m, x1: W - insets.right - m, y0: insets.top + m, y1: H - insets.bottom - m };
    const A = FRAME_OUT * boardScale * Math.cos(Math.PI / 6);
    let best = null, bestBad = Infinity;
    camera.updateMatrixWorld();
    // on a tall phone screen the board fills the width: the room is in front of it and behind it
    const order = H > W * 1.25 ? [90, 70, 110, -90, -65, -115, 0, 180] : [0, 18, -18, 180, 162, 198, 40, 140, -90, -65, -115];
    for (const deg of order) {
      const a = deg * Math.PI / 180;
      const dir = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(toCam, Math.sin(a));
      // just outside the frame in that direction (its sides are nearer than its corners)
      let m = 0;
      for (let i = 0; i < 6; i++) { const b = Math.PI / 6 + i * Math.PI / 3; m = Math.max(m, dir.x * Math.cos(b) + dir.z * Math.sin(b)); }
      const at = dir.clone().multiplyScalar(A / m + 0.85).setY(TABLE_Y);
      const [x, y] = toScreen(at);
      const bad = Math.max(0, free.x0 - x) + Math.max(0, x - free.x1) + Math.max(0, free.y0 - y) + Math.max(0, y - free.y1);
      if (bad === 0) return { at, dir, toCam, bad };
      if (bad < bestBad) { bestBad = bad; best = { at, dir, toCam, bad }; }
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
    let spot = diceSpot(), back = null;
    // zoomed in (or dragged aside) so far that the dice would land off screen: the camera glides
    // out to the whole board while they are in the air, and back in once they have settled
    if (spot.bad > 0 && (view.zoom < 0.999 || view.look.distanceToSquared(LOOK0) > 1e-4)) {
      back = { theta: view.theta, phi: view.phi, zoom: view.zoom, look: view.look.clone() };
      const out = { theta: view.theta, phi: view.phi, zoom: 1, look: LOOK0.clone() };
      introAnim = { t0: performance.now(), dur: 650, from: back, to: out };
      spot = diceSpot();
      back.out = out;
    }
    const sim = simulate(spot);
    sim.bodies.forEach((b, k) => dice[k].mesh.quaternion.copy(faceTurn(d[k], faceVec(b.up))));
    diceGroup.visible = true;
    diceShown = d.join(',');
    diceAnim = { t0: performance.now(), sim, done, hit: 0, back };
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
    if (t >= sim.dur) {
      const cb = diceAnim.done, back = diceAnim.back;
      diceAnim = null; cb();
      if (back) setTimeout(() => glideBack(back), 1600);
    }
  }
  // after a throw that took the camera out: back to where the player was, unless they have moved
  // the view themselves in the meantime (or another throw is under way)
  function glideBack(back) {
    const o = back.out;
    const near = (a, b) => Math.abs(a - b) < 1e-4;
    if (diceAnim || introAnim || !near(view.zoom, o.zoom) || !near(view.theta, o.theta) || !near(view.phi, o.phi) || view.look.distanceTo(o.look) > 1e-4) return;
    introAnim = { t0: performance.now(), dur: 650, from: { ...o, look: o.look.clone() }, to: { theta: back.theta, phi: back.phi, zoom: back.zoom, look: back.look } };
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
    const keep = { zoom: view.zoom, theta: view.theta, phi: view.phi, look: view.look.clone() };
    view.zoom = 1; view.look.copy(LOOK0);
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
    view.look.copy(keep.look); delete keep.look;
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
  // How sharp to draw: a retina screen's full resolution on a big window is more pixels than many
  // laptop graphics chips can shade at a steady frame rate, so the canvas keeps to a pixel budget
  // (a little over 1080p; a phone or a small window still gets its full sharpness).
  const PIXEL_BUDGET = 2.6e6;
  function pixelRatio(w = W, h = H) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return Math.max(1, Math.min(dpr, Math.sqrt(PIXEL_BUDGET / Math.max(1, w * h))));
  }
  function resize() {
    if (!api.ok) return;
    const r = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    // A new size empties the canvas until it is drawn again. Panels that grow or shrink by a few
    // pixels used to do this on every tap (a blink on phones): only a real change of the canvas'
    // own size reallocates it, and then the picture is drawn again straight away.
    const sized = w !== W || h !== H || pixelRatio(w, h) !== renderer.getPixelRatio();
    W = w; H = h;
    if (sized) { renderer.setPixelRatio(pixelRatio()); renderer.setSize(W, H, false); }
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
    if (sized) draw();
  }
  // the camera's usual tilt: on a tall phone screen it looks down more steeply, so the board,
  // which is as wide as the screen there, also uses more of its height
  const restPhi = () => (H > W * 1.25 ? 0.62 : 0.88);
  function resetView() { stopIntro(); view.theta = 0; view.phi = restPhi(); view.zoom = 1; view.look.copy(LOOK0); view.dist = fitDist(); updateCamera(); }
  function attachControls() {
    let down = null, pinch = null;
    const fingers = new Map();                     // touch pointers on the canvas: id -> { x, y }
    canvas.addEventListener("pointerdown", stopIntro);
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size >= 2) { down = null; startPinch(); return; }   // two fingers: zoom and slide, not turn
      if (!api.canOrbit()) return;
      down = { x: e.clientX, y: e.clientY, theta: view.theta, phi: view.phi, moved: false, id: e.pointerId };
    });
    // Two fingers on a phone: pinch to zoom, move both to slide the board (it can't slide away).
    const pair = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    function startPinch() { const p = pair(); pinch = { ...p, zoom: view.zoom, look: view.look.clone() }; }
    function movePinch() {
      const p = pair();
      view.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, pinch.zoom * pinch.d / Math.max(20, p.d)));
      const px = 2 * Math.tan(camera.fov * Math.PI / 360) * view.dist * view.zoom / H;   // world units per pixel at the board
      const right = new THREE.Vector3(Math.cos(view.theta), 0, -Math.sin(view.theta));
      const ahead = new THREE.Vector3(-Math.sin(view.theta), 0, -Math.cos(view.theta));
      const look = pinch.look.clone().addScaledVector(right, -(p.x - pinch.x) * px).addScaledVector(ahead, (p.y - pinch.y) * px / Math.max(0.35, Math.cos(view.phi)));
      const off = look.sub(LOOK0).setY(0), R = FRAME_IN * boardScale * 0.75;
      if (off.length() > R) off.setLength(R);
      view.look.copy(LOOK0).add(off);
      updateCamera();
    }
    const lift = e => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; };
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', e => { lift(e); down = null; canvas.style.cursor = ''; });
    window.addEventListener('pointermove', e => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && fingers.size >= 2) { movePinch(); return; }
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
    if (seaMesh) {                                 // the waves grow with the weather; white crests only when it blows
      const w = wCur.waves;
      seaU.uTime.value = reduceMotion ? 0 : now / 1000 * (0.75 + 0.25 * w);
      seaU.uAmp.value = 0.02 * (0.6 + 0.4 * w);
      seaU.uFoam.value = Math.min(0.8, 0.12 + 0.22 * (w - 1));
    }
    for (const [m] of tileMats) if (m.userData.lava) m.emissiveIntensity = 0.85 + 0.15 * Math.sin(now / 430) + 0.08 * Math.sin(now / 170);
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

    draw();
  }
  function draw() {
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
