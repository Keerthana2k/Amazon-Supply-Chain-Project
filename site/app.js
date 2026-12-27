// Reads the forecast and live files, makes the booking decision, and draws every panel.
import {createTracking} from './tracking.js';
import {createNetwork} from './network.js';
import {createRoutes} from './routes.js';
const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = v => Math.round(v).toLocaleString('en-US'), pct = (v, d = 0) => (v * 100).toFixed(d) + '%';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const add = (m, k) => { const [y, n] = m.split('-').map(Number), t = y * 12 + n - 1 + k; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
const mon = (m, y = true) => MON[+m.slice(5) - 1] + (y ? ' ' + m.slice(0, 4) : '');
const the = n => /^(United|Netherlands)/.test(n) ? 'the ' + n : n;
const COLORS = {ai: 'var(--s1)', pool: 'var(--s2)', average: 'var(--s3)', accuracy: 'var(--s4)'};

let M, V, P, led = [], lane, globe, tracking, network, routes, speed = 1;
const S = () => ({p: +$('late').value, g: +$('rise').value / 100, L: +$('month').value});
const target = () => add(M.data_through, M.lag + S().L);
const bookMonth = k => add(M.data_through, M.lag + S().L - k);

// Expected cost, per tonne needed, of booking in each remaining month.
function clock(l) {
  const {p, g, L} = S(), all = [];
  for (let k = L; k >= 1; k--) all.push({k, cost: (1 + g) ** (L - k) * (1 + l.regret[k - 1][p])});
  const best = all.reduce((a, b) => b.cost < a.cost - 1e-9 ? b : a);
  return {all, best, now: best.k === L};
}
const booked = l => l.book[S().L - 1][S().p];
const range = l => l.range[M.lag + S().L - 1];
const at = (q, l) => q[M.levels.indexOf(l)];

function tip(text, e) {
  const b = $('tip');
  if (!text) { b.hidden = true; return; }
  b.textContent = text; b.hidden = false;
  b.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - b.offsetWidth - 8)) + 'px';
  b.style.top = Math.max(8, e.clientY - b.offsetHeight - 12) + 'px';
}
const ticks = (hi, n = 4) => { const r = hi / n, b = 10 ** Math.floor(Math.log10(r)), s = [1, 2, 2.5, 5, 10].find(m => m * b >= r) * b; return Array.from({length: Math.floor(hi / s) + 1}, (_, i) => i * s); };
const line = a => a.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('');

function top() {
  const {p, g, L} = S(), now = M.lanes.filter(l => clock(l).now).length, n = M.lanes.length, t = mon(target());
  $('lateOut').textContent = pct(M.premiums[p] - 1); $('riseOut').textContent = pct(g, 2);
  $('title').textContent = L === 1 ? `Last month to book space for ${t}` : now === n ? `Book all ${n} lanes now for ${t}` : now ? `Book ${now} of ${n} lanes now for ${t}` : `Every lane can wait for ${t}`;
  const k = clock(lane), q = range(lane), v = V?.lanes[lane.code];
  const h = lane.history.slice(-24), mx = Math.max(...h, ...lane.range.map(r => at(r, .9))), X = i => i / (h.length + lane.range.length - 1) * 340 + 2, Y = v => 66 - v / mx * 60, e = [X(23), Y(h[23])];
  const band = `M${e}` + lane.range.map((r, i) => `L${X(24 + i)} ${Y(at(r, .9))}`).join('') + lane.range.map((r, i) => `L${X(24 + i)} ${Y(at(r, .1))}`).reverse().join('') + 'Z';
  const mini = `<svg viewBox="0 0 346 68" aria-hidden="true"><path d="${band}" fill="var(--s1)" opacity=".3"/><path d="${line(h.map((v, i) => [X(i), Y(v)]))}" fill="none" stroke="var(--s1)" stroke-width="2"/><path d="${line([e, ...lane.range.map((r, i) => [X(24 + i), Y(at(r, .5))])])}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-dasharray="4 4"/><circle cx="${X(23 + M.lag + L)}" cy="${Y(booked(lane))}" r="5" fill="var(--ink)"/></svg>`;
  $('card').innerHTML = `<h3>${esc(lane.name)}</h3><div class="big">${num(booked(lane))} <small>tonnes to book ${k.now ? 'now' : 'in ' + mon(bookMonth(k.best.k))}</small></div>
    <p class="soft">Forecast ${num(at(q, .5))} tonnes, likely ${num(at(q, .1))} to ${num(at(q, .9))}.</p>${v?.active ? `<p class="warn">About ${num(v.active)} tonnes a day load at airports with delays now.</p>` : ''}${low(lane).map(a => `<p class="warn">Likely too low: ${esc(a.name)} carried ${pct(a.share[lane.code])} of this lane and is missing from the data since ${mon(add(a.last, 1))}.</p>`).join('')}${mini}<a href="#how">See how this forecast was made</a>`;
}

