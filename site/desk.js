// The operations desk: one tab for each part of the planning job. Reads the same files as the globe page.
const $ = i => document.getElementById(i), esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = v => Math.round(v).toLocaleString('en-US'), pct = (v, d = 0) => (v * 100).toFixed(d) + '%', sum = a => a.reduce((s, v) => s + v, 0), mean = a => sum(a) / a.length;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const add = (m, k) => { const [y, n] = m.split('-').map(Number), t = y * 12 + n - 1 + k; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
const mon = m => MON[+m.slice(5) - 1] + ' ' + m.slice(0, 4), the = n => /^(United|Netherlands)/.test(n) ? 'the ' + n : n, list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
const line = a => a.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join(''), plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;
const region = new Intl.DisplayNames(['en'], {type: 'region'}), REPO = 'https://github.com/keerthana2k/amazon-supply-chain-project';
const FEE = .1, FIRST = 6, KEY = 'commit-clock-desk', TODAY = new Date().toLocaleDateString('en-CA');

let M, N, P, V, D, C, R;
let log = {actions: [], overrides: [], scenes: [], own: null, late: .3, rise: .003, usd: ''};
try { log = {...log, ...JSON.parse(localStorage.getItem(KEY))}; } catch { /* Storage can be off. The log then lasts until the page closes. */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(log)); } catch { /* See above. */ } };
const dollars = v => Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(1) + ' million' : '$' + num(Math.abs(v) >= 1e4 ? Math.round(v / 1e3) * 1e3 : v);
const cost = t => log.usd > 0 ? dollars(t * 1000 * log.usd) : num(t) + ' t', late = () => 1 + +log.late, worth = t => log.usd > 0 ? cost(t) : num(t) + ' tonnes of space';
const name = c => D.lanes.find(l => l.code === c)?.name || region.of(c);
function tip(text, e) {
  const b = $('tip'); if (!text) { b.hidden = true; return; }
  b.textContent = text; b.hidden = false; b.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - b.offsetWidth - 8)) + 'px'; b.style.top = Math.max(8, e.clientY - b.offsetHeight - 12) + 'px';
}
const ticks = (hi, n = 4) => { const r = hi / n, b = 10 ** Math.floor(Math.log10(r)), s = [1, 2, 2.5, 5, 10].find(m => m * b >= r) * b; return Array.from({length: Math.floor(hi / s) + 1}, (_, i) => i * s); };
const bars = (rows, show) => { const top = Math.max(...rows.map(r => r[1])) || 1; return rows.map(([t, v, on]) => `<div class="${on ? 'on' : ''}"><span>${esc(t)}</span><i style="width:${Math.max(0, v) / top * 100}%"></i><em>${show(v)}</em></div>`).join(''); };

// The range: 19 points from 5% to 95%. read() finds one point, draws() turns it into 100 equally likely tonnages.
const read = (q, share) => { const x = Math.max(0, Math.min(17.999, (share - .05) / .05)), i = Math.floor(x); return q[i] + (q[i + 1] - q[i]) * (x - i); };
const draws = q => Array.from({length: 100}, (_, i) => { const x = Math.max(-.8, Math.min(18.8, ((i + .5) / 100 - .05) / .05)), k = Math.max(0, Math.min(17, Math.floor(x))); return Math.max(0, q[k] + (q[k + 1] - q[k]) * (x - k)); });
const short = (d, b) => mean(d.map(v => Math.max(0, v - b))), regret = (b, y, p) => b + p * Math.max(0, y - b) - y;
const price = lead => (1 + +log.rise) ** (FIRST - lead);
const zone = (q, lead) => { const p = late(), lo = read(q, (p - price(lead)) / p); return [lo, Math.max(lo, read(q, (p - (1 - FEE)) / p))]; };
const rangeOf = (code, lead) => M.lanes.find(l => l.code === code).range[M.lag + lead - 1], monthOf = lead => add(M.data_through, M.lag + lead);

