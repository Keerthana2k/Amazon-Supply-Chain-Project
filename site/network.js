// The whole network: every plan against its safe zone, and the few that need a person.
const $ = i => document.getElementById(i), KEY = 'commit-clock-choices';
const NAMES = {value: 'Biggest expected saving', change: 'Biggest forecast change', size: 'Biggest routes', random: 'Picked at random'};
const COLOR = {value: 'var(--s1)', change: 'var(--s2)', size: 'var(--s3)', random: 'var(--s4)'};
const region = new Intl.DisplayNames(['en'], {type: 'region'}), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BLUE = '#0b57b8', INK = '#10151c', SOFT = '#545c66', CALL = '#c4007a', FONT = '13px B612, system-ui, sans-serif';

export function createNetwork({N, P, globe, num, pct, mon, esc, tip, line, the}) {
  let on = false, share = 1, cur = 0, choices = {}, month = 0, grown = false;
  try { choices = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* Storage can be switched off. Choices then last until the page closes. */ }
  const R = N.replay, S = R.shares, country = c => region.of(c), city = a => N.places[a]?.[2] || a, id = x => [N.data_through, x.airport, x.country, x.month].join(' ');
  const list = () => N.inbox.slice(0, Math.round(S[share] * N.reviewed)), kept = r => R.kept[r][share][0], few = v => pct(v, v < .01 ? 1 : 0);
  const tonnes = v => v < 10 ? v.toFixed(1) : num(v), route = x => `${city(x.airport)} to ${the(country(x.country))}`, most = S.filter(s => s * N.reviewed <= N.inbox.length).length;
  const airports = new Set(N.routes.map(r => r[0])).size, countries = new Set(N.routes.map(r => r[1])).size, routes = [...N.routes, ...P.extra];
  const SHORT = innerWidth < 700 ? 8 : 13;
  const months = [...new Set(N.inbox.map(x => x.lead + ' ' + x.month))].sort().map(x => x.split(' ')), when = Object.fromEntries(months);

  // Every plan as a dot. Its height is how far it sits outside its safe zone, last month and now.
  const off = (held, lo, hi) => held > hi ? held - hi : held < lo ? held - lo : 0, key = (a, c, k) => a + c + k;
  const place = new Map(N.inbox.map((x, i) => [key(x.airport, x.country, x.lead), i]));
  const dots = P.rows.map(([r, lead, held, lo0, hi0, lo, hi, gain]) => {
    const [airport, c] = routes[r], inside = (a, b) => b > a ? Math.max(0, Math.min(1, (held - a) / (b - a))) : .5;
    return {airport, country: c, lead, held, lo, hi, gain, was: off(held, lo0, hi0), now: off(held, lo, hi), in0: inside(lo0, hi0), in1: inside(lo, hi), rank: place.get(key(airport, c, lead)) ?? 1e9, size: 1.1 + Math.sqrt(held) / 21};
  });
  // Countries run from Asia, across the Americas, to Europe and Africa: the world as seen from the United States.
  const lon = c => N.places[N.arrives[c]]?.[1] ?? 0, east = c => (lon(c) + 360 - 62) % 360, zones = [['Asia and Pacific', 0], ['The Americas', 128], ['Europe, Middle East and Africa', 270]];
  const columns = [...new Set(dots.map(d => d.country))].sort((a, b) => east(a) - east(b)).map(c => ({c, all: dots.filter(d => d.country === c).sort((a, b) => a.airport < b.airport ? -1 : a.airport > b.airport ? 1 : a.lead - b.lead), zone: zones.findLastIndex(z => east(c) >= z[1])}));

  const field = $('field'), pen = field.getContext('2d');
  let W = 0, H = 0, mid = 0, half = 0, step = 0;
  function lay() {
    W = field.clientWidth; H = field.clientHeight; const r = Math.min(devicePixelRatio, 2); field.width = W * r; field.height = H * r; pen.setTransform(r, 0, 0, r, 0, 0);
    mid = H * .53; half = W < 700 ? 34 : 44; step = (H - mid - half - 26) / Math.log10(2200);
    const left = W < 700 ? 18 : 74, gap = W < 700 ? 8 : 26, wide = W - left - (W < 700 ? 12 : 40) - gap * 2, sum = columns.reduce((s, q) => s + q.all.length ** .72, 0);
    let x = left, zone = 0;
    for (const q of columns) { if (q.zone !== zone) { zone = q.zone; x += gap; } q.x = x; q.w = q.all.length ** .72 / sum * wide; q.all.forEach((d, i) => { d.x = x + (i + .5) / q.all.length * q.w; }); x += q.w; }
  }
  const y = (d, inside) => d ? mid - Math.sign(d) * (half + 5 + step * Math.log10(1 + Math.abs(d))) : mid + (.5 - inside) * 2 * (half - 9);
  const shown = d => !month || d.lead === month;
  function sketch(t = 1) {
    if (!W) lay();
    const n = list().length, picked = list()[cur], calm = [], away = [], call = [];
    pen.clearRect(0, 0, W, H); pen.fillStyle = BLUE; pen.fillRect(0, mid - half, W, half * 2);
    pen.font = FONT; pen.fillStyle = SOFT; pen.strokeStyle = '#d5d8da'; pen.lineWidth = 1; pen.textAlign = 'left';
    for (const v of [10, 100, 1000]) for (const s of [1, -1]) { const q = Math.round(y(v * s)) + .5; pen.beginPath(); pen.moveTo(W < 700 ? 0 : 66, q); pen.lineTo(W, q); pen.stroke(); if (W >= 700) { pen.textAlign = 'right'; pen.fillText(num(v) + (v === 1000 ? ' t' : ''), 58, q + 4); } else if (s > 0 || v > 10) { pen.textAlign = 'left'; pen.fillText(num(v) + ' t', 4, q - 3); } }
    for (const q of columns) for (const d of q.all) {
      if (!shown(d)) continue;
      const u = Math.max(0, Math.min(1, t * 1.7 - d.x / W * .7)), e = u * u * (3 - 2 * u); d.y = y(d.was, d.in0) + (y(d.now, d.in1) - y(d.was, d.in0)) * e;
      (d.rank < n && u > .5 ? call : Math.abs(d.y - mid) < half ? calm : away).push(d);
    }
    const blot = (all, color, more = 0) => { pen.fillStyle = color; for (const d of all) { pen.beginPath(); pen.arc(d.x, d.y, d.size + more, 0, 7); pen.fill(); } };
    blot(calm, '#ffffffb8'); blot(away, '#10151c52');
    pen.strokeStyle = CALL; pen.lineWidth = 1.5; for (const d of call) { pen.beginPath(); pen.moveTo(d.x, mid - Math.sign(d.now) * half); pen.lineTo(d.x, d.y); pen.stroke(); }
    blot(call, '#ffffff', 2); blot(call, CALL, .6);
    // Names, most valuable first, wherever there is room.
    const taken = call.map(d => [d.x - 5, d.y - 5, d.x + 5, d.y + 5]), top = [...call].sort((a, b) => (b.rank === cur) - (a.rank === cur) || a.rank - b.rank);
    const told = new Set();
    for (const d of top) {
      const text = W < 700 ? country(d.country) : route(d), side = text + Math.sign(d.now), me = picked && d.rank === cur; pen.font = (me ? 'bold ' : '') + FONT; const w = pen.measureText(text).width, r = d.size + 7;
      const spot = [[d.x + r, d.y - 8], [d.x - r - w, d.y - 8], [d.x - w / 2, d.y - r - 15], [d.x - w / 2, d.y + r]].map(([a, b]) => [a, b, a + w, b + 16]).find(q => q[0] > (W < 700 ? 4 : 66) && q[2] < W - 6 && q[1] > 2 && q[3] < H - 2 && (q[3] < mid - half || q[1] > mid + half) && !taken.some(z => q[0] < z[2] && q[2] > z[0] && q[1] < z[3] && q[3] > z[1]));
      if (me) { pen.strokeStyle = CALL; pen.lineWidth = 2; pen.beginPath(); pen.arc(d.x, d.y, d.size + 6, 0, 7); pen.stroke(); }
      if (!spot || told.has(side) || W < 700 && told.size > 7) continue;
      told.add(side);
      taken.push([spot[0] - 10, spot[1], spot[2] + 10, spot[3]]); pen.textAlign = 'left'; pen.lineWidth = 4; pen.strokeStyle = '#fff'; pen.strokeText(text, spot[0], spot[1] + 12); pen.fillStyle = me ? CALL : INK; pen.fillText(text, spot[0], spot[1] + 12);
    }
  }
  let run = 0;
  function play() {
    cancelAnimationFrame(run); if (still) return sketch(1);
    const begin = performance.now(), go = now => { const t = (now - begin - 500) / 2600; sketch(Math.max(0, Math.min(1, t))); if (t < 1) run = requestAnimationFrame(go); };
    run = requestAnimationFrame(go);
  }

  function heads() {
    const n = list().length, seen = dots.filter(shown), out = seen.filter(d => Math.abs(d.now) >= 1).length;
    $('netTitle').textContent = 'Every plan, against its own safe zone';
    $('netText').textContent = `Each of these ${num(N.reviewed)} dots is the space planned on one route for one month. A plan inside the blue zone is best left alone. New data moves every zone, and ${month ? `for ${mon(when[month])} ` : ''}${num(out)} plans now sit a tonne or more outside. Most are off by too little to matter. The pink ones are worth changing first.`;
    $('months').innerHTML = [[0, 'All months'], ...months.map(([k, m]) => [+k, mon(m, false)])].map(([k, t]) => `<button data-m="${k}" aria-pressed="${k === month}">${t}</button>`).join('');
    $('regions').innerHTML = W < 700 ? '' : zones.map(([t], i) => { const q = columns.filter(c => c.zone === i); return `<span style="left:${q[0].x}px;width:${q.at(-1).x + q.at(-1).w - q[0].x}px">${t}</span>`; }).join('');
  }

  // One paper strip for each plan that needs a person, like the strips air traffic controllers use.
  function gauge(x, i) {
    const q = P.detail[i].now, all = [q[1], q[17], x.held, ...x.limits], a = Math.min(...all), b = Math.max(...all), at = v => 7 + (v - a) / (b - a || 1) * 136, [lo, hi] = x.limits.map(at), h = at(x.held), n = at(x.new), way = Math.sign(n - h);
    return `<svg viewBox="0 0 150 30" aria-hidden="true"><path d="M${at(q[1])} 15H${at(q[17])}" stroke="#10151c55" stroke-width="2"/><path d="M${at(q[4])} 15H${at(q[14])}" stroke="#10151c66" stroke-width="7"/><rect x="${lo}" y="5" width="${Math.max(3, hi - lo)}" height="20" fill="${BLUE}"/>${Math.abs(n - h) > 12 ? `<path d="M${h} 15H${n - way * 5}M${n - way * 9} 10l${way * 5} 5l${-way * 5} 5" fill="none" stroke="${CALL}" stroke-width="2"/>` : ''}<circle cx="${h}" cy="15" r="5.5" fill="${CALL}" stroke="#fff" stroke-width="1.5"/></svg>`;
  }
  function inbox() {
    const l = list(), made = l.filter(x => choices[id(x)]).length, sum = l.reduce((s, x) => s + x.saves, 0), cap = grown ? l.length : SHORT;
    $('shareOut').textContent = few(S[share]);
    $('inboxText').textContent = `${made ? `${made} of ${l.length} decided. ` : ''}Changing all ${num(l.length)} should save about ${num(sum)} tonnes' worth of space.`;
    $('inbox').innerHTML = l.slice(0, cap).map((x, i) => {
      const c = choices[id(x)], up = x.new > x.held;
      return `<li><button data-i="${i}" class="${up ? 'more' : 'less'}"${i === cur ? ' aria-current="true"' : ''}><em>${i + 1}</em><span class="from"><b>${esc(x.airport)}</b><small>${esc(city(x.airport))}</small></span><span class="to"><b>${esc(country(x.country))}</b><small>${mon(x.month)}</small></span>${gauge(x, i)}<span class="do"><b>${up ? 'Book' : 'Release'} ${tonnes(Math.abs(x.new - x.held))} t</b><small>saves about ${tonnes(x.saves)} t</small></span><i>${c ? c === 'change' ? 'Changed' : 'Kept' : ''}</i></button></li>`;
    }).join('');
    $('inboxMore').hidden = l.length <= SHORT; $('inboxMore').textContent = grown ? `Show the first ${SHORT}` : `Show all ${l.length}`;
  }

  // One plan in full: how the forecast moved, and what every possible booking would cost.
  const draws = q => Array.from({length: 100}, (_, i) => { const x = Math.max(-.8, Math.min(18.8, ((i + .5) / 100 - .05) / .05)), k = Math.max(0, Math.min(17, Math.floor(x))); return Math.max(0, q[k] + (q[k + 1] - q[k]) * (x - k)); });
  function plan() {
    const x = list()[cur], more = P.detail[cur], up = x.new > x.held, [lo, hi] = x.limits, svg = $('zone'), W = svg.clientWidth || 520, now = draws(more.now), was = draws(more.was);
    const all = [...now.slice(1, -1), ...was.slice(3, -3), x.held], a0 = Math.min(...all), b0 = Math.max(...all), pad = (b0 - a0) * .05 || 1, a = Math.max(0, a0 - pad), b = b0 + pad, X = v => 8 + (v - a) / (b - a) * (W - 16), grid = Array.from({length: 141}, (_, i) => a + (b - a) * i / 140);
    const bell = d => { const w = Math.max((d[84] - d[15]) * .2, (b - a) / 60); return grid.map(g => d.reduce((s, v) => s + Math.exp(-(((g - v) / w) ** 2) / 2), 0) / w); }, A = bell(now), B = bell(was), tall = Math.max(...A, ...B), Y = v => 168 - v / tall * 128;
    const price = (1 + N.rise) ** (6 - x.lead), total = v => (v > x.held ? (v - x.held) * price : (v - x.held) * (1 - N.fee)) + N.late * now.reduce((s, d) => s + Math.max(0, d - v), 0) / 100, base = total(x.new), C = grid.map(v => total(v) - base), here = total(x.held) - base, roof = Math.max(here * 1.7, C[70] * .4, 1), Z = v => 340 - Math.min(3, v / roof) * 112;
    const p = d => line(d.map((v, i) => [X(grid[i]), Y(v)])), fill = d => p(d) + `L${X(b)} 168L${X(a)} 168Z`, h = X(x.held), n = X(x.new), side = v => v > W * .62 ? 'end' : 'start', nudge = v => v > W * .62 ? -9 : 9;
    $('planTitle').textContent = `${route(x)}, ${mon(x.month)}`;
    $('planText').textContent = `The plan holds ${tonnes(x.held)} tonnes. New data moved the middle forecast from ${tonnes(x.was)} to ${tonnes(x.now)}. The safe zone is now ${tonnes(lo)} to ${tonnes(hi)}, so ${up ? `book ${tonnes(x.new - x.held)} more.` : `release ${tonnes(x.held - x.new)}.`}`;
    svg.innerHTML = `<rect x="${X(lo)}" y="30" width="${Math.max(3, X(hi) - X(lo))}" height="310" fill="${BLUE}" opacity=".14"/><rect x="${X(lo)}" y="168" width="${Math.max(3, X(hi) - X(lo))}" height="7" fill="${BLUE}"/>
      <text x="0" y="14" class="k">What could ship</text><path d="${p(B)}" fill="none" stroke="${SOFT}" stroke-width="1.5" stroke-dasharray="4 4"/><path d="${fill(A)}" fill="${BLUE}" opacity=".3"/><path d="${p(A)}" fill="none" stroke="${BLUE}" stroke-width="2.5"/>
      <line x1="0" x2="${W}" y1="168" y2="168" stroke="var(--line)"/><text x="0" y="206" class="k halo">Extra cost of each booking</text><clipPath id="costBox"><rect x="0" y="218" width="${W}" height="126"/></clipPath><path clip-path="url(#costBox)" d="${line(C.map((v, i) => [X(grid[i]), Z(v)]))}" fill="none" stroke="${INK}" stroke-width="2.5"/><line x1="0" x2="${W}" y1="340" y2="340" stroke="var(--line)"/>
      <line x1="${h}" x2="${h}" y1="30" y2="340" stroke="${CALL}" stroke-width="2"/><circle cx="${h}" cy="168" r="6" fill="${CALL}" stroke="#fff" stroke-width="2"/><circle cx="${h}" cy="${Z(here)}" r="6" fill="${CALL}" stroke="#fff" stroke-width="2"/><circle cx="${n}" cy="340" r="6" fill="${BLUE}" stroke="#fff" stroke-width="2"/>
      <text class="k halo" x="${h + nudge(h)}" y="${42}" text-anchor="${side(h)}">Plan, ${tonnes(x.held)} t</text><text class="k halo" x="${h + nudge(h)}" y="${Z(here) - 8}" text-anchor="${side(h)}">Leaving it costs ${tonnes(here)} t</text><text class="k halo" x="${n}" y="362" text-anchor="${n > W * .8 ? 'end' : n < W * .2 ? 'start' : 'middle'}">Best booking, ${tonnes(x.new)} t</text>`;
    svg.onpointermove = e => { const v = a + Math.max(0, Math.min(1, (e.clientX - svg.getBoundingClientRect().left - 8) / (W - 16))) * (b - a); tip(`Book ${tonnes(v)} tonnes\nCovers demand ${pct(now.filter(d => d <= v).length / 100)} of the time\nCosts ${tonnes(Math.max(0, total(v) - base))} t more than the best booking`, e); }; svg.onpointerleave = () => tip();
    past(x, more);
    $('planWarn').hidden = !x.quiet.length;
    $('planWarn').textContent = `Look closer: ${x.quiet.join(' and ')} used to carry a tenth or more of this route and ${x.quiet.length > 1 ? 'have' : 'has'} stopped reporting. ${up ? 'The forecast may still be too low.' : 'The fall may be missing data, not lost demand.'}`;
    const c = choices[id(x)];
    $('doChange').setAttribute('aria-pressed', c === 'change'); $('doKeep').setAttribute('aria-pressed', c === 'keep');
    $('doChange').textContent = up ? `Book ${tonnes(x.new - x.held)} t more` : `Release ${tonnes(x.held - x.new)} t`;
  }
  function past(x, more) {
    const svg = $('past'), W = svg.clientWidth || 520, d = more.past, last = d.length + 2 + x.lead, top = Math.max(...d, more.now[17], x.held) * 1.08 || 1, X = i => 8 + i / last * (W - 24), Y = v => 116 - v / top * 100, e = X(last), [ly, lm] = N.data_through.split('-').map(Number);
    svg.innerHTML = d.map((v, i) => { const m = (lm - d.length + i + 1200) % 12, yr = ly + Math.floor((lm - d.length + i) / 12); return m === 0 ? `<line x1="${X(i)}" x2="${X(i)}" y1="16" y2="116" stroke="var(--line)"/><text x="${X(i)}" y="134" text-anchor="middle">${yr}</text>` : ''; }).join('') + `<line x1="0" x2="${W}" y1="116" y2="116" stroke="var(--line)"/><path d="${line(d.map((v, i) => [X(i), Y(v)]))}" fill="none" stroke="${INK}" stroke-width="2"/>
      <line x1="${X(d.length - 1)}" y1="${Y(d.at(-1))}" x2="${e}" y2="${Y(more.now[9])}" stroke="${BLUE}" stroke-dasharray="3 4"/><line x1="${e}" x2="${e}" y1="${Y(more.now[17])}" y2="${Y(more.now[1])}" stroke="${BLUE}" stroke-width="8" opacity=".35"/><line x1="${e}" x2="${e}" y1="${Y(x.limits[1])}" y2="${Math.max(Y(x.limits[0]), Y(x.limits[1]) + 3)}" stroke="${BLUE}" stroke-width="8"/><circle cx="${e}" cy="${Y(x.held)}" r="5.5" fill="${CALL}" stroke="#fff" stroke-width="2"/>`;
    svg.onpointermove = ev => { const i = Math.max(0, Math.min(d.length - 1, Math.round((ev.clientX - svg.getBoundingClientRect().left - 8) / (W - 24) * last))), k = ly * 12 + lm - d.length + i; tip(`${mon(Math.floor(k / 12) + '-' + String(k % 12 + 1).padStart(2, '0'))}\n${tonnes(d[i])} tonnes carried`, ev); }; svg.onpointerleave = () => tip();
  }

  function curve() {
    const svg = $('curve'), W = svg.clientWidth || 700, H = 320, left = 48, right = 18, top = 1.12, x = i => left + 12 + i / (S.length - 1) * (W - left - right - 12), y = v => H - 34 - Math.max(0, v) / top * (H - 60);
    const v = R.kept.value[share], o = R.kept.change[share], z = R.kept.size[share], n = Math.round(S[share] * R.each), [cut, a, b] = R.cut;
    $('curveTitle').textContent = `Tested on ${R.months} real months: checking ${few(S[share])} of plans kept ${pct(Math.min(1, v[0]))} of the saving`;
    $('curveText').textContent = `We replayed about ${num(R.each)} open plans a month. Changing every plan worth changing cut avoidable cost by ${pct(cut)} (90% range ${pct(a)} to ${pct(b)}). A person checking only ${num(n)} a month, picked by expected saving, kept ${pct(v[0])} of that (${pct(v[1])} to ${pct(v[2])}). Checking the biggest forecast changes kept ${pct(o[0])}, and checking the biggest routes kept ${pct(z[0])}.${S[share] === .01 ? ` Those changes were expected to save ${num(R.promised)} tonnes and actually saved ${num(R.saved)}.` : ''}`;
    const ends = ['value', 'change', 'size', 'random'].map(k => [k, y(R.kept[k][share][0])]);
    svg.innerHTML = [0, .25, .5, .75, 1].map(t => `<line x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${pct(t)}</text>`).join('')
      + S.map((s, i) => `<text x="${x(i)}" y="${H - 12}" text-anchor="middle" class="${i === share ? 'k' : ''}">${few(s)}</text>`).join('')
      + `<text x="${left}" y="10">Share of the saving kept, by share of plans checked</text><line x1="${x(share)}" x2="${x(share)}" y1="22" y2="${H - 34}" stroke="var(--soft)" stroke-dasharray="3 4"/>`
      + ['random', 'size', 'change', 'value'].map(k => `<path d="${line(R.kept[k].map((q, i) => [x(i), y(q[0])]))}" fill="none" stroke="${COLOR[k]}" stroke-width="${k === 'value' ? 3 : 2}"${k === 'random' ? ' stroke-dasharray="6 4"' : ''}/>`).join('')
      + ends.map(([k, q]) => `<circle cx="${x(share)}" cy="${q}" r="5" fill="${COLOR[k]}" stroke="var(--bg)" stroke-width="2"/>`).join('');
    svg.onpointermove = e => { const i = Math.max(0, Math.min(S.length - 1, Math.round((e.clientX - svg.getBoundingClientRect().left - left - 12) / (W - left - right - 12) * (S.length - 1)))); tip(`${few(S[i])} of plans checked\n` + Object.keys(NAMES).map(k => `${NAMES[k]} ${pct(R.kept[k][i][0])}`).join('\n'), e); };
    svg.onpointerleave = () => tip();
    $('curveKeep').innerHTML = Object.keys(NAMES).map(k => `<div class="${k === 'value' ? 'on' : ''}"><span>${NAMES[k]}</span><i style="width:${Math.min(100, Math.max(1, kept(k) * 100))}%"></i><em>${pct(kept(k))}</em></div>`).join('');
  }

  // The globe: every route as a thin line. A post stands where each plan to check lands, with its range, safe zone and plan.
  function paint(turn) {
    const g = globe(), l = list(), x = l[cur], spot = a => N.places[a].slice(0, 2), to = c => spot(N.arrives[c]), ok = q => N.arrives[q.country], by = new Map(), big = l[0].saves;
    l.forEach((q, i) => { if (ok(q)) by.set(q.country, [...by.get(q.country) || [], {...q, i}]); });
    $('title').textContent = `${num(N.plans)} plans. ${num(l.length)} need a person.`;
    $('sky').textContent = `${num(N.routes.length)} routes from ${airports} US airports to ${countries} countries, about ${num(Math.round(N.tonnes / 1000) * 1000)} tonnes a month. Data through ${mon(N.data_through)}.`;
    $('netCard').innerHTML = `<p>Plan ${cur + 1} of ${l.length}</p><h3>${esc(route(x))}, ${mon(x.month)}</h3><div class="big">${x.new > x.held ? 'Book' : 'Release'} ${tonnes(Math.abs(x.new - x.held))} <small>tonnes${x.new > x.held ? ' more' : ''}</small></div>
      <p>The plan holds ${tonnes(x.held)} tonnes. The best booking is now ${tonnes(x.new)}, which should save about ${tonnes(x.saves)} tonnes' worth of space.</p>
      <div class="row"><button class="act" id="netBack">Back</button><button class="act" id="netNext">Next plan</button></div><a href="#network">See every plan</a>`;
    $('netNext').onclick = () => go((cur + 1) % l.length); $('netBack').onclick = () => go((cur + l.length - 1) % l.length);
    if (!g) return;
    g.setWeb(N.routes.filter(r => N.arrives[r[1]] && N.places[r[0]]).map(r => [spot(r[0]), to(r[1]), r[2], r[0], r[1]]));
    g.setLanes([...by].map(([c, q]) => ({code: c, name: country(c), to: to(c), now: true, selected: c === x.country, dim: c !== x.country, weight: q[0].saves,
      from: [...new Map(q.map(p => [p.airport, p])).values()].map(p => ({code: p.airport, at: spot(p.airport), size: Math.sqrt(p.saves / big) * .8 + .1, cut: true}))})));
    g.setPosts([...by].map(([c, q]) => { const p = q.find(z => z.i === cur) || q[0], d = P.detail[p.i].now; return {at: to(c), low: d[1], high: d[17], zone: p.limits, plan: p.held, selected: c === x.country, signs: [[d[17], `Could reach ${tonnes(d[17])} t`, 'right', ''], [p.held, `Plan ${tonnes(p.held)} t`, 'left', 'plan'], [(p.limits[0] + p.limits[1]) / 2, `Safe zone ${tonnes(p.limits[0])} to ${tonnes(p.limits[1])} t`, 'right', 'safe']]}; }));
    g.outline(x.country); g.drop(true);
    const load = {}; for (const [a, , t] of N.routes) { const q = load[a] ||= [0, 0]; q[0] += t; q[1]++; }
    const top = Math.max(...Object.values(load).map(q => q[0]));
    g.setAirports(Object.entries(load).filter(([a]) => N.places[a]).map(([a, [t, n]]) => ({code: a, at: spot(a), size: Math.sqrt(t / top), state: '', text: `${a}, ${city(a)}\n${n} route${n > 1 ? 's' : ''} abroad, ${num(t)} tonnes a month`})));
    if (turn && ok(x)) g.post(spot(x.airport), to(x.country));
  }

  function go(i, turn = true) { cur = i; if (i >= SHORT) grown = true; if (month && list()[i].lead !== month) month = 0; heads(); inbox(); plan(); sketch(); if (on) paint(turn); }
  function decide(c) {
    const l = list(), k = id(l[cur]);
    if (choices[k] === c) delete choices[k]; else choices[k] = c;
    try { localStorage.setItem(KEY, JSON.stringify(choices)); } catch { /* Kept until the page closes. */ }
    const next = l.findIndex((x, i) => i > cur && !choices[id(x)]);
    go(choices[k] && next > 0 ? next : cur);
  }
  function save() {
    const head = ['Rank', 'US airport', 'City', 'Country', 'Month', 'Tonnes planned', 'Suggested tonnes', 'Change', 'Expected saving, tonnes of space', 'Safe zone from', 'Safe zone to', 'Middle forecast before', 'Middle forecast now', 'Airlines that stopped reporting', 'Decision'];
    const rows = list().map((x, i) => [i + 1, x.airport, city(x.airport), country(x.country), x.month, x.held, x.new, +(x.new - x.held).toFixed(1), x.saves, ...x.limits, x.was, x.now, x.quiet.join('; '), {change: 'Change', keep: 'Keep'}[choices[id(x)]] || '']);
    const text = '\ufeff' + [head, ...rows].map(r => r.map(v => typeof v === 'number' ? v : `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type: 'text/csv'})); a.download = `plans-to-check-${N.data_through}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  const draw = () => { lay(); heads(); inbox(); plan(); curve(); sketch(); };
  $('share').max = most - 1; $('share').value = share;
  $('share').addEventListener('input', e => { share = +e.target.value; cur = Math.min(cur, list().length - 1); draw(); if (on) paint(); });
  $('inbox').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { go(+b.dataset.i); $('inbox').querySelector(`[data-i="${cur}"]`).focus({preventScroll: true}); } });
  $('inboxMore').onclick = () => { grown = !grown; if (!grown && cur >= SHORT) go(0); else inbox(); };
  $('months').addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) { month = +b.dataset.m; heads(); play(); $('months').querySelector(`[data-m="${month}"]`).focus({preventScroll: true}); } });
  $('replay').onclick = play;
  const near = e => { const b = field.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top, n = list().length; let best = null, far = 15; for (const d of dots) { if (!shown(d) || d.y == null) continue; const q = Math.hypot(d.x - px, d.y - py) - (d.rank < n ? 6 : 0); if (q < far) { far = q; best = d; } } return best; };
  field.addEventListener('pointermove', e => { const d = near(e); field.style.cursor = d && d.rank < list().length ? 'pointer' : ''; tip(d && `${route(d)}, ${mon(when[d.lead])}\nPlan ${tonnes(d.held)} t, safe zone ${tonnes(d.lo)} to ${tonnes(d.hi)} t\n${Math.abs(d.now) < .05 ? 'Leave it alone' : `${tonnes(Math.abs(d.now))} t too ${d.now > 0 ? 'much' : 'little'}. Changing it saves about ${tonnes(d.gain)} t`}`, e); });
  field.addEventListener('pointerleave', () => tip());
  field.addEventListener('click', e => { const d = near(e); if (d && d.rank < list().length) go(d.rank); });
  $('doChange').onclick = () => decide('change'); $('doKeep').onclick = () => decide('keep'); $('saveList').onclick = save;
  draw(); document.fonts?.ready.then(() => sketch());
  const first = new IntersectionObserver(q => { if (q[0].isIntersecting) { first.disconnect(); play(); } }, {threshold: .35}); first.observe(field);
  return {draw, paint, on: () => on, toggle: next => { on = next; if (!on) { globe()?.setWeb(null); globe()?.setPosts([]); globe()?.outline(null); globe()?.drop(false); } }, plans: (airport, c) => dots.filter(d => d.airport === airport && d.country === c).map(d => ({month: when[d.lead], held: d.held, lo: d.lo, hi: d.hi, rank: d.rank})).sort((a, b) => a.month < b.month ? -1 : 1),
    open: rank => { while (share < most - 1 && rank >= list().length) share++; $('share').value = share; go(rank); }, reach: () => N.inbox.length,
    country: c => { const i = list().findIndex(x => x.country === c); if (i >= 0) go(i); }};
}