function earth() {
  if (routes?.on()) return;
  if (network?.on()) return network.paint();
  if (!globe) return;
  const big = Math.max(...M.lanes.map(booked));
  globe.setLanes(M.lanes.filter(l => M.places[l.arrives]).map(l => {
    const g = Object.entries(l.gateways).filter(([a]) => M.places[a]), sum = g.reduce((s, x) => s + x[1], 0);
    return {code: l.code, name: l.name, to: M.places[l.arrives].at, now: clock(l).now, selected: l === lane, dim: l !== lane && focused, weight: booked(l),
      from: g.slice(0, l === lane ? 6 : 2).map(([a, t]) => ({code: a, at: M.places[a].at, size: Math.sqrt(t / sum * booked(l) / big), cut: a === closed}))};
  }));
  const load = {};
  for (const l of M.lanes) for (const [a, t] of Object.entries(l.gateways)) load[a] = (load[a] || 0) + t;
  const most = Math.max(...Object.values(load));
  globe.setAirports(Object.entries(load).filter(([a]) => M.places[a]).map(([a, t]) => {
    const s = tracking.on() ? null : V?.airports[a];         // Today's delays do not belong in a simulated month.
    return {code: a, at: M.places[a].at, size: Math.sqrt(t / most), state: a === closed ? 'closed' : s?.now ? 'now' : s?.ahead ? 'ahead' : '',
      text: `${a}, ${M.places[a].city}\n${num(t)} tonnes a day on these lanes\n${tracking.on() ? 'Simulated view' : s?.now || (s?.ahead ? 'Forecast: ' + s.ahead.why : 'No delay reported')}\nClick to test closing it`};
  }));
}
const shut = a => { closed = a; shock(); earth(); tracking.close(a, +$('days').value); };
let focused = false, closed = '';      // An airport turns red on the globe only once the reader closes it.