// ---------- Accuracy ----------
const A = {lead: 3, span: 12, lane: null, month: null, dim: 'airline'};
const col = (m, j, n) => m.slice(-n).map(r => r[j]);
function score(j, lead = A.lead, n = A.span) {
  const L = D.accuracy.leads[lead], y = col(D.accuracy.actual, j, n), f = col(L.middle, j, n), b = col(L.book, j, n), lo = col(L.low, j, n), hi = col(L.high, j, n), v = sum(y);
  const off = g => sum(y.map((a, i) => Math.abs(g[i] - a)));
  return {tonnes: v, miss: off(f), error: off(f) / v, bias: sum(f.map((x, i) => x - y[i])) / v, inside: mean(y.map((a, i) => +(a >= lo[i] && a <= hi[i]))), cost: sum(y.map((a, i) => regret(b[i], a, D.late))),
    last: off(col(L.last, j, n)), average: off(col(L.average, j, n)), averageCost: sum(y.map((a, i) => regret(L.average.slice(-n)[i][j], a, D.late)))};
}
function control(lead = A.lead) {
  const L = D.accuracy.leads[lead], e = D.accuracy.actual.map((y, t) => sum(y.map((v, j) => Math.abs(L.middle[t][j] - v))) / sum(y)), mid = mean(e), move = mean(e.slice(1).map((v, i) => Math.abs(v - e[i])));
  return {e, mid, top: mid + 2.66 * move};
}
function accuracy() {
  const S = D.lanes.map((l, j) => ({...l, j, ...score(j)})), tot = k => sum(S.map(s => s[k])), vol = tot('tonnes'), miss = tot('miss'), all = tot('cost');
  const ends = `the last ${A.span} published months`;
  $('accTitle').textContent = `The middle forecast is off by ${pct(miss / vol, 1)} per lane`;
  $('accText').textContent = `That is the average gap between forecast and actual cargo over ${ends}, for forecasts made ${plural(A.lead, 'month')} ahead. ${pct(mean(S.map(s => s.inside)))} of months landed inside the 80% range. Overall, forecasts ran ${pct(Math.abs(sum(S.map(s => s.bias * s.tonnes)) / vol), 1)} too ${sum(S.map(s => s.bias * s.tonnes)) > 0 ? 'high' : 'low'}.`;
  const naive = tot('last') / vol, avg = tot('average') / vol, us = miss / vol;
  $('stepText').textContent = `Average error of each step. Averaging nine simple methods ${avg < naive ? 'cuts' : 'adds'} ${pct(Math.abs(naive - avg), 1).replace('%', '')} points${us < avg ? `, and our forecast cuts another ${((avg - us) * 100).toFixed(1)}` : `, and our forecast adds ${((us - avg) * 100).toFixed(1)}`}. Its bookings cost ${pct(Math.abs(1 - all / tot('averageCost')))} ${all < tot('averageCost') ? 'less' : 'more'} than booking the average, with late space 30% dearer.`;
  $('steps').innerHTML = bars([['Repeat the latest month', naive], ['Average of nine methods', avg], ['Our forecast', us, true]], v => pct(v, 1));
  drawControl();
  S.sort((a, b) => b.cost - a.cost);
  let run = 0; const half = S.findIndex(s => (run += s.cost) >= all / 2) + 1;
  $('paretoText').textContent = `${half} of ${S.length} lanes cause half of the avoidable cost. Start with those. Choose a lane to see what caused each miss.`;
  $('accTable').innerHTML = `<thead><tr><th class="t">Destination</th><th>Share of cost</th><th>Average error</th><th>Runs high or low</th><th>Inside the range</th><th>Against the simple average</th></tr></thead><tbody>` + S.map(s => { const g = 1 - s.miss / s.average; return `<tr data-c="${s.code}" class="${s.code === A.lane ? 'on' : ''}"><td class="t"><button>${esc(s.name)}</button></td><td><i class="mini" style="width:${s.cost / S[0].cost * 90}px"></i>${pct(s.cost / all)}</td><td>${pct(s.error, 1)}</td><td>${Math.abs(s.bias) < .005 ? 'even' : pct(Math.abs(s.bias), 1) + (s.bias > 0 ? ' high' : ' low')}</td><td class="${s.inside < .6 && A.span > 5 ? 'bad' : ''}">${pct(s.inside)}</td><td>${Math.abs(g) < .005 ? 'the same' : pct(Math.abs(g)) + (g > 0 ? ' better' : ' worse')}</td></tr>`; }).join('') + '</tbody>';
  if (!A.lane) A.lane = S[0].code;
  document.querySelector(`#accTable [data-c="${A.lane}"]`)?.classList.add('on');
  laneView();
}
function drawControl() {
  const {e, mid, top} = control(), svg = $('ctrl'), W = svg.clientWidth || 520, H = 230, hi = Math.max(top, ...e) * 1.15, X = i => 40 + i / 35 * (W - 56), Y = v => H - 30 - v / hi * (H - 50), odd = e.map((v, i) => [v, i]).filter(q => q[0] > top), now = e.at(-1), ms = D.accuracy.months;
  $('ctrlText').textContent = now > top ? `${mon(ms.at(-1))} missed by ${pct(now, 1)}, above the normal limit of ${pct(top, 1)}. This needs an explanation.` : `${mon(ms.at(-1))} missed by ${pct(now, 1)}. Anything up to ${pct(top, 1)} is normal month-to-month noise, so there is nothing to explain.${odd.length ? ` Unusual months: ${list(odd.map(q => mon(ms[q[1]])))}.` : ' No month in three years was above the limit.'}`;
  svg.innerHTML = ticks(hi, 3).map(v => `<line x1="40" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="32" y="${Y(v) + 4}" text-anchor="end">${pct(v)}</text>`).join('') + ms.map((m, i) => m.endsWith('-01') ? `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${m.slice(0, 4)}</text>` : '').join('')
    + `<rect x="40" y="${Y(top)}" width="${W - 40}" height="${Y(0) - Y(top)}" fill="var(--band)" opacity=".35"/><text x="${W - 4}" y="${Y(top) - 6}" text-anchor="end">Normal up to here</text><path d="${line(e.map((v, i) => [X(i), Y(v)]))}" fill="none" stroke="var(--s1)" stroke-width="2"/>` + e.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="${v > top ? 5 : 3}" fill="${v > top ? 'var(--call)' : 'var(--s1)'}"/>`).join('');
  svg.onpointermove = ev => { const i = Math.max(0, Math.min(35, Math.round((ev.clientX - svg.getBoundingClientRect().left - 40) / (W - 56) * 35))); tip(`${mon(ms[i])}\nAverage error ${pct(e[i], 1)}`, ev); }; svg.onpointerleave = () => tip();
}
const gateway = c => { const r = N.routes.filter(q => q[1] === c).sort((a, b) => b[2] - a[2])[0]; return r?.[0]; };
function laneView() {
  const j = D.lanes.findIndex(l => l.code === A.lane), L = D.accuracy.leads[A.lead], ms = D.accuracy.months, y = D.accuracy.actual.map(r => r[j]), f = L.middle.map(r => r[j]), lo = L.low.map(r => r[j]), hi = L.high.map(r => r[j]), out = y.map((v, i) => v < lo[i] || v > hi[i]);
  if (A.month == null) { const w = y.map((v, i) => out[i] && i >= 36 - A.span ? Math.abs(v - f[i]) : -1), b = Math.max(...w); A.month = b < 0 ? 35 : w.indexOf(b); }
  $('whyTitle').textContent = `Why ${the(name(A.lane))} missed`; $('onGlobe').href = `index.html#route=${gateway(A.lane)}-${A.lane}-${ms[A.month]}`;
  const n = out.filter(Boolean).length, tags = C[A.lane].filter((r, i) => out[i] && r.tag !== 'normal').map(r => r.tag), known = tags.filter(t => t !== 'unclear').length;
  $('whyText').textContent = `${n} of 36 months fell outside the range, against about 7 expected.${A.lead === 3 ? ` The data points to a cause for ${known} of them.` : ' Causes are worked out for forecasts made three months ahead.'} Choose any month.`;
  const svg = $('laneChart'), W = svg.clientWidth || 900, H = 280, top = Math.max(...y, ...hi) * 1.08, X = i => 56 + i / 35 * (W - 76), Y = v => H - 30 - v / top * (H - 46);
  svg.innerHTML = ticks(top).map(v => `<line x1="56" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="48" y="${Y(v) + 4}" text-anchor="end">${num(v)}</text>`).join('') + ms.map((m, i) => m.endsWith('-01') ? `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${m.slice(0, 4)}</text>` : '').join('')
    + `<path d="${line(hi.map((v, i) => [X(i), Y(v)]))}${line(lo.map((v, i) => [X(i), Y(v)]).reverse()).replace('M', 'L')}Z" fill="var(--band)" opacity=".7"/><line x1="${X(A.month)}" x2="${X(A.month)}" y1="8" y2="${H - 30}" stroke="var(--ink)" stroke-dasharray="3 3"/><path d="${line(f.map((v, i) => [X(i), Y(v)]))}" fill="none" stroke="var(--s1)" stroke-width="2"/><path d="${line(y.map((v, i) => [X(i), Y(v)]))}" fill="none" stroke="var(--ink)" stroke-width="2"/>`
    + y.map((v, i) => out[i] ? `<circle cx="${X(i)}" cy="${Y(v)}" r="5" fill="var(--call)" stroke="#fff" stroke-width="1.5"/>` : '').join('');
  const at = ev => Math.max(0, Math.min(35, Math.round((ev.clientX - svg.getBoundingClientRect().left - 56) / (W - 76) * 35)));
  svg.style.cursor = 'pointer'; svg.onpointermove = ev => { const i = at(ev); tip(`${mon(ms[i])}\nActual ${num(y[i])} t\nForecast ${num(f[i])} t\nLikely ${num(lo[i])} to ${num(hi[i])} t`, ev); }; svg.onpointerleave = () => tip(); svg.onclick = ev => { A.month = at(ev); laneView(); };
  const r = C[A.lane][A.month], F = D.accuracy.leads[3].middle[A.month][j], gap = y[A.month] - F, flaw = D.overstated.filter(o => o.month === r.month && o.lanes[A.lane]);
  $('monthTitle').textContent = `${mon(r.month)}: ${num(Math.abs(gap))} tonnes ${gap < 0 ? 'below' : 'above'} the forecast`;
  $('monthWhy').innerHTML = esc(r.why) + flaw.map(o => ` <span class="bad">The data itself looks wrong here: ${esc(o.airline)}'s report seems to count about ${num(o.lanes[A.lane])} tonnes of transit cargo as exports.</span>`).join('');
  $('splitNote').textContent = 'The forecast is shared out by who carried this lane in the year known at the time. Bars show how far each one landed from its share, three months ahead. They add up to the whole miss.';
  document.querySelectorAll('#dims button').forEach(b => b.setAttribute('aria-pressed', b.dataset.d === A.dim));
  const parts = r[A.dim].map(([n, e, a]) => [n, a - e, e, a]), big = Math.max(...parts.map(q => Math.abs(q[1]))) || 1;
  $('split').innerHTML = parts.map(([n, d, e, a]) => `<div title="Expected ${num(e)} t, carried ${num(a)} t"><b>${esc(n)}</b><span><i class="${d < 0 ? 'neg' : ''}" style="${d < 0 ? 'right' : 'left'}:50%;width:${Math.abs(d) / big * 50}%"></i></span><em>${d > 0 ? '+' : d < 0 ? '−' : ''}${num(Math.abs(d))} t</em></div>`).join('');
}
function overrides() {
  $('oLane').innerHTML = D.lanes.map(l => `<option value="${l.code}">${esc(l.name)}</option>`).join(''); $('oMonth').innerHTML = M.leads.map(k => `<option value="${k}">${mon(monthOf(k))}</option>`).join('');
  const now = () => { const q = rangeOf($('oLane').value, +$('oMonth').value); $('oNow').textContent = `Our middle forecast is ${num(q[9])} tonnes, likely ${num(q[1])} to ${num(q[17])}.`; }; $('oLane').onchange = $('oMonth').onchange = now; now();
  $('override').onsubmit = e => { e.preventDefault(); const c = $('oLane').value, k = +$('oMonth').value; log.overrides.unshift({lane: c, month: monthOf(k), ours: rangeOf(c, k)[9], yours: +$('oVal').value, why: $('oWhy').value, made: TODAY}); keep(); $('oVal').value = $('oWhy').value = ''; drawOverrides(); };
  drawOverrides();
}
function drawOverrides() {
  const actual = o => { const i = M.history_months.indexOf(o.month); return i < 0 ? null : M.lanes.find(l => l.code === o.lane)?.history[i]; };
  $('overrides').hidden = !log.overrides.length;
  $('overrides').innerHTML = `<tr><th class="t">Destination and month</th><th>Reason</th><th>Ours</th><th>Yours</th><th>Actual</th><th>Closer</th><th></th></tr>` + log.overrides.map((o, i) => { const a = actual(o); return `<tr><td class="t">${esc(name(o.lane))}, ${mon(o.month)}</td><td class="t">${esc(o.why)}</td><td>${num(o.ours)}</td><td>${num(o.yours)}</td><td>${a == null ? 'Not published yet' : num(a)}</td><td>${a == null ? '' : Math.abs(o.yours - a) < Math.abs(o.ours - a) ? 'You' : 'Forecast'}</td><td><button data-del="${i}">Remove</button></td></tr>`; }).join('');
}

