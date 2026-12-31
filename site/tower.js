// The control tower: live figures from the central database, a 3D view of reports arriving, and SQL in the browser.
import {createTower, LATE} from './tower3d.js';

const $ = id => document.getElementById(id), num = (n, d = 0) => n.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}), pct = (x, d = 1) => `${num(x * 100, d)}%`;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const LIVE = 'https://raw.githubusercontent.com/Keerthana2k/Amazon-Supply-Chain-Project/live-data/', DAY = 1440, SPEED = 9;      // Minutes of the day shown in one second.
const time = (ms, more = {}) => new Date(ms).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit', timeZone: 'UTC', ...more});
const ago = ms => { const m = Math.max(0, Math.round((Date.now() - ms) / 6e4)); return m < 2 ? 'just now' : m < 90 ? `${m} minutes ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
const month = m => new Date(m + '-01T00:00Z').toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'});
let L, M, base = 'data/hub/', t = 0, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, view = 'arrive', shown = -99;

const show = value => { const n = value.unit; return value.value == null ? 'No data' : n === 'percent' ? pct(value.value) : `${num(value.value)}${n === 'count' ? '' : ` <small>${n}</small>`}`; };
const table = (head, rows, words) => `<thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => Array.isArray(c) ? `<td class="${c[1]}">${c[0]}</td>` : `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>`;

const tower = createTower($('world'), {onHover: h => {
  const tip = $('tip'); tip.hidden = !h; if (!h) return;
  if (h.airport) { const a = h.airport; tip.textContent = `${a.city} (${a.code}), ${a.country_name}\n${num(a.tonnes_day)} tonnes a day in a usual month\n${a.event_at ? `Last report for ${time(Date.parse(a.event_at))} UTC, arrived ${time(Date.parse(a.arrived_at))}` : 'No report yet'}${a.risk ? `\nNow: ${a.risk}` : ''}${a.delay ? `\n${a.delay}` : ''}`; }
  else { const x = h.row.values[h.i]; tip.textContent = `${h.row.name}, ${month(x.month)}\n${x.high == null ? `${num(x.t)} tonnes carried` : `Forecast ${num(x.t)} tonnes\nRange ${num(x.low)} to ${num(x.high)}`}`; }
  tip.style.left = `${Math.min(innerWidth - 270, h.x + 16)}px`; tip.style.top = `${h.y + 14}px`;
}});

function words() {
  const end = Date.parse(L.now);
  if (view === 'arrive') {
    const s = tower.state(t), at = end - (DAY - t) * 6e4, good = s.reduce((a, r) => a + r.good, 0), all = s.reduce((a, r) => a + r.all, 0);
    $('title').textContent = `${num(L.airports.length)} airports in ${new Set(L.airports.map(a => a.country)).size} countries feed one database`;
    $('text').textContent = `Each dot is a real report. It leaves its airport at the time it describes and lands when it truly arrived. Pink dots came more than ${LATE} minutes late.`;
    $('places').innerHTML = s.map(r => { const age = r.newest == null ? null : t - r.newest; return `<li class="${age != null && age > 60 ? 'late' : ''}"><span>${r.region}</span><span>${r.good} of ${r.all}</span><em>${age == null ? '' : `${Math.max(0, Math.round(age))} min`}</em></li>`; }).join('');
    $('clock').textContent = `${new Date(at).toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'})}, ${time(at)} UTC. ${good} of ${all} airports are up to date`;
    $('key').innerHTML = '<span class="k-in">On time</span><span class="k-late">Late, or silent for two hours</span>';
  } else {
    const last = M.history.at(-1);
    $('title').textContent = 'Two years of cargo, and the nine months ahead'; $('text').textContent = `Each block is the tonnes flown to one country in one month. After ${month(last)} the see-through blocks run from the low to the high end of the forecast, with a white line at the middle.`;
    $('places').innerHTML = ''; $('key').innerHTML = '<span class="k-past">Carried</span><span class="k-range">Forecast range</span><span class="k-mid">Middle</span>';
  }
  $('player').hidden = view !== 'arrive';
}
function kpis() {
  $('fresh').textContent = `Central database updated ${ago(Date.parse(L.now))}, at ${time(Date.parse(L.now))} UTC. Live figures change with every update. The others change when new cargo data arrives, about once a month.`;
  $('kpis').innerHTML = L.kpis.map(k => {
    const mark = k.kpi === 'cargo' ? ['plain', `${k.value >= k.target ? 'Up' : 'Down'} ${pct(Math.abs(k.value / k.target - 1))} on a year before`] : k.status === 'on target' ? ['on', `On target (${pct(k.target, 0)})`] : k.status === 'off target' ? ['off', `Off target (${pct(k.target, 0)})`] : ['plain', k.changes === 'live' ? 'Live' : 'Monthly'];
    return `<article><h3>${esc(k.name)}</h3><div class="n">${show(k)}</div><span class="mark ${mark[0]}">${mark[1]}</span><p>${esc(k.note)}</p></article>`;
  }).join('');
}
function tables() {
  const bad = (text, is) => is ? [text, 'bad'] : text;
  $('regions').innerHTML = table(['Region', 'Airports reporting', 'Tonnes a day', 'Exposed now', 'Complete to, UTC', 'Reports in a day', 'Came late', 'Usual delay', 'Corrected'],
    L.regions.map(r => [r.region, bad(`${r.reporting} of ${r.airports}`, r.reporting / r.airports < .9), num(r.tonnes_day), num(r.tonnes_exposed), r.complete_to ? time(Date.parse(r.complete_to)) : 'No data', num(r.reports ?? 0), bad(pct(r.late_share ?? 0), r.late_share > .05), `${num(r.average_minutes ?? 0, 1)} min`, num(r.corrected ?? 0)]));
  $('slow').innerHTML = table(['Airport', 'Late reports', 'Usual delay'], L.slow.map(s => [`${esc(s.city)}, ${esc(s.country)}`, `${s.late} of ${s.reports}`, `${num(s.average)} min`]));
  $('loads').innerHTML = table(['Source', 'New rows', 'Corrected', 'Result'], L.loads.map(l => [`${l.source[0].toUpperCase()}${l.source.slice(1)}${l.region === 'All' ? '' : `, ${l.region}`}`, num(l.new), num(l.corrected), l.ok ? 'Joined' : ['Failed. The next run fetches it', 'bad']]));
  const T = L.totals;
  $('flow').innerHTML = [[num(T.reports), 'Collect', 'Airport reports from the last seven days, from seven regions that work at the same time.'], [num(T.cargo), 'Unite', 'Monthly cargo figures in one table. A revised figure is kept as a new version, so the old one can still be checked.'],
    [month(L.model.data_through), 'Forecast', `The newest month of cargo the forecast has learned from. It trains again when a new month or a revision arrives.`], ['3,352', 'Decide', 'Plans checked against the forecast. The desk lists the few that need a person.'], [num(T.updates), 'Publish', 'Updates so far. Each one writes this page, the workbook and the Power BI tables.']]
    .map(([a, b, c]) => `<li><span class="big">${a}</span><b>${b}</b>${c}</li>`).join('').replace('3,352', (L.kpis.find(k => k.kpi === 'plans_outside').note.match(/[\d,]+/) || ['0'])[0]);
  const at = 'data/hub/';
  $('gets').innerHTML = [['Excel, live copy', `<a href="${at}commit-clock-live.xlsx" download>Download the workbook</a>`, 'A dashboard, a country picker with its chart, and every table. It holds the figures of the last update.'],
    ['Excel that refreshes itself', `<a href="${at}commit-clock-live-refresh.xlsx" download>Download the refreshing copy</a>`, 'Fetches the key figures, regions and countries again each time it opens. It needs Excel for Windows, and you must press Enable Content.'],
    ['Power BI', `<a href="commit-clock-powerbi.zip" download>Download the Power BI project</a>`, 'Three report pages on the same tables. Unpack it, open CommitClock.pbip in Power BI Desktop and press Refresh.'],
    ['Database and tables', `<a href="${at}central.sqlite" download>Download the database</a>`, `One SQLite file for any SQL tool. Or take a single table as CSV: ${['kpis', 'countries', 'regions', 'airports', 'timeline', 'accuracy'].map(n => `<a href="${at}${n}.csv" download>${n}</a>`).join(', ')}.`]]
    .map(([a, b, c]) => `<article><h3>${a}</h3><p>${c}</p><div>${b}</div></article>`).join('');
}

// Both ends: what the US counted leaving, against what the other country counted arriving.
function ends(code) {
  const P = L.both_ends, all = Object.entries(P); if (!all.length) { $('ends').closest('section').hidden = true; return; }
  const gone = all.map(([c, p]) => [c, p, p.months.filter(m => m[4] > 0)]).filter(x => x[2].length).sort((a, b) => b[2].reduce((s, m) => s + m[4], 0) - a[2].reduce((s, m) => s + m[4], 0));
  if (!code) { $('end').innerHTML = all.sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([c, p]) => `<option value="${c}">${esc(p.name)}</option>`).join(''); code = gone[0]?.[0] || all[0][0]; }
  $('end').value = code; const p = P[code], S = p.months, lost = S.filter(m => m[4] > 0), newest = lost.at(-1);
  $('endsTitle').textContent = newest ? `${p.name} counted ${num(newest[2])} tonnes arriving. The US counted ${num(newest[1])} leaving` : `${p.name} and the US count nearly the same cargo`;
  $('endsText').textContent = newest ? `That was in ${month(newest[0])}. Both sides count the same flights, so about ${num(newest[4])} tonnes are probably missing from the US data. A forecast that reads only the US figures would see a fall that never happened.` : 'The two sides never match exactly, because they count transit and road cargo in different ways. Here the difference is steady, so nothing looks missing.';
  const svg = $('ends'), W = svg.clientWidth || 900, H = 300, l = 56, r = W < 620 ? 12 : 170, b = 28, top = 12, most = Math.max(...S.flatMap(m => [m[1], m[2]])) * 1.08, x = i => l + (W - l - r) * (i + .5) / S.length, y = v => top + (H - top - b) * (1 - v / most), w = (W - l - r) / S.length;
  const step = [1, 2, 2.5, 5, 10].map(k => k * 10 ** Math.floor(Math.log10(most / 5))).find(k => most / k <= 6), ticks = Array.from({length: Math.floor(most / step) + 1}, (_, i) => i * step), path = k => S.map((m, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(m[k]).toFixed(1)}`).join('');
  svg.innerHTML = ticks.map(v => `<line x1="${l}" x2="${W - r}" y1="${y(v)}" y2="${y(v)}" stroke="#d5d8da"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`).join('') + S.map((m, i) => (m[4] > 0 ? `<rect x="${x(i) - w / 2}" y="${y(m[3])}" width="${w}" height="${y(m[1]) - y(m[3])}" fill="#f7cfe5"/>` : '') + (/-(01|07)$/.test(m[0]) ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${month(m[0])}</text>` : '')).join('')
    + `<path d="${path(2)}" fill="none" stroke="#0b57b8" stroke-width="2.5"/><path d="${path(1)}" fill="none" stroke="#10151c" stroke-width="2.5"/>` + (r > 100 ? `<text class="k" x="${W - r + 10}" y="${y(S.at(-1)[2]) + (S.at(-1)[2] >= S.at(-1)[1] ? 0 : 12)}">Counted abroad</text><text class="k" x="${W - r + 10}" y="${y(S.at(-1)[1]) + (S.at(-1)[2] >= S.at(-1)[1] ? 12 : 0)}">Counted in the US</text>` : '')
    + S.map((m, i) => `<rect data-i="${i}" x="${x(i) - w / 2}" y="${top}" width="${w}" height="${H - top - b}" fill="transparent"/>`).join('');
  svg.onpointermove = e => { const i = e.target.dataset?.i, tip = $('tip'); tip.hidden = i == null; if (i == null) return; const m = S[i]; tip.textContent = `${month(m[0])}\nCounted in the US: ${num(m[1])} tonnes\nCounted abroad: ${num(m[2])} tonnes${m[4] ? `\nProbably missing: ${num(m[4])} tonnes` : ''}`; tip.style.left = `${Math.min(innerWidth - 270, e.clientX + 14)}px`; tip.style.top = `${e.clientY + 14}px`; };
  svg.onpointerleave = () => { $('tip').hidden = true; };
  $('gaps').innerHTML = table(['Country', 'Months', 'Newest', 'Tonnes missing then'], gone.map(([, q, m]) => [esc(q.name), num(m.length), month(m.at(-1)[0]), num(m.at(-1)[4])]));
  const R = L.reporters.filter(q => q.reporter === 'US' || P[q.reporter]).slice(0, 14); $('offices').innerHTML = table(['Office', 'Newest month', 'Tonnes that month'], R.map(q => [esc(q.name), month(q.newest), num(q.tonnes)]));
}
$('end').onchange = e => ends(e.target.value); addEventListener('resize', () => L && ends($('end').value));