function fan() {
  const l = lane, L = S().L, fi = M.lag + L - 1, h = l.history, n = h.length, all = n + l.range.length, book = booked(l), svg = $('fan'), W = svg.clientWidth || 600, H = 320, left = 54;
  const hi = Math.max(...h, ...l.range.map(q => at(q, .9)), book) * 1.06, y = v => H - 30 - v / hi * (H - 46), x = i => left + i / (all - 1) * (W - left - 14);
  const months = [...M.history_months, ...M.forecast_months], end = [x(n - 1), y(h[n - 1])];
  const area = (a, b) => `M${end}` + l.range.map((q, i) => `L${x(n + i)} ${y(at(q, b))}`).join('') + [...l.range].map((q, i) => [q, i]).reverse().map(([q, i]) => `L${x(n + i)} ${y(at(q, a))}`).join('') + 'Z';
  $('fanText').textContent = `Both read ${num((+M.data_through.slice(0, 4) - +M.data_from.slice(0, 4)) * 12 + +M.data_through.slice(5) - +M.data_from.slice(5) + 1)} months of cargo. The first model is Chronos-2, an open AI model from Amazon. It reads 48 countries together. The second learned from past months where the AI's range was too high or too low, and corrects it using flights, prices and the economy. For ${mon(target())} the average of the two puts an 80% chance on ${num(at(range(l), .1))} to ${num(at(range(l), .9))} tonnes.`;
  svg.innerHTML = ticks(hi).map(t => `<line x1="${left}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${num(t)}</text>`).join('')
    + months.map((m, i) => m.endsWith('-01') ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${m.slice(0, 4)}</text>` : '').join('')
    + `<path d="${area(.1, .9)}" fill="var(--s1)" opacity=".22"/><path d="${area(.25, .75)}" fill="var(--s1)" opacity=".34"/>
    <path d="${line([...h.map((v, i) => [x(i), y(v)])])}" fill="none" stroke="var(--s1)" stroke-width="2"/><path d="${line([end, ...l.range.map((q, i) => [x(n + i), y(at(q, .5))])])}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-dasharray="5 4"/>
    <line id="cur" y1="10" y2="${H - 30}" stroke="var(--soft)" visibility="hidden"/><circle cx="${x(n + fi)}" cy="${y(book)}" r="6" fill="var(--ink)" stroke="var(--bg)" stroke-width="2"/>`;
  svg.onpointermove = e => {
    const i = Math.max(0, Math.min(all - 1, Math.round((e.clientX - svg.getBoundingClientRect().left - left) / (W - left - 14) * (all - 1)))), j = i - n, c = $('cur');
    c.setAttribute('x1', x(i)); c.setAttribute('x2', x(i)); c.setAttribute('visibility', 'visible');
    tip(mon(months[i]) + '\n' + (j < 0 ? num(h[i]) + ' tonnes carried' : `${num(at(l.range[j], .5))} tonnes, middle forecast\n80% range ${num(at(l.range[j], .1))} to ${num(at(l.range[j], .9))}`), e);
  };
  svg.onpointerleave = () => { tip(); $('cur')?.setAttribute('visibility', 'hidden'); };
}

function risk() {
  const {p, L} = S(), q = range(lane), book = booked(lane), simple = lane.simple[L - 1], share = (M.premiums[p] - 1) / M.premiums[p], svg = $('dotsvg'), W = svg.clientWidth || 360, H = 270;
  const lo = Math.min(q[0], ...simple) * .97, hi = Math.max(q.at(-1), ...simple) * 1.03, x = v => 8 + (v - lo) / (hi - lo) * (W - 16), r = Math.min(11, W / 34), stack = [];
  // Each dot is one of 19 equally likely slices, stacked where demand is most likely.
  const dots = q.map(v => { const c = Math.round(x(v) / (2 * r + 1)); stack[c] = (stack[c] || 0) + 1; return [c * (2 * r + 1), 168 - (stack[c] - .5) * (2 * r + 1), v]; });
  const under = Math.round(share * 100);
  $('dotTitle').textContent = 'The late price picks the point to book';
  $('dotText').textContent = `Each dot is a 5% chance. With late space ${pct(M.premiums[p] - 1)} dearer, the cheapest plan covers demand ${under}% of the time and buys the rest late.`;
  svg.innerHTML = dots.map(d => `<circle cx="${d[0]}" cy="${d[1]}" r="${r}" fill="${d[2] <= book ? 'var(--s1)' : 'var(--band)'}"/>`).join('')
    + `<line x1="0" x2="${W}" y1="170" y2="170" stroke="var(--line)"/><line x1="${x(book)}" x2="${x(book)}" y1="18" y2="222" stroke="var(--ink)" stroke-width="2"/><text class="k" x="${x(book)}" y="12" text-anchor="${x(book) > W * .7 ? 'end' : x(book) < W * .3 ? 'start' : 'middle'}">Book ${num(book)}</text>`
    + simple.map(v => `<rect x="${x(v) - 1.5}" y="184" width="3" height="26" rx="1.5" fill="var(--s2)"/>`).join('')
    + `<text x="0" y="244">${num(lo)}</text><text x="${W}" y="244" text-anchor="end">${num(hi)} tonnes</text><text x="0" y="264">Orange marks: the nine simple models' forecasts</text>`;
  const spread = (Math.max(...simple) - Math.min(...simple)) / at(q, .5);
  svg.onpointermove = e => tip(`The nine simple models differ by ${num(Math.max(...simple) - Math.min(...simple))} tonnes, or ${pct(spread)} of the forecast`, e); svg.onpointerleave = () => tip();
}

function when() {
  const k = clock(lane), L = S().L, lo = Math.min(...k.all.map(c => c.cost)), hi = Math.max(...k.all.map(c => c.cost));
  $('clockTitle').textContent = L === 1 ? 'This is the last month to book' : (hi / lo < 1.005 ? 'Timing barely matters: ' : '') + (k.now ? 'booking now is cheapest' : `${mon(bookMonth(k.best.k))} is the cheapest month to book`);
  $('clockTitle').textContent = $('clockTitle').textContent.replace(/^b/, 'B');
  $('clockText').textContent = 'A later booking uses a better forecast, but early space gets dearer. Bars show the expected extra cost of booking in each month, compared with the best one.';
  $('clock').innerHTML = k.all.map(c => `<div class="${c === k.best ? 'on' : ''}"><span>${mon(bookMonth(c.k))}</span><i style="width:${Math.max(2, (c.cost - lo) / (hi - lo || 1) * 100)}%"></i><em>${c === k.best ? 'Best' : '+' + pct(c.cost / lo - 1, 2)}</em></div>`).join('');
}

function rivals() {
  const {p, L} = S(), q = range(lane), rows = [['Our booking', booked(lane), 1], ['Simple models', lane.rival[L - 1][p]], ['Middle', at(q, .5)]], hi = Math.max(...rows.map(r => r[1])), d = rows[1][1] / rows[0][1] - 1;
  $('rivalTitle').textContent = Math.abs(d) < .02 ? 'A rival method agrees' : `A rival method would book ${pct(Math.abs(d))} ${d > 0 ? 'more' : 'less'}`;
  $('rivalText').textContent = `Nine simple models book the same month in competition with ours. ${Math.abs(d) >= .06 ? 'A gap this wide is a reason for a planner to look before booking.' : 'Close agreement is a good sign, though not a guarantee.'}`;
  $('rival').innerHTML = rows.map(r => `<div class="${r[2] ? 'on' : ''}"><span>${r[0]}</span><i style="width:${r[1] / hi * 100}%"></i><em>${num(r[1])}</em></div>`).join('');
}

// Which groups of factors move the middle forecast of the chosen month, and by how much.
function why() {
  const v = lane.why[S().L - 1], rows = M.groups.map((g, i) => [g, v[i]]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])), svg = $('whyBars'), W = svg.clientWidth || 420, name = 178, most = Math.max(1, ...rows.map(r => Math.abs(r[1]))), mid = name + (W - name) / 2, half = (W - name) / 2 - 46, sum = v.reduce((a, b) => a + b, 0);
  $('whyTitle').textContent = Math.abs(sum) < .3 ? `The factors barely move the ${mon(target())} forecast` : `Together, the factors move the ${mon(target())} forecast ${sum > 0 ? 'up' : 'down'} by about ${Math.abs(sum).toFixed(1)}%`;
  $('whyText').textContent = `The AI model sees only past cargo. The second model compares today with ${num(+M.data_through.slice(0, 4) - 2007)} years of past months and nudges the forecast. For ${lane.name}, the strongest push is ${rows[0][0].toLowerCase()}, at ${rows[0][1] > 0 ? '+' : ''}${rows[0][1].toFixed(1)}%. These are patterns the model learned, not proof of cause. From July 2018 on, world factors use only figures that were public at the time.`;
  svg.innerHTML = `<line x1="${mid}" x2="${mid}" y1="0" y2="${rows.length * 32}" stroke="var(--line)"/>` + rows.map(([g, x], i) => { const w = Math.abs(x) / most * half, y = i * 32 + 6; return `<text class="${i ? '' : 'k'}" x="0" y="${y + 14}">${esc(g)}</text><rect x="${x < 0 ? mid - w : mid}" y="${y}" width="${Math.max(1, w)}" height="18" fill="${x < 0 ? 'var(--s2)' : 'var(--s1)'}"/><text x="${x < 0 ? mid - w - 6 : mid + w + 6}" y="${y + 14}" text-anchor="${x < 0 ? 'end' : 'start'}">${x > 0 ? '+' : ''}${x.toFixed(1)}%</text>`; }).join('');
}