// ---------- Space ----------
const T = {lane: null};
function planned() {
  const all = [...N.routes, ...P.extra], out = {};
  for (const [r, lead, held, , , lo, hi, gain] of P.rows) { const c = all[r][1], q = (out[c] ||= {})[lead] ||= {held: 0, buy: 0, free: 0, save: 0, routes: 0}; q.held += held; q.buy += Math.max(0, lo - held); q.free += Math.max(0, held - hi); q.save += Math.max(0, gain); q.routes++; }
  return out;
}
const state = q => { const net = q.buy - q.free; return Math.max(q.buy, q.free) < .015 * q.held ? 'in0' : net > 0 ? 'short' : 'long'; };
function filled(c) {
  const s = D.space[c], l = M.lanes.find(x => x.code === c), fill = s.freighter.map((v, i) => v ? s.used[i] / v : null), year = sum(s.used.slice(-12)) / sum(s.freighter.slice(-12)), usual = mean(l.history.slice(-12)), good = fill.map((v, i) => s.freighter[i] > 200 ? v : null).filter(v => v != null);
  const need = M.leads.map(k => { const q = l.range[M.lag + k - 1]; return {month: monthOf(k), middle: year * q[9] / usual, high: year * q[17] / usual}; }), worst = need.reduce((a, b) => b.middle > a.middle ? b : a);
  return {code: c, fill, year, most: Math.max(...good), need, worst, tight: worst.middle > Math.max(...good) ? 2 : worst.high > Math.max(...good) ? 1 : 0};
}
function spaces() {
  const H = planned(), leads = [1, 2, 3, 4, 5], rows = D.lanes.map(l => ({...l, q: leads.map(k => H[l.code]?.[k])})), all = Object.values(H).flatMap(x => Object.values(x)), buy = sum(all.map(q => q.buy)), free = sum(all.map(q => q.free));
  $('spaceTitle').textContent = `Release ${num(free)} tonnes and book ${num(buy)} more`;
  if (buy > free) $('spaceTitle').textContent = `Book ${num(buy)} more tonnes and release ${num(free)}`;
  $('spaceText').textContent = `That brings every open plan back inside its safe zone, for ${mon(monthOf(1))} to ${mon(monthOf(5))}. It should save about ${worth(sum(all.map(q => q.save)))}. The table shows the 18 largest destinations; the small number is the space planned now.`;
  $('spaceTable').innerHTML = `<tr><th class="t">Destination</th>${leads.map(k => `<th>${mon(monthOf(k))}</th>`).join('')}<th>Saving</th></tr>` + rows.map(r => `<tr><td class="t"><b>${esc(r.name)}</b></td>${r.q.map((q, i) => { if (!q) return '<td></td>'; const s = state(q); return `<td class="${s}" data-c="${r.code}" data-k="${leads[i]}">${s === 'in0' ? 'Leave' : s === 'short' ? `Book ${num(q.buy)} t` : `Release ${num(q.free)} t`}<small>${num(q.held)} t planned</small></td>`; }).join('')}<td>${cost(sum(r.q.map(q => q?.save || 0)))}</td></tr>`).join('');
  const F = D.lanes.map(l => ({...l, ...filled(l.code)})).sort((a, b) => b.tight - a.tight || b.worst.middle / b.most - a.worst.middle / a.most); T.lane ||= F[0].code;
  const tight = F.filter(f => f.tight === 2), maybe = F.filter(f => f.tight === 1);
  $('fillTitle').textContent = tight.length ? `${list(tight.map(f => f.name))} would need fuller freighters than any month in three years` : maybe.length ? 'Space is enough for the middle forecast on every lane' : 'No lane is close to running out of space';
  $('fillText').textContent = `If airlines fly as much space as over the last year, this is how full freighters would be.${maybe.length ? ` A busy month would push ${maybe.length} more past their fullest month since ${mon(D.space_months[0])}.` : ''} Fill is by weight. Light, bulky cargo can fill an aircraft earlier.`;
  $('fillTable').innerHTML = `<thead><tr><th class="t">Destination</th><th>Last 12 months</th><th>Fullest month</th><th>Forecast needs</th><th>Busy month needs</th></tr></thead><tbody>` + F.map(f => `<tr data-c="${f.code}" class="${f.code === T.lane ? 'on' : ''}"><td class="t"><button>${esc(f.name)}</button></td><td>${pct(f.year)}</td><td>${pct(f.most)}</td><td class="${f.tight === 2 ? 'bad' : ''}">${pct(f.worst.middle)}</td><td class="${f.tight ? 'bad' : ''}">${pct(Math.max(...f.need.map(q => q.high)))}</td></tr>`).join('') + '</tbody>';
  const f = F.find(x => x.code === T.lane), svg = $('fill'), W = svg.clientWidth || 520, Hh = 260, n = 36 + M.lag + 6, X = i => 40 + i / (n - 1) * (W - 56), Y = v => Hh - 30 - Math.min(1.1, v) / 1.1 * (Hh - 50), pts = f.fill.map((v, i) => v == null ? null : [X(i), Y(v)]).filter(Boolean);
  svg.innerHTML = [0, .25, .5, .75, 1].map(v => `<line x1="40" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="32" y="${Y(v) + 4}" text-anchor="end">${pct(v)}</text>`).join('') + D.space_months.map((m, i) => m.endsWith('-01') ? `<text x="${X(i)}" y="${Hh - 8}" text-anchor="middle">${m.slice(0, 4)}</text>` : '').join('') + `<text class="k" x="40" y="12">${esc(f.name)}: how full freighters fly</text><line x1="40" x2="${W}" y1="${Y(f.most)}" y2="${Y(f.most)}" stroke="var(--ink)" stroke-dasharray="4 4"/><text x="44" y="${Y(f.most) - 5}">Fullest month, ${pct(f.most)}</text><path d="${line(pts)}" fill="none" stroke="var(--ink)" stroke-width="2"/>`
    + f.need.map((q, i) => `<line x1="${X(36 + M.lag + i)}" x2="${X(36 + M.lag + i)}" y1="${Y(q.middle)}" y2="${Y(q.high)}" stroke="var(--band)" stroke-width="7"/><circle cx="${X(36 + M.lag + i)}" cy="${Y(q.middle)}" r="4.5" fill="${q.middle > f.most ? 'var(--call)' : 'var(--s1)'}"/>`).join('');
  svg.onpointermove = ev => { const i = Math.max(0, Math.min(n - 1, Math.round((ev.clientX - svg.getBoundingClientRect().left - 40) / (W - 56) * (n - 1)))), q = f.need[i - 36 - M.lag]; tip(i < 36 ? `${mon(D.space_months[i])}\n${f.fill[i] == null ? 'No freighters' : pct(f.fill[i]) + ' full'}` : q ? `${mon(q.month)}\nForecast needs ${pct(q.middle)}\nA busy month needs ${pct(q.high)}` : 'Not published yet', ev); }; svg.onpointerleave = () => tip();
}

// ---------- Risks ----------
const FIX = {
  gone: ['Ask the airline whether it still flies this lane. Do not release space here until you know.', 'Carrier manager'],
  missed: ['Read the cause under Accuracy. Check this lane again when the next month is published.', 'Forecast analyst'],
  moved: ['Compare both forecasts and change only the plans outside their safe zones.', 'Capacity planner'],
  one_airline: ['Get a quote from a second airline before the next booking round.', 'Carrier manager'],
  one_airport: ['Agree on a backup airport and test its closure under What if.', 'Network planner'],
  wide: ['Book in smaller steps, and leave more of the space for later.', 'Capacity planner']};
function riskRows() {
  const S = Object.fromEntries(D.risks.signs.map(s => [s.id, s])), odds = s => (s.practice[0] * s.practice[1] + s.test[0] * s.test[1]) / (s.practice[1] + s.test[1]), L = D.accuracy.leads[3];
  return D.lanes.map((l, j) => {
    const on = D.risks.signs.filter(s => s.lanes.includes(l.code)); if (!on.length) return null;
    const lead = on.reduce((a, b) => (b.works - a.works || odds(b) - odds(a)) > 0 ? b : a), misses = D.accuracy.actual.map((y, t) => y[j] < L.low[t][j] || y[j] > L.high[t][j] ? Math.abs(y[j] - L.middle[t][j]) : null).filter(v => v != null), size = misses.length ? mean(misses) : 0;
    return {code: l.code, name: l.name, on, lead, odds: odds(lead), size, risk: odds(lead) * size, proven: on.some(s => s.works)};
  }).filter(Boolean).sort((a, b) => b.proven - a.proven || b.risk - a.risk);
}
function risks() {
  const r = riskRows(), proven = r.filter(x => x.proven), K = D.risks, good = K.signs.filter(s => s.works);
  $('riskTitle').textContent = proven.length ? `${plural(proven.length, 'lane')} show${proven.length === 1 ? 's' : ''} a warning sign that has worked before` : 'No lane shows a proven warning sign';
  $('riskText').textContent = `The desk checks every lane for six signs. Each chance below was measured on past months, not guessed. A usual lane misses its range ${pct(K.usual.test)} of the time. `;
  const strip = (x, i) => `<li class="${x.proven ? i < 3 ? 'call' : 'look' : ''}"><em>${pct(x.odds)}<small>chance of a miss</small></em><div><h3>${esc(x.name)}: ${esc(x.lead.name.replace(/^./, c => c.toLowerCase()))}</h3><p>${esc(FIX[x.lead.id][0])} A miss here has averaged ${num(x.size)} tonnes.${x.on.length > 1 ? ` It also shows: ${esc(x.on.filter(s => s !== x.lead).map(s => s.name.replace(/^./, c => c.toLowerCase())).join('; '))}.` : ''}${x.proven ? '' : ' This sign has not been proven.'}</p></div><div class="btns"><button class="act" data-risk="${i}">Add to actions</button></div></li>`;
  $('register').innerHTML = proven.map(strip).join(''); $('more').hidden = r.length === proven.length; $('moreText').textContent = `Show ${plural(r.length - proven.length, 'lane')} with unproven signs`; $('others').innerHTML = r.slice(proven.length).map((x, i) => strip(x, i + proven.length)).join('');
  stress();
  $('signText').textContent = good.length ? `${good.length} of ${K.signs.length} did. The others are common worries, but lanes that showed them did not miss much more often. They are kept here so that nobody spends time on them by habit.` : 'None did reliably, so treat the list as things to know, not as predictions.';
  $('signs').innerHTML = `<tr><th class="t">Sign</th><th>Missed, practice months</th><th>Missed, test months</th><th>Times seen</th><th>Proven</th></tr><tr><td class="t">Any lane, for comparison</td><td>${pct(K.usual.practice)}</td><td>${pct(K.usual.test)}</td><td></td><td></td></tr>` + [...K.signs].sort((a, b) => b.works - a.works || b.test[0] - a.test[0]).map(s => `<tr><td class="t">${esc(s.name)}</td><td>${s.practice[0] == null ? '' : pct(s.practice[0])}</td><td>${s.test[0] == null ? '' : pct(s.test[0])}</td><td>${num(s.practice[1] + s.test[1])}</td><td>${s.works ? '<b>Yes</b>' : 'No'}</td></tr>`).join('');
  $('risks').onclick = e => { const t = e.target.closest('[data-stress]'); if (t) { setScene(tests[+t.dataset.stress].s); return show('whatif'); } const b = e.target.closest('[data-risk]'); if (b) { const x = r[+b.dataset.risk]; ask({what: `${x.name}: ${FIX[x.lead.id][0]}`, owner: FIX[x.lead.id][1], note: `${x.lead.name}. ${pct(x.odds)} chance of a miss.`, from: 'Risks'}); } };
}

let tests = [];
function stress() {
  const load = {}; for (const l of M.lanes) for (const [a, t] of Object.entries(l.gateways)) load[a] = (load[a] || 0) + t;
  const big = {}; for (const l of M.lanes) for (const [a, s] of D.airlines[l.code]) big[a] = (big[a] || 0) + s * l.range[M.lag][9];
  const top = (o, n) => Object.keys(o).sort((a, b) => o[b] - o[a]).slice(0, n), base = {scope: 'all', demand: 0, air: '', port: '', days: 5, truck: 15, lead: 1};
  tests = [...top(load, 8).map(a => ({...base, port: a, days: 7, name: `${M.places[a].city} (${a}) closes for a week`})), ...top(big, 6).map(a => ({...base, air: a, name: `${a} stops flying for a month`})), ...Object.keys(ZONES).map(k => ({...base, scope: k, demand: 20, name: `Demand for ${ZONES[k][0]} jumps 20%`}))].map(s => ({s, o: simulate(s)})).sort((a, b) => b.o.best[1] - a.o.best[1]).slice(0, 10);
  $('stressText').textContent = `The desk tries the biggest airports, airlines and regions one at a time, for ${mon(monthOf(1))}. The worst is: ${tests[0].s.name}. Cost is what the month would cost beyond a normal one, after the best response on each lane.`;
  $('stress').innerHTML = `<tr><th class="t">If this happens</th><th>Space lost</th><th>Hits hardest</th><th>If we only wait</th><th>With the best response</th><th></th></tr>` + tests.map(({s, o}, i) => `<tr><td class="t">${esc(s.name)}</td><td>${num(o.tot('lost'))} t</td><td>${esc(o.rows[0].name)}</td><td>${cost(o.tot('wait'))}</td><td>${cost(o.best[1])}</td><td><button data-stress="${i}">Plan for it</button></td></tr>`).join('');
}