// SQL in the browser. The database file is fetched only when someone runs a question.
const ASKS = {
  'Which countries are exposed now?': 'select country_name, airports, tonnes_day, tonnes_exposed\nfrom country_status\nwhere tonnes_exposed > 0\norder by tonnes_exposed desc;',
  'Which reports came latest?': "select airport, city, country, event_at, arrived_at, minutes_late\nfrom arrivals\nwhere late\norder by minutes_late desc\nlimit 20;",
  'What did we know at an earlier time?': "-- Only reports that had arrived by then. Late ones are left out, as they were on the day.\nwith known as (\n    select airport, max(event_at) as newest\n    from weather, clock\n    where julianday(arrived_at) <= julianday(now) - 6 / 24.0   -- six hours ago\n    group by airport)\nselect a.region, count(*) as airports, count(k.newest) as had_reported, min(k.newest) as oldest_report\nfrom airports a left join known k on k.airport = a.code\ngroup by a.region\norder by airports desc;",
  'Where does the forecast miss most?': "select c.name, round(100.0 * sum(abs(a.actual - a.forecast)) / sum(a.actual), 1) as error_percent,\n       round(100.0 * avg(a.inside_range)) as inside_range_percent\nfrom accuracy a join countries c using (country)\nwhere a.months_ahead = 3\ngroup by a.country\norder by error_percent desc;",
  'Which months are missing from the US data?': "select c.name, b.month, b.us, b.abroad, round(b.expected) as expected, round(b.missing) as missing\nfrom both_ends b join countries c using (country)\nwhere b.missing > 0\norder by c.name, b.month;",
  'Which plans save the most?': "select p.airport, c.name as country, p.month, p.planned, p.safe_from, p.safe_to, p.change, p.saving\nfrom plans p join countries c using (country)\norder by p.saving desc\nlimit 20;",
  'Growth on a year before': "with m as (\n    select country, month, tonnes, lag(tonnes, 12) over (partition by country order by month) as year_ago\n    from cargo_now where reporter = 'US')\nselect c.name, m.month, m.tonnes, round(100.0 * (m.tonnes / m.year_ago - 1), 1) as growth_percent\nfrom m join countries c using (country)\nwhere m.month = (select max(month) from m) and m.year_ago > 500\norder by growth_percent desc;"};
