import { table, history, meetings, seasonsOf, seasonOf, isoWeek, winnerOf, cardQueue, klippFor, klippMoves, klippRange, calories, KCAL, TIE } from './stats.js';
import { exportData, readImport } from './backup.js';
import { firebaseConfig } from './config.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (n) => (n === null ? '–' : `${Math.round(n * 100)} %`);
const dec = (n) => n.toLocaleString('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const plus = (n) => n.toLocaleString('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const kr = (n) => `${n.toLocaleString('sv-SE')} kr`;
const today = () => new Date().toLocaleDateString('sv-SE');
const niceDate = (d, o = { day: 'numeric', month: 'short' }) => new Date(d + 'T12:00').toLocaleDateString('sv-SE', o);
const longDate = (d) => niceDate(d, { day: 'numeric', month: 'short', year: 'numeric' });

let store;
let state = { phase: 'loading' };
let tab = 'table';
let season = null;
let gate = 'in';
let draft = null; // öppet formulär
let armed = null; // knapp som väntar på en andra tryckning

const nameOf = (id) => state.players.find((p) => p.id === id)?.name ?? 'Okänd';
const sorted = () => [...state.players].sort((a, b) => a.order - b.order);
const active = () => sorted().filter((p) => p.active !== false);
const inSeason = () => state.evenings.filter((e) => season === 'all' || seasonOf(e.date) === season);

function toast(text) {
  $('#toast').textContent = text;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $('#toast').textContent = ''; }, 4500);
}

const ERR = {
  'auth/invalid-credential': 'Fel e-post eller lösenord.',
  'auth/email-already-in-use': 'Det finns redan ett konto med den adressen. Logga in i stället.',
  'auth/weak-password': 'Välj ett lösenord med minst 6 tecken.',
  'auth/invalid-email': 'E-postadressen ser inte rätt ut.',
  'auth/too-many-requests': 'För många försök. Vänta en stund och prova igen.',
  'auth/network-request-failed': 'Ingen kontakt med servern. Kolla nätet och prova igen.',
  'auth/operation-not-allowed': 'Det här sättet att logga in är inte påslaget.',
  'auth/popup-blocked': 'Webbläsaren stoppade Googles fönster. Tillåt popup-fönster och prova igen.',
  'permission-denied': 'Du har inte behörighet att göra det här.',
};
// Personen stängde själv Googles fönster: inget fel att visa.
const CANCELLED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];
const fail = (e) => {
  if (CANCELLED.includes(e.code)) return;
  console.error(e);
  toast(ERR[e.code] || `Något gick fel (${e.code || e.message}).`);
};

/* ---------- Vyer ---------- */

const BALL = '<span class="ball" aria-hidden="true"></span>';

const fab = (a, label) => `<button class="fab" data-a="${a}" aria-label="${label}"><svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M12 4v16M4 12h16"/></svg></button>`;

function render() {
  if (state.phase !== 'ready') { $('#app').innerHTML = gateView(); return; }
  const seasons = seasonsOf(state.evenings, today());
  // Visa senaste säsongen som har resultat tills första kvällen i den nya är spelad.
  if (!season) season = state.evenings.length ? seasonsOf(state.evenings)[0] : seasons[0];
  const picker = tab === 'table' || tab === 'evenings'
    ? `<select data-change="season" aria-label="Säsong">${[...seasons, 'all'].map((s) =>
      `<option value="${s}" ${s === season ? 'selected' : ''}>${s === 'all' ? 'Alla säsonger' : s}</option>`).join('')}</select>` : '';
  const titles = { table: 'Tabell', evenings: 'Kvällar', cards: 'Klippkort', more: 'Mer' };
  const views = { table: tableView, evenings: eveningsView, cards: cardsView, more: moreView };
  $('#app').innerHTML = `
    <header class="top"><div class="bar">${BALL}<h1>${titles[tab]}</h1>${picker}</div></header>
    <main>${views[tab]()}</main>
    ${tab === 'table' || tab === 'evenings' ? fab('new-evening', 'Lägg till kväll') : ''}
    ${tab === 'cards' ? fab('new-payment', 'Lägg till köp') : ''}
    <nav aria-label="Meny"><div>${Object.entries(titles).map(([k, t]) =>
      `<button data-a="tab" data-v="${k}" ${k === tab ? 'aria-current="page"' : ''}>${t}</button>`).join('')}</div></nav>`;
}

// Pokal till ettan, medalj till tvåan och trean. Övriga får bara sin siffra.
const CUP = '<path class="line" d="M10 7H4v3a6 6 0 0 0 7 6M26 7h6v3a6 6 0 0 1-7 6"/><path d="M9 3h18v12a9 9 0 0 1-18 0zM16 23h4v5h-4zM11 28h14v4H11z"/>';
const MEDAL = '<path class="ribbon" d="M8 2h8l4 11h-7zM28 2h-8l-4 11h7z"/><circle cx="18" cy="22" r="11"/>';
const place = (n) => (n > 3 ? `<span class="pos place num">${n}</span>`
  : `<svg class="place p${n}" viewBox="0 0 36 36" role="img" aria-label="Plats ${n}">${n === 1 ? CUP : MEDAL}<text x="18" y="${n === 1 ? 18 : 27}" text-anchor="middle">${n}</text></svg>`);