// ---------- What if ----------
const ZONES = {asia: ['Asia and Pacific', ['KR', 'CN', 'JP', 'TW', 'HK', 'AU', 'IN', 'SG', 'NZ']], europe: ['Europe', ['DE', 'GB', 'FR', 'NL', 'BE', 'TR', 'LU', 'IE', 'ES', 'IT', 'CH']], america: ['Canada and Latin America', ['BR', 'MX', 'CA', 'CO', 'CL', 'PE', 'EC', 'AR', 'CR', 'PA', 'DO']]};
const carriers = () => [...new Set(Object.values(D.airlines).flat().map(a => a[0]))].sort();
function presets() {
  const load = {}; for (const l of M.lanes) for (const [a, t] of Object.entries(l.gateways)) load[a] = (load[a] || 0) + t;
  const hub = Object.keys(load).sort((a, b) => load[b] - load[a])[0], big = {}; for (const l of M.lanes) for (const [a, s] of D.airlines[l.code]) big[a] = (big[a] || 0) + s * l.range[M.lag][9];
  const air = Object.keys(big).sort((a, b) => big[b] - big[a])[0];
  return {hub, air, all: [['A clean page', {name: 'New plan', scope: 'all', demand: 0, air: '', port: '', days: 5, lead: 1}], [`${M.places[hub]?.city || hub} closes for 5 days`, {name: `${M.places[hub]?.city || hub} closes for 5 days`, scope: 'all', demand: 0, air: '', port: hub, days: 5, lead: 1}], [`${air} stops flying`, {name: `${air} stops flying`, scope: 'all', demand: 0, air, port: '', days: 5, lead: 2}],
    ['Demand for Asia jumps 20%', {name: 'Demand for Asia jumps 20%', scope: 'asia', demand: 20, air: '', port: '', days: 5, lead: 3}], ['Trade rules cut exports to China by 30%', {name: 'Trade rules cut exports to China by 30%', scope: 'CN', demand: -30, air: '', port: '', days: 5, lead: 3}]]};
}
let scene, sceneOut;
function simulate(s) {
  const p = late(), e = price(s.lead), rows = M.lanes.map(l => {
    const hit = s.scope === 'all' || s.scope === l.code || ZONES[s.scope]?.[1].includes(l.code), base = l.range[M.lag + s.lead - 1], d = draws(base).map(v => v * (hit ? 1 + s.demand / 100 : 1)), held = read(base, (p - e) / p);
    const gate = s.port ? (l.gateways[s.port] || 0) * 365 / 12 / mean(l.history.slice(-12)) : 0, a = s.air ? D.airlines[l.code].find(x => x[0] === s.air)?.[1] || 0 : 0, gone = Math.min(1, a + (1 - a) * Math.min(1, gate) * s.days / 30), left = held * (1 - gone);
    const spare = sum(Object.entries(l.spare).filter(([k]) => k !== s.port).map(q => q[1])) * (s.port ? s.days : 30) * (1 - a), sorted = [...d].sort((x, y) => x - y), best = sorted[Math.max(0, Math.min(99, Math.round((p - e) / p * 100) - 1))];
    const buy = Math.max(0, best - left), free = Math.max(0, left - sorted[Math.min(99, Math.round((p - (1 - FEE)) / p * 100))]), road = 1 + s.truck / 100, reach = Math.min(spare, held - left + Math.max(0, mean(d) - mean(draws(base)))), moved = mean(d.map(v => Math.min(reach, Math.max(0, v - left))));
    // Every cost is what the month costs beyond a normal one, in tonnes at the early price. Tonnes that ship anyway are left out.
    const usual = p * short(draws(base), held) + mean(d) - mean(draws(base)), wait = p * short(d, left) - usual, act = buy * e - free * (1 - FEE) + p * short(d, left + buy - free) - usual, move = road < p ? moved * road + p * mean(d.map(v => Math.max(0, v - left - reach))) - usual : Infinity;
    return {code: l.code, name: l.name, held, lost: held - left, need: mean(d), uncovered: short(d, left), before: short(draws(base), held), buy, free, wait, act, move, moved, mix: Math.min(wait, act, move), pick: act <= Math.min(wait, move) + .5 && buy + free >= 1 ? 'act' : move < wait - .5 ? 'move' : 'wait', touched: gone > .001 || (hit && s.demand !== 0)};
  }).filter(r => r.touched);
  const tot = k => sum(rows.map(r => r[k])), opts = [['Wait, and buy late space', tot('wait'), 'wait'], [tot('free') > tot('buy') ? 'Release space now' : 'Book more space now', tot('act'), 'act'], ['Move cargo to other US airports', tot('move'), 'move'], ['The cheapest choice on each lane', tot('mix'), 'mix']].filter(o => isFinite(o[1]));
  return {rows: rows.sort((a, b) => b.wait - a.wait), opts, best: opts.at(-1), tot};
}
function formScene() { return {name: $('sName').value || 'New plan', lead: +$('sMonth').value, scope: $('sScope').value, demand: +$('sDemand').value, air: $('sAir').value, port: $('sPort').value, days: +$('sDays').value, truck: +$('sTruck').value}; }
function setScene(s) { $('sName').value = s.name; $('sMonth').value = s.lead; $('sScope').value = s.scope; $('sDemand').value = s.demand; $('sAir').value = s.air; $('sPort').value = s.port; $('sDays').value = s.days; if (s.truck != null) $('sTruck').value = s.truck; whatif(); }
const scopeName = s => s === 'all' ? 'every destination' : ZONES[s]?.[0] || name(s);
function story(s, o) {
  const what = [s.demand ? `Demand for ${scopeName(s.scope)} ${s.demand > 0 ? 'rises' : 'falls'} by ${Math.abs(s.demand)}%.` : '', s.air ? `${s.air} stops flying.` : '', s.port ? `${M.places[s.port]?.city || s.port} (${s.port}) closes for ${plural(s.days, 'day')}.` : ''].filter(Boolean).join(' ');
  return what || 'Nothing has changed yet. Pick a starting point, or move a control.';
}
const DO = (r, short) => r.pick === 'act' ? (r.free > r.buy ? `Release ${num(r.free)} t` : `Book ${num(r.buy)} t now`) : r.pick === 'move' ? `Move up to ${num(r.moved)} t` : 'Wait';
function plan(o) { const n = k => o.rows.filter(r => k(r)).length, a = n(r => r.pick === 'act' && r.buy >= r.free), b = n(r => r.pick === 'act' && r.free > r.buy), c = n(r => r.pick === 'move'), d = n(r => r.pick === 'wait'); return list([a && `book more on ${plural(a, 'lane')}`, b && `release space on ${b}`, c && `move cargo on ${c}`, d && `wait on ${d}`].filter(Boolean)); }
function whatif() {
  $('sDemandOut').textContent = (+$('sDemand').value > 0 ? '+' : '') + $('sDemand').value + '%'; $('sDaysOut').textContent = plural(+$('sDays').value, 'day'); $('sTruckOut').textContent = $('sTruck').value + '%'; $('sDays').disabled = !$('sPort').value;
  const s = scene = formScene(), o = sceneOut = simulate(s), some = o.rows.length;
  for (const b of ['sSave', 'sBrief', 'sAct']) $(b).disabled = !some;
  $('sTitle').textContent = some ? `Best response: ${plan(o)}` : 'No lane is affected'; const next = o.opts.filter(x => x !== o.best).sort((a, b) => a[1] - b[1])[0];
  $('sText').textContent = story(s) + (some ? ` In ${mon(monthOf(s.lead))} this touches ${plural(some, 'lane')}${o.tot('lost') >= 1 ? ` and takes away about ${num(o.tot('lost'))} tonnes of booked space` : ''}. Choosing lane by lane costs ${worth(o.best[1])} more than a normal month.${next[1] - o.best[1] >= 1 ? ` That is ${worth(next[1] - o.best[1])} less than the best single answer for every lane.` : ''}` : '');
  $('sOpts').innerHTML = some ? bars(o.opts.map(x => [x[0], Math.max(0, x[1]), x === o.best]), cost) : '';
  $('sTable').innerHTML = some ? `<tr><th class="t">Destination</th><th>Booked</th><th>Lost</th><th>Expected cargo</th><th>Extra cost if we wait</th><th>Do this</th><th>Then it costs</th></tr>` + o.rows.slice(0, 10).map(r => `<tr><td class="t">${esc(r.name)}</td><td>${num(r.held)} t</td><td>${num(r.lost)} t</td><td>${num(r.need)} t</td><td>${cost(r.wait)}</td><td>${DO(r)}</td><td>${cost(r.mix)}</td></tr>`).join('') : '';
  $('sPaper')?.remove();
}
function brief() {
  const s = scene, o = sceneOut, rows = o.rows.slice(0, 5), p = document.createElement('article'); p.className = 'paper'; p.id = 'sPaper';
  const next = o.opts.filter(x => x !== o.best).sort((a, b) => a[1] - b[1])[0];
  p.innerHTML = `<h1>${esc(s.name)}: what we should do</h1><p><b>Decision needed:</b> ${esc(plan(o))} for ${mon(monthOf(s.lead))}. This costs ${worth(o.best[1])} more than a normal month.</p><h2>What happens</h2><p>${esc(story(s))} It touches ${plural(o.rows.length, 'lane')}, led by ${list(rows.slice(0, 3).map(r => esc(the(r.name))))}. We would ${o.tot('lost') >= 1 ? `lose about ${num(o.tot('lost'))} tonnes of booked space, and ` : ''}expect ${num(o.tot('uncovered'))} tonnes of cargo without a booking if we do nothing. In a normal month that is ${num(o.tot('before'))} tonnes.</p>
    <h2>Choices</h2><table><tr><th class="t">Choice</th><th>Extra cost</th><th class="t">The catch</th></tr>${o.opts.map(x => `<tr><td class="t">${x === o.best ? '<b>' : ''}${esc(x[0])}${x === o.best ? '</b>' : ''}</td><td>${cost(x[1])}</td><td class="t">${{wait: 'Keeps every option open, but late space may cost more than assumed, or not exist.', act: 'Commits now. Some of it is wasted if the event is shorter than expected.', move: `Uses space that flew empty last year. It may not be for sale, and trucks add ${s.truck}%.`, mix: 'Needs a decision on each lane, listed below.'}[x[2]]}</td></tr>`).join('')}</table>
    <h2>Recommendation</h2><p>Decide lane by lane.${next[1] - o.best[1] >= 1 ? ` It is ${worth(next[1] - o.best[1])} cheaper than the best single answer for every lane.` : ''} ${rows.length > 1 ? 'These lanes matter most.' : ''}</p><table><tr><th class="t">Lane</th><th>Space lost</th><th>Do this</th><th>Extra cost</th></tr>${rows.map(r => `<tr><td class="t">${esc(r.name)}</td><td>${num(r.lost)} t</td><td>${DO(r)}</td><td>${cost(r.mix)}</td></tr>`).join('')}</table>
    <h2>What would change this</h2><p>Late space is assumed to cost ${pct(late() - 1)} more than early space, and moving by road ${s.truck}% more. If a real quote differs, or the spare space is not for sale, run this again.</p><h2>Assumptions</h2><p class="small soft">US cargo data through ${mon(M.data_through)}, all airlines. Booked space is the desk's own recommended booking, not a company's contracts. Early price rises ${pct(+log.rise, 1)} a month. Released space loses ${pct(FEE)} of its price. ${log.usd > 0 ? `Early space costs $${log.usd} per kg.` : 'Costs are in tonnes of early space.'} Written ${mon(TODAY.slice(0, 7))} by the operations desk.</p>`;
  $('sPaper')?.remove(); $('whatif').querySelector('.build').after(p); const b = document.createElement('div'); b.className = 'btns'; b.innerHTML = '<button class="act solid">Print or save as PDF</button>'; b.firstChild.onclick = () => print(p, b); p.append(b); p.scrollIntoView({behavior: 'smooth', block: 'start'});
}
function print(p, hide) { const o = $('printout'); o.innerHTML = p.innerHTML; o.querySelector('.btns')?.remove(); o.hidden = false; window.print(); o.hidden = true; }
function setupScene() {
  const pre = presets(), ports = Object.keys(M.places).filter(a => M.lanes.some(l => l.gateways[a])).sort();
  $('sStart').innerHTML = pre.all.map(([t], i) => `<option value="${i}">${esc(t)}</option>`).join(''); $('sMonth').innerHTML = M.leads.map(k => `<option value="${k}">${mon(monthOf(k))}</option>`).join('');
  $('sScope').innerHTML = `<option value="all">Every destination</option>` + Object.entries(ZONES).map(([k, [t]]) => `<option value="${k}">${t}</option>`).join('') + D.lanes.map(l => `<option value="${l.code}">${esc(l.name)}</option>`).join('');
  $('sAir').innerHTML = '<option value="">None</option>' + carriers().map(a => `<option>${esc(a)}</option>`).join(''); $('sPort').innerHTML = '<option value="">None</option>' + ports.map(a => `<option value="${a}">${esc(M.places[a].city)} (${a})</option>`).join('');
  $('sStart').onchange = e => setScene(pre.all[+e.target.value][1]); $('sStart').value = 1; setScene(pre.all[1][1]);
  $('scene').addEventListener('input', e => { if (e.target.id !== 'sStart') whatif(); }); $('scene').onsubmit = e => e.preventDefault();
  $('sSave').onclick = () => { log.scenes.unshift({...scene, made: TODAY}); log.scenes = log.scenes.slice(0, 12); keep(); kept(); }; $('sBrief').onclick = brief; $('sAct').onclick = () => ask({what: `${scene.name}: ${plan(sceneOut)} for ${mon(monthOf(scene.lead))}`, note: `Costs ${worth(sceneOut.best[1])} more than a normal month.`, from: 'What if'});
  kept();
}
function kept() {
  $('kept').hidden = !log.scenes.length;
  $('sKept').innerHTML = `<tr><th class="t">Plan</th><th>Lanes</th><th>Space lost</th><th class="t">Best response</th><th>Extra cost</th><th></th></tr>` + log.scenes.map((s, i) => { const o = simulate(s); return `<tr><td class="t"><button data-open="${i}">${esc(s.name)}</button></td><td>${o.rows.length}</td><td>${num(o.tot('lost'))} t</td><td class="t">${esc(plan(o).replace(/^./, c => c.toUpperCase()))}</td><td>${cost(o.best[1])}</td><td><button data-drop="${i}">Remove</button></td></tr>`; }).join('');
  $('sKept').onclick = e => { const a = e.target.closest('[data-open]'), b = e.target.closest('[data-drop]'); if (a) setScene(log.scenes[+a.dataset.open]); if (b) { log.scenes.splice(+b.dataset.drop, 1); keep(); kept(); } };
}

