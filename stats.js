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
      let stable = null;
      if (nights > 1 && avg > 0) {
        const sd = Math.sqrt(results.reduce((s, n) => s + (n - avg) ** 2, 0) / (nights - 1));
        stable = 1 - sd / avg;
      }
      let streak = 0;
      for (let i = winners.length - 1; i >= 0 && winners[i] === p.id; i--) streak++;
      return {
        id: p.id, name: p.name, order: p.order ?? 0,
        nights, games, wins, avg, stable, streak,
        attendance: evs.length ? nights / evs.length : 0,
        winRate: nights ? wins / nights : 0,
      };
    })
    .filter((r) => r.nights > 0)
    .sort((a, b) => b.games - a.games || b.wins - a.wins || b.nights - a.nights || a.order - b.order);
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