// What follows if the forecast is wrong: the cost by when it is noticed, what to do, and how long such misses lasted in the test.
function wrong() {
  const {p, g, L} = S(), A = M.aftermath, x = +$('off').value / 100, q = range(lane), middle = at(q, .5), D = middle * (1 + x), b = booked(lane), late = M.premiums[p], gap = D - b, month = mon(target()), names = Object.fromEntries(M.lanes.map(l => [l.code, l.name]));
  if ($('found').options.length !== L) { const old = $('found').value; $('found').innerHTML = Array.from({length: L}, (_, k) => `<option value="${k}">${k ? `${k} month${k > 1 ? 's' : ''} before departure` : 'In the month itself'}</option>`).join(''); $('found').value = old !== '' && +old < L ? old : Math.min(1, L - 1); }
  const k = +$('found').value, cost = n => gap > 0 ? gap * (n ? (1 + g) ** (L - n) - 1 : late - 1) : -gap * (n ? .1 : 1);
  $('offOut').textContent = x ? `${pct(Math.abs(x))} ${x > 0 ? 'above' : 'below'} the forecast` : 'exactly as forecast';
  $('wrongTitle').textContent = `If ${month} comes in ${x ? pct(Math.abs(x)) + (x > 0 ? ' higher' : ' lower') : 'as forecast'}, ${the(lane.name)} ${Math.abs(gap) < 1 ? 'has the right space' : `has ${num(Math.abs(gap))} tonnes too ${gap > 0 ? 'little' : 'much'} space`}`;
  const Q = A.misses[L - 1], i = Q.findIndex(v => v >= x), below = i < 0 ? 1 : i === 0 ? 0 : (i - 1 + (x - Q[i - 1]) / (Q[i] - Q[i - 1])) / 20, odds = x > 0 ? 1 - below : below;
  $('wrongText').textContent = `We booked ${num(b)} tonnes, and ${num(D)} would turn up. ${x ? `In the 36 test months, cargo landed at least this far ${x > 0 ? 'above' : 'below'} a forecast made ${L} month${L > 1 ? 's' : ''} ahead ${odds < .005 ? 'almost never' : `about ${pct(odds)} of the time`}, across all 18 lanes.` : 'We book below the middle forecast on purpose, because topping up late is cheaper than flying empty space at this price.'}`;
  const bars = Array.from({length: L}, (_, n) => [n, cost(n)]).reverse(), hi = Math.max(...bars.map(r => r[1]), 1);
  $('costTitle').textContent = `Noticed ${k ? `${k} month${k > 1 ? 's' : ''} early` : 'in the month itself'}, it costs ${num(cost(k))} tonnes of space`;
  $('costText').textContent = gap > 0 ? `The missing space is bought ${k ? 'early, at close to the early price' : `late, ${pct(late - 1)} dearer`}.` : k ? 'The extra space is released, and 10% of its price is lost.' : 'It is too late to release anything, so the extra space flies empty.';
  $('costBars').innerHTML = bars.map(([n, c]) => `<div class="${n === k ? 'on' : ''}"><span>${n ? `${n} month${n > 1 ? 's' : ''} before` : 'In the month'}</span><i style="width:${Math.max(1, c / hi * 100)}%"></i><em>${num(c)}</em></div>`).join('');
  const quiet = low(lane), room = Object.values(lane.spare).reduce((a, v) => a + v, 0) * 30, planes = Math.abs(gap) / 100;
  const todo = [['Check the data before the plan', quiet.length ? `${quiet.map(a => a.name).join(' and ')} still flies here but is missing from the official figures, so cargo may only look low.` : 'A silent airline looks exactly like lost cargo. The alarm below found none that matters on this lane.']];
  if (gap > 0) todo.push([k ? `Buy ${num(gap)} tonnes now` : `Buy ${num(gap)} tonnes late, urgent cargo first`, `That is about ${planes < 1.5 ? 'one large freighter' : num(planes) + ' large freighters'} over the month, at about 100 tonnes each.`],
    ['Look at other US airports', room > 1 ? `Freighters to ${the(lane.name)} flew with about ${num(room)} tonnes of empty space a month last year. It was not all for sale.` : 'Freighters on this lane had almost no empty space last year, so expect to route through another country.']);
  else if (gap < 0) todo.push([k ? `Release ${num(-gap)} tonnes now` : `Fill what you can of ${num(-gap)} tonnes`, k ? 'Every month of delay risks keeping space that nobody needs.' : 'Move cargo from full lanes or bring orders forward. Unused space earns nothing.']);
  if (x) todo.push(['Recheck the next months of this lane', `They were probably planned with the same mistake. After a miss, the next month missed the same way ${pct(A.after[0])} of the time.`]);
  $('todo').innerHTML = todo.map(([a, c]) => `<li><b>${esc(a)}</b>${esc(c)}</li>`).join('');
  $('lastTitle').textContent = 'A miss takes about six months to fade';
  $('lastText').textContent = `Chance that the same lane misses the same way again. The usual chance is ${pct(A.usual)}, the dashed line. It stays high because these forecasts were made before the first miss could be seen: three months ahead, on data three months old.`;
  const svg = $('last'), W = svg.clientWidth || 340, H = 190, top_ = Math.max(...A.after) * 1.15, y = v => H - 26 - v / top_ * (H - 48), w = W / 6;
  svg.innerHTML = A.after.map((v, n) => `<rect x="${n * w + 5}" y="${y(v)}" width="${w - 10}" height="${H - 26 - y(v)}" fill="var(--s1)"/><text class="k" x="${n * w + w / 2}" y="${Math.min(y(v), y(A.usual) + (v < A.usual ? 0 : 99)) - 6}" text-anchor="middle">${pct(v)}</text><text x="${n * w + w / 2}" y="${H - 8}" text-anchor="middle">+${n + 1}</text>`).join('') + `<line x1="0" x2="${W}" y1="${y(A.usual)}" y2="${y(A.usual)}" stroke="var(--ink)" stroke-dasharray="4 4"/>`;
  const B = A.won_back, say = v => `${pct(v[0])} (${pct(v[1])} to ${pct(v[2])})`;
  $('backTitle').textContent = `Checking plans every month won back ${pct(B.worst[0])} of the cost of the worst ones`;
  $('backText').textContent = `Each lane was booked six months ahead, then fixed as new data arrived. The worst tenth of bookings recovered ${say(B.worst)}, and all bookings ${say(B.all)}. Little came back in the first two months, because the official data had not yet shown the change. Faster data, such as a company's own scans, is what would shorten this.`;
  $('backBars').innerHTML = A.by_check.map((v, n) => `<div class="${n === A.by_check.length - 1 ? 'on' : ''}"><span>${n ? `${n} check${n > 1 ? 's' : ''}` : 'Left alone'}</span><i style="width:${Math.max(1, v / Math.max(...A.by_check) * 100)}%"></i><em>${pct(v)}</em></div>`).join('');
  $('missText').textContent = `One booking in ten caused ${pct(A.worst)} of all avoidable cost, booked three months ahead. Late space made up ${pct(1 - A.unused)} of the cost and unused space ${pct(A.unused)}. Several of the worst cases line up with an airline that had stopped appearing in the official data. Nobody has confirmed whether those reports are missing or the flying stopped.`;
  $('missTable').innerHTML = '<tr><th>Lane</th><th>Month</th><th>80% range</th><th>Carried</th><th>Cost, tonnes</th><th>Missing from the data by then</th></tr>' + A.examples.map(e => `<tr><td>${esc(names[e.lane] || e.lane)}</td><td>${mon(e.month)}</td><td>${num(e.low)} to ${num(e.high)}</td><td>${num(e.actual)}</td><td>${num(e.cost)}</td><td>${e.missing.length ? e.missing.map(([a, v]) => `${esc(a)}, usually ${pct(v)} of this lane`).join('; ') : 'No airline that matters here'}</td></tr>`).join('');
}

