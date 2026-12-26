import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, signOut,
  GoogleAuthProvider, signInWithPopup,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, onSnapshot, setDoc, deleteDoc, writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';

// Reglerna kontrollerar inte varje resultat, så se till att allt som visas är tal.
const clean = (d) => (d.games
  ? { ...d, games: Object.fromEntries(Object.entries(d.games).map(([id, n]) => [id, Number(n) || 0])) }
  : d);

export function createStore(config, emit, onError) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  auth.languageCode = 'sv';
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });

  let state = { phase: 'loading', players: [], evenings: [], payments: [], members: [], klipp: null };
  let stops = [];
  const set = (patch) => { state = { ...state, ...patch }; emit(state); };
  const stopAll = () => { stops.forEach((f) => f()); stops = []; };

  async function enter(user) {
    stopAll();
    if (!user) return set({ phase: 'signedout', email: null, admin: false, players: [], evenings: [], payments: [], members: [], klipp: null });
    const email = user.email.toLowerCase();
    if (!user.emailVerified) return set({ phase: 'verify', email });
    let me;
    try {
      // Nyss bekräftad adress: den sparade inloggningen vet inte om det förrän den förnyas.
      const { claims } = await user.getIdTokenResult();
      if (!claims.email_verified) await user.getIdToken(true);
      me = await getDoc(doc(db, 'members', email));
    } catch (e) {
      return set({ phase: e.code === 'permission-denied' ? 'denied' : 'offline', email });
    }
    if (auth.currentUser !== user) return;
    if (!me.exists()) return set({ phase: 'denied', email });
    const admin = me.data().admin === true;
    const names = ['players', 'evenings', 'payments', ...(admin ? ['members'] : [])];
    const waiting = new Set(names);
    set({ email, admin, me: me.data().playerId || null });
    stops = names.map((name) => onSnapshot(collection(db, name), (snap) => {
      waiting.delete(name);
      set({
        [name]: snap.docs.map((d) => clean({ ...d.data(), id: d.id })),
        ...(waiting.size ? {} : { phase: 'ready' }),
      });
    }, (e) => { if (auth.currentUser) onError(e); }));
    // Klippräkningen är ett tillägg: går den inte att läsa ska resten av appen fungera ändå.
    stops.push(onSnapshot(doc(db, 'settings', 'klipp'), (d) => set({ klipp: d.exists() ? d.data() : null }), console.warn));
  }
  onAuthStateChanged(auth, enter);

  // Skrivningar syns direkt lokalt och synkas när det finns nät, så vi väntar inte på dem.
  const send = (promise) => { promise.catch(onError); };
  const stamp = () => ({ updatedBy: state.email, updatedAt: new Date().toISOString() });
  const put = (name, id, data) => send(setDoc(doc(db, name, id), data));

  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' }); // låt alltid personen välja konto

  return {
    signInGoogle: () => signInWithPopup(auth, google),
    signIn: (email, pw) => signInWithEmailAndPassword(auth, email, pw),
    async signUp(email, pw) {
      const { user } = await createUserWithEmailAndPassword(auth, email, pw);
      await sendEmailVerification(user);
    },
    reset: (email) => sendPasswordResetEmail(auth, email),
    resend: () => sendEmailVerification(auth.currentUser),
    async recheck() {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      await enter(auth.currentUser);
    },
    signOut: () => signOut(auth),

    saveEvening(oldDate, { date, games, klipp }) {
      const b = writeBatch(db);
      if (oldDate && oldDate !== date) b.delete(doc(db, 'evenings', oldDate));
      b.set(doc(db, 'evenings', date), { date, games, ...(klipp === undefined ? {} : { klipp }), ...stamp() });
      send(b.commit());
    },
    deleteEvening: (date) => send(deleteDoc(doc(db, 'evenings', date))),
    savePayment({ playerId, date, cost, klipp }) {
      // Två kort samma dag av samma person ska bli två köp.
      const base = `${date}_${playerId}`;
      let id = base;
      for (let n = 2; state.payments.some((p) => p.id === id); n++) id = `${base}_${n}`;
      put('payments', id, { playerId, date, cost, ...(klipp === undefined ? {} : { klipp }), ...stamp() });
    },
    saveKlipp: (cfg) => put('settings', 'klipp', { ...cfg, ...stamp() }),
    deletePayment: (id) => send(deleteDoc(doc(db, 'payments', id))),
    savePlayer: ({ id, name, order, active }) => put('players', id, { name, order, active }),
    saveMember: ({ email, playerId, admin }) => put('members', email.toLowerCase(), { playerId, admin }),
    deleteMember: (email) => send(deleteDoc(doc(db, 'members', email))),
    async importData(data) {
      const b = writeBatch(db);
      for (const { id, ...p } of data.players) b.set(doc(db, 'players', id), p);
      for (const e of data.evenings) b.set(doc(db, 'evenings', e.date), { ...e, ...stamp() });
      for (const { id, ...p } of data.payments) b.set(doc(db, 'payments', id), { ...p, ...stamp() });
      if (data.klipp) b.set(doc(db, 'settings', 'klipp'), { ...data.klipp, ...stamp() });
      await b.commit();
    },
  };
}
