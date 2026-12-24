// The whole network: every US airport to every country, and the few plans worth a person's time.
const $ = i => document.getElementById(i), KEY = 'commit-clock-choices';
const NAMES = {value: 'Biggest expected saving', change: 'Biggest forecast change', size: 'Biggest routes', random: 'Picked at random'};
const COLOR = {value: 'var(--s1)', change: 'var(--s2)', size: 'var(--s3)', random: 'var(--s4)'};
const region = new Intl.DisplayNames(['en'], {type: 'region'});

export function createNetwork({N, globe, num, pct, mon, esc, tip, line, the}) {
  let on = false, share = 1, cur = 0, choices = {};
  try { choices = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* Storage can be switched off. Choices then last until the page closes. */ }
  const R = N.replay, S = R.shares, country = c => region.of(c), city = a => N.places[a]?.[2] || a, id = x => [N.data_through, x.airport, x.country, x.month].join(' ');
  const list = () => N.inbox.slice(0, Math.round(S[share] * N.reviewed)), kept = r => R.kept[r][share][0], few = v => pct(v, v < .01 ? 1 : 0);
  const tonnes = v => v < 10 ? v.toFixed(1) : num(v), route = x => `${city(x.airport)} to ${the(country(x.country))}`, most = S.filter(s => s * N.reviewed <= N.inbox.length).length;
  const airports = new Set(N.routes.map(r => r[0])).size, countries = new Set(N.routes.map(r => r[1])).size;

  function steps() {
    $('loop').innerHTML = [[num(N.routes.length) + ' routes', 'Forecast', `One AI model gives every route a range for each month ahead. The routes join ${airports} US airports to ${countries} countries.`],
      [num(N.plans) + ' plans', 'Plan', 'Each route and month gets a booking and a safe zone. A booking inside its zone is best left alone.'],
      [num(N.outside) + ' outside', 'Check', 'New data moves the zones. For every plan now outside, the system works out what changing it should save.'],
      [num(list().length) + ' shown', 'Ask', 'Only the plans with the biggest expected savings go to a person. The rest wait.'],
      ['1 choice', 'Decide', 'A person changes or keeps the plan, and can export the list to Excel. Next month it starts again.']]
      .map(([a, b, c]) => `<li><span class="big">${a}</span><b>${b}</b>${c}</li>`).join('');
  }

  function inbox() {
    const l = list(), made = l.filter(x => choices[id(x)]).length, sum = l.reduce((s, x) => s + x.saves, 0);
    $('shareOut').textContent = few(S[share]);
    $('netTitle').textContent = `${num(N.plans)} booking plans, and ${num(l.length)} worth a person's time this month`;
    $('netText').textContent = `This is the whole network: every route from a US airport to another country with at least ${N.smallest} tonnes a month. Together they carry ${pct(N.share, 1)} of US export air cargo. Nobody can recheck ${num(N.plans)} plans every month, so each plan watches itself and asks for help only when a change should pay.`;
    $('inboxText').textContent = `${made ? `${made} of ${l.length} decided. ` : ''}Changing all ${num(l.length)} should save about ${num(sum)} tonnes' worth of space.`;
    $('inbox').innerHTML = l.slice(0, 60).map((x, i) => { const c = choices[id(x)]; return `<li><button data-i="${i}"${i === cur ? ' aria-current="true"' : ''}><em>${c ? c === 'change' ? 'Changed' : 'Kept' : i + 1}</em><span><b>${esc(route(x))}, ${mon(x.month)}</b>${x.new > x.held ? `Book ${tonnes(x.new - x.held)} t more` : `Release ${tonnes(x.held - x.new)} t`}. Saves about ${tonnes(x.saves)} t.</span></button></li>`; }).join('');
    $('inboxMore').textContent = l.length > 60 ? `The first 60 are shown. The Excel file has all ${l.length}.` : '';
  }

  function plan() {
    const x = list()[cur], up = x.new > x.held, [lo, hi] = x.limits, W = $('zone').clientWidth || 480, all = [x.held, x.new, lo, hi, x.was, x.now], a = Math.min(...all), b = Math.max(...all), at = v => 12 + (v - a) / (b - a || 1) * (W - 24);
    const mark = (v, y, text, color) => { const p = at(v), end = p > W * .6 ? 'end' : p < W * .4 ? 'start' : 'middle'; return `<circle cx="${p}" cy="66" r="6" fill="${color}" stroke="var(--bg)" stroke-width="2"/><line x1="${p}" x2="${p}" y1="${y < 66 ? y + 6 : 73}" y2="${y < 66 ? 59 : y - 14}" stroke="var(--soft)"/><text class="k" x="${p}" y="${y}" text-anchor="${end}">${text}</text>`; };
    $('planTitle').textContent = `${route(x)}, ${mon(x.month)}`;
    $('planText').textContent = `The plan holds ${tonnes(x.held)} tonnes. The latest data moved the middle forecast from ${tonnes(x.was)} to ${tonnes(x.now)} tonnes, and the safe zone is now ${tonnes(lo)} to ${tonnes(hi)}. ${up ? 'Too little is booked, so buy up to the bottom of the zone.' : 'Too much is booked, so release down to the top of the zone.'}`;
    $('zone').innerHTML = `<line x1="12" x2="${W - 12}" y1="66" y2="66" stroke="var(--line)" stroke-width="2"/><rect x="${at(lo)}" y="56" width="${Math.max(4, at(hi) - at(lo))}" height="20" rx="4" fill="#3a4f9e"/>`
      + mark(x.held, 18, `Plan ${tonnes(x.held)}`, 'var(--ink)') + mark(x.new, 40, `Change to ${tonnes(x.new)}`, 'var(--s1)') + mark(x.now, 104, `Middle forecast ${tonnes(x.now)}`, 'var(--soft)');
    $('planWarn').hidden = !x.quiet.length;
    $('planWarn').textContent = `Look closer: ${x.quiet.join(' and ')} used to carry a tenth or more of this route and ${x.quiet.length > 1 ? 'have' : 'has'} stopped reporting. The fall may be missing data, not lost demand.`.replace(up ? 'The fall may be missing data, not lost demand.' : '\n', up ? 'The forecast may still be too low.' : '');
    const c = choices[id(x)];
    $('doChange').setAttribute('aria-pressed', c === 'change'); $('doKeep').setAttribute('aria-pressed', c === 'keep');
    $('doChange').textContent = up ? `Book ${tonnes(x.new - x.held)} t more` : `Release ${tonnes(x.held - x.new)} t`;
  }

  function curve() {
    const svg = $('curve'), W = svg.clientWidth || 700, H = 320, left = 48, right = 18, top = 1.12, x = i => left + 12 + i / (S.length - 1) * (W - left - right - 12), y = v => H - 34 - Math.max(0, v) / top * (H - 60);
    const v = R.kept.value[share], o = R.kept.change[share], z = R.kept.size[share], n = Math.round(S[share] * R.each), [cut, a, b] = R.cut;
    $('curveTitle').textContent = `Tested on ${R.months} real months: checking ${few(S[share])} of plans kept ${pct(Math.min(1, v[0]))} of the saving`;
    $('curveText').textContent = `We replayed about ${num(R.each)} open plans a month. Changing every plan worth changing cut avoidable cost by ${pct(cut)} (90% range ${pct(a)} to ${pct(b)}). A person checking only ${num(n)} a month, picked by expected saving, kept ${pct(v[0])} of that (${pct(v[1])} to ${pct(v[2])}). Checking the biggest forecast changes kept ${pct(o[0])}, and checking the biggest routes kept ${pct(z[0])}.${S[share] === .01 ? ` Those changes were expected to save ${num(R.promised)} tonnes and actually saved ${num(R.saved)}.` : ''}`;
    const ends = ['value', 'change', 'size', 'random'].map(k => [k, y(R.kept[k][share][0])]);
    svg.innerHTML = [0, .25, .5, .75, 1].map(t => `<line x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${pct(t)}</text>`).join('')
      + S.map((s, i) => `<text x="${x(i)}" y="${H - 12}" text-anchor="middle" class="${i === share ? 'k' : ''}">${few(s)}</text>`).join('')
      + `<text x="${left}" y="10">Share of the full saving kept, by share of plans checked</text><line x1="${x(share)}" x2="${x(share)}" y1="22" y2="${H - 34}" stroke="var(--soft)" stroke-dasharray="3 4"/>`
      + ['random', 'size', 'change', 'value'].map(k => `<path d="${line(R.kept[k].map((q, i) => [x(i), y(q[0])]))}" fill="none" stroke="${COLOR[k]}" stroke-width="${k === 'value' ? 3 : 2}"${k === 'random' ? ' stroke-dasharray="6 4"' : ''}/>`).join('')
      + ends.map(([k, q]) => `<circle cx="${x(share)}" cy="${q}" r="5" fill="${COLOR[k]}" stroke="var(--bg)" stroke-width="2"/>`).join('');
    svg.onpointermove = e => { const i = Math.max(0, Math.min(S.length - 1, Math.round((e.clientX - svg.getBoundingClientRect().left - left - 12) / (W - left - right - 12) * (S.length - 1)))); tip(`${few(S[i])} of plans checked\n` + Object.keys(NAMES).map(k => `${NAMES[k]} ${pct(R.kept[k][i][0])}`).join('\n'), e); };
    svg.onpointerleave = () => tip();
    $('curveKeep').innerHTML = Object.keys(NAMES).map(k => `<div class="${k === 'value' ? 'on' : ''}"><span>${NAMES[k]}</span><i style="width:${Math.min(100, Math.max(1, kept(k) * 100))}%"></i><em>${pct(kept(k))}</em></div>`).join('');
  }

  // The globe: every route as a thin line, with the plans to check in bright orange.
  function paint(turn) {
    const g = globe(), l = list(), x = l[cur], spot = a => N.places[a].slice(0, 2), to = c => spot(N.arrives[c]), ok = q => N.arrives[q.country];
    const by = Map.groupBy ? Map.groupBy(l.filter(ok), q => q.country) : l.filter(ok).reduce((m, q) => m.set(q.country, [...m.get(q.country) || [], q]), new Map()), big = l[0].saves;
    $('title').textContent = `${num(N.routes.length)} routes, ${num(N.plans)} plans, ${num(l.length)} to check`;
    $('sky').textContent = `${airports} US airports to ${countries} countries, about ${num(Math.round(N.tonnes / 1000) * 1000)} tonnes a month, data through ${mon(N.data_through)}.`;
    $('netCard').innerHTML = `<h3>${esc(route(x))}</h3><div class="big">${x.new > x.held ? `Book ${tonnes(x.new - x.held)} <small>tonnes more for ${mon(x.month)}</small>` : `Release ${tonnes(x.held - x.new)} <small>tonnes for ${mon(x.month)}</small>`}</div>
      <p class="soft">Plan ${cur + 1} of ${l.length} to check. The plan holds ${tonnes(x.held)} tonnes, and the best booking is now ${tonnes(x.new)}. The change should save about ${tonnes(x.saves)} tonnes' worth of space.</p>
      <div class="row" style="margin-top:8px"><button class="act" id="netBack">Back</button><button class="act" id="netNext">Next plan</button></div><a href="#network" style="margin-top:6px">See the workflow and the test</a>`;
    $('netNext').onclick = () => go((cur + 1) % l.length); $('netBack').onclick = () => go((cur + l.length - 1) % l.length);
    if (!g) return;
    g.setWeb(N.routes.filter(r => N.arrives[r[1]] && N.places[r[0]]).map(r => [spot(r[0]), to(r[1]), r[2]]));
    g.setLanes([...by].map(([c, q]) => ({code: c, name: country(c), to: to(c), now: true, selected: c === x.country, dim: c !== x.country, weight: q[0].saves,
      from: [...new Map(q.map(p => [p.airport, p])).values()].map(p => ({code: p.airport, at: spot(p.airport), size: Math.sqrt(p.saves / big) * .8 + .1, cut: true}))})));
    const load = {}; for (const [a, , t] of N.routes) { const q = load[a] ||= [0, 0]; q[0] += t; q[1]++; }
    const top = Math.max(...Object.values(load).map(q => q[0]));
    g.setAirports(Object.entries(load).filter(([a]) => N.places[a]).map(([a, [t, n]]) => ({code: a, at: spot(a), size: Math.sqrt(t / top), state: '', text: `${a}, ${city(a)}\n${n} route${n > 1 ? 's' : ''} abroad, ${num(t)} tonnes a month`})));
    if (turn && ok(x)) g.route(spot(x.airport), to(x.country));
  }

  function go(i, turn = true) { cur = i; inbox(); plan(); if (on) paint(turn); }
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

  const draw = () => { steps(); inbox(); plan(); curve(); };
  $('share').max = most - 1; $('share').value = share;
  $('share').addEventListener('input', e => { share = +e.target.value; cur = Math.min(cur, list().length - 1); draw(); if (on) paint(); });
  $('inbox').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { go(+b.dataset.i); $('inbox').querySelector(`[data-i="${cur}"]`).focus({preventScroll: true}); } });
  $('doChange').onclick = () => decide('change'); $('doKeep').onclick = () => decide('keep'); $('saveList').onclick = save;
  draw();
  return {draw, paint, on: () => on, toggle: next => { on = next; if (!on) globe()?.setWeb(null); }, country: c => { const i = list().findIndex(x => x.country === c); if (i >= 0) go(i); }};
}
