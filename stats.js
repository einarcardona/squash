// Rena beräkningar, samma regler som i Squashtabellen (Excel).
// evening = { date: 'YYYY-MM-DD', games: { playerId: antal } }  – saknas spelaren var hen inte med.

export const TIE = 'tie';

export function seasonOf(date) {
  const [y, m] = date.split('-').map(Number);
  return `${m <= 6 ? 'VT' : 'HT'} ${y}`;
}

const seasonKey = (s) => s.slice(3) + (s.startsWith('VT') ? '1' : '2');
export function seasonsOf(evenings, today) {
  const set = new Set(evenings.map((e) => seasonOf(e.date)));
  if (today) set.add(seasonOf(today));
  return [...set].sort((a, b) => seasonKey(b).localeCompare(seasonKey(a)));
}

export function isoWeek(date) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d - jan1) / 864e5 + 1) / 7);
}

export function winnerOf(games) {
  const list = Object.entries(games);
  if (!list.length) return null;
  const max = Math.max(...list.map(([, n]) => n));
  const top = list.filter(([, n]) => n === max);
  return top.length > 1 ? TIE : top[0][0];
}

const FORM = 5; // så många kvällar räknas i formen

export function table(players, evenings) {
  const evs = [...evenings].sort((a, b) => a.date.localeCompare(b.date));
  const winners = evs.map((e) => winnerOf(e.games));
  return players
    .map((p) => {
      const results = evs.filter((e) => p.id in e.games).map((e) => e.games[p.id]);
      const nights = results.length;
      const games = results.reduce((a, b) => a + b, 0);
      const wins = winners.filter((w) => w === p.id).length;
      const avg = nights ? games / nights : 0;
      // Egna game minus snittet för dem som var med, kväll för kväll.
      const over = evs.filter((e) => p.id in e.games).reduce((s, e) => {
        const all = Object.values(e.games);
        return s + e.games[p.id] - all.reduce((a, b) => a + b, 0) / all.length;
      }, 0);
      const recent = results.slice(-FORM);
      // En kväll som någon annan vann, som slutade lika eller som spelaren missade bryter sviten.
      let streak = 0;
      let longest = 0;
      for (const w of winners) {
        streak = w === p.id ? streak + 1 : 0;
        longest = Math.max(longest, streak);
      }
      return {
        id: p.id, name: p.name, order: p.order ?? 0,
        nights, games, wins, avg, streak, longest,
        over: Math.round(over * 1e6) / 1e6 || 0, // tar bort räknefel långt bak i decimalerna
        form: recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0,
        formNights: recent.length,
        best: Math.max(0, ...results),
        attendance: evs.length ? nights / evs.length : 0,
        winRate: nights ? wins / nights : 0,
      };
    })
    .filter((r) => r.nights > 0)
    .sort((a, b) => b.games - a.games || b.wins - a.wins || b.nights - a.nights || a.order - b.order);
}

// Spelaren mot var och en av de andra. Dueller = kvällar med bara de två, och de räknas också som gemensamma.
export function meetings(id, players, evenings) {
  return players.filter((p) => p.id !== id).map((p) => {
    const shared = evenings.filter((e) => id in e.games && p.id in e.games);
    const duels = shared.filter((e) => Object.keys(e.games).length === 2);
    const sum = (who) => duels.reduce((s, e) => s + e.games[who], 0);
    const more = (a, b) => shared.filter((e) => e.games[a] > e.games[b]).length;
    const won = more(id, p.id);
    const lost = more(p.id, id);
    return {
      id: p.id, name: p.name,
      duels: { nights: duels.length, games: sum(id), against: sum(p.id) },
      shared: { nights: shared.length, won, lost, ties: shared.length - won - lost },
    };
  }).filter((m) => m.shared.nights);
}

// Kväll för kväll för varje spelare: game den kvällen (null = inte med) och sammanlagt hittills.
export function history(players, evenings) {
  const evs = [...evenings].sort((a, b) => a.date.localeCompare(b.date));
  return {
    dates: evs.map((e) => e.date),
    lines: players.filter((p) => evs.some((e) => p.id in e.games)).map((p) => {
      let sum = 0;
      return {
        id: p.id, name: p.name,
        night: evs.map((e) => e.games[p.id] ?? null),
        total: evs.map((e) => { sum += e.games[p.id] ?? 0; return sum; }),
      };
    }),
  };
}

// Vad en kväll kostar i klipp. Ett klipp gäller antingen en bana eller en person, i ett visst antal minuter.
export function klippFor(cfg, players) {
  if (!players) return 0;
  const units = cfg.per === 'person' ? players : Math.ceil(players / cfg.perCourt);
  return units * Math.ceil(cfg.minutes / cfg.minutesPerKlipp);
}

// Uppskattade kalorier per spelare: { playerId: kcal }. Två spelar åt gången på varje bana,
// så är de tre på en bana spelar var och en två tredjedelar av tiden. Vilan räknas inte.
export const KCAL = 650; // per timme, ungefär vad en studie av motionärer mätte (661)
export function calories(evenings, cfg) {
  const { minutes = 60, perCourt = 3, kcal = KCAL } = cfg ?? {};
  const sum = {};
  for (const e of evenings) {
    const ids = Object.keys(e.games);
    const share = Math.min(1, (2 * Math.ceil(ids.length / perCourt)) / ids.length);
    for (const id of ids) sum[id] = (sum[id] ?? 0) + kcal * (minutes / 60) * share;
  }
  return sum;
}

// Hur många kvällar klippen räcker: [om alla kommer, om en saknas].
export function klippRange(cfg, left, players) {
  const all = Math.max(2, players);
  return [all, Math.max(2, all - 1)].map((n) => Math.floor(left / klippFor(cfg, n)));
}

// Köpta minus använda klipp. Det som registrerades innan räkningen började saknar klipp och räknas inte.
export const klippMoves = (evenings, payments) => payments.reduce((s, p) => s + (p.klipp ?? 0), 0)
  - evenings.reduce((s, e) => s + (e.klipp ?? 0), 0);

// Turordning för klippkort: den vars senaste köp ligger längst bak i tiden står på tur.
// Vid lika datum avgör köpet dessförinnan. Den som aldrig köpt går först.
export function cardQueue(players, payments) {
  const dates = (id) => payments.filter((p) => p.playerId === id).map((p) => p.date).sort().reverse();
  return players
    .filter((p) => p.active !== false)
    .map((p) => ({ ...p, dates: dates(p.id) }))
    .sort((a, b) => {
      for (let i = 0; i < Math.max(a.dates.length, b.dates.length); i++) {
        const c = (a.dates[i] || '').localeCompare(b.dates[i] || '');
        if (c) return c;
      }
      return (a.order ?? 0) - (b.order ?? 0);
    });
}