let engine = null, answer = null;
async function database() {
  if (!engine) engine = (async () => {
    if (!window.initSqlJs) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/sql-wasm.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
    const [SQL, file] = await Promise.all([initSqlJs({locateFile: f => `vendor/${f}`}), fetch(base + 'central.sqlite').then(r => { if (!r.ok) throw new Error('The database could not be fetched.'); return r.arrayBuffer(); })]);
    return new SQL.Database(new Uint8Array(file));
  })().catch(e => { engine = null; throw e; });
  return engine;
}
async function run() {
  $('said').textContent = engine ? 'Working' : 'Fetching the database, about 1 MB';
  try {
    const db = await database(), start = performance.now(), out = db.exec($('sql').value).at(-1); answer = out || null;
    $('said').textContent = out ? `${num(out.values.length)} rows in ${num(performance.now() - start)} ms${out.values.length > 300 ? '. The first 300 are shown' : ''}` : 'No rows.';
    $('answer').innerHTML = out ? table(out.columns.map(esc), out.values.slice(0, 300).map(r => r.map(v => v == null ? '' : typeof v === 'number' ? num(v, Number.isInteger(v) ? 0 : 1) : esc(v)))) : '';
  } catch (e) { answer = null; $('answer').innerHTML = ''; $('said').textContent = `The database says: ${e.message}`; }
  $('save').disabled = !answer;
}
$('asks').innerHTML = Object.keys(ASKS).map(k => `<button class="act">${k}</button>`).join('');
$('asks').onclick = e => { const k = e.target.closest('button')?.textContent; if (k) { $('sql').value = ASKS[k]; run(); } };
$('sql').value = Object.values(ASKS)[0]; $('run').onclick = run;
$('sql').onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(); };
$('save').onclick = () => { const q = v => v == null ? '' : /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v, a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([[answer.columns, ...answer.values].map(r => r.map(q).join(',')).join('\n')], {type: 'text/csv'})); a.download = 'answer.csv'; a.click(); };