function shock() {
  const a = $('airport').value, days = +$('days').value, city = M.places[a]?.city || a;
  $('daysOut').textContent = days + (days > 1 ? ' days' : ' day');
  const rows = M.lanes.filter(l => l.gateways[a]).map(l => {
    const moved = l.gateways[a] * days, room = Object.entries(l.spare).reduce((s, [k, v]) => s + (k === a ? 0 : v), 0) * days;
    return {l, moved, fits: Math.min(moved, room)};
  }).sort((x, y) => (y.moved - y.fits) - (x.moved - x.fits) || y.moved - x.moved);
  const moved = rows.reduce((s, r) => s + r.moved, 0), fits = rows.reduce((s, r) => s + r.fits, 0), hi = Math.max(...rows.map(r => r.moved));
  $('shockTitle').textContent = `Close ${city} (${a}) for ${days} day${days > 1 ? 's' : ''}, and ${num(moved)} tonnes need another route`;
  $('shockText').textContent = moved - fits > 1 ? `At most ${num(fits)} tonnes match empty freighter space from other US airports to the same country. About ${num(moved - fits)} have no obvious place to go.` : 'On paper, freighters from other US airports fly with enough empty space to the same countries. Whether it can be bought in time is the real question.';
  $('hits').innerHTML = rows.map(r => `<div><b><span>${esc(r.l.name)}</span><span>${num(r.moved)} t</span></b><i style="width:${Math.max(4, r.moved / hi * 100)}%"><u style="width:${r.fits / r.moved * 100}%"></u></i><span class="soft">${r.moved - r.fits > .5 ? num(r.moved - r.fits) + ' t without matching space' : 'Matching space exists'}</span></div>`).join('');
}

