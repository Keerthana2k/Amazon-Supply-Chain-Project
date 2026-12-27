// The Routes view: every airport-to-airport line on the globe, month by month, with a search box and a details panel.
// Route figures are official (US DOT T-100, and Census values for goods). Single shipments are simulated in ship.js and always labeled.
import * as K from './ship.js';
import {createReader} from './search.js';
const $ = i => document.getElementById(i), HOUR = 36e5, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const region = new Intl.DisplayNames(['en'], {type: 'region'});

export async function createRoutes({get, globe, network, show, num, pct, mon, esc, tip, the, container}) {
  const I = await get('routes/index.json'), R = I.routes, A = I.places, last = I.months.length - 1, files = new Map(), country = c => c === 'KV' ? 'Kosovo' : region.of(c);
  const city = a => A[a][2], label = r => `${city(r[0])} to ${city(r[1])}`, same = Object.fromEntries(Object.keys(A).map(a => [a, Object.keys(A).filter(b => A[b][2] === A[a][2]).length > 1])), full = a => same[a] ? `${city(a)} (${a})` : city(a);
  const t1 = v => v < 10 ? v.toFixed(1) : num(v), find = (a, b) => R.findIndex(r => r[0] === a && r[1] === b), old = I.history.length - I.months.length;
  let on = false, m = last, D = null, pick = null, ship = null, filter = null, tint = 'size', back = null, at = 0, running = false, begun = false, turn = 0, playing = 0;
  const month = () => I.months[m], load = k => files.get(k) || files.set(k, get(`routes/${I.months[k]}.json`).catch(e => { files.delete(k); throw e; })).get(k);

  // ---- Facts about one route in one month ----
  function facts(i, k, d) {
    const x = d.air[i]; if (!x) return null;
    const tonnes = x[1].reduce((s, q) => s + q[1], 0), sum = j => x[2].reduce((s, q) => s + q[j], 0), flights = sum(3), kinds = new Map(), timed = x[2].filter(q => q[6]);
    for (const q of x[2]) { const e = kinds.get(q[1] + ' ' + q[2]) || kinds.set(q[1] + ' ' + q[2], {name: I.aircraft[q[1]], freighter: !!q[2], flights: 0, tonnes: 0}).get(q[1] + ' ' + q[2]); e.flights += q[3]; e.tonnes += q[4]; }
    const c = R[i][2], whole = Object.keys(d.air).reduce((s, j) => R[j][2] === c ? s + d.air[j][1].reduce((a, q) => a + q[1], 0) : s, 0), year = R[i][4][old + k - 12];
    return {tonnes, mail: x[0], airlines: x[1].map(([a, t]) => [I.airlines[a][1], t]), flights, freighters: x[2].reduce((s, q) => s + (q[2] ? q[3] : 0), 0), moved: sum(4), space: sum(5), fill: sum(5) ? Math.min(1, sum(4) / sum(5)) : null,
      kinds: [...kinds.values()].sort((a, b) => b.tonnes - a.tonnes), hours: timed.length ? timed.reduce((s, q) => s + q[6] * q[3], 0) / timed.reduce((s, q) => s + q[3], 0) : 0, share: tonnes / whole, year, goods: goods(c, d), from: d.goods_from};
  }
  const goods = (c, d) => { const g = d.goods[c]; if (!g) return null; const sum = g.reduce((a, b) => a + b, 0) || 1; return g.map((v, i) => ({i, name: I.goods[i], value: v, share: v / sum})).filter(q => q.value > 0).sort((a, b) => b.value - a.value); };
  const money = v => v >= 1e6 ? `$${(v / 1e6).toFixed(1)}B` : v >= 1000 ? `$${(v / 1000).toFixed(v < 1e4 ? 1 : 0)}M` : `$${num(v)}K`;

  // ---- Which lines are drawn, and how ----
  const passes = i => { const r = R[i], f = filter; return !f || (!f.from || f.from.has(r[0])) && (!f.to || f.to.has(r[1])) && (!f.any || f.any.has(r[0]) || f.any.has(r[1])) && (!f.country || f.country.has(r[2])) && (!f.airline || D.air[i]?.[1].some(q => f.airline.has(q[0]))); };
  const weight = i => { const x = D.air[i]; return !x ? 0 : filter?.airline ? x[1].reduce((s, q) => s + (filter.airline.has(q[0]) ? q[1] : 0), 0) : x[1].reduce((s, q) => s + q[1], 0); };
  const list = () => R.map((r, i) => i).filter(i => D.air[i] && passes(i)).map(i => [i, weight(i)]).sort((a, b) => b[1] - a[1]);
  const mix = (a, b, u) => '#' + [1, 3, 5].map(k => Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - u) + parseInt(b.slice(k, k + 2), 16) * u).toString(16).padStart(2, '0')).join('');
  function color(i, t) {
    if (tint === 'full') { const x = D.air[i][2], s = x.reduce((a, q) => a + q[5], 0); if (!s) return '#6d7686'; const u = Math.min(1, x.reduce((a, q) => a + q[4], 0) / s); return u < .5 ? mix('#5f79a8', '#ffe0a3', u / .5) : mix('#ffe0a3', '#ff6a3d', Math.min(1, (u - .5) / .35)); }
    if (tint === 'change') { const y = R[i][4][old + m - 12]; if (!(y >= 5)) return '#8b93a3'; const u = Math.max(-1, Math.min(1, (R[i][4][old + m] / y - 1) / .5)); return u > 0 ? mix('#c9ced8', '#3ddc9c', u) : mix('#c9ced8', '#ff7a52', -u); }
    return mix('#7486c8', '#e8eeff', Math.min(1, Math.sqrt(t / 5000)));
  }
  function paint() {
    const g = globe(); if (!g || !on || !D) return;
    const l = list(), by = new Map(l), dim = filter ? 1 : .8, load = {}, hub = {};
    for (const [i, t] of l) { for (const a of R[i].slice(0, 2)) load[a] = (load[a] || 0) + t; (hub[R[i][0]] ||= new Set()).add(R[i][1]); (hub[R[i][1]] ||= new Set()).add(R[i][0]); }
    const names = Object.entries(load).sort((a, b) => b[1] - a[1]), most = names[0]?.[1] || 1, ends = pick != null ? R[pick].slice(0, 2) : [];
    g.setLanes(names.map(([a, t], n) => ({code: a, name: city(a), to: A[a].slice(0, 2), from: [], selected: ends.includes(a), weight: ends.includes(a) ? 1e9 : t, near: ends.includes(a) || n < 26 || names.length < 30 ? 0 : n < 70 ? 2.9 : 2.2})));
    g.setAirports(names.map(([a, t]) => ({code: a, at: A[a].slice(0, 2), size: Math.sqrt(t / most) * .7, state: '', text: `${a}, ${city(a)}\n${A[a][3]}\n${hub[a].size} route${hub[a].size > 1 ? 's' : ''} here, ${num(t)} tonnes in ${mon(month())}\nClick to see only these`})));
    g.paintRoutes(R.map((r, i) => { const t = by.get(i); if (t == null) return null; const hot = i === pick; return {color: color(i, t), wide: .8 + 4.4 * Math.sqrt(Math.min(1, t / 9000)), strong: pick != null && !hot ? .3 : Math.min(1, (.34 + .6 * Math.sqrt(Math.min(1, t / 2500))) * dim), jets: D.air[i][2].map(q => [q[3], q[6] || (r[3] || 1500) / 850 + .4, q[2]])}; }), pick);
    g.quiet(!!ship);
  }

  // ---- The card on the left ----
  function card() {
    if (!on || !D) return;
    const l = list(), sum = l.reduce((s, q) => s + q[1], 0), flights = l.reduce((s, [i]) => s + D.air[i][2].reduce((a, q) => a + q[3], 0), 0), top = filter?.goods != null ? tops(filter.goods) : null;
    $('title').textContent = `${num(l.length)} route${l.length === 1 ? '' : 's'} carried ${num(sum)} tonnes in ${mon(month())}`;
    $('rMonth').value = m; $('rMonthOut').textContent = mon(month());
    $('chip').hidden = !filter; if (filter) $('chip').innerHTML = `<span>${esc(filter.text)}</span><button aria-label="Clear the filter">Clear</button>`;
    $('rSum').textContent = `${num(flights)} non-stop flights. ${top ? `The US flew ${money(top.sum)} of ${top.name} abroad that month. Biggest: ${top.list.map(([c, v]) => `${country(c)} ${money(v)}`).join(', ')}.` : 'Click any line, airport or name for details.'}${filter?.goods != null ? ' Tonnes here are all cargo, since goods are known by country only.' : ''}`;
    $('rTop').innerHTML = l.slice(0, 5).map(([i, t]) => `<li><button data-r="${i}"${i === pick ? ' aria-current="true"' : ''}><span>${esc(label(R[i]))}</span><em>${num(t)} t</em></button></li>`).join('');
    $('sky').textContent = `Official figures for ${mon(month())}. Planes show how many were in the air at once on average, not live positions.`;
    for (const e of document.querySelectorAll('[data-tint]')) e.hidden = e.dataset.tint !== tint;
  }
  const tops = g => { const all = Object.entries(D.goods).map(([c, v]) => [c, v[g]]).sort((a, b) => b[1] - a[1]); return {name: I.goods[g].toLowerCase(), sum: all.reduce((s, q) => s + q[1], 0), list: all.slice(0, 3)}; };

  // ---- The details panel ----
  const bar = (rows, unit) => { const hi = Math.max(...rows.map(r => r[1]), 1e-9); return `<div class="bars wideName">${rows.map(([n, v, text]) => `<div class="on"><span>${esc(n)}</span><i style="width:${Math.max(1.5, v / hi * 100)}%"></i><em>${text ?? num(v) + unit}</em></div>`).join('')}</div>`; };
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + (Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : num(Math.abs(v)));
  function history(i) {
    const h = R[i][4], hi = Math.max(...h, 1), w = 100 / h.length;
    return `<svg id="rBars" viewBox="0 0 360 92" role="img" aria-label="Tonnes each month for three years. Click a month from ${mon(I.months[0])} on to open it.">${h.map((v, k) => { const d = k - old, H = v / hi * 66; return `<g data-k="${d}"${d >= 0 ? ' class="go"' : ''}><rect x="${k * w * 3.6}" y="0" width="${w * 3.6}" height="72" fill="#0000"/><rect x="${k * w * 3.6 + 1}" y="${70 - H}" width="${w * 3.6 - 2}" height="${Math.max(H, 1)}" fill="${d === m ? '#ffd24a' : d === back ? '#ffffff' : d >= 0 ? 'var(--s1)' : '#3f5f8a'}"/></g>${I.history[k].endsWith('-01') ? `<text x="${k * w * 3.6}" y="88">${I.history[k].slice(0, 4)}</text>` : ''}`; }).join('')}</svg>`;
  }
  async function route(i) {
    const run = ++turn, k = back = back != null && back !== m ? back : m >= 4 ? m - 4 : m + 4, [d, e] = await Promise.all([load(m), load(k)]);
    if (run !== turn || pick !== i) return;
    const r = R[i], f = facts(i, m, d), b = facts(i, k, e), c = country(r[2]), then = mon(I.months[k]), now = mon(month()), box = $('sheet'), top = box.scrollTop, plans = network()?.plans(r[0], r[2]) || [];
    const head = `<div class="shead"><h2>${esc(full(r[0]))} to ${esc(full(r[1]))}</h2><button class="act" data-close aria-label="Close the details">Close</button></div><p class="soft">${r[0]} to ${r[1]}, ${esc(c)}. ${num(r[3] || 0)} km.</p>`;
    let html = head;
    if (!f) html += `<p>No cargo was reported on this route in ${now}. Pick another month below.</p>${history(i)}`;
    else {
      const year = f.year >= 1 ? f.tonnes / f.year - 1 : null;
      html += `<div class="big">${t1(f.tonnes)} <small>tonnes in ${now}</small></div>
        <p class="soft">${year == null ? 'There is no figure for a year earlier.' : `${pct(Math.abs(year))} ${year >= 0 ? 'more' : 'less'} than a year earlier.`} ${pct(f.share, f.share < .01 ? 1 : 0)} of the cargo on our routes to ${esc(the(c))}.</p>${history(i)}
        <dl class="facts"><div><dt>Non-stop flights</dt><dd>${f.flights ? `${num(f.flights)}, ${f.freighters === f.flights ? 'all by freighter' : f.freighters ? `${num(f.freighters)} by freighter` : 'all with passengers'}` : 'None reported'}</dd></div><div><dt>How full they were</dt><dd>${f.fill == null ? 'Unknown' : `${pct(f.fill)} of ${num(f.space)} t`}</dd></div><div><dt>Flying time</dt><dd>${f.hours ? f.hours.toFixed(1) + ' hours' : `About ${((r[3] || 0) / 850 + .4).toFixed(0)} hours`}</dd></div><div><dt>Mail</dt><dd>${f.mail >= .1 ? t1(f.mail) + ' t' : 'None'}</dd></div></dl>
        ${!f.flights ? '<p class="soft">This cargo changed planes or stopped on the way, so no non-stop flight is listed.</p>' : f.moved < f.tonnes * .85 ? `<p class="soft">Only ${t1(f.moved)} of these tonnes were on the non-stop flights. The rest stopped at another airport on the way.</p>` : f.moved > f.tonnes * 1.15 ? `<p class="soft">The planes carried ${num(f.moved)} tonnes in all. The rest was loaded at an earlier stop, or flew on beyond ${esc(city(r[1]))}.</p>` : ''}
        <h3>What was being shipped</h3>${f.goods ? `<p class="soft">Goods the whole US flew to ${esc(the(c))} in ${mon(f.from)}, by value.${f.from !== month() ? ' Newer customs values are not in yet.' : ''} Customs data for this page is by country, not by airport.</p>${bar(f.goods.slice(0, 7).map(g => [g.name, g.value, `${money(g.value)}`]))}${f.goods.slice(0, 2).some(g => g.i === 23) ? '<p class="soft">Gold is worth a lot and weighs little, so it fills few planes.</p>' : ''}` : `<p class="soft">No customs values for ${esc(c)} in this month.</p>`}
        <h3>Who carried it</h3>${bar(f.airlines.slice(0, 6), ' t')}${f.airlines.length > 6 ? `<p class="soft">And ${f.airlines.length - 6} more.</p>` : ''}
        ${f.kinds.length ? `<h3>On which aircraft, non-stop</h3><table class="mini"><tr><th>Aircraft</th><th>Flights</th><th>Tonnes a flight</th></tr>${f.kinds.slice(0, 6).map(q => `<tr><td>${esc(q.name)}<small>${q.freighter ? 'Freighter' : 'Passenger'}</small></td><td>${num(q.flights)}</td><td>${(q.tonnes / q.flights).toFixed(1)}</td></tr>`).join('')}</table>` : ''}
        <h3>Against another month</h3><label for="rBack" class="soft">Compare ${now} with<select id="rBack">${I.months.map((x, j) => j === m ? '' : `<option value="${j}"${j === k ? ' selected' : ''}>${mon(x)}</option>`).reverse().join('')}</select></label>${against(f, b, now, then)}
        ${plans.length ? `<h3>Space planned ahead, ${esc(city(r[0]))} to ${esc(c)}</h3><table class="mini"><tr><th>Month</th><th>Plan</th><th>Safe zone</th></tr>${plans.map(p => `<tr><td>${mon(p.month)}</td><td>${t1(p.held)} t</td><td>${t1(p.lo)} to ${t1(p.hi)} t</td>${p.rank < network().reach() ? `<td><button data-plan="${p.rank}">Check</button></td>` : '<td></td>'}</tr>`).join('')}</table><p class="soft">Practice plans from the forecast, for all airports in ${esc(the(c))}.</p>` : ''}
        <h3>Shipments <span class="sim">Simulated</span></h3><p class="soft">No company publishes its shipments. These are made up, drawn from the real airlines, aircraft and goods above.</p>${ships(i, d)}`;
    }
    box.innerHTML = html; box.hidden = false; box.scrollTop = box.dataset.for === String(i) ? top : 0; box.dataset.for = i;
  }
  function against(f, b, now, then) {
    if (!b) return `<p>Nothing was reported on this route in ${then}.</p>`;
    const gap = f.tonnes - b.tonnes, names = new Set([...f.airlines, ...b.airlines].map(q => q[0])), of = (x, n) => x.airlines.find(q => q[0] === n)?.[1] || 0, moves = [...names].map(n => [n, of(f, n) - of(b, n)]).filter(q => Math.sign(q[1]) === Math.sign(gap)).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])), rise = f.goods && b.goods && f.goods.map(g => [g.name, g.value - (b.goods.find(q => q.i === g.i)?.value || 0)]).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0];
    const row = (n, x, y) => `<tr><td>${n}</td><td>${x}</td><td>${y}</td></tr>`;
    return `<p>${Math.abs(gap) < .02 * b.tonnes ? `About the same tonnage as ${then}.` : `${num(Math.abs(gap))} tonnes ${gap > 0 ? 'more' : 'less'} than ${then}.${moves[0] ? ` ${esc(moves[0][0])} accounts for the biggest part, ${signed(moves[0][1])} tonnes.` : ''}`}${rise ? ` Among goods flown to the country, ${esc(rise[0].charAt(0).toLowerCase() + rise[0].slice(1))} moved most, ${rise[1] > 0 ? 'up' : 'down'} ${money(Math.abs(rise[1]))}.` : ''}</p>
      <table class="mini"><tr><th></th><th>${now}</th><th>${then}</th></tr>${row('Tonnes', t1(f.tonnes), t1(b.tonnes))}${row('Flights', num(f.flights), num(b.flights))}${row('How full', f.fill == null ? '?' : pct(f.fill), b.fill == null ? '?' : pct(b.fill))}${row('Top airline', esc(f.airlines[0]?.[0] || ''), esc(b.airlines[0]?.[0] || ''))}${row('Main aircraft', esc(f.kinds[0]?.name || 'None'), esc(b.kinds[0]?.name || 'None'))}${row('Top goods', esc(f.goods?.[0]?.name || '?'), esc(b.goods?.[0]?.name || '?'))}</table>`;
  }
  const make = (i, d) => K.all(I, R[i], month(), d.air[i], d.goods[R[i][2]]);
  function ships(i, d) {
    const all = make(i, d);
    return `<ol class="ships">${all.slice(0, 8).map(item).join('')}</ol>${all.length > 8 ? `<button class="act" data-more>Show all ${all.length}</button>` : ''}`;
  }
  const item = s => `<li><button data-ship="${s.id}"><b>${s.id}</b><span>${esc(s.item)}, ${num(s.kg)} kg, ${esc(s.airline)}${s.late > 0 ? '<i class="warn"> Late</i>' : ''}</span></button></li>`;

  // ---- One simulated shipment ----
  const stamp = x => new Date(x).toLocaleString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  function shipment() {
    const s = ship, r = R[pick], w = K.where(s, at, A), a = s.times[0], z = s.times[7], box = $('sheet'), done = at >= z;
    const place = [`Booked, waiting in ${s.city}`, `On a truck to ${r[0]}`, `Being screened at ${r[0]}`, `Loaded, waiting to leave ${r[0]}`, `In the air to ${city(r[1])}`, `In customs at ${r[1]}`, `Out for delivery near ${city(r[1])}`, `Delivered near ${city(r[1])}`][w.step], hit = s.trouble && w.step >= s.trouble.step - 1;
    if (box.dataset.for !== s.id) {
      box.dataset.for = s.id; box.scrollTop = 0; box.hidden = false;
      box.innerHTML = `<div class="shead"><h2>${s.id}</h2><button class="act" data-close aria-label="Close the details">Close</button></div><p><span class="sim">Simulated shipment</span></p>
        <div class="big" id="sNow"></div><p class="soft" id="sWhen"></p><p class="warn" id="sBad" hidden></p>
        <label for="sAt"><span class="off">Time</span><input id="sAt" type="range" min="0" max="1000" step="1"></label><div class="row"><button class="act" id="sPlay"></button><button class="act" data-route="${pick}">See the whole route</button></div>
        <h3>What is inside</h3><dl class="facts"><div><dt>Goods</dt><dd>${esc(s.item.charAt(0).toUpperCase() + s.item.slice(1))}</dd></div><div><dt>Group</dt><dd>${esc(s.goods)}</dd></div><div><dt>Weight</dt><dd>${num(s.kg)} kg in ${num(s.pieces)} piece${s.pieces > 1 ? 's' : ''}</dd></div><div><dt>Volume</dt><dd>${s.volume} m³</dd></div><div><dt>Charged as</dt><dd>${num(s.charge)} kg${s.charge > s.kg ? ', by volume' : ''}</dd></div><div><dt>Value</dt><dd>$${num(s.value)}</dd></div><div><dt>Handling</dt><dd>${esc(s.handling)}</dd></div><div><dt>Export filing</dt><dd>${s.filing ? 'Needed, over $2,500' : 'Usually not needed at this value'}</dd></div></dl>
        <h3>How it travels</h3><dl class="facts"><div><dt>From</dt><dd>${esc(s.city)}, by truck to ${r[0]}</dd></div><div><dt>To</dt><dd>${esc(city(r[1]))}, ${esc(country(r[2]))}</dd></div><div><dt>Airline</dt><dd>${esc(s.airline)}</dd></div><div><dt>Aircraft</dt><dd>${s.aircraft ? `${esc(s.aircraft)}, ${s.freighter ? 'freighter' : 'passenger flight'}` : 'Stops on the way, aircraft not known'}</dd></div></dl>
        <h3>Every scan</h3><ol class="scans">${K.STEPS.map((n, i) => `<li data-s="${i}"><span>${n}</span><em>${stamp(s.times[i])}</em></li>`).join('')}</ol>
        <p class="soft">Times are UTC. The airline and aircraft really flew this route in ${mon(s.route[0] && s.month)}, and the goods follow what the US flew to ${esc(the(country(r[2])))} that month. The shipment itself, its weight, value and times are made up.</p>`;
      $('sAt').oninput = e => { running = false; at = a - 6e4 + (z - a + 12e4) * e.target.value / 1000; shipment(); };
      $('sPlay').onclick = () => { if (!running && at >= z) at = a; running = !running; begun = performance.now(); shipment(); };
    }
    $('sNow').textContent = place; $('sWhen').textContent = done ? `Delivered ${stamp(z)}, ${s.late > 0 ? `${num(s.late / HOUR)} hours late` : 'on time'}.` : `${stamp(at)}. Promised by ${stamp(s.promised)}.`;
    $('sBad').hidden = !hit; if (hit) $('sBad').textContent = `${s.trouble.name}. ${s.trouble.why}`;
    $('sPlay').textContent = running ? 'Pause' : done ? 'Play again' : 'Play the trip'; if (document.activeElement !== $('sAt') || running) $('sAt').value = (at - a) / (z - a) * 1000;
    for (const e of $('sheet').querySelectorAll('[data-s]')) e.className = (+e.dataset.s <= w.step ? 'done' : '') + (s.trouble && +e.dataset.s === s.trouble.step && +e.dataset.s <= w.step ? ' lost' : '');
  }
  const cargo = () => ({items: ship ? [{id: ship.id, slot: 6, bad: ship.late > 0 && at >= ship.times[ship.trouble?.step ?? 7], ...K.where(ship, at, A)}] : [], flights: []});
  setInterval(() => {
    if (!running || !ship || document.hidden) { begun = performance.now(); return; }
    const n = performance.now(), step = K.where(ship, at, A).step, pace = step < 1 ? 14 : step === 4 ? 1.3 : 4;     // Hours a second. The flight plays slowest.
    at += (n - begun) / 1000 * pace * HOUR; begun = n; if (at >= ship.times[7]) { at = ship.times[7]; running = false; } shipment();
  }, 80);

  // ---- Moving between them ----
  const wide = () => innerWidth > 1180;
  function side(open) { $('top').classList.toggle('open', open); if (!open) { $('sheet').hidden = true; $('sheet').dataset.for = ''; } globe()?.shift(open && wide() ? 205 : 0); }
  function note() { const h = ship ? '#ship=' + ship.id : pick != null ? `#route=${R[pick][0]}-${R[pick][1]}-${month()}` : ''; history_(h); }
  const history_ = h => { if (location.hash !== h) window.history.replaceState(null, '', h || location.pathname + location.search); };
  const small = () => { if (innerWidth <= 900) $('globe').scrollIntoView({behavior: still ? 'auto' : 'smooth'}); };
  function look() { small(); const g = globe(); if (!g || pick == null) return; g.route(A[R[pick][0]].slice(0, 2), A[R[pick][1]].slice(0, 2), true); }
  async function open(i, k = m, stay) {
    show(); ship = null; running = false; globe()?.setCargo(null); pick = i; m = k; D = await load(m).catch(fail); if (!D || pick !== i) return;
    side(true); paint(); card(); note(); if (!stay) look(); await route(i);
  }
  async function openShip(id) {
    const q = K.parse(id), i = q ? find(q.from, q.to) : -1, k = q ? I.months.indexOf(q.month) : -1;
    if (i < 0 || k < 0) return false;
    const d = await load(k); if (!d.air[i]) return false;
    const all = K.count(d.air[i][1].reduce((s, x) => s + x[1], 0)); if (q.n < 1 || q.n > all) return false;
    show(); pick = i; m = k; D = d; turn++; ship = K.make(I, R[i], month(), d.air[i], d.goods[R[i][2]], q.n); at = still ? ship.times[4] + (ship.times[5] - ship.times[4]) / 2 : ship.times[1]; running = !still; begun = performance.now();
    side(true); paint(); card(); note(); look(); const g = globe(); g?.setCargo(cargo, [[ship.door, A[R[i][0]].slice(0, 2)]]); g?.choose(ship.id, false); shipment(); return true;
  }
  function close() { pick = null; ship = null; running = false; turn++; back = null; globe()?.setCargo(null); side(false); globe()?.away(); note(); paint(); card(); }
  const fail = e => { console.error(e); $('rSum').textContent = 'This month could not be loaded. Check the connection and try again.'; return null; };
  async function go(k, keep) { if (!keep) stop(); m = k; $('rMonthOut').textContent = mon(month()); const d = await load(k).catch(fail); if (!d || k !== m) return; if (ship) { ship = null; running = false; globe()?.setCargo(null); } D = d; paint(); card(); if (pick != null) { note(); route(pick); } }
  function stop() { clearInterval(playing); playing = 0; $('rPlay').textContent = 'Play'; }
  function narrow(f) { filter = f; if (pick != null && (!f || !passes(pick))) { pick = null; ship = null; globe()?.setCargo(null); side(false); note(); } paint(); card(); }

  // ---- Search ----
  const read = createReader(I, country);
  // The search as a filter for the lines, with words for the chip.
  function narrowed(q, d) {
    const set = x => x && new Set(x.map(e => e.value)), f = {from: set(q.from), to: set(q.to), country: set(q.country), airline: set(q.airline), goods: q.goods?.[0].value};
    const most = f.goods != null && !f.to && !f.country && Object.entries(d.goods).sort((a, b) => b[1][f.goods] - a[1][f.goods]).slice(0, 12).map(x => x[0]);
    if (most) f.country = new Set(most);
    const say = x => x.length > 2 ? `${x[0].text} and ${x.length - 1} more` : x.map(e => e.text).join(' and ');
    f.text = [q.goods && q.goods[0].text, q.from && 'from ' + say(q.from), (q.to || q.country) && 'to ' + [q.to && say(q.to), q.country && say(q.country)].filter(Boolean).join(', '), q.airline && 'on ' + say(q.airline)].filter(Boolean).join(' '); f.text = f.text.charAt(0).toUpperCase() + f.text.slice(1) + (most ? ', top 12 countries' : '');
    return f;
  }
  const TRY = ['Memphis to Japan', 'chips to Taiwan in June', 'Korean Air from Chicago', 'salmon', K.idOf(R[Math.max(0, find('MEM', 'NRT'))], I.data_through, 1)];
  let results = [], ask = 0, active = -1;
  async function search() {
    const text = $('find').value.trim(), run = ++ask, box = $('found2'); active = -1;
    const draw = (html, status) => { box.innerHTML = html; box.hidden = !html; $('find').setAttribute('aria-expanded', !!html); $('findNote').textContent = status; $('findNote').classList.add('off'); $('find').removeAttribute('aria-activedescendant'); };
    results = []; if (text.length < 2) { results = TRY.map(x => () => { $('find').value = x; $('find').focus(); search(); }); return draw(text ? '' : '<li class="none">Search a place, airline, goods, month or shipment number. For example:</li>' + TRY.map((x, i) => `<li role="option" id="o${i}" data-o="${i}"><b>${x}</b></li>`).join(''), ''); }
    const demo = /^demo\W?(\d{3})$/i.exec(text), near = /^sim\b|^sim[a-z]{6}/i.test(text);
    if (demo) { results = [() => container('DEMO-' + demo[1])]; return draw(`<li role="option" id="o0" data-o="0"><b>DEMO-${demo[1]}</b><small>Simulated container on the current lane</small></li>`, '1 result'); }
    if (near) {
      const p = K.parse(text), ok = p && find(p.from, p.to) >= 0 && I.months.includes(p.month);
      if (ok) { results = [async () => { if (await openShip(text)) return; $('findNote').classList.remove('off'); $('findNote').textContent = `${text.toUpperCase()} does not exist. That route had fewer sample shipments in ${mon(p.month)}, or none.`; }]; return draw(`<li role="option" id="o0" data-o="0"><b>${K.idOf([p.from, p.to], p.month, p.n)}</b><small>Simulated shipment, ${esc(city(p.from))} to ${esc(city(p.to))}, ${mon(p.month)}</small></li>`, '1 result'); }
      return draw('<li class="none">A shipment number looks like SIM-MEMNRT-2609-001: from, to, year and month, then a number.</li>', 'No result');
    }
    const q = read(text), any = q.from || q.to || q.country || q.airline || q.goods || q.month, k = I.months.indexOf(q.month) >= 0 ? I.months.indexOf(q.month) : m;
    if (!any || q.lost.length && !any) return draw(`<li class="none">Nothing matches "${esc(text)}". Try a city, airport code, country, airline, goods or month.</li>`, 'No result');
    const d = await load(k).catch(() => null); if (!d || run !== ask) return;
    const f = narrowed(q, d), keep = [filter, D, m]; filter = f; D = d; m = k; const l = list(); [filter, D, m] = keep;
    let ids = l; if (f.goods != null) ids = l.map(([i, t]) => [i, t, d.goods[R[i][2]]?.[f.goods] || 0]).sort((a, b) => b[2] * b[1] - a[2] * a[1]);
    const M = I.months[k], out = [], put = (fn, html) => { results.push(fn); out.push(`<li role="option" id="o${results.length - 1}" data-o="${results.length - 1}">${html}</li>`); };
    if (q.month && !I.months.includes(q.month)) out.push(`<li class="none">Details run from ${mon(I.months[0])} to ${mon(I.months[last])}. Showing ${mon(M)}.</li>`);
    if (q.lost.length) out.push(`<li class="none">Ignored: ${esc(q.lost.join(', '))}</li>`);
    if (l.length > 1 || f.goods != null) put(async () => { stop(); show(); pick = null; ship = null; globe()?.setCargo(null); side(false); await go(k); narrow(f.text ? f : null); note(); aim(f); }, `<b>Show ${num(l.length)} route${l.length === 1 ? '' : 's'} on the globe</b><small>${esc(f.text || 'All routes')}, ${mon(M)}</small>`);
    for (const [i, t] of ids.slice(0, 5)) put(() => { if (f.text && l.length > 1) filter = f; back = null; open(i, k); }, `<b>${esc(full(R[i][0]))} to ${esc(full(R[i][1]))}</b><small>Route, ${t1(t)} t in ${mon(M)}</small>`);
    const picks = [];
    for (const [i] of ids.slice(0, 40)) { let n = 0; for (const s of K.all(I, R[i], M, d.air[i], d.goods[R[i][2]])) { if (f.goods != null && !q.goods.some(g => g.value === s.group) || f.airline && !q.airline.some(a => a.text === s.airline)) continue; picks.push(s); if (++n > 1) break; } if (picks.length > 5) break; }
    for (const s of picks.slice(0, 6)) put(() => openShip(s.id), `<b>${s.id}</b><small>Simulated shipment: ${esc(s.item)}, ${num(s.kg)} kg, ${esc(label(s.route))}</small>`);
    draw(results.length ? out.join('') : `<li class="none">No route matches ${esc(f.text || text)} in ${mon(M)}.</li>`, `${results.length} results`);
  }
  function aim(f) { const l = list(); if (!l.length || !(f.from || f.to || f.country)) return; const [i] = l[0]; globe()?.away(); globe()?.route(A[R[i][0]].slice(0, 2), A[R[i][1]].slice(0, 2)); }
  function take(n) { const f = results[n]; if (!f) return; $('found2').hidden = true; $('find').setAttribute('aria-expanded', false); $('find').blur(); f(); }
  let slow = 0;
  $('find').addEventListener('input', () => { clearTimeout(slow); slow = setTimeout(search, 140); });
  $('find').addEventListener('focus', search);
  $('find').addEventListener('keydown', async e => {
    if (e.key === 'Escape') { $('found2').hidden = true; $('find').setAttribute('aria-expanded', false); return; }
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(slow); if (active < 0) await search(); return take(Math.max(0, active)); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || !results.length) return;
    e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    for (const x of $('found2').querySelectorAll('[data-o]')) { const yes = +x.dataset.o === active; x.setAttribute('aria-selected', yes); if (yes) x.scrollIntoView({block: 'nearest'}); } $('find').setAttribute('aria-activedescendant', 'o' + active);
  });
  $('found2').addEventListener('pointerdown', e => { const o = e.target.closest('[data-o]'); if (o) { e.preventDefault(); take(+o.dataset.o); } });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.find')) $('found2').hidden = true; });

  // ---- Buttons ----
  $('rMonth').max = last; $('rMonth').addEventListener('input', e => go(+e.target.value));
  $('rTint').addEventListener('change', e => { tint = e.target.value; paint(); card(); });
  $('rPlay').onclick = () => { if (playing) return stop(); if (m === last) go(0); $('rPlay').textContent = 'Pause'; playing = setInterval(() => { if (m >= last) return stop(); go(m + 1, true); }, 1400); };
  $('chip').addEventListener('click', e => { if (e.target.closest('button')) { $('find').value = ''; narrow(null); } });
  $('rTop').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) { back = null; open(+b.dataset.r); } });
  $('sheet').addEventListener('click', async e => {
    const b = e.target.closest('button,[data-k]'); if (!b) return;
    if ('close' in b.dataset) close();
    else if (b.dataset.k != null) { if (+b.dataset.k >= 0) go(+b.dataset.k); }
    else if (b.dataset.ship) openShip(b.dataset.ship);
    else if (b.dataset.route != null) open(+b.dataset.route);
    else if (b.dataset.plan != null) show('net', () => network().open(+b.dataset.plan));
    else if ('more' in b.dataset) { const d = await load(m); if (pick == null) return; b.previousElementSibling.innerHTML = make(pick, d).map(item).join(''); b.remove(); }
  });
  $('sheet').addEventListener('change', e => { if (e.target.id === 'rBack') { back = +e.target.value; route(pick).then(() => $('rBack')?.focus({preventScroll: true})); } });
  $('sheet').addEventListener('pointermove', e => { const g = e.target.closest?.('[data-k]'); tip(g ? `${mon(I.history[+g.dataset.k + old])}\n${t1(R[pick][4][+g.dataset.k + old])} tonnes${+g.dataset.k >= 0 ? '\nClick to open this month' : ''}` : '', e); });
  $('sheet').addEventListener('pointerleave', () => tip());

  // An address such as #route=MEM-NRT-2026-09, #route=MEM-JP-2026-09 or #ship=SIM-MEMNRT-2609-001.
  async function address() {
    const s = /^#ship=(.+)$/.exec(location.hash); if (s) return openShip(decodeURIComponent(s[1]));
    const q = /^#route=([A-Z]{3})-([A-Z]{2,3})(?:-(\d{4}-\d\d))?$/i.exec(location.hash); if (!q) return false;
    const [a, b] = [q[1].toUpperCase(), q[2].toUpperCase()], k = I.months.indexOf(q[3]) >= 0 ? I.months.indexOf(q[3]) : last;
    if (b.length === 3) { const i = find(a, b); if (i < 0) return false; await open(i, k); return true; }
    const l = R.map((r, i) => i).filter(i => R[i][0] === a && R[i][2] === b); if (!l.length) return false;
    const best = l.reduce((x, y) => R[y][4][old + k] > R[x][4][old + k] ? y : x); if (l.length > 1) filter = {from: new Set([a]), country: new Set([b]), text: `From ${city(a)} to ${country(b)}`};
    await open(best, k); return true;
  }
  addEventListener('hashchange', address);
  addEventListener('resize', () => { if (on) globe()?.shift(!$('sheet').hidden && wide() ? 205 : 0); });

  return {on: () => on, address, open,
    hint: i => { const r = R[i], x = D?.air[i]; return x ? `${full(r[0])} to ${full(r[1])}\n${t1(weight(i))} tonnes, ${num(x[2].reduce((s, q) => s + q[3], 0))} flights in ${mon(month())}\n${I.airlines[x[1][0][0]][1]} carried most\nClick for details` : ''; },
    airport: a => { const f = {any: new Set([a]), text: `Through ${city(a)} (${a})`}; if (filter?.any?.has(a) && !filter.from) return narrow(null); narrow(f); },
    lane: async (a, c) => { const l = R.map((r, i) => i).filter(i => R[i][0] === a && R[i][2] === c); if (l.length) { filter = l.length > 1 ? {from: new Set([a]), country: new Set([c]), text: `From ${city(a)} to ${country(c)}`} : null; back = null; open(l.reduce((x, y) => R[y][4][old + m] > R[x][4][old + m] ? y : x)); } else if (A[a]) { show(); D ||= await load(m); narrow({any: new Set([a]), text: `Through ${city(a)} (${a})`}); } },
    route: i => { back = null; open(i, m, true); },
    attach: () => { if (on) { globe()?.setRoutes(R.map((r, i) => ({id: i, from: A[r[0]].slice(0, 2), to: A[r[1]].slice(0, 2)}))); paint(); if (pick != null) { side(true); look(); } if (ship) { globe()?.setCargo(cargo, [[ship.door, A[R[pick][0]].slice(0, 2)]]); globe()?.choose(ship.id, false); } } },
    toggle: async next => {
      if (next === on) return; on = next; const g = globe();
      if (!on) { stop(); running = false; ship = null; pick = null; g?.setRoutes(null); g?.setCargo(null); side(false); g?.away(); if (/^#(route|ship)=/.test(location.hash)) history_(''); return; }
      g?.setRoutes(R.map((r, i) => ({id: i, from: A[r[0]].slice(0, 2), to: A[r[1]].slice(0, 2)})));
      const d = await load(m).catch(fail); if (d && on) { D ||= d; paint(); card(); }
    }};
}
