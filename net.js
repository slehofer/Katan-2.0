'use strict';
// Hexhold — online rooms.
// A room is one JSON document that every device in it watches. Any device may change it, but only
// through update(), which runs as a transaction: two moves made at the same moment never overwrite
// each other, the later one is simply re-run on top of the earlier.
//
// Backends:
//   firebase  the real thing (needs FIREBASE_CONFIG in config.js)
//   local     a stand-in for testing: rooms live in localStorage and every tab of this browser is a
//             separate player (open the page with ?net=local)

const Net = (() => {
  const params = new URLSearchParams(location.search);
  const hasConfig = typeof FIREBASE_CONFIG !== 'undefined' && !!FIREBASE_CONFIG;
  const mode = params.get('net') === 'local' ? 'local' : hasConfig ? 'firebase' : null;

  // Who this device is. Kept across reloads so a player gets their seat back.
  // In local test mode each tab is its own player, so the id lives in the tab only.
  const idStore = mode === 'local' ? sessionStorage : localStorage;
  let myId = idStore.getItem('hexhold-client');
  if (!myId) { myId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); idStore.setItem('hexhold-client', myId); }

  const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
  const newCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

  // A room is stored as a JSON string: Firebase would otherwise drop empty lists and nulls.
  const encode = room => ({ doc: JSON.stringify(room), at: Date.now() });
  const decode = v => { try { return v && v.doc ? JSON.parse(v.doc) : null; } catch (e) { return null; } };

  // ------------------------------------------------------------ firebase
  const FB_VER = '10.12.2';
  let fbReady = null, db = null;
  function loadScript(src) {
    return new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Could not load ' + src));
      document.head.appendChild(s);
    });
  }
  const firebaseBackend = {
    ready() {
      if (!fbReady) {
        fbReady = loadScript(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app-compat.js`)
          .then(() => loadScript(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-database-compat.js`))
          .then(() => { firebase.initializeApp(FIREBASE_CONFIG); db = firebase.database(); })
          .catch(e => { fbReady = null; throw e; });
      }
      return fbReady;
    },
    watch(code, cb) {
      const ref = db.ref('rooms/' + code);
      const h = ref.on('value', snap => cb(decode(snap.val())), err => cb(null, err));
      return () => ref.off('value', h);
    },
    update(code, fn) {
      return db.ref('rooms/' + code).transaction(cur => {
        const out = fn(decode(cur));
        return out === undefined ? undefined : out === null ? null : encode(out);   // null deletes the room
      }).then(({ committed, snapshot }) => ({ committed, room: decode(snapshot.val()) }));
    },
    onConnection(cb) {
      const ref = db.ref('.info/connected');
      const h = ref.on('value', s => cb(!!s.val()));
      return () => ref.off('value', h);
    },
  };

  // ------------------------------------------------------------ local stand-in
  const KEY = code => 'hexhold-room-' + code;
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('hexhold-net') : null;
  const localWatchers = new Set();
  const readLocal = code => { try { return decode(JSON.parse(localStorage.getItem(KEY(code)))); } catch (e) { return null; } };
  function notifyLocal(code) { setTimeout(() => localWatchers.forEach(w => { if (w.code === code) w.cb(readLocal(code)); }), 30); }
  if (chan) chan.onmessage = e => notifyLocal(e.data.code);
  const localBackend = {
    ready: () => Promise.resolve(),
    watch(code, cb) {
      const w = { code, cb };
      localWatchers.add(w);
      setTimeout(() => cb(readLocal(code)), 30);
      return () => localWatchers.delete(w);
    },
    update(code, fn) {
      const out = fn(readLocal(code));
      if (out === undefined) return Promise.resolve({ committed: false, room: readLocal(code) });
      if (out === null) localStorage.removeItem(KEY(code));
      else localStorage.setItem(KEY(code), JSON.stringify(encode(out)));
      notifyLocal(code);
      if (chan) chan.postMessage({ code });
      return Promise.resolve({ committed: true, room: readLocal(code) });
    },
    onConnection(cb) { cb(true); return () => {}; },
  };

  const backend = mode === 'firebase' ? firebaseBackend : mode === 'local' ? localBackend : null;
  return {
    mode, available: !!backend, myId, newCode, cleanCode, store: idStore,
    ready: () => backend ? backend.ready() : Promise.reject(new Error('Online play is not set up')),
    watch: (code, cb) => backend.watch(code, cb),
    update: (code, fn) => backend.update(code, fn),
    onConnection: cb => backend.onConnection(cb),
  };
})();
