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

  let state = { phase: 'loading', players: [], evenings: [], payments: [], members: [] };
  let stops = [];
  const set = (patch) => { state = { ...state, ...patch }; emit(state); };
  const stopAll = () => { stops.forEach((f) => f()); stops = []; };

  async function enter(user) {
    stopAll();
    if (!user) return set({ phase: 'signedout', email: null, admin: false, players: [], evenings: [], payments: [], members: [] });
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

    saveEvening(oldDate, { date, games }) {
      const b = writeBatch(db);
      if (oldDate && oldDate !== date) b.delete(doc(db, 'evenings', oldDate));
      b.set(doc(db, 'evenings', date), { date, games, ...stamp() });
      send(b.commit());
    },
    deleteEvening: (date) => send(deleteDoc(doc(db, 'evenings', date))),
    savePayment: ({ playerId, date, cost }) => put('payments', `${date}_${playerId}`, { playerId, date, cost, ...stamp() }),
    deletePayment: (id) => send(deleteDoc(doc(db, 'payments', id))),
    savePlayer: ({ id, name, order, active }) => put('players', id, { name, order, active }),
    saveMember: ({ email, playerId, admin }) => put('members', email.toLowerCase(), { playerId, admin }),
    deleteMember: (email) => send(deleteDoc(doc(db, 'members', email))),
    async importData(data) {
      const b = writeBatch(db);
      for (const p of data.players) b.set(doc(db, 'players', p.id), { name: p.name, order: p.order, active: p.active });
      for (const e of data.evenings) b.set(doc(db, 'evenings', e.date), { date: e.date, games: e.games, ...stamp() });
      for (const p of data.payments) b.set(doc(db, 'payments', `${p.date}_${p.playerId}`), { ...p, ...stamp() });
      await b.commit();
    },
  };
}
