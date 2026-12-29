// Säkerhetskopia: vad som följer med i exportfilen och hur en importfil läses. Inga e-postadresser.

export const VERSION = 1;

// Bara namngivna fält följer med. Annars skulle updatedBy (en e-postadress) hamna i filen.
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const PLAYER = ['id', 'name', 'order', 'active'];
const EVENING = ['date', 'games', 'klipp'];
const PAYMENT = ['id', 'playerId', 'date', 'cost', 'klipp'];
const KLIPP = ['start', 'perCard', 'per', 'minutesPerKlipp', 'minutes', 'perCourt', 'kcal'];

export function exportData({ players, evenings, payments, klipp }) {
  return {
    version: VERSION,
    players: players.map((p) => pick(p, PLAYER)),
    evenings: evenings.map((e) => pick(e, EVENING)),
    payments: payments.map((p) => pick(p, PAYMENT)),
    ...(klipp ? { klipp: pick(klipp, KLIPP) } : {}),
  };
}

// Gör om en fil till det som ska skrivas, och räknar vad som redan finns. Kastar fel om det är fel sorts fil.
export function readImport(file, { evenings, payments }) {
  if (![file?.players, file?.evenings, file?.payments].every(Array.isArray) || (file.version ?? 0) > VERSION) throw new Error('fel sorts fil');
  // En äldre fil vet inget om klipp. Då behålls de som redan är sparade. En exportfil återställs precis som den är.
  const old = file.version === undefined;
  const known = (list, id) => list.find((x) => x.id === id);
  const keep = (item, saved) => {
    const klipp = item.klipp ?? (old ? saved?.klipp : undefined);
    return klipp === undefined ? item : { ...item, klipp };
  };
  const ids = new Set();
  const paymentId = (p) => {
    const base = p.id ?? `${p.date}_${p.playerId}`;
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}_${n}`;
    ids.add(id);
    return id;
  };
  const data = {
    players: file.players.map((p) => ({ ...pick(p, PLAYER), order: p.order ?? 0, active: p.active !== false })),
    evenings: file.evenings.map((e) => keep(pick(e, EVENING), known(evenings, e.date))),
    payments: file.payments.map((p) => {
      const id = paymentId(p);
      return keep({ ...pick(p, PAYMENT), id }, known(payments, id));
    }),
    klipp: file.klipp ? pick(file.klipp, KLIPP) : null,
  };
  return {
    data,
    overwrites: {
      evenings: data.evenings.filter((e) => known(evenings, e.date)).length,
      payments: data.payments.filter((p) => known(payments, p.id)).length,
    },
  };
}
