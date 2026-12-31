// 저장소: 실제 사용은 Firebase, localhost 의 ?demo 는 이 브라우저에만 저장(시험용)
import { firebaseConfig, ownerUid } from './firebase-config.js';
const V = 'https://www.gstatic.com/firebasejs/13.5.1';
export const demo = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('demo');

export async function openStore() { return demo ? demoStore() : fireStore(); }

async function fireStore() {
  if (!firebaseConfig) throw new Error('Firebase 설정이 없습니다');
  const [{ initializeApp }, A, F] = await Promise.all([import(`${V}/firebase-app.js`), import(`${V}/firebase-auth.js`), import(`${V}/firebase-firestore.js`)]);
  const app = initializeApp(firebaseConfig), auth = A.getAuth(app);
  let db;
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch { db = F.getFirestore(app); }
  const col = n => F.collection(db, 'users', auth.currentUser.uid, n);
  const ref = (n, id) => F.doc(col(n), id);
  return {
    allowed: u => u.uid === ownerUid,
    onUser: cb => A.onAuthStateChanged(auth, cb),
    signIn: () => { const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return A.signInWithPopup(auth, p); },
    signOut: () => A.signOut(auth),
    watch: (n, cb, err) => F.onSnapshot(col(n), { includeMetadataChanges: true }, s => cb(s.docs.map(d => ({ ...d.data(), id: d.id })), { pending: s.metadata.hasPendingWrites, cached: s.metadata.fromCache }), err),
    newId: () => F.doc(col('events')).id,
    // ops: [['set'|'merge'|'delete', 컬렉션, id, 데이터]]
    commit: ops => {
      const b = F.writeBatch(db);
      for (const [op, n, id, data] of ops) op === 'delete' ? b.delete(ref(n, id)) : b.set(ref(n, id), data, { merge: op === 'merge' });
      return b.commit();
    },
    get: async (n, id) => { const d = await F.getDoc(ref(n, id)); return d.exists() ? d.data() : null; },
    all: async n => (await F.getDocs(col(n))).docs.map(d => ({ ...d.data(), id: d.id })),
  };
}

function demoStore() {
  const KEY = 'demo-store', data = JSON.parse(localStorage.getItem(KEY) || '{"events":{},"images":{},"settings":{}}'), subs = [];
  const list = n => Object.entries(data[n]).map(([id, v]) => ({ ...v, id }));
  const fire = () => { localStorage.setItem(KEY, JSON.stringify(data)); subs.forEach(([n, cb]) => cb(list(n), {})); };
  let user = cb => cb;
  return {
    allowed: () => true,
    onUser: cb => { user = cb; cb({ displayName: '시험 모드', email: '' }); }, signIn: async () => user({ displayName: '시험 모드' }), signOut: async () => user(null),
    watch: (n, cb) => { const s = [n, cb]; subs.push(s); queueMicrotask(() => cb(list(n), {})); return () => subs.splice(subs.indexOf(s), 1); },
    newId: () => crypto.randomUUID(),
    commit: async ops => { for (const [op, n, id, d] of ops) op === 'delete' ? delete data[n][id] : data[n][id] = structuredClone(op === 'merge' ? { ...data[n][id], ...d } : d); fire(); },
    get: async (n, id) => data[n][id] || null, all: async n => list(n),
  };
}