// ---------- Data ----------
const Q = {c: 0, i: 23};
const whom = (c, w) => c.id === 'country_jumps' ? w.map(k => the(region.of(k))) : w;
const SAY = {missing_airlines: 'Airlines that usually carry # a month did not file', legs_as_trips: '# were probably counted as exports by mistake', network_swing: 'The total moved # against last year', country_jumps: '# moved by more than 40%', repeated_rows: '# were counted twice', overfull_flights: 'Flights carried # more than they can lift', unknown_airports: '# left from unknown airports'};
const showValue = (c, v) => c.unit === 'share' ? (v > 0 ? '+' : v < 0 ? '−' : '') + pct(Math.abs(v), 1) : c.unit === 'count' ? (v === 1 ? '1 country' : num(v) + ' countries') : num(v) + ' tonnes', found = (c, v) => SAY[c.id].replace('#', showValue(c, v));
const flags = (n = 24) => D.checks.checks.flatMap((c, k) => c.rows.map((r, i) => ({c, k, i, r, month: D.checks.months[i]})).slice(-n).filter(x => x.r[0] !== 'ok'));
function ticket() {
  const c = D.checks.checks[Q.c], [s, v, w0] = c.rows[Q.i], who = whom(c, w0), m = D.checks.months[Q.i], run = c.rows.map((r, i) => [r, D.checks.months[i]]).filter(q => q[0][0] !== 'ok').map(q => mon(q[1])), over = c.id === 'legs_as_trips' ? D.overstated.filter(o => o.month === m) : [];
  const title = `${c.name}: check ${s === 'ok' ? 'passed' : 'failed'} for ${mon(m)}`;
  return {title, body: [`What we saw in ${mon(m)}: ${found(c, v)}${who.length ? ` (${who.join(', ')})` : ''}. We raise a ticket above ${showValue(c, c.look).replace('+', '')}.`, over.length ? `Lanes that look too high: ${over.flatMap(o => Object.entries(o.lanes).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, t]) => `${name(k)} ${num(t)} t`)).join(', ')}. This is an estimate from the months around it.` : '', `Why it matters: ${c.effect}`, `Question for the data team: ${c.ask}`, `Other months flagged: ${run.filter(x => x !== mon(m)).join(', ') || 'none'}.`, 'Source: US DOT T-100 international tables. The query is below.', '```sql\n' + c.sql + '\n```'].filter(Boolean).join('\n\n')};
}
function data() {
  const K = D.checks, now = K.checks.filter(c => c.rows.at(-1)[0] !== 'ok'), bad = flags().filter(x => x.r[0] === 'problem'), over = D.overstated;
  $('dataTitle').textContent = now.length ? `${plural(now.length, 'check')} need${now.length === 1 ? 's' : ''} a look in the newest month` : `All ${K.checks.length} checks passed for ${mon(K.months.at(-1))}`;
  $('dataText').textContent = `The desk runs ${K.checks.length} checks on every month of official data. Choose a square to see what it found and a ticket ready to send.${over.length ? ` The biggest finding: in ${list([...new Set(over.map(o => mon(o.month)))])}, ${over[0].airline}'s cargo looks about ${num(mean(over.map(o => o.tonnes)))} tonnes a month too high, because its trips match its flight legs exactly. The source has not confirmed this.` : ''}`;
  $('checks').innerHTML = `<tr><th></th>${K.months.map((m, i) => `<th>${i === 0 || m.endsWith('-01') || i === 23 ? MON[+m.slice(5) - 1] + '<br>' + m.slice(2, 4) : ''}</th>`).join('')}</tr>` + K.checks.map((c, k) => `<tr><td>${esc(c.name)}</td>${c.rows.map((r, i) => `<td class="${r[0]}"><button data-k="${k}" data-i="${i}" aria-pressed="${k === Q.c && i === Q.i}" aria-label="${esc(c.name)}, ${mon(K.months[i])}: ${{ok: 'passed', look: 'worth a look', problem: 'problem'}[r[0]]}, ${showValue(c, r[1])}">${{ok: '', look: '?', problem: '!'}[r[0]]}</button></td>`).join('')}</tr>`).join('');
  const c = K.checks[Q.c], [s, v, w0] = c.rows[Q.i], who = whom(c, w0), t = ticket();
  $('chkTitle').textContent = `${mon(K.months[Q.i])}: ${c.name.toLowerCase()}`; $('chkText').textContent = `${{ok: 'Passed', look: 'Worth a look', problem: 'Problem'}[s]}. ${found(c, v)}${who.length ? `: ${list(who)}` : ''}. ${s === 'ok' ? '' : c.effect}`;
  $('ticket').textContent = t.title + '\n\n' + t.body.split('\n\n```')[0]; $('sql').textContent = c.sql; $('openTicket').href = `${REPO}/issues/new?title=${encodeURIComponent(t.title)}&body=${encodeURIComponent(t.body)}`;
}
const DEFS = [['Average error', 'Sum of the gaps between middle forecast and actual tonnes, divided by actual tonnes', 'Forecast analyst', 'Accuracy'], ['Runs high or low', 'Forecast minus actual, divided by actual. Misses in both directions cancel out, so it shows a steady lean', 'Forecast analyst', 'Accuracy'], ['Inside the range', 'Share of months in which actual tonnes fell between the 10% and 90% points. The target is 80%', 'Forecast analyst', 'Accuracy'],
  ['Avoidable cost', 'What a booking cost above perfect knowledge: tonnes booked, plus tonnes bought late times the late price, minus tonnes needed', 'Capacity planner', 'Accuracy, What if'], ['Safe zone', 'The bookings that no change would improve. Below it, buying more pays. Above it, releasing pays', 'Capacity planner', 'Space, Your cargo'], ['Expected saving', 'Average cost of keeping a plan minus average cost of changing it, over 100 equally likely outcomes', 'Capacity planner', 'Today, Space'],
  ['Freighter fill', 'Cargo and mail on all-cargo flights, divided by the weight they could lift', 'Network planner', 'Space'], ['Chance of a miss', 'How often lanes with the same sign fell outside the 80% range in 72 past months', 'Forecast analyst', 'Risks'], ['Tonnes', 'Freight and mail loaded in the US for another country, counted once per trip and not per flight leg', 'Data team', 'Everywhere']];

