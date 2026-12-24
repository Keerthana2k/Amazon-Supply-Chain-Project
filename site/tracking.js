// Panels for the simulated container tracking: the tracking view on the globe, and how scans update the forecast.
import * as K from './track.js';
import {createInside} from './inside.js';
const $ = i => document.getElementById(i), HOUR = 36e5;
const SHORT = ['packed', 'on a truck', 'being screened', 'ready to fly', 'flying', 'in customs', 'on a truck', 'delivered'];

export function createTracking({M, lane, lead, late, target, range, booked, globe, num, pct, mon, esc, tip, ticks, line, the, onReopen}) {
  let on = false, t = 200, rate = 0, last = performance.now(), turn = 1, key = '', m, trips, hold = null, id = null, options = '', day = -1, wait;
  const begin = () => Date.UTC(+target().slice(0, 4), +target().slice(5) - 1, 1);
  const date = (h, o = {month: 'short', day: 'numeric', hour: 'numeric'}) => new Date(begin() + h * HOUR).toLocaleString('en-US', {timeZone: 'UTC', ...o});
  const dayOnly = h => date(h, {month: 'short', day: 'numeric'}), city = a => M.places[a]?.city || a, now = () => Math.min(m.days, Math.floor(t / 24));

  // Start a new simulated month whenever the lane, the month or the draw changes.
  function build() {
    const l = lane(), next = [l.code, target(), turn].join(' ');
    if (next === key) return;
    key = next; id = null; options = '';
    const seed = [...next].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0, first = new Date(begin());
    m = K.makeMonth({levels: M.levels, range: range(l), start: first.getUTCDay(), days: new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate(), seed});
    trips = K.makeTrips(m, {code: l.code, gateways: l.gateways, arrives: l.arrives, places: M.places, seed});
    t = Math.min(t, m.days * 24); $('day').max = m.days;
    if (on) show();
  }
  function step() {
    const n = performance.now(); t = Math.min(m.days * 24, t + rate * Math.min(0.4, (n - last) / 1000)); last = n;
    if (rate && t >= m.days * 24) play(0);
  }
  function play(r) {
    if (r && t >= m.days * 24) { t = 0; id = null; }
    step(); rate = r;
    for (const [i, v] of [['s0', 0], ['s1', 1], ['s6', 6]]) $(i).setAttribute('aria-pressed', v === r);
    $('play').textContent = r ? 'Pause' : t >= m.days * 24 ? 'Play again' : 'Play the month';
  }

  function cargo() {
    step();
    const items = [], flights = {}, rows = {};
    for (const c of trips) {
      const w = K.locate(c, t, hold);
      if (!w) continue;
      const item = {id: c.id, bad: w.lost || w.late > 0, ...w};
      if (w.via) { const f = flights[w.via + w.left] ||= {via: w.via, u: w.u, n: 0}; item.u = Math.max(0, w.u - 0.014 * ++f.n); }
      if (w.at) { const k = w.at.join(); item.slot = rows[k] = (rows[k] ?? -1) + 1; }
      items.push(item);
    }
    return {items, flights: Object.values(flights)};
  }
  function show() {
    const pairs = new Map(trips.flatMap(c => [[c.from + c.via, [c.route[0], c.route[1]]], [c.city, [c.route[2], c.route[3]]]]));
    globe()?.setCargo(cargo, [...pairs.values()]); globe()?.choose(id, false);
  }
  function choose(next, follow) { id = next; globe()?.choose(id, follow); $('follow').setAttribute('aria-pressed', !!follow); panel(); detail(); }

  function panel() {
    const live = trips.map(c => [c, K.locate(c, t, hold)]).filter(x => x[1]), l = lane();
    if (!id && live.length) { id = (live.find(x => x[1].via && x[1].u < .5) || live[0])[0].id; globe()?.choose(id, false); }
    const moving = live.filter(x => x[1].step < 7).length;
    $('title').textContent = `Tracking ${moving} sample container${moving === 1 ? '' : 's'} to ${the(l.name)}`;
    $('sky').textContent = `Simulated: ${date(t)} UTC. ${trips.length} sample containers this month, about 1 in ${num(Math.max(1, range(l)[9] / 1.6 / trips.length))} of the forecast.`;
    const c = trips.find(x => x.id === id), list = live.map(([x, w]) => [x.id, w.lost ? 'missing scan' : w.late && w.step === 3 ? 'held' : SHORT[w.step]]);
    if (c && !list.some(x => x[0] === id)) list.unshift([id, t < c.plan[0] ? 'not packed yet' : 'delivered']);
    const html = list.map(([i, s]) => `<option value="${i}"${i === id ? ' selected' : ''}>${i}, ${s}</option>`).join('');
    if (html !== options && document.activeElement !== $('box')) { options = html; $('box').innerHTML = html; }
    if (!c) { $('trackInfo').innerHTML = ''; return; }
    const s = K.times(c, hold), w = K.locate(c, t, hold), at = t < s[0] ? -1 : w ? w.step : 7, e = K.arrival(trips, c, t, hold), a = city(c.via), b = city(l.arrives);
    const head = [`Not packed yet`, `Packed in ${c.from}`, `On the road to ${a}`, `Being screened at ${a}`, w?.late ? `Held at ${a}` : `Ready to fly from ${a}`, `Flying to ${b}`, `In customs at ${b}`, `On the road to ${c.city}`, `Delivered near ${c.city}`][at + 1];
    const when = at >= 7 ? `Delivered ${date(s[7])}.` : at < 0 ? '' : e.from ? `Likely delivery ${dayOnly(e.low) === dayOnly(e.high) ? dayOnly(e.low) : dayOnly(e.low) + ' to ' + dayOnly(e.high)}, learned from ${e.from} finished trips.` : `Planned delivery ${dayOnly(s[7])}. Too few finished trips to learn from yet.`;
    const text = `<h3>${c.id}</h3><div class="big">${esc(w?.lost ? 'Missing scan' : head)}</div>
      ${w?.lost ? `<p class="warn">The "${K.STEPS[c.missing]}" scan was due ${Math.round(t - s[at])} hours ago. Someone should check on it.</p>` : w?.late ? `<p class="warn">${num(w.late)} hours late because you closed ${esc(a)}.</p>` : ''}<p class="soft">${esc(when)}</p>
      <ol class="scans">${K.STEPS.map((n, i) => `<li class="${i <= at ? 'done' : ''}${i === c.missing && i <= at ? ' lost' : ''}"><span>${n}</span><em>${i === c.missing && i <= at ? 'No scan' : (i <= at ? '' : 'due ') + date(s[i])}</em></li>`).join('')}</ol>
      <p class="soft">Inside: ${num(c.parcels)} parcels, ${c.tonnes.toFixed(1)} tonnes. Mostly ${c.mix.slice(0, 2).map(x => `${x[0].toLowerCase()} (${num(x[1])})`).join(' and ')}. Parcel ${c.sample.number} is ${c.sample.item}.</p>`;
    if ($('trackInfo').dataset.now !== text) { $('trackInfo').dataset.now = text; $('trackInfo').innerHTML = text; }
    const stuck = trips.filter(x => K.times(x, hold) !== x.plan);
    $('trackNote').hidden = $('reopen').hidden = !hold;
    if (hold) $('trackNote').textContent = `You closed ${city(hold.code)} until ${date(hold.to)}. ${stuck.length ? `${stuck.length} of ${trips.length} sample containers run late.` : 'No sample container needed it on those days.'}`;
  }

  // Slow enough to wait until the reader stops moving a slider.
  function often() {
    clearTimeout(wait);
    wait = setTimeout(() => {
      const o = K.replay({levels: M.levels, range: range(lane()), start: new Date(begin()).getUTCDay(), days: m.days, booked: booked(lane()), seed: 11});
      $('oftenText').textContent = `In ${o.runs} simulated months like this one, the scans called for more space in ${o.buy} and for releasing some in ${o.release}.${o.day ? ` Half of those calls came by day ${o.day}.` : ''}`;
    }, 250);
  }

  // How the scans move the forecast, day by day.
  function learn() {
    const l = lane(), d = now(), have = booked(l), u = K.update(m, d), first = K.update(m, 0), {buy, release} = K.act(u, have), when = dayOnly(Math.max(0, d * 24 - 1)), small = have * 0.01;
    $('day').value = d; $('dayOut').textContent = d ? when : 'before the month starts';
    $('learnTitle').textContent = !d ? 'Before the month starts, the AI range is all we know' : d >= m.days ? `The month ended at ${num(m.total)} tonnes`
      : buy > small ? `By ${when}, the scans say ${num(buy)} more tonnes are safe to buy` : release > small ? `By ${when}, the scans say ${num(release)} booked tonnes could be released` : `By ${when}, the scans do not yet call for a change`;
    $('learnText').textContent = `This is a simulated ${mon(target())} to ${the(l.name)}. ${num(have)} tonnes are booked. ${d ? `${num(u.seen)} tonnes have been scanned so far. Compared with the usual pace, that points to ${d >= m.days ? 'the final total' : `${num(u.middle)} tonnes for the month, likely ${num(u.low)} to ${num(u.high)}`}.` : `The AI expects ${num(first.middle)} tonnes, likely ${num(first.low)} to ${num(first.high)}.`}`;
    const svg = $('learn'), W = svg.clientWidth || 700, H = 300, left = 54, all = Array.from({length: d + 1}, (_, i) => K.update(m, i));
    const q = range(l), lo = Math.min(q[0], have) * .97, hi = Math.max(q.at(-1), have) * 1.02, y = v => 16 + (hi - v) / (hi - lo) * (H - 50), x = i => left + i / m.days * (W - left - 12);
    svg.innerHTML = ticks(hi, 9).filter(v => v > lo).map(v => `<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`).join('')
      + (W < 500 ? [0, 10, 20, m.days] : [0, 5, 10, 15, 20, 25, m.days]).map(i => `<text x="${x(i)}" y="${H - 8}" text-anchor="${i === m.days ? 'end' : 'middle'}">${i ? 'Day ' + i : 'Start'}</text>`).join('')
      + (d ? `<path d="${line(all.map((r, i) => [x(i), y(r.high)]))}${line([...all].map((r, i) => [x(i), y(r.low)]).reverse()).replace('M', 'L')}Z" fill="#6f8dff" opacity=".3"/><path d="${line(all.map((r, i) => [x(i), y(r.middle)]))}" fill="none" stroke="var(--s1)" stroke-width="2"/>` : '')
      + `<line x1="${x(d)}" x2="${x(d)}" y1="${y(u.low)}" y2="${y(u.high)}" stroke="var(--s1)" stroke-width="6" stroke-linecap="round"/><circle cx="${x(d)}" cy="${y(u.middle)}" r="5" fill="var(--s1)" stroke="var(--bg)" stroke-width="2"/>
      <line x1="${left}" x2="${W}" y1="${y(have)}" y2="${y(have)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="6 4"/><text class="k" x="${W}" y="${y(have) + (have < u.middle ? 18 : -8)}" text-anchor="end">Space booked, ${num(have)}</text>`;
    svg.onpointermove = e => { const r = all[Math.max(0, Math.min(d, Math.round((e.clientX - svg.getBoundingClientRect().left - left) / (W - left - 12) * m.days)))]; tip(`${r.day ? 'Day ' + r.day : 'Start'}\n${num(r.middle)} tonnes, middle forecast\n80% range ${num(r.low)} to ${num(r.high)}\n${num(r.seen)} tonnes scanned so far`, e); };
    svg.onpointerleave = () => tip();

    const g = K.stages(trips, t, hold), top = Math.max(1, ...g.parts.map(p => p[1])), lost = trips.filter(c => K.locate(c, t, hold)?.lost).length, late = trips.filter(c => K.times(c, hold) !== c.plan).length;
    $('stepText').textContent = g.count ? `${g.count} finished trips took ${(g.typical / 24).toFixed(1)} days in the middle case. One in ten took over ${(g.slow / 24).toFixed(1)} days. These times say how early to book and what date to promise.` : 'No trip has finished yet. Press play, and each finished trip adds to these averages.';
    $('stages').innerHTML = g.count ? g.parts.map(([n, v]) => `<div class="on"><span>${n}</span><i style="width:${v / top * 100}%"></i><em>${v.toFixed(0)} h</em></div>`).join('') : '';
    $('troubleText').textContent = `${lost ? `${lost} container${lost > 1 ? 's are' : ' is'} missing a scan right now` : 'No container is missing a scan right now'}${hold ? `, and ${late} run late because you closed ${city(hold.code)}` : ''}. A quiet container is checked before it becomes a late one. Delays move dates. They do not change how much customers ordered.`;
    $('actText').textContent = `We book low on purpose, because late space costs only ${pct(late30() - 1)} more. Scans then show how much to add. The rule: buy what at least nine in ten outcomes need, and release what at least nine in ten would leave empty.`;
  }
  // The step-by-step view follows the chosen container, or a typical one when none is chosen.
  function detail() {
    const l = lane(), c = trips.find(x => x.id === id) || trips.find(x => { const w = K.locate(x, t, hold); return w?.via; }) || trips[60];
    inside.set({trips, c, hold, s: K.times(c, hold), date, code: l.code, port: city(c.via), land: city(l.arrives), km: K.km(c.route[1], c.route[2])});
  }
  const late30 = () => M.premiums[late()];

  // Real test, not simulated: the same months replayed with newer data.
  function fresh() {
    const r = M.fresh?.find(q => q.lead === lead() && q.premium === late30()), [s, a, b] = r?.saving || [];
    $('fresh').hidden = !r; if (!r) return;
    const n = lead();
    $('freshTitle').textContent = a > 0 ? `Tested on real data: fresher numbers would cut avoidable cost by ${pct(s)}` : 'Tested on real data: fresher numbers did not clearly help here';
    $('freshText').textContent = `Official cargo figures are about three months old when we use them. Tracking totals could be ready as each month ends. We replayed 36 real months as if last month's cargo were already known, booking ${n} month${n > 1 ? 's' : ''} ahead with late space ${pct(late30() - 1)} dearer. The saving's 90% range is ${pct(a)} to ${pct(b)}.${n > 1 ? ` Booking one month ahead, the saving was ${pct(M.fresh.find(q => q.lead === 1 && q.premium === late30()).saving[0])}.` : ''} It assumes that tracking counts the same cargo as the official data.`;
    $('freshBars').innerHTML = [['Official data', r.late], ['Last month known', r.fresh, 1]].map(([k, v, o]) => `<div class="${o ? 'on' : ''}"><span>${k}</span><i style="width:${v / r.late * 100}%"></i><em>${pct(v, 1)} of demand</em></div>`).join('');
  }

  function draw() { build(); day = now(); learn(); fresh(); often(); detail(); if (on) panel(); }
  function toggle(next) {
    on = next; $('track').hidden = !on; $('controls').hidden = $('card').hidden = on;
    $('vLive').setAttribute('aria-pressed', !on); $('vTrack').setAttribute('aria-pressed', on);
    for (const e of document.querySelectorAll('[data-view]')) e.hidden = (e.dataset.view === 'track') !== on;
    $('top').classList.toggle('tracking', on);
    if (on) { id = null; show(); play(matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 1); panel(); } else { play(0); globe()?.setCargo(null); }
  }
  const inside = createInside({M, num, esc, tip});
  build();
  for (const [i, v] of [['s0', 0], ['s1', 1], ['s6', 6]]) $(i).onclick = () => { play(v); panel(); };
  $('play').onclick = () => { play(rate ? 0 : 24); learn(); };
  $('again').onclick = () => { turn++; t = 0; hold = null; onReopen(); draw(); play(24); };
  $('day').addEventListener('input', e => { play(0); t = +e.target.value * 24; if (on) { id = null; panel(); } day = now(); learn(); play(0); });
  $('box').addEventListener('change', e => { choose(e.target.value, true); e.target.blur(); });
  $('open').onclick = () => { detail(); inside.goTo(t, false); $('inside').scrollIntoView({behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}); };
  $('follow').onclick = () => choose(id, $('follow').getAttribute('aria-pressed') !== 'true');
  $('reopen').onclick = () => { hold = null; onReopen(); draw(); };
  setInterval(() => {
    if (!rate || document.hidden) { last = performance.now(); return; }
    step(); if (on) panel();
    if (now() !== day) { day = now(); learn(); }
  }, 200);
  return {draw, toggle, choose, time: () => begin() + t * HOUR, on: () => on, attach: () => { if (on) show(); }, dragged: () => $('follow').setAttribute('aria-pressed', false),
    close: (code, days) => { hold = {code, from: t, to: t + days * 24}; learn(); detail(); if (on) panel(); }};
}