// Airlines absent from the official data, checked against the live feed. A sighting must come after the silent months began.
const sighting = a => { const s = P?.seen?.[a.callsign]; return s && s.heard * 1000 > +new Date(add(a.last, 1) + '-01') ? s : null; };
const low = l => (M.silent || []).filter(a => a.share[l.code] >= .05 && sighting(a));
function alarm() {
  const list = (M.silent || []).map(a => ({...a, s: sighting(a)})).sort((a, b) => !!b.s - !!a.s || b.tonnes - a.tonnes), hot = list.filter(a => a.s), nm = Object.fromEntries(M.lanes.map(l => [l.code, l.name]));
  const hit = M.lanes.filter(l => low(l).length).map(l => l.name), and = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0];
  $('alarmTitle').textContent = hot.length ? `Still flying, but missing from the official data: ${and(hot.map(a => a.name))}` : 'No airline is both flying here and missing from the official data';
  $('alarmText').textContent = `The forecast learns from official cargo reports, so a missing report looks like lost demand. This alarm checks silent airlines against the live aircraft feed.${hit.length ? ` Forecasts for ${and(hit)} are likely too low. They are flagged, not changed.` : ''}`;
  $('alarmTable').innerHTML = '<tr><th>Airline</th><th>Alarm</th><th>Last official report</th><th>Usual cargo, tonnes a month</th><th>Share of our lanes before</th></tr>' + list.map(a => {
    const lanes = Object.entries(a.share).filter(q => q[1] >= .05).sort((x, y) => y[1] - x[1]).map(([c, v]) => `${esc(nm[c])} ${pct(v)}`).join(', ');
    return `<tr><td>${esc(a.name)}</td><td${a.s ? ' class="warn"' : ''}>${a.s ? `Flying: seen at ${esc(M.places[a.s.airport]?.city || a.s.airport)}, ${new Date(a.s.heard * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric'})}` : a.callsign ? 'Not seen at a US airport yet' : 'Not covered by our live feed'}</td><td>${mon(a.last)}</td><td>${num(a.tonnes)}</td><td>${lanes || 'Under 5% on each'}</td></tr>`;
  }).join('');
}

function proof() {
  const L = +$('lead2').value, R = M.backtest.filter(r => r.lead === L), svg = $('proof'), W = svg.clientWidth || 700, H = 330, left = 48, K = ['accuracy', 'average', 'pool', 'ai'];
  const hi = Math.max(...R.flatMap(r => K.map(k => r[k]))) * 1.06, y = v => H - 34 - v / hi * (H - 52), x = i => left + 14 + i / (R.length - 1) * (W - left - 40), cur = R.find(r => r.premium === M.premiums[S().p]), late = pct(cur.premium - 1);
  const say = (q, name) => q[1] > 0 ? `${pct(q[0])} less than ${name}` : q[2] < 0 ? `${pct(-q[0])} more than ${name}` : `about the same as ${name}`;
  $('proofTitle').textContent = cur.vs_accuracy[1] > 0 ? `Tested on 36 months, it wasted ${pct(cur.vs_accuracy[0])} less than trusting the most accurate model` : 'At this price it does not clearly beat the most accurate model';
  $('proofText').textContent = `With late space ${late} dearer, booking this way also cost ${say(cur.vs_average, 'a plain average of the nine models')}, ${say(cur.vs_pool, 'the nine models weighted by cost')}, and ${say(cur.vs_before, 'the first version of this forecast')}. Avoidable cost means space wasted plus the extra paid for late space. The middle forecast was only 1% to 5% closer than that plain average. Most of the advantage comes from knowing the range. Averaged over every price and month ahead, it cost ${pct(M.backtest.reduce((a, r) => a + 1 - r.ai / r.before, 0) / M.backtest.length)} less than the first version.`;
  svg.innerHTML = ticks(hi).map(t => `<line x1="${left}" x2="${W}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${pct(t)}</text>`).join('')
    + R.map((r, i) => W < 620 && r !== cur && (i % 3 || Math.abs(i - R.indexOf(cur)) < 2) ? '' : `<text x="${x(i)}" y="${H - 12}" text-anchor="middle" class="${r === cur ? 'k' : ''}">+${pct(r.premium - 1)}</text>`).join('')
    + `<line x1="${x(R.indexOf(cur))}" x2="${x(R.indexOf(cur))}" y1="14" y2="${H - 34}" stroke="var(--soft)" stroke-dasharray="3 4"/>`
    + K.map(k => `<path d="${line(R.map((r, i) => [x(i), y(r[k])]))}" fill="none" stroke="${COLORS[k]}" stroke-width="${k === 'ai' ? 3 : 2}"${k === 'accuracy' ? ' stroke-dasharray="6 4"' : ''}/><circle cx="${x(R.indexOf(cur))}" cy="${y(cur[k])}" r="5" fill="${COLORS[k]}" stroke="var(--bg)" stroke-width="2"/>`).join('')
    + `<text x="${left}" y="8">Avoidable cost, share of demand</text>`;
  svg.onpointermove = e => { const r = R[Math.max(0, Math.min(R.length - 1, Math.round((e.clientX - svg.getBoundingClientRect().left - left - 14) / (W - left - 40) * (R.length - 1))))]; tip(`Late space +${pct(r.premium - 1)}\nOur forecast ${pct(r.ai, 1)}\nNine, weighted by cost ${pct(r.pool, 1)}\nAverage of nine ${pct(r.average, 1)}\nMost accurate ${pct(r.accuracy, 1)}`, e); };
  svg.onpointerleave = () => tip();
  const cell = q => `<td>${pct(q[0])} (${pct(q[1]).replace(/^-0%/, "0%")} to ${pct(q[2])})</td>`;
  $('proofTable').innerHTML = '<tr><th>Late price</th><th>Our forecast</th><th>AI model alone</th><th>First version</th><th>Nine, by cost</th><th>Average</th><th>Most accurate</th><th>Saving against<br>first version</th><th>Against nine,<br>by cost</th><th>Against<br>average</th><th>Against most<br>accurate</th></tr>' + R.map(r => `<tr><td>+${pct(r.premium - 1)}</td>${['ai', 'alone', 'before', 'pool', 'average', 'accuracy'].map(k => `<td>${pct(r[k], 1)}</td>`).join('')}${cell(r.vs_before)}${cell(r.vs_pool)}${cell(r.vs_average)}${cell(r.vs_accuracy)}</tr>`).join('');
}

function board() {
  const L = S().L;
  $('boardTitle').textContent = `All ${M.lanes.length} destinations for ${mon(target())}`;
  $('board').innerHTML = '<tr><th>Destination</th><th>Decision</th><th>Space to book, tonnes</th><th>Middle forecast</th><th>80% range</th><th>Rival would book</th><th>Behind delays now, t a day</th></tr>' + M.lanes.map(l => {
    const k = clock(l), q = range(l), v = V?.lanes[l.code];
    return `<tr><td><button data-c="${esc(l.code)}">${esc(l.name)}</button></td><td>${k.now ? 'Book now' : 'Wait until ' + mon(bookMonth(k.best.k))}${low(l).length ? '<span class="warn">, likely too low</span>' : ''}</td><td>${num(booked(l))}</td><td>${num(at(q, .5))}</td><td>${num(at(q, .1))} to ${num(at(q, .9))}</td><td>${num(l.rival[L - 1][S().p])}</td><td>${v && V.feeds.faa.ok ? num(v.active) : 'No data'}</td></tr>`;
  }).join('');
}

const since = t => { const m = Math.max(0, Math.round((Date.now() - new Date(t)) / 6e4)); return m < 1 ? 'just now' : m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago'; };
function live() {
  const n = V ? Object.values(V.airports).filter(a => a.now).length : 0;
  $('live').textContent = tracking?.on() ? 'Simulated month, no live data' : network?.on() || routes?.on() ? 'Official monthly data' : !V ? 'Live feeds unavailable' : !V.feeds.faa.ok ? 'FAA feed is down' : `${n ? n + (n > 1 ? ' airports' : ' airport') + ' with delays' : 'No airport delays'}, checked ${since(V.checked)}`;
  const sky = !tracking?.on() && !network?.on() && !routes?.on();
  if (!P?.planes.length) { if (sky) $('sky').textContent = 'Aircraft positions are unavailable right now.'; return; }
  const when = new Date(P.checked), old = Date.now() - when > 36e5;
  if (sky) $('sky').textContent = `${num(P.planes.length)} cargo aircraft, ${old ? 'as reported ' + when.toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : 'positions from ' + since(P.checked)}, moved along their last heading.`;
}

function flow() {
  const g = M.ledger, s = M.signal, air = new Set(M.lanes.flatMap(l => Object.keys(l.gateways))).size, best = M.backtest.length;
  const steps = [[air + ' airports', 'Collect', `Government flight records, checked daily. Airport delays, weather${P ? ` and ${P.planes.length} cargo aircraft` : ''}, refreshed through the day.`],
    ['4 checks', 'Check', 'Missing months, negative weights, overloaded aircraft and half-finished months stop the run.'],
    ['2 models', 'Forecast', 'An open AI model from Amazon and a model that reads 56 factors are averaged. Nine simple models compete with them.'],
    [num(best) + ' tests', 'Referee', 'Every method is replayed over 36 past months, at nine late prices and six booking distances.'],
    [M.lanes.length + ' lanes', 'Decide', 'Late price sets how much to book. The value of waiting sets when.'],
    [num(g.forecasts) + ' saved', 'Score', 'Each forecast is saved before its month and never edited. Official figures score it later.']];
  $('flow').innerHTML = steps.map(([a, b, c]) => `<li><span class="big">${esc(a)}</span><b>${b}</b>${esc(c)}</li>`).join('');
  $('ledgerTitle').textContent = g.scored ? `${g.scored} of ${g.forecasts} saved forecasts have been scored` : `${g.forecasts} forecasts are on record, waiting for results`;
  $('ledgerText').textContent = `The first were saved on ${g.first}. Results arrive about ten weeks after each month ends. In the test, the 80% range held the actual figure ${pct(M.coverage.reduce((a, b) => a + b) / M.coverage.length)} of the time.`;
  $('signal').textContent = s ? `Every rebuild tests whether ${s.name.toLowerCase()} for single countries would improve the simple models' average. Its error is ${pct(s.error_without, 1)} without them and ${pct(s.error_with, 1)} with them, so they are ${s.used ? 'used' : 'left out'}. Live flights and weather show today's exposure and do not change the monthly forecast.` : 'Exchange rates were unavailable at the last rebuild, so they were not tested.';
  const nm = Object.fromEntries(M.lanes.map(l => [l.code, l.name]));
  $('ledger').innerHTML = '<tr><th>Destination</th><th>Model</th><th>Month</th><th>Saved</th><th>Forecast</th><th>Range</th><th>Actual</th></tr>' + led.slice(-216).reverse().map(r => `<tr><td>${esc(nm[r.lane] || r.lane)}</td><td>${esc(r.model || 'Nine simple')}</td><td>${mon(r.target)}</td><td>${esc(r.made)}</td><td>${num(r.forecast)}</td><td>${num(r.low)} to ${num(r.high)}</td><td>${r.actual == null ? 'Not yet' : num(r.actual)}</td></tr>`).join('');
}

function detail() {
  const k = clock(lane);
  $('lane').value = $('lane2').value = lane.code;
  $('howTitle').textContent = `How the ${lane.name} booking was made`;
  $('howText').textContent = `${num(booked(lane))} tonnes for ${mon(target())}, ${k.now ? 'booked now' : 'booked in ' + mon(bookMonth(k.best.k))}.`;
  fan(); risk(); when(); rivals(); why();
}
const all = () => { if (!routes?.on()) top(); detail(); wrong(); proof(); board(); earth(); tracking.draw(); };
function pick(code, scroll) {
  lane = M.lanes.find(l => l.code === code) || lane; focused = true; all();
  const from = Object.keys(lane.gateways)[0], a = M.places[from]?.at, b = M.places[lane.arrives]?.at;
  if (globe && !network?.on() && !routes?.on() && a && b) globe.route(a, b);
  if (scroll) $('top').scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
}
const get = async f => { let r = await fetch('data/' + f + '?t=' + Math.floor(Date.now() / 6e4)).catch(() => null); if (!r?.ok) r = await fetch('data/' + f); if (!r.ok) throw Error(f); return r.json(); };
async function refresh() {
  [V, P] = await Promise.all([get('live.json').catch(() => V), get('planes.json').catch(() => P)]);
  live(); if (M) { if (!tracking?.on() && !network?.on() && !routes?.on()) top(); board(); flow(); alarm(); earth(); } if (P) { globe?.setPlanes(P.planes); setSpeed(speed); }
}

// Aircraft time. With old positions, start from when they were heard. Projections restart after two hours.
let zero = Date.now(), base = zero;
const sky = () => { const run = ((Date.now() - zero) * speed) % 72e5; return base + run; };
function setSpeed(s) { speed = s; zero = Date.now(); base = P && Date.now() - new Date(P.checked) > 36e5 ? +new Date(P.checked) : Date.now(); $('x1').setAttribute('aria-pressed', s === 1); $('x60').setAttribute('aria-pressed', s !== 1); }

try { M = await get('model.json'); } catch { $('title').textContent = 'The forecast file did not load. Reload the page to try again.'; }
if (M) {
  led = await get('ledger.json').catch(() => []);
  $('month').innerHTML = M.leads.map(L => `<option value="${L}">${mon(add(M.data_through, M.lag + L))}</option>`).join(''); $('month').value = 6;
  $('lead2').innerHTML = M.leads.map(L => `<option value="${L}">${L} month${L > 1 ? 's' : ''}</option>`).join(''); $('lead2').value = 3;
  $('late').max = M.premiums.length - 1; $('late').value = M.premiums.indexOf(1.3);
  $('lane').innerHTML = $('lane2').innerHTML = M.lanes.map(l => `<option value="${esc(l.code)}">${esc(l.name)}</option>`).join('');
  const load = {}; for (const l of M.lanes) for (const [a, t] of Object.entries(l.gateways)) load[a] = (load[a] || 0) + t;
  $('airport').innerHTML = Object.entries(load).sort((a, b) => b[1] - a[1]).map(([a]) => `<option value="${esc(a)}">${esc(M.places[a]?.city || a)} (${esc(a)})</option>`).join('');
  lane = M.lanes[0];
  await refresh();
  tracking = createTracking({M, lane: () => lane, lead: () => S().L, late: () => S().p, target, range, booked, globe: () => globe, num, pct, mon, esc, tip, ticks, line, the, onReopen: () => { closed = ''; earth(); }});
  all(); shock(); flow();
  for (const i of ['month', 'late', 'rise']) $(i).addEventListener('input', all);
  for (const i of ['off', 'found']) $(i).addEventListener('input', wrong);
  $('lead2').addEventListener('input', proof); for (const i of ['lane', 'lane2']) $(i).addEventListener('input', e => pick(e.target.value));
  for (const i of ['airport', 'days']) $(i).addEventListener('input', () => shut($('airport').value));
  $('board').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) pick(b.dataset.c, true); });
  const [net, plans] = await Promise.all([get('network.json').catch(() => null), get('plans.json').catch(() => null)]);
  if (net && plans) network = createNetwork({N: net, P: plans, globe: () => globe, num, pct, mon, esc, tip, line, the});
  else { $('network').hidden = $('vNet').hidden = true; }
  let seen = '';
  const view = v => {                     // What the globe shows: live aircraft, the whole network, every route by month, or simulated containers.
    const track = v === 'track', net = v === 'net', way = v === 'routes';
    seen = v; if (!way) routes?.toggle(false);
    for (const [i, k] of [['vLive', 'live'], ['vNet', 'net'], ['vRoutes', 'routes'], ['vTrack', 'track']]) $(i).setAttribute('aria-pressed', v === k);
    for (const e of document.querySelectorAll('[data-view]')) e.hidden = e.dataset.view !== v;
    $('track').hidden = !track; $('netCard').hidden = !net; $('routeCard').hidden = !way; $('controls').hidden = $('card').hidden = v !== 'live'; $('top').classList.toggle('tracking', track); $('top').classList.toggle('ways', way);
    network?.toggle(net); tracking.toggle(track); focused = track || focused;
    if (way) routes.toggle(true); else if (track) pick(lane.code); else { all(); if (net) network.paint(true); }
    live();
  };
  const smooth = () => $('top').scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
  $('vLive').onclick = () => view('live'); $('vNet').onclick = () => view('net'); $('vTrack').onclick = () => view('track'); $('vRoutes').onclick = () => { if (routes) view('routes'); }; $('vRoutes').disabled = true;
  $('watch').onclick = () => { view('track'); smooth(); }; $('showNet').onclick = () => { view('net'); smooth(); };
  $('prices').onclick = () => { view('live'); smooth(); $('late').focus({preventScroll: true}); };
  $('x1').onclick = () => setSpeed(1); $('x60').onclick = () => setSpeed(60);
  view(network ? 'net' : 'live');
  let w = innerWidth; const watch = new ResizeObserver(() => { if (innerWidth !== w) { w = innerWidth; fan(); risk(); why(); wrong(); proof(); tracking.draw(); network?.draw(); } }); watch.observe(document.body);
  setInterval(refresh, 3e5);
  try {
    const {createGlobe} = await import('./globe.js');
    globe = createGlobe($('globe'), {
      onLane: c => routes?.on() ? routes.airport(c) : network?.on() ? network.country(c) : pick(c),
      onBox: id => { if (!id.startsWith('SIM')) tracking.choose(id, true); }, onDrag: () => tracking.dragged(),
      onRoute: (kind, x) => kind === 'route' ? routes?.route(x) : routes?.lane(x[3], x[4]),
      onAirport: a => {
        if (routes?.on()) return routes.airport(a);
        if (network?.on()) return;
        $('airport').value = a; shut(a); if (!tracking.on()) $('shock').scrollIntoView({behavior: 'smooth', block: 'center'}); },
      onHover: (h, e) => tip(!h ? '' : h.kind === 'route' ? routes?.hint(h.item) : h.kind === 'web' ? `${h.item[3]} to ${new Intl.DisplayNames(['en'], {type: 'region'}).of(h.item[4])}\n${num(h.item[2])} tonnes a month\nClick for every detail` : h.kind === 'airport' ? h.item.text : h.kind === 'box' ? h.item.id.startsWith('SIM') ? h.item.id + '\nSimulated shipment' : h.item.id + (h.item.lost ? '\nMissing a scan' : h.item.late ? '\nRunning late' : '') + '\nClick to follow' : `${h.item.call}, ${h.item.airline}\n${h.item.type}\n${num(h.item.feet)} ft, ${num(h.item.knots)} knots\nHeard ${new Date(h.item.heard * 1000).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'})}`, e)});
    globe.setClock(() => tracking.on() ? tracking.time() : sky()); tracking.attach(); if (P) globe.setPlanes(P.planes); if (network?.on()) network.paint(true); else earth();
    $('in').onclick = () => globe.zoom(.82); $('out').onclick = () => globe.zoom(1.22);
  } catch (err) {
    console.error(err);
    $('globe').innerHTML = '<p style="padding:40% 24px 0;text-align:center">This browser can\'t draw the 3D globe. Everything else on the page still works.</p>';
  }
  try {
    routes = await createRoutes({get, globe: () => globe, network: () => network, num, pct, mon, esc, tip, the, show: (v = 'routes', then) => { if (seen !== v) view(v); then?.(); }, container: id => { view('track'); tracking.choose(id, true); }});
    $('find').disabled = $('vRoutes').disabled = false; await routes.address();
  } catch (err) { console.error(err); $('vRoutes').hidden = true; $('find').closest('.find').hidden = true; }
}