// ---------- Your cargo ----------
const cells = t => { const out = []; let row = [], v = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { v += c; i++; } else q = false; } else v += c; } else if (c === '"') q = true; else if (c === ',' || c === ';' || c === '\t') { row.push(v); v = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(v); v = ''; if (row.some(x => x.trim())) out.push(row); row = []; } else v += c; } row.push(v); if (row.some(x => x.trim())) out.push(row); return out; };
const code = s => { const k = s.trim().toUpperCase(); return D.lanes.find(l => l.code === k || l.name.toUpperCase() === k || region.of(l.code).toUpperCase() === k)?.code || ({UK: 'GB', KOREA: 'KR', TURKEY: 'TR', HOLLAND: 'NL'})[k]; };
const month = s => { let q = s.trim().match(/^(\d{4})[-/](\d{1,2})/); if (q) q = [q[1], q[2]]; else if (q = s.trim().match(/^(\d{1,2})\/(?:\d{1,2}\/)?(\d{4})$/)) q = [q[2], q[1]]; else if (q = s.trim().match(/^([A-Za-z]{3})[a-z]*[ -](\d{4})$/)) q = [q[2], MON.findIndex(m => m.toLowerCase() === q[1].toLowerCase()) + 1]; return q && +q[1] >= 1 && +q[1] <= 12 ? `${q[0]}-${String(q[1]).padStart(2, '0')}` : null; };
function parse(text) {
  const [head, ...rows] = cells(text.replace(/^\ufeff/, '')), h = (head || []).map(x => x.trim().toLowerCase()), at = w => h.findIndex(x => w.some(y => x.includes(y))), a = at(['country', 'destination', 'lane']), b = at(['month', 'date']), c = at(['tonne', 'weight', 'booked']);
  if (a < 0 || b < 0 || c < 0) return {error: 'The first line must name the columns country, month and tonnes.'};
  const out = {}, bad = []; let used = 0;
  rows.forEach((r, i) => { const k = code(r[a] || ''), m = month(r[b] || ''), v = Number(String(r[c] ?? '').replace(/[, ]/g, '')); if (!k) bad.push(`line ${i + 2}: "${r[a]}" is not one of the 18 destinations`); else if (!m) bad.push(`line ${i + 2}: "${r[b]}" is not a month`); else if (!String(r[c] ?? '').trim() || !(v >= 0)) bad.push(`line ${i + 2}: "${r[c] ?? ''}" is not a number of tonnes`); else { (out[k] ||= {})[m] = (out[k][m] || 0) + v; used++; } });
  return {data: out, used, bad};
}
function market(c, m) { const l = M.lanes.find(x => x.code === c), i = M.history_months.indexOf(m), k = M.forecast_months.indexOf(m); return i >= 0 ? l.history[i] : k >= 0 ? l.range[k][9] : null; }
function ownPlan() {
  const o = log.own; if (!o?.hist) return [];
  return Object.entries(o.hist).flatMap(([c, h]) => {
    const ms = Object.keys(h).filter(m => market(c, m) && m <= add(M.data_through, M.lag)).sort(), last = ms.at(-1); if (ms.length < 12) return [];
    const year = Array.from({length: 12}, (_, i) => add(last, -i)), near = year.slice(0, 3), val = w => mean(w.map(m => h[m] || 0)), mk = w => mean(w.map(m => market(c, m) || 0)), size = val(year), g = Math.max(0, D.own.sizes.findLastIndex(s => size >= s));
    return M.leads.map(k => { const m = monthOf(k), f = market(c, m), mid = (val(near) * f / mk(near) + size * f / mk(year)) / 2, q = D.own.spread[k][g].map(r => r * mid), [lo, hi] = zone(q, k), held = o.book?.[c]?.[m], best = held == null ? lo : Math.max(lo, Math.min(hi, held)), d = draws(q), pay = held == null ? 0 : best > held ? (best - held) * price(k) : (best - held) * (1 - FEE);
      return {c, m, k, low: q[1], mid: q[9], high: q[17], lo, hi, held, best, save: held == null ? 0 : Math.max(0, late() * (short(d, held) - short(d, best)) - pay)}; });
  });
}
function yours() {
  const T0 = D.own.test, k3 = T0.find(t => t.lead === 3) || T0[0], rows = ownPlan(), o = log.own;
  $('ownText').textContent = 'Everything else on this desk covers the whole market. Load your own tonnes and bookings, and the desk plans your space instead. The files are read in this browser and are never uploaded.';
  const says = ([v, a, b]) => a > 0 ? `${pct(v)} less (90% range ${pct(a)} to ${pct(b)})` : b < 0 ? `${pct(-v)} more (90% range ${pct(-b)} to ${pct(-a)})` : `about the same (90% range ${pct(a)} to ${pct(b)})`;
  $('ownTest').textContent = `We tested it on ${D.own.airlines} airlines, because their tonnes are public. Each one was treated as a company with its own history. Booked three months ahead, following this plan cost ${says(k3.vs_recent)} compared with booking the average of its last three months. Almost all of that comes from booking by a range: a company that already does this gains little from adding the market forecast. The test assumes your own data is as old as the public data. Fresher data should help.`;
  $('ownScores').innerHTML = `<tr><th class="t">Booked ahead</th><th>Cost against booking its recent average</th><th>Cost against its recent average with a range</th><th>Average error</th><th>Error of its recent average</th><th>Inside the 80% range</th></tr>` + T0.map(t => `<tr><td class="t">${plural(t.lead, 'month')}</td>${[t.vs_recent, t.vs_ranged].map(v => `<td>${v[0] > 0 ? '−' : '+'}${pct(Math.abs(v[0]))} <span class="soft">(${v.slice(1).map(x => (x > 0 ? '−' : '+') + pct(Math.abs(x))).join(' to ')})</span></td>`).join('')}<td>${pct(t.error)}</td><td>${pct(t.error_recent)}</td><td>${pct(t.inside)}</td></tr>`).join('');
  $('ownOut').hidden = !rows.length; if (!rows.length) return;
  const act = rows.filter(r => r.held != null && Math.abs(r.best - r.held) >= Math.max(.5, .01 * r.held)), has = rows.some(r => r.held != null);
  $('ownTitle').textContent = has ? `${plural(act.length, 'booking')} to change` : 'What to book'; $('ownSum').textContent = `${o.name}: ${plural(new Set(rows.map(r => r.c)).size, 'destination')}, ${mon(monthOf(1))} to ${mon(monthOf(6))}. ` + (has ? `Changing them should save about ${worth(sum(act.map(r => r.save)))}. Biggest savings come first.` : 'Book the lower end of the safe zone and top up late if you need to.') + (rows.length > 40 ? ' The table shows the first 40 rows. The download has them all.' : '');
  const show = has ? [...rows].sort((a, b) => b.save - a.save) : rows;
  $('ownTable').innerHTML = `<tr><th class="t">Destination</th><th>Month</th><th>Forecast</th><th>Likely range</th><th>Safe zone</th>${has ? '<th>Booked</th>' : ''}<th>Do this</th>${has ? '<th>Saving</th>' : ''}</tr>` + show.slice(0, 40).map(r => `<tr><td class="t">${esc(name(r.c))}</td><td>${mon(r.m)}</td><td>${num(r.mid)} t</td><td>${num(r.low)} to ${num(r.high)} t</td><td>${num(r.lo)} to ${num(r.hi)} t</td>${has ? `<td>${r.held == null ? '' : num(r.held) + ' t'}</td>` : ''}<td>${r.held == null ? `Book ${num(r.lo)} t` : !act.includes(r) ? 'Leave' : `${r.best > r.held ? 'Book' : 'Release'} ${num(Math.abs(r.best - r.held))} t`}</td>${has ? `<td>${r.save >= .5 ? cost(r.save) : ''}</td>` : ''}</tr>`).join('');
}
const csv = (head, rows) => '\ufeff' + [head, ...rows].map(r => r.map(v => typeof v === 'number' ? v : /^[=+\-@]/.test(v ?? '') ? `"'${String(v).replace(/"/g, '""')}"` : `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
function save(file, text, type = 'text/csv') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
async function load(e, kind, note) {
  const f = e.target.files[0]; if (!f) return; const r = parse(await f.text()); e.target.value = '';
  if (r.error || !r.used) { $(note).textContent = r.error || `No line could be read. First problem, ${r.bad[0] || 'the file is empty'}.`; return; }
  const thin = kind === 'hist' ? Object.entries(r.data).filter(([, h]) => Object.keys(h).length < 12).map(([c]) => name(c)) : [];
  log.own = {...log.own, [kind]: r.data, name: kind === 'hist' ? 'Your cargo' : log.own?.name || 'Your cargo'}; keep(); yours();
  $(note).textContent = `Read ${plural(r.used, 'line')}.${r.bad.length ? ` Skipped ${r.bad.length}. First problem, ${r.bad[0]}.` : ''}${thin.length ? ` Fewer than 12 months for ${list(thin)}, so no forecast there.` : ''}${kind === 'book' && !log.own.hist ? ' Now add your past cargo.' : ''}`;
}

// ---------- Actions, today and reports ----------
function ask(a, i = null) {
  $('dlgTitle').textContent = i == null ? 'Add an action' : 'Change the action'; $('dWhat').value = a.what || ''; $('dOwner').value = a.owner || ''; $('dDue').value = a.due || new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA'); $('dNote').value = a.note || '';
  $('dlg').returnValue = ''; $('dlg').showModal(); $('dlg').onclose = () => { if ($('dlg').returnValue !== 'ok') return; const x = {...a, what: $('dWhat').value, owner: $('dOwner').value, due: $('dDue').value, note: $('dNote').value, state: a.state || 'open', made: a.made || TODAY, id: a.id || Date.now().toString(36)}; i == null ? log.actions.unshift(x) : log.actions[i] = x; keep(); actions(); today(); meeting(); };
}
const open = () => log.actions.filter(a => a.state !== 'done'), overdue = () => open().filter(a => a.due && a.due < TODAY);
function actions() {
  const o = open().length; $('actText').textContent = log.actions.length ? `${plural(o, 'open action')}${overdue().length ? `, ${overdue().length} overdue` : ''}. They stay in this browser. Save the log and send it to share it.` : 'Nothing yet. Use "Add to actions" anywhere on the desk. Each action gets an owner and a date, and opens the next meeting page.';
  $('actions').hidden = !log.actions.length;
  $('actions').innerHTML = `<tr><th>Action</th><th>Owner</th><th>Due</th><th>Note</th><th>Status</th><th></th></tr>` + log.actions.map((a, i) => `<tr><td class="${a.state === 'done' ? 'done' : ''}">${esc(a.what)}</td><td>${esc(a.owner || 'Nobody yet')}</td><td class="${a.state !== 'done' && a.due < TODAY ? 'bad' : ''}">${esc(a.due)}</td><td>${esc(a.note)}</td><td><select data-s="${i}" aria-label="Status">${[['open', 'Open'], ['doing', 'Doing'], ['done', 'Done']].map(([k, t]) => `<option value="${k}"${a.state === k ? ' selected' : ''}>${t}</option>`).join('')}</select></td><td><button data-e="${i}">Edit</button></td></tr>`).join('');
}
const fresh = () => { const [y, m] = M.data_through.split('-').map(Number); return new Date(Date.UTC(y, m + 3, 15)); };
function jobs() {
  const out = [], n = Math.round(.01 * N.reviewed), top = N.inbox.slice(0, n), H = planned(), last = D.checks.months.length - 1, r = riskRows().filter(x => x.proven);
  if (overdue().length) out.push({level: 'call', title: `${plural(overdue().length, 'action')} overdue`, text: list(overdue().slice(0, 2).map(a => a.what)), go: 'actions', label: 'See actions'});
  const act = V && Date.now() - new Date(V.checked) < 864e5 ? Object.entries(V.lanes).filter(([, v]) => v.active > 0).sort((a, b) => b[1].active - a[1].active) : [];
  if (act.length) out.push({level: 'call', title: `About ${num(sum(act.map(a => a[1].active)))} tonnes a day load at delayed airports`, text: `Most of it goes to ${list(act.slice(0, 3).map(([c]) => the(name(c))))}. Check today's bookings from ${list(Object.entries(V.airports).filter(a => a[1].now).slice(0, 4).map(a => a[0]))}.`, go: 'whatif', label: 'Test a closure'});
  const x = top[0]; out.push({level: 'call', title: `${n} plans need a person`, text: `Start with ${N.places[x.airport]?.[2] || x.airport} to ${the(region.of(x.country))} for ${mon(x.month)}: ${x.new > x.held ? 'book' : 'release'} ${num(Math.abs(x.new - x.held))} tonnes. Together they should save about ${worth(sum(top.map(q => q.saves)))}.`, href: 'index.html#network', label: 'Open the list'});
  if (r.length) out.push({level: 'look', title: `${list(r.slice(0, 3).map(q => q.name))} ${r.length === 1 ? 'shows' : 'show'} a proven warning sign`, text: `${r[0].lead.name}. Lanes with this sign missed their range ${pct(r[0].odds)} of the time, against a usual ${pct(D.risks.usual.test)}.`, tab: 'risks', label: 'See risks'});
  const now = flags(1), old = D.overstated;
  if (now.length) out.push({level: 'look', title: `The newest data has ${plural(now.length, 'open question')}`, text: `${found(now[0].c, now[0].r[1])}${now[0].r[2].length ? ` (${list(whom(now[0].c, now[0].r[2]).slice(0, 3))})` : ''}. ${now[0].c.effect}`, tab: 'data', label: 'See the ticket', pick: [now[0].k, last]});
  if (old.length) out.push({level: 'look', title: `${old[0].airline}'s ${list([...new Set(old.map(o => mon(o.month)))])} figures look too high`, text: `About ${num(mean(old.map(o => o.tonnes)))} tonnes a month of transit cargo seems to be counted as exports. Ask the data team before comparing the next peak season with the last one.`, tab: 'data', label: 'See the ticket', pick: [D.checks.checks.findIndex(c => c.id === 'legs_as_trips'), D.checks.months.indexOf(old[0].month)]});
  const c = control(3); if (c.e.at(-1) > c.top) out.push({level: 'call', title: `${mon(D.accuracy.months.at(-1))} missed by more than normal`, text: `The average error was ${pct(c.e.at(-1), 1)}, above the normal limit of ${pct(c.top, 1)}.`, tab: 'accuracy', label: 'Find out why'});
  const F = D.lanes.map(l => ({...l, ...filled(l.code)})).filter(f => f.tight === 2); if (F.length) out.push({level: 'look', title: `Space may run short on ${list(F.map(f => f.name))}`, text: `The forecast for ${mon(F[0].worst.month)} needs freighters ${pct(F[0].worst.middle)} full. The fullest month in three years was ${pct(F[0].most)}.`, tab: 'space', label: 'See space'});
  return out;
}
function today() {
  const J = jobs(), s = D.lanes.map((_, j) => score(j, 3, 12)), vol = sum(s.map(x => x.tonnes)), c = control(3), H = Object.values(planned()).flatMap(x => Object.values(x)), next = fresh(), past = Date.now() > next;
  $('todayTitle').textContent = `${plural(J.length, 'thing')} to do today`; $('todayText').textContent = `${new Date().toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric'})}. The desk read every plan, lane and data check, and put the most urgent first. Everything else can be left alone.`;
  $('jobs').innerHTML = J.map((j, i) => `<li class="${j.level}"><em>${i + 1}</em><div><h3>${esc(j.title)}</h3><p>${esc(j.text)}</p></div><div class="btns">${j.href ? `<a class="act" href="${j.href}">${j.label}</a>` : `<button class="act" data-j="${i}">${j.label}</button>`}<button class="act" data-a="${i}">Add to actions</button></div></li>`).join('');
  $('jobs').onclick = e => { const g = e.target.closest('[data-j]'), a = e.target.closest('[data-a]'); if (a) { const j = J[+a.dataset.a]; ask({what: j.title, note: j.text.slice(0, 200), from: 'Today'}); } if (g) { const j = J[+g.dataset.j]; if (j.pick) [Q.c, Q.i] = j.pick; if (j.go === 'actions') $('actions').scrollIntoView({behavior: 'smooth'}); else show(j.tab || j.go); } };
  $('facts').innerHTML = [['Average forecast error', pct(sum(s.map(x => x.miss)) / vol, 1), `3 months ahead, last 12 months. ${c.e.at(-1) > c.top ? 'The newest month was unusual.' : 'The newest month was normal.'}`], ['Months inside the range', pct(mean(s.map(x => x.inside))), 'The target is 80%.'], ['Plans outside their safe zone', num(N.outside), `Of ${num(N.reviewed)} open plans. Most are off by very little.`], ['Saving still on the table', cost(sum(H.map(q => q.save))), 'If every plan were changed.'], ['Newest cargo data', mon(M.data_through), past ? `${mon(add(M.data_through, 1))} is now later than usual.` : `${mon(add(M.data_through, 1))} is due around ${next.toLocaleDateString('en-US', {month: 'long', day: 'numeric', timeZone: 'UTC'})}.`]].map(([a, b, d]) => `<div><dt>${a}</dt><dd>${b}</dd><small>${d}</small></div>`).join('');
}
function meeting() {
  const c = control(3), o = open(), J = jobs().filter(j => j.go !== 'actions'), s = D.lanes.map((l, j) => ({...l, ...score(j, 3, 12)})), odd = s.filter(x => x.inside < .6);
  $('meeting').innerHTML = `<h1>Export planning review, ${new Date().toLocaleDateString('en-US', {month: 'long', day: 'numeric', year: 'numeric'})}</h1><h2>1. Actions from last time</h2>${o.length ? `<ul>${o.map(a => `<li>${esc(a.what)} <b>${esc(a.owner || 'No owner')}</b>, due ${esc(a.due)}${a.due < TODAY ? ', <span class="bad">overdue</span>' : ''}.</li>`).join('')}</ul>` : '<p>No open actions.</p>'}
    <h2>2. What is unusual</h2><ul>${J.map(j => `<li><b>${esc(j.title)}.</b> ${esc(j.text)}</li>`).join('')}</ul><h2>3. What is normal, so we skip it</h2><p>${c.e.at(-1) > c.top ? '' : `Forecast error for ${mon(D.accuracy.months.at(-1))} was ${pct(c.e.at(-1), 1)}, inside its normal limit of ${pct(c.top, 1)}. `}${plural(s.length - odd.length, 'lane')} landed in range often enough.${odd.length ? ` Below 60% over the last year: ${list(odd.map(x => esc(x.name)))}.` : ''} ${plural(D.checks.checks.filter(k => k.rows.at(-1)[0] === 'ok').length, 'data check')} passed.</p><h2>4. Decisions to make</h2>${log.scenes.length ? `<ul>${log.scenes.slice(0, 4).map(x => { const r = simulate(x); return `<li>${esc(x.name)}: ${esc(plan(r))}. Extra cost ${worth(r.best[1])}.</li>`; }).join('')}</ul>` : '<p>None prepared. Keep a plan under What if to list it here.</p>'}<p class="small soft">US cargo data through ${mon(M.data_through)}. If the cause of a miss is not known, say so.</p>`;
}
function reports() {
  $('repText').textContent = R ? `Written by the daily job from the same data as this desk. Last written ${new Date(R.built).toLocaleString('en-US', {month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit'})}.` : 'The reports have not been written yet.';
  if (!R) return;
  $('repTable').innerHTML = `<tr><th>Report</th><th>What it answers</th><th>For</th><th>Written</th></tr>` + R.reports.map(r => `<tr><td><a href="${esc(r.file)}">${esc(r.name)}</a></td><td>${esc(r.about)}</td><td>${esc(r.reader)}</td><td>${esc(r.when)}</td></tr>`).join('');
  $('archive').innerHTML = R.archive.length ? R.archive.map(a => `<a href="${esc(a.file)}">${esc(a.name)}</a>`).join('') : '<p class="soft">Each month\'s review is kept here once a newer one is written.</p>';
}

const TABS = [['today', 'Today'], ['accuracy', 'Accuracy'], ['space', 'Space'], ['risks', 'Risks'], ['whatif', 'What if'], ['data', 'Data'], ['yours', 'Your cargo'], ['reports', 'Reports']], DRAW = {today, accuracy, space: spaces, risks, whatif, data, yours, reports: () => { reports(); meeting(); }};
let tab = 'today';
function show(t, focus) {
  if (!DRAW[t]) t = 'today'; tab = t; $('setbox').hidden = true; $('settings').setAttribute('aria-expanded', false);
  for (const [k] of TABS) { $(k).hidden = k !== t; const b = $('t-' + k); b.setAttribute('aria-selected', k === t); b.tabIndex = k === t ? 0 : -1; if (k === t) { if (focus) b.focus(); b.scrollIntoView({block: 'nearest', inline: 'nearest'}); } }
  if (location.hash.slice(1) !== t) history.replaceState(null, '', '#' + t);
  DRAW[t](); scrollTo(0, 0);
}
function wire() {
  $('tabs').innerHTML = TABS.map(([k, t]) => `<button role="tab" id="t-${k}" aria-controls="${k}">${t}</button>`).join('');
  $('tabs').onclick = e => { const b = e.target.closest('[role=tab]'); if (b) show(b.id.slice(2)); };
  $('tabs').onkeydown = e => { const d = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (d) show(TABS[(TABS.findIndex(q => q[0] === tab) + d + TABS.length) % TABS.length][0], true); };
  addEventListener('hashchange', () => { if (location.hash.slice(1) !== tab) show(location.hash.slice(1)); });
  $('settings').onclick = () => { const h = $('setbox').hidden; $('setbox').hidden = !h; $('settings').setAttribute('aria-expanded', h); };
  $('late').innerHTML = M.premiums.map(p => `<option value="${+(p - 1).toFixed(2)}">${pct(p - 1)}</option>`).join(''); $('late').value = log.late; $('rise').value = log.rise; $('usd').value = log.usd;
  $('setbox').oninput = () => { log.late = +$('late').value; log.rise = +$('rise').value; log.usd = +$('usd').value > 0 ? +$('usd').value : ''; keep(); DRAW[tab](); kept(); }; $('setbox').onsubmit = e => e.preventDefault();
  $('aLead').onchange = e => { A.lead = +e.target.value; accuracy(); }; $('aSpan').onchange = e => { A.span = +e.target.value; A.month = null; accuracy(); };
  $('accTable').onclick = e => { const r = e.target.closest('[data-c]'); if (r) { A.lane = r.dataset.c; A.month = null; accuracy(); $('why').scrollIntoView({behavior: 'smooth', block: 'start'}); } };
  $('dims').onclick = e => { const b = e.target.closest('[data-d]'); if (b) { A.dim = b.dataset.d; laneView(); } };
  $('overrides').onclick = e => { const b = e.target.closest('[data-del]'); if (b) { log.overrides.splice(+b.dataset.del, 1); keep(); drawOverrides(); } };
  $('fillTable').onclick = e => { const r = e.target.closest('[data-c]'); if (r) { T.lane = r.dataset.c; spaces(); } };
  $('checks').onclick = e => { const b = e.target.closest('[data-k]'); if (b) { [Q.c, Q.i] = [+b.dataset.k, +b.dataset.i]; data(); $('checks').querySelector(`[data-k="${Q.c}"][data-i="${Q.i}"]`).focus(); } };
  $('copyTicket').onclick = async () => { const t = ticket(); try { await navigator.clipboard.writeText(t.title + '\n\n' + t.body); $('copyTicket').textContent = 'Copied'; } catch { $('copyTicket').textContent = 'Select the text below'; } setTimeout(() => { $('copyTicket').textContent = 'Copy the ticket'; }, 1800); };
  $('chkAct').onclick = () => { const t = ticket(); ask({what: t.title, owner: 'Data team', note: D.checks.checks[Q.c].ask, from: 'Data'}); };
  $('defs').innerHTML = `<tr><th>Number</th><th>How it is worked out</th><th>Kept by</th><th>Used in</th></tr>` + DEFS.map(d => `<tr>${d.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('');
  $('newAction').onclick = () => ask({}); $('actions').onchange = e => { const s = e.target.closest('[data-s]'); if (s) { log.actions[+s.dataset.s].state = s.value; keep(); actions(); today(); } }; $('actions').onclick = e => { const b = e.target.closest('[data-e]'); if (b) ask(log.actions[+b.dataset.e], +b.dataset.e); };
  $('saveLog').onclick = () => { const {own, ...rest} = log; save(`operations-log-${TODAY}.json`, JSON.stringify(rest, null, 1), 'application/json'); };
  $('openLog').onchange = async e => { try { const x = JSON.parse(await e.target.files[0].text()); if (!Array.isArray(x.actions)) throw 0; const have = new Map(log.actions.map(a => [a.id, a])); for (const a of x.actions) have.set(a.id, a); log.actions = [...have.values()]; for (const k of ['overrides', 'scenes']) { const seen = new Set(log[k].map(v => JSON.stringify(v))); log[k] = [...log[k], ...(x[k] || []).filter(v => !seen.has(JSON.stringify(v)))]; } keep(); actions(); today(); drawOverrides(); kept(); } catch { $('actText').textContent = 'That file is not a saved log from this desk.'; } e.target.value = ''; };
  $('ownHist').onchange = e => load(e, 'hist', 'histNote'); $('ownBook').onchange = e => load(e, 'book', 'bookNote');
  $('histTpl').onclick = () => save('past-cargo.csv', csv(['country', 'month', 'tonnes'], D.lanes.slice(0, 2).flatMap(l => M.history_months.slice(-12).map(m => [l.name, m, 100])))); $('bookTpl').onclick = () => save('booked-space.csv', csv(['country', 'month', 'tonnes'], D.lanes.slice(0, 2).flatMap(l => M.leads.map(k => [l.name, monthOf(k), 100]))));
  $('ownSample').onclick = () => { const s = D.own.sample; log.own = {name: `${s.name}, from public data`, hist: Object.fromEntries(Object.entries(s.lanes).map(([c, v]) => [c, Object.fromEntries(v.map((t, i) => [s.months[i], t]))])), book: null}; keep(); yours(); $('histNote').textContent = `Loaded ${s.name}'s public tonnes for ${plural(Object.keys(s.lanes).length, 'destination')}. These are its official reports, not its bookings.`; $('bookNote').textContent = ''; };
  $('ownClear').onclick = () => { log.own = null; keep(); yours(); $('histNote').textContent = 'Removed.'; $('bookNote').textContent = ''; };
  $('ownSave').onclick = () => save(`space-plan-${TODAY}.csv`, csv(['Country', 'Month', 'Forecast', 'Low', 'High', 'Safe zone from', 'Safe zone to', 'Booked', 'Best booking', 'Expected saving, tonnes'], ownPlan().map(r => [name(r.c), r.m, ...[r.mid, r.low, r.high, r.lo, r.hi].map(v => +v.toFixed(1)), r.held ?? '', +r.best.toFixed(1), +r.save.toFixed(1)])));
  $('mMake').onclick = () => print($('meeting'));
  let w = innerWidth; addEventListener('resize', () => { if (innerWidth !== w) { w = innerWidth; if (['accuracy', 'space'].includes(tab)) DRAW[tab](); } });
}
const get = async (f, must = true) => { try { const r = await fetch(f, {cache: 'no-cache'}); if (!r.ok) throw Error(f); return await r.json(); } catch (e) { if (must) throw e; return null; } };
try {
  [M, N, P, D, C, V, R] = await Promise.all([get('data/model.json'), get('data/network.json'), get('data/plans.json'), get('data/desk.json'), get('data/causes.json'), get('data/live.json', false), get('reports/index.json', false)]);
  $('fresh').textContent = `Cargo data through ${mon(M.data_through)}. Forecast made ${new Date(M.built).toLocaleDateString('en-US', {month: 'long', day: 'numeric'})}.${D.data_through === M.data_through ? '' : ` Accuracy, risks and data checks still show ${mon(D.data_through)}.`}`;
  if (D.overstated.length) [Q.c, Q.i] = [D.checks.checks.findIndex(c => c.id === 'legs_as_trips'), D.checks.months.indexOf(D.overstated[0].month)]; else if (flags(1).length) Q.c = flags(1)[0].k;
  wire(); actions(); overrides(); setupScene(); show(location.hash.slice(1) || 'today');
} catch (e) { $('fresh').textContent = 'The desk could not load its data. Reload the page in a minute.'; console.error(e); }