function tableView() {
  const evs = inSeason();
  const rows = table(state.players, evs);
  if (!rows.length) return empty('Inga kvällar än den här säsongen. Lägg till den första när ni har spelat.');
  return `
    <section><h2>Ställning</h2>
      <div class="list">${rows.map((r, i) => `
        <button class="row ${i ? '' : 'leader'}" data-a="player" data-v="${esc(r.id)}">
          ${place(i + 1)}
          <span class="grow"><b>${esc(r.name)}</b><br><span class="muted">${r.wins} ${r.wins === 1 ? 'vunnen kväll' : 'vunna kvällar'}, ${r.nights} spelade${r.streak > 1 ? `, ${r.streak} raka` : ''}</span></span>
          <span class="right"><span class="big num">${r.games}</span><span class="muted">game</span></span>
        </button>`).join('')}
      </div>
      <p class="muted">${evs.length} spelkvällar. Flest game vinner. Vid lika avgör vunna kvällar, sedan närvaro.</p>
    </section>
    ${chartView(evs)}
    ${averageView(rows)}
    ${caloriesView(rows, evs)}
    ${compareView(rows)}`;
}

/* Diagram: game per kväll eller sammanlagt. Dra med fingret för att se siffrorna en viss kväll. */
let chart = null;
let chartMode = 'total';
// Färgen följer spelaren, inte placeringen. Från den femte spelaren är linjerna grå.
const colorOf = (id) => { const i = sorted().findIndex((p) => p.id === id); return i >= 0 && i < 4 ? `var(--p${i})` : 'var(--muted)'; };

function chartView(evs) {
  chart = null;
  if (evs.length < 2) return '';
  const { dates, lines } = history(sorted(), evs);
  const last = dates.length - 1;
  const w = Math.max(240, Math.min(600, document.documentElement.clientWidth) - 72); // sidans och kortets marginaler
  const h = 220; const left = 30; const right = 22; const top = 12; const bottom = 26;
  const max = Math.max(1, ...lines.flatMap((l) => l[chartMode]));
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000].find((s) => max / s <= 5) ?? 5000;
  const x = (i) => left + (i / last) * (w - left - right);
  const y = (n) => h - bottom - (n / max) * (h - top - bottom);
  chart = { dates, lines, last, x, y, at: last };
  const grid = [];
  for (let n = 0; n <= max; n += step) grid.push(`<line x1="${left}" x2="${w - right}" y1="${y(n)}" y2="${y(n)}"/><text x="${left - 12}" y="${y(n) + 4}" text-anchor="end">${n}</text>`);
  // Missade kvällar hoppas över, så att de inte ser ut som noll game.
  const points = (l) => l[chartMode].flatMap((n, i) => (n === null ? [] : [[x(i).toFixed(1), y(n).toFixed(1)]]));
  const dots = chartMode === 'night' && dates.length <= 20;
  const mode = (k, t) => `<button data-a="chart" data-v="${k}" aria-pressed="${k === chartMode}">${t}</button>`;
  return `<section><h2>Game över tid</h2><div class="card">
      <div class="switch">${mode('night', 'Per kväll')}${mode('total', 'Sammanlagt')}</div>
      <div id="readout">${readout()}</div>
      <svg id="chart" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" tabindex="0" role="img" aria-label="${chartMode === 'night' ? 'Vunna game per kväll' : 'Sammanlagda game efter varje kväll'}. Siffrorna finns också under Kvällar.">
        <g class="grid">${grid.join('')}
          <text x="${x(0)}" y="${h - 4}" text-anchor="middle">v. ${isoWeek(dates[0])}</text>
          <text x="${x(last)}" y="${h - 4}" text-anchor="middle">v. ${isoWeek(dates[last])}</text></g>
        <line id="cross" x1="${x(last)}" x2="${x(last)}" y1="${top}" y2="${h - bottom}"/>
        ${lines.map((l) => `<polyline style="stroke:${colorOf(l.id)}" points="${points(l).map((p) => p.join()).join(' ')}"/>`).join('')}
        ${dots ? lines.map((l) => points(l).map(([a, b]) => `<circle r="3" style="fill:${colorOf(l.id)}" cx="${a}" cy="${b}"/>`).join('')).join('') : ''}
        <g id="marks">${marks()}</g>
      </svg></div>
      <p class="muted">Dra över diagrammet för att se en viss kväll.</p></section>`;
}

const marks = () => chart.lines.map((l) => {
  const n = l[chartMode][chart.at];
  return n === null ? '' : `<circle r="5.5" style="fill:${colorOf(l.id)}" cx="${chart.x(chart.at)}" cy="${chart.y(n)}"/>`;
}).join('');

function readout() {
  const { dates, lines, at } = chart;
  return `<b>V. ${isoWeek(dates[at])}</b> <span class="muted">${niceDate(dates[at])}</span><div class="legend">${lines
    .map((l) => `<span><i style="background:${colorOf(l.id)}"></i><span class="who">${esc(l.name)}</span><b class="num">${l[chartMode][at] ?? '–'}</b></span>`).join('')}</div>`;
}

function pickEvening(i) {
  chart.at = Math.max(0, Math.min(chart.last, i));
  $('#readout').innerHTML = readout();
  $('#marks').innerHTML = marks();
  $('#cross').setAttribute('x1', chart.x(chart.at)); $('#cross').setAttribute('x2', chart.x(chart.at));
}