function choose(v) { view = v; $('vArrive').setAttribute('aria-pressed', v === 'arrive'); $('vLand').setAttribute('aria-pressed', v === 'land'); tower.setMode(v); $('tip').hidden = true; shown = -99; words(); }
$('vArrive').onclick = () => choose('arrive'); $('vLand').onclick = () => choose('land');
$('in').onclick = () => tower.zoomBy(1.2); $('out').onclick = () => tower.zoomBy(1 / 1.2);
const label = () => { $('play').textContent = playing ? 'Pause' : t >= DAY ? 'Play again' : 'Play'; };
$('play').onclick = () => { playing = !playing; if (playing && t >= DAY) t = 0; label(); };
$('when').oninput = e => { t = +e.target.value; playing = false; label(); shown = -99; };

async function newest() {                        // The live branch can be ahead of the page. Use whichever is newer.
  const read = async from => { try { const r = await fetch(`${from}live.json`, {cache: 'no-cache'}); return r.ok ? {from, data: await r.json()} : null; } catch { return null; } };
  const [a, b] = await Promise.all([read('data/hub/'), read(LIVE)]); if (!a && !b) throw new Error('No data');
  return !b || (a && a.data.now >= b.data.now) ? a : b;
}
async function refresh(first) {
  const got = await newest(); if (!first && got.data.now <= L.now) { kpis(); return; }
  L = got.data; base = got.from; if (engine) engine = null; tower.setData(L); shown = -99; kpis(); tables(); ends(); words();
}
let before = performance.now();
function loop(now) {
  const step = Math.min(.1, (now - before) / 1000); before = now;
  if (playing && view === 'arrive') { t = Math.min(DAY, t + step * SPEED); if (t >= DAY) { playing = false; label(); } }
  if (Math.abs(t - shown) >= 2) { shown = t; $('when').value = t; if (view === 'arrive') words(); }
  tower.frame(t, now, Date.parse(L.now) - (DAY - t) * 6e4); requestAnimationFrame(loop);
}
try {
  [M] = await Promise.all([fetch('data/model.json').then(r => r.json()), refresh(true)]);
  const end = M.data_through, months = [], [y, m] = end.split('-').map(Number); for (let i = 23; i >= 0; i--) { const d = new Date(Date.UTC(y, m - 1 - i, 1)); months.push(d.toISOString().slice(0, 7)); }
  M.history = months; const at = q => M.levels.findIndex(x => Math.abs(x - q) < 1e-6), [lo, mid, hi] = [.1, .5, .9].map(at);
  const rows = M.lanes.map(l => ({name: l.name, size: l.history.at(-1), values: [...l.history.slice(-24).map((v, i) => ({month: months[i], t: v})), ...M.forecast_months.map((f, i) => ({month: f, t: l.range[i][mid], low: l.range[i][lo], high: l.range[i][hi]}))]})).sort((a, b) => b.size - a.size);
  tower.setLand(rows, [...months, ...M.forecast_months], 24);
  if (!playing) t = DAY; const hash = location.hash.slice(1); if (hash === 'cargo') choose('land'); words(); label(); requestAnimationFrame(loop);
  setInterval(() => refresh().catch(console.error), 12e4);
} catch (e) { console.error(e); $('title').textContent = 'The data could not be loaded'; $('text').textContent = 'Reload the page in a minute.'; }
window.tower = {tower, get L() { return L; }};