function averageView(rows) {
  const list = [...rows].sort((a, b) => b.avg - a.avg);
  const max = list[0].avg || 1;
  return `<section><h2>Snittgame per kväll</h2><div class="card bars">${list.map((r) => `
      <span class="who">${esc(r.name)}</span><span class="track"><i style="width:${(r.avg / max) * 100}%;background:${colorOf(r.id)}"></i></span><b class="num">${dec(r.avg)}</b>`).join('')}</div>
      <p class="muted">Räknat på de kvällar spelaren var med.</p></section>`;
}

function caloriesView(rows, evs) {
  const burned = calories(evs, state.klipp);
  const list = [...rows].sort((a, b) => burned[b.id] - burned[a.id]);
  const max = burned[list[0].id] || 1;
  const about = (n) => `${(Math.round(n / 100) * 100).toLocaleString('sv-SE')} kcal`;
  return `<section><h2>Brända kalorier</h2><div class="card bars">${list.map((r) => `
      <span class="who">${esc(r.name)}</span><span class="track"><i style="width:${(burned[r.id] / max) * 100}%;background:${colorOf(r.id)}"></i></span><b class="num">${about(burned[r.id])}</b>`).join('')}</div>
      <p class="muted">Tillsammans ungefär ${about(list.reduce((s, r) => s + burned[r.id], 0))}. Uppskattat från ${state.klipp?.kcal ?? KCAL} kcal per timme på banan. Är ni tre på en bana räknas två tredjedelar av tiden.</p></section>`;
}

const OVER_TEXT = 'Game över snittet är spelarens game minus kvällens snitt per spelare, summerat över kvällarna.';

// Övriga siffror sida vid sida. Bäst på varje rad är markerad.
function compareView(rows) {
  const cols = sorted().map((p) => rows.find((r) => r.id === p.id)).filter(Boolean);
  const lines = [
    ['Vunna kvällar', 'wins', String], ['Vinstprocent', 'winRate', pct], ['Deltagande', 'attendance', pct],
    ['Game över snittet', 'over', plus], ['Form', 'form', (n, r) => `${dec(n)}${r.formNights < 5 ? ` (${r.formNights})` : ''}`],
    ['Bästa kväll', 'best', String], ['Längsta vinstsvit', 'longest', String],
  ];
  return `<section><h2>Statistik</h2><div class="list"><table class="compare">
      <thead><tr><td></td>${cols.map((r) => `<th scope="col">${esc(r.name)}</th>`).join('')}</tr></thead>
      <tbody>${lines.map(([title, key, show]) => {
    const best = Math.max(...cols.map((r) => r[key] ?? 0));
    return `<tr><th scope="row">${title}</th>${cols.map((r) => `<td class="num ${best > 0 && r[key] === best ? 'best' : ''}">${show(r[key], r)}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div>
      <p class="muted">Vinstprocent är andelen spelade kvällar som spelaren vann. ${OVER_TEXT} Form är snittet för de senaste 5 kvällarna spelaren var med${cols.some((r) => r.formNights < 5) ? ', och en siffra inom parentes visar att det är färre' : ''}.</p></section>`;
}

function eveningsView() {
  const evs = inSeason().sort((a, b) => b.date.localeCompare(a.date));
  if (!evs.length) return empty('Inga kvällar än den här säsongen.');
  // En kolumn per spelare, i samma ordning varje kväll, så att siffrorna går att jämföra uppifrån och ned.
  const cols = sorted().filter((p) => evs.some((e) => p.id in e.games));
  const row = (e) => {
    const win = winnerOf(e.games);
    const best = Math.max(...Object.values(e.games));
    const spoken = cols.filter((p) => p.id in e.games).map((p) => `${p.name} ${e.games[p.id]} game`).join(', ');
    return `<button class="row night" data-a="edit-evening" data-v="${e.date}" aria-label="${esc(`Vecka ${isoWeek(e.date)}, ${niceDate(e.date)}: ${spoken}. ${win === TIE ? 'Oavgjort' : `${nameOf(win)} vann kvällen`}`)}">
      <span class="date"><b>V. ${isoWeek(e.date)}</b><br><span class="muted">${niceDate(e.date)}${win === TIE ? '<br>Oavgjort' : ''}</span></span>
      ${cols.map((p) => (p.id in e.games
    ? `<span class="score num ${p.id === win ? 'won' : win === TIE && e.games[p.id] === best ? 'tied' : ''}">${e.games[p.id]}</span>`
    : '<span class="score none">–</span>')).join('')}</button>`;
  };
  return `<section style="--cols:${cols.length}"><h2>Vunna game per kväll</h2>
    <p class="muted key"><span class="score won">3</span> vann kvällen <span class="score none">–</span> inte med</p>
    <div class="list"><div class="row night names" aria-hidden="true"><span class="date"></span>${cols.map((p) => `<span>${esc(p.name)}</span>`).join('')}</div>
    ${evs.map(row).join('')}</div>
    <p class="muted">Tryck på en kväll för att ändra den.</p></section>`;
}

function cardsView() {
  const queue = cardQueue(state.players, state.payments);
  const list = [...state.payments].sort((a, b) => b.date.localeCompare(a.date) || nameOf(a.playerId).localeCompare(nameOf(b.playerId)));
  if (!queue.length) return empty('Lägg till spelare under Mer först.');
  return `${klippView()}
    <section><h2>Turordning</h2><div class="list">${queue.map((p, i) => `
      <div class="row ${i ? '' : 'leader'}"><span class="pos num">${i + 1}</span>
        <span class="grow"><b>${esc(p.name)}</b><br>${i ? '' : 'Köper nästa<br>'}<span class="muted">${p.dates[0] ? `Köpte senast ${longDate(p.dates[0])}` : 'Har inte köpt än'}</span></span>
        <span class="right"><span class="big num">${p.dates.length}</span><span class="muted">${p.dates.length === 1 ? 'köpt' : 'köpta'} kort</span></span></div>`).join('')}</div></section>
    <section><h2>Köp</h2>${list.length ? `<div class="list">${list.map((p) => `
      <button class="row" data-a="edit-payment" data-v="${esc(p.id)}"><span class="grow"><b>${esc(nameOf(p.playerId))}</b><br><span class="muted">${longDate(p.date)}</span></span><span class="num">${kr(p.cost)}</span></button>`).join('')}</div>
      <p class="muted">Totalt ${kr(list.reduce((s, p) => s + p.cost, 0))}.</p>` : empty('Inga köp än.')}</section>`;
}

const klippLeft = () => state.klipp.start + klippMoves(state.evenings, state.payments);

function klippView() {
  const cfg = state.klipp;
  if (!cfg) {
    return state.admin ? `<section><h2>Klipp kvar</h2><p class="muted">Appen kan hålla reda på hur många klipp ni har kvar.</p>
      <button class="btn" data-a="klipp-settings">Börja räkna klipp</button></section>` : '';
  }
  const left = klippLeft();
  const all = Math.max(2, active().length);
  const few = Math.max(2, all - 1);
  const need = klippFor(cfg, all);
  const [low, high] = klippRange(cfg, left, active().length);
  const note = left < 0 ? 'Fler klipp är använda än köpta. Stäm av mot korten.'
    : left < need ? 'Dags att köpa ett nytt kort.' : `Räcker till ${low === high ? '' : `${low}–`}${count(high, 'kväll', 'kvällar')}.`;
  const cost = [...new Set([few, all])].map((n) => `${klippFor(cfg, n)} klipp för ${n} spelare`).join(', ');
  return `<section><h2>Klipp kvar</h2><div class="card klipp ${left < need ? 'low' : ''}">
      <span class="left num">${left}</span><span><b>${note}</b><br><span class="muted">${cfg.minutes} min kostar ${cost}.</span></span></div>
      ${state.admin ? '<button class="btn" data-a="klipp-settings">Ändra saldo och regler</button>' : ''}</section>`;
}

function moreView() {
  const adminPart = !state.admin ? '' : `
    <section><h2>Spelare</h2><div class="list">${sorted().map((p) => `
      <button class="row" data-a="edit-player" data-v="${esc(p.id)}"><b class="grow">${esc(p.name)}</b>${p.active === false ? '<span class="muted">Spelar inte längre</span>' : ''}</button>`).join('')}
      <button class="row" data-a="new-player">Lägg till spelare</button></div></section>
    <section><h2>Vilka får logga in</h2><div class="list">${[...state.members].sort((a, b) => a.id.localeCompare(b.id)).map((m) => `
      <button class="row" data-a="edit-member" data-v="${esc(m.id)}"><span class="grow" style="overflow-wrap:anywhere"><b>${esc(m.id)}</b><br><span class="muted">${m.playerId ? esc(nameOf(m.playerId)) : 'Ingen spelare kopplad'}${m.admin ? ', admin' : ''}</span></span></button>`).join('')}
      <button class="row" data-a="new-member">Lägg till e-postadress</button></div>
      <p class="muted">Lägg till adressen här. Sedan loggar personen in med Google, eller skapar ett konto, med samma adress.</p></section>
    <section><h2>Importera</h2>
      <label class="btn" style="display:grid;place-items:center">Välj importfil<input type="file" accept=".json,application/json" data-change="import" hidden></label>
      <p class="muted">Du får se vad som skrivs över innan något sparas.</p></section>
    <section><h2>Exportera</h2><button class="btn" data-a="export">Ladda ner säkerhetskopia</button>
      <p class="muted">Spelare, kvällar, köp och klipp i en fil som går att importera igen. E-postadresser följer inte med.</p></section>`;
  return `${adminPart}
    <section><h2>Konto</h2><p class="muted">Inloggad som ${esc(state.email)}</p><button class="btn" data-a="signout">Logga ut</button></section>`;
}

const empty = (t) => `<p class="muted" style="padding:24px 0">${t}</p>`;

const GOOGLE_G = `<svg viewBox="0 0 48 48" width="28" height="28" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="#fff"/><g transform="translate(9 9) scale(.625)">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></g></svg>`;

function gateView() {
  const wrap = (title, body) => `<div class="gate">${BALL}<h1>${title}</h1>${body}</div>`;
  const out = '<button class="link" data-a="signout">Logga ut</button>';
  switch (state.phase) {
    case 'loading': return wrap('Squashtabellen', '<p class="muted">Laddar…</p>');
    case 'setup': return wrap('Nästan klart', '<p>Fyll i Firebase-värdena i config.js. Stegen står i README.</p>');
    case 'offline': return wrap('Ingen kontakt', '<p>Kolla nätet och prova igen.</p><button class="btn go" data-a="recheck">Försök igen</button>');
    case 'verify': return wrap('Bekräfta din e-post', `<p>Vi har skickat en länk till ${esc(state.email)}. Tryck på den och kom sedan tillbaka hit. Kolla skräpposten om den inte syns.</p>
      <div class="stack"><button class="btn go" data-a="recheck">Jag har bekräftat</button><button class="btn" data-a="resend">Skicka igen</button>${out}</div>`);
    case 'denied': return wrap('Du är inte tillagd än', `<p>Be den som sköter appen att lägga till ${esc(state.email)}.</p>
      <div class="stack"><button class="btn go" data-a="recheck">Försök igen</button>${out}</div>`);
    default: {
      const t = {
        in: ['Squashtabellen', 'Logga in'], up: ['Skapa konto', 'Skapa konto'], reset: ['Nytt lösenord', 'Skicka länk'],
      }[gate];
      const google = gate !== 'in' ? '' : `
        <button class="btn go google" data-a="google">${GOOGLE_G}Logga in med Google</button>
        <p class="or muted">eller med e-post</p>`;
      return wrap(t[0], `${google}<form class="stack" data-form="auth">
        <label class="field">E-post<input name="email" type="email" autocomplete="username" required></label>
        ${gate === 'reset' ? '' : `<label class="field">Lösenord<input name="pw" type="password" minlength="6" autocomplete="${gate === 'up' ? 'new-password' : 'current-password'}" required></label>`}
        <button class="btn ${gate === 'in' ? '' : 'go'}">${t[1]}</button></form>
        <div>${gate === 'in'
    ? '<button class="link" data-a="gate" data-v="up">Skapa konto</button> &nbsp; <button class="link" data-a="gate" data-v="reset">Glömt lösenordet?</button>'
    : '<button class="link" data-a="gate" data-v="in">Till inloggningen</button>'}</div>`);
    }
  }
}

/* ---------- Formulär i bottenpanel ---------- */

const head = (t) => `<div class="head"><h2>${t}</h2><button class="link" data-a="close">Stäng</button></div>`;
const del = (what) => `<button type="button" class="btn warn" data-a="delete">${armed ? `Tryck igen för att ta bort ${what}` : 'Ta bort'}</button>`;
const playerOptions = (list, sel, none) => (none ? `<option value="">${none}</option>` : '')
  + list.map((p) => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

const sheets = {
  evening(d) {
    const played = Object.keys(d.games);
    const win = winnerOf(d.games);
    // Ta med spelare som slutat om de finns i en gammal kväll.
    const list = sorted().filter((p) => p.active !== false || p.id in d.games);
    const blank = played.every((id) => !d.games[id]);
    // Förkryssade spelare som inte kom ska inte sparas som 0 game av misstag.
    const zeros = d.old || blank ? [] : played.filter((id) => !d.games[id]).map(nameOf);
    const clash = d.date !== d.old && state.evenings.some((e) => e.date === d.date);
    return `${head(d.old ? 'Ändra kväll' : 'Ny kväll')}
      <label class="field">Datum<input type="date" data-change="date" value="${d.date}" max="${today()}" required></label>
      <div>${list.map((p) => {
    const on = p.id in d.games;
    return `<div class="player ${on ? '' : 'off'}"><label class="check"><input type="checkbox" data-change="played" data-v="${esc(p.id)}" ${on ? 'checked' : ''}>${esc(p.name)}</label>
        ${on ? `<div class="step"><button type="button" data-a="dec" data-v="${esc(p.id)}" aria-label="Minska ${esc(p.name)}">−</button><output class="num" aria-label="${esc(p.name)} game">${d.games[p.id]}</output><button type="button" data-a="inc" data-v="${esc(p.id)}" aria-label="Öka ${esc(p.name)}">+</button></div>` : '<span class="muted">Inte med</span>'}</div>`;
  }).join('')}</div>
      <p class="verdict" role="status">${clash ? 'Det finns redan en kväll det datumet. Ändra den i stället.' : !played.length ? 'Kryssa i vilka som spelade.' : blank ? 'Fyll i hur många game var och en vann.' : win === TIE ? 'Oavgjort' : `${esc(nameOf(win))} vinner kvällen`}</p>
      ${d.old ? '' : `<p class="muted hint">${zeros.length ? `${esc(new Intl.ListFormat('sv').format(zeros))} har 0 game. Var ${zeros.length > 1 ? 'de' : 'hen'} med?` : ''}</p>`}
      ${!state.klipp ? '' : d.klipp === undefined ? '<p class="muted">Kvällen är från innan ni började räkna klipp.</p>'
    : `<div class="player"><span class="check">Klipp för kvällen</span><div class="step"><button type="button" data-a="klipp-dec" data-v="klipp" aria-label="Färre klipp">−</button><output class="num" aria-label="Klipp">${d.klipp}</output><button type="button" data-a="klipp-inc" data-v="klipp" aria-label="Fler klipp">+</button></div></div>`}
      <button class="btn go" data-a="save" ${clash || blank || !d.date ? 'disabled' : ''}>Spara kväll</button>
      ${d.old ? del('kvällen') : ''}`;
  },
  payment: (d) => `${head(d.id ? 'Köp' : 'Nytt köp')}
      <form class="stack" data-form="payment">
      ${d.id ? `<p><b>${esc(nameOf(d.playerId))}</b><br>${longDate(d.date)}, ${kr(d.cost)}${d.klipp ? `, ${d.klipp} klipp` : ''}</p>${del('köpet')}` : `
      <label class="field">Vem köpte?<select name="playerId">${playerOptions(active(), d.playerId)}</select></label>
      <label class="field">Datum<input name="date" type="date" value="${d.date}" required></label>
      <label class="field">Kostnad (kr)<input name="cost" type="number" inputmode="numeric" min="0" value="${d.cost}" required></label>
      ${state.klipp ? `<label class="field">Klipp på kortet<input name="klipp" type="number" inputmode="numeric" min="0" max="200" step="1" value="${state.klipp.perCard}" required></label>` : ''}
      <button class="btn go">Spara köp</button>`}</form>`,
  klipp(d) {
    const num = (name, label, value, min = 1, max = 500) => `<label class="field">${label}<input name="${name}" type="number" inputmode="numeric" min="${min}" max="${max}" step="1" value="${value}" required></label>`;
    return `${head('Klipp')}<form class="stack" data-form="klipp">
      ${num('left', 'Klipp kvar på korten just nu', d.left, 0)}
      ${num('perCard', 'Klipp på ett nytt kort', d.perCard)}
      <label class="field">Ett klipp gäller<select name="per"><option value="court" ${d.per === 'court' ? 'selected' : ''}>en bana</option><option value="person" ${d.per === 'person' ? 'selected' : ''}>en person</option></select></label>
      ${num('minutesPerKlipp', 'Minuter per klipp', d.minutesPerKlipp)}
      ${num('minutes', 'Så länge spelar ni (minuter)', d.minutes)}
      ${num('perCourt', 'Högst så många spelare på en bana', d.perCourt)}
      <p class="muted">Nya klippregler gäller från nästa kväll ni lägger till. Klippen för tidigare kvällar ändras inte.</p>
      ${num('kcal', 'Kalorier per timme på banan (kcal)', d.kcal, 100, 2000)}
      <p class="muted">En uppskattning, samma för alla. Kalorierna räknas om även för tidigare kvällar.</p>
      <button class="btn go">Spara</button></form>`;
  },
  player: (d) => `${head(d.id ? 'Ändra spelare' : 'Ny spelare')}
      <form class="stack" data-form="player">
      <label class="field">Namn<input name="name" maxlength="30" value="${esc(d.name)}" required></label>
      <label class="check"><input type="checkbox" name="active" ${d.active === false ? '' : 'checked'}>Spelar just nu</label>
      <button class="btn go">Spara spelare</button></form>`,
  member: (d) => `${head(d.id ? 'Ändra behörighet' : 'Ny e-postadress')}
      <form class="stack" data-form="member">
      ${d.id ? `<p style="overflow-wrap:anywhere"><b>${esc(d.id)}</b></p>` : '<label class="field">E-post<input name="email" type="email" autocapitalize="none" required></label>'}
      <label class="field">Spelare<select name="playerId">${playerOptions(sorted(), d.playerId, 'Ingen')}</select></label>
      ${d.id === state.email ? '' : `<label class="check"><input type="checkbox" name="admin" ${d.admin ? 'checked' : ''}>Admin: får ändra spelare och behörigheter</label>`}
      <button class="btn go">Spara</button>${d.id && d.id !== state.email ? del('behörigheten') : ''}</form>`,
  stats(d) {
    const r = table(state.players, inSeason()).find((x) => x.id === d.id);
    if (!r) return head('Statistik');
    const cell = (v, t) => `<div><strong class="num">${v}</strong><span class="muted">${t}</span></div>`;
    const met = meetings(d.id, sorted(), inSeason());
    return `${head(esc(r.name))}<p class="muted">${season === 'all' ? 'Alla säsonger' : season}</p><div class="stats">
      ${cell(dec(r.form), `form, snitt ${r.formNights < 5 ? `på ${count(r.formNights, 'kväll', 'kvällar')}` : 'senaste 5 kvällarna'}`)}
      ${cell(r.best, 'game bästa kvällen')}${cell(plus(r.over), 'game över snittet')}</div>
      <p class="muted">${OVER_TEXT}</p>
      ${met.length ? `<h2>Inbördes möten</h2><div>${met.map((m) => `<div class="meet"><b class="who">${esc(m.name)}</b>
        ${m.duels.nights ? `<span class="muted">Game i dueller, ${count(m.duels.nights, 'kväll', 'kvällar')}</span><b class="num">${m.duels.games}–${m.duels.against}</b>` : ''}
        <span class="muted">Flest game, ${count(m.shared.nights, 'gemensam kväll', 'gemensamma kvällar')}</span><b class="num">${m.shared.won}–${m.shared.lost}${m.shared.ties ? `, ${m.shared.ties} lika` : ''}</b></div>`).join('')}</div>
      <p class="muted">${esc(r.name)} står först. En duell är en kväll med bara de två, och den räknas också som gemensam.</p>` : ''}`;
  },
  import({ data, overwrites }) {
    const line = (list, over, one, many) => `<li>${count(list.length, one, many)}${list.length ? `, varav ${over} redan finns och skrivs över` : ''}</li>`;
    const any = overwrites.evenings + overwrites.payments > 0;
    return `${head('Importera')}<ul class="plain">${line(data.evenings, overwrites.evenings, 'kväll', 'kvällar')}${line(data.payments, overwrites.payments, 'köp', 'köp')}
      <li>${count(data.players.length, 'spelare', 'spelare')}, som skrivs över om de redan finns</li>
      ${data.klipp ? '<li>Saldo och regler för klipp, som ersätter de nuvarande</li>' : ''}</ul>
      <p class="muted">Det som bara finns i appen ligger kvar.</p>
      <button class="btn go" data-a="import">${any ? 'Skriv över och importera' : 'Importera'}</button>`;
  },
};

function drawSheet() {
  const f = document.activeElement?.dataset;
  const key = f?.v && $('#sheet').contains(document.activeElement) ? [f.a, f.change, f.v] : null;
  $('#sheet').innerHTML = `<div class="stack">${sheets[draft.kind](draft)}</div>`;
  if (key) [...$('#sheet').querySelectorAll('[data-v]')].find((el) => el.dataset.a === key[0] && el.dataset.change === key[1] && el.dataset.v === key[2])?.focus();
}
function open(kind, data = {}) { draft = { kind, ...data }; armed = null; drawSheet(); $('#sheet').showModal(); $('#sheet').scrollTop = 0; }
const close = () => $('#sheet').close();
$('#sheet').addEventListener('close', () => { draft = null; armed = null; });

/* ---------- Händelser ---------- */

const actions = {
  tab(v) { tab = v; render(); scrollTo(0, 0); },
  gate(v) { gate = v; render(); },
  chart(v) { chartMode = v; render(); },
  close,
  player: (id) => open('stats', { id }),
  'new-evening'() {
    if (!active().length) return toast('Lägg till spelare under Mer först.');
    // Börja med samma spelare som senast.
    const last = [...state.evenings].sort((a, b) => b.date.localeCompare(a.date))[0];
    const games = Object.fromEntries(active().filter((p) => last && p.id in last.games).map((p) => [p.id, 0]));
    return open('evening', { old: null, date: today(), games, ...(state.klipp ? { klipp: klippFor(state.klipp, Object.keys(games).length), auto: true } : {}) });
  },
  export() {
    const data = exportData(state);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = `squash-export-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`Exporterade ${count(data.evenings.length, 'kväll', 'kvällar')} och ${data.payments.length} köp${data.klipp ? '' : ', utan klippinställningar'}.`);
  },
  async import() {
    const { data } = draft;
    const btn = $('#sheet [data-a=import]');
    btn.disabled = true;
    try {
      await store.importData(data);
      season = null; close(); render();
      toast(`Importerade ${count(data.evenings.length, 'kväll', 'kvällar')} och ${data.payments.length} köp.`);
    } finally { btn.disabled = false; }
  },
  'edit-evening'(d) {
    const e = state.evenings.find((x) => x.date === d);
    // Räkna om klippen när någon kryssas i eller ur, om de inte är ändrade för hand.
    open('evening', { old: d, date: d, games: { ...e.games }, klipp: e.klipp, auto: !!state.klipp && e.klipp === klippFor(state.klipp, Object.keys(e.games).length) });
  },
  'klipp-settings': () => open('klipp', { perCard: 10, per: 'court', minutesPerKlipp: 30, minutes: 60, perCourt: 3, kcal: KCAL, ...state.klipp, left: state.klipp ? Math.max(0, klippLeft()) : '' }),
  'klipp-inc'() { draft.klipp = Math.min(200, draft.klipp + 1); draft.auto = false; drawSheet(); },
  'klipp-dec'() { draft.klipp = Math.max(0, draft.klipp - 1); draft.auto = false; drawSheet(); },
  'new-payment'() {
    const last = [...state.payments].sort((a, b) => b.date.localeCompare(a.date))[0];
    open('payment', { playerId: cardQueue(state.players, state.payments)[0]?.id, date: today(), cost: last?.cost ?? '' });
  },
  'edit-payment': (id) => open('payment', state.payments.find((p) => p.id === id)),
  'new-player': () => open('player', { name: '' }),
  'edit-player': (id) => open('player', state.players.find((p) => p.id === id)),
  'new-member': () => open('member', {}),
  'edit-member': (id) => open('member', state.members.find((m) => m.id === id)),
  inc(id) { draft.games[id] = Math.min(99, draft.games[id] + 1); drawSheet(); },
  dec(id) { draft.games[id] = Math.max(0, draft.games[id] - 1); drawSheet(); },
  save() {
    store.saveEvening(draft.old, { date: draft.date, games: draft.games, klipp: draft.klipp });
    season = seasonOf(draft.date);
    close(); render(); toast('Kvällen är sparad.');
  },
  delete() {
    if (!armed) { armed = true; $('#sheet [data-a=delete]').textContent = 'Tryck igen för att ta bort'; return; }
    if (draft.kind === 'evening') store.deleteEvening(draft.old);
    if (draft.kind === 'payment') store.deletePayment(draft.id);
    if (draft.kind === 'member') store.deleteMember(draft.id);
    close(); toast('Borttaget.');
  },
  google: () => store.signInGoogle(),
  signout: () => store.signOut(),
  recheck: () => store.recheck(),
  async resend() { await store.resend(); toast('Ny länk skickad.'); },
};

document.addEventListener('click', async (ev) => {
  if (ev.target === $('#sheet')) return close(); // tryck utanför panelen
  const b = ev.target.closest('[data-a]');
  if (!b || b.disabled) return;
  try { await actions[b.dataset.a](b.dataset.v); } catch (e) { fail(e); }
});

document.addEventListener('change', async (ev) => {
  const { change, v } = ev.target.dataset;
  if (change === 'season') { season = ev.target.value; render(); }
  if (change === 'date') { draft.date = ev.target.value; drawSheet(); }
  if (change === 'played') { if (ev.target.checked) draft.games[v] = 0; else delete draft.games[v];
    if (draft.auto) draft.klipp = klippFor(state.klipp, Object.keys(draft.games).length);
    drawSheet();
  }
  if (change === 'import') {
    const file = ev.target.files[0];
    if (!file) return;
    const text = await file.text();
    ev.target.value = ''; // så att samma fil går att välja igen
    let found;
    try { found = readImport(JSON.parse(text), state); } catch (e) { console.error(e); toast('Filen går inte att läsa. Välj en fil från Exportera.'); return; }
    open('import', found);
  }
});

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = Object.fromEntries(new FormData(ev.target));
  const btn = ev.target.querySelector('.btn:not([type=button])');
  if (btn) btn.disabled = true;
  try {
    switch (ev.target.dataset.form) {
      case 'auth':
        if (gate === 'in') await store.signIn(f.email.trim(), f.pw);
        else if (gate === 'up') await store.signUp(f.email.trim(), f.pw);
        else { await store.reset(f.email.trim()); gate = 'in'; render(); toast('Om adressen har ett konto kommer en länk dit.'); }
        break;
      case 'payment':
        store.savePayment({ playerId: f.playerId, date: f.date, cost: Number(f.cost), klipp: f.klipp === undefined ? undefined : Number(f.klipp) });
        close(); toast('Köpet är sparat.');
        break;
      case 'klipp': {
        const [left, perCard, minutesPerKlipp, minutes, perCourt, kcal] = ['left', 'perCard', 'minutesPerKlipp', 'minutes', 'perCourt', 'kcal'].map((k) => Number(f[k]));
        // Spara skillnaden mot det som redan är registrerat, så att saldot stämmer från och med nu.
        store.saveKlipp({ start: left - klippMoves(state.evenings, state.payments), perCard, per: f.per, minutesPerKlipp, minutes, perCourt, kcal });
        close(); toast('Klippen är sparade.');
        break;
      }
      case 'player': {
        const order = draft.order ?? Math.max(0, ...state.players.map((p) => p.order)) + 1;
        store.savePlayer({ id: draft.id ?? `p${Date.now().toString(36)}`, name: f.name.trim(), order, active: !!f.active });
        close(); toast('Spelaren är sparad.');
        break;
      }
      case 'member':
        if (!draft.id && state.members.some((m) => m.id === f.email.trim().toLowerCase())) {
          close(); toast('Adressen finns redan i listan. Tryck på den för att ändra.');
          break;
        }
        store.saveMember({ email: draft.id ?? f.email.trim(), playerId: f.playerId || null, admin: draft.id === state.email ? true : !!f.admin });
        close(); toast('Behörigheten är sparad.');
        break;
      default:
    }
  } catch (e) { fail(e); } finally { if (btn) btn.disabled = false; }
});

// Diagrammet: finger, mus eller piltangenter väljer kväll.
const chartMove = (ev) => {
  const svg = ev.target.closest?.('#chart');
  if (!svg || !chart) return;
  const box = svg.getBoundingClientRect();
  const px = (ev.clientX - box.left) * (svg.viewBox.baseVal.width / box.width);
  pickEvening(Math.round((px - chart.x(0)) / (chart.x(1) - chart.x(0))));
};
document.addEventListener('pointerdown', chartMove);
document.addEventListener('pointermove', chartMove);
document.addEventListener('keydown', (ev) => {
  if (ev.target.id !== 'chart' || !['ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
  ev.preventDefault();
  pickEvening(chart.at + (ev.key === 'ArrowLeft' ? -1 : 1));
});
let lastWidth = document.documentElement.clientWidth;
addEventListener('resize', () => {
  const width = document.documentElement.clientWidth;
  if (width === lastWidth) return; // mobilens adressfält ändrar bara höjden
  lastWidth = width;
  if (state.phase === 'ready' && tab === 'table') render();
});

/* ---------- Bollen ---------- */

// Ögonen styrs med CSS-variabler på <html>, så att blicken ligger kvar när sidan ritas om.
const mood = (name, value) => document.documentElement.style.setProperty(`--${name}`, value);
const LOOKS = [[0, 0], [0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function blink() { mood('lid', 0.1); await wait(130); mood('lid', 1); }
async function live() {
  for (;;) {
    await wait(900 + Math.random() * 2600);
    if (document.hidden) continue;
    if (calm.matches) { mood('look-x', 0); mood('look-y', 0); continue; }
    const dice = Math.random();
    if (dice < 0.45) {
      await blink();
      if (Math.random() < 0.25) { await wait(140); await blink(); }
    } else if (dice < 0.9) {
      const [lx, ly] = LOOKS[Math.floor(Math.random() * LOOKS.length)];
      mood('look-x', lx); mood('look-y', ly);
    } else { mood('hop', 1); await wait(180); mood('hop', 0); }
  }
}

/* ---------- Start ---------- */

function emit(next) {
  const phaseSame = next.phase === state.phase;
  state = next;
  // Rita inte om inloggningsformuläret medan någon skriver.
  if (phaseSame && state.phase === 'signedout') return;
  render();
}

render();
if (window.createDemoStore) {
  store = window.createDemoStore(emit);
} else if (!firebaseConfig.apiKey) {
  emit({ phase: 'setup' });
} else {
  import('./store-firebase.js')
    .then((m) => { store = m.createStore(firebaseConfig, emit, fail); })
    .catch((e) => { fail(e); emit({ phase: 'offline' }); });
  navigator.serviceWorker?.register('sw.js').catch(console.warn);
}
live();
