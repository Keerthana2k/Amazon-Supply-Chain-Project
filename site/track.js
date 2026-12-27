// A simulated month of container tracking on one lane. Nothing here is real cargo.
// The month's total is drawn from the AI's own range. Routes, airports and distances are real places.
// Times are in hours since the month began.

export const STEPS = ['Packed at the warehouse', 'Left by truck', 'Reached the airport', 'Screened and in container', 'Took off', 'Landed', 'Cleared customs', 'Delivered'];
const SPREAD = 0.15, DAILY = 0.2, WEEK = [0.75, 1.1, 1.1, 1.1, 1.05, 1.05, 0.85];      // Assumed: early or late months, daily noise, Sunday to Saturday.
export const US = {'New York': [40.71, -74.01], Philadelphia: [39.95, -75.17], Boston: [42.36, -71.06], Baltimore: [39.29, -76.61], Pittsburgh: [40.44, -80], Charlotte: [35.23, -80.84],
  Atlanta: [33.75, -84.39], Nashville: [36.16, -86.78], Memphis: [35.15, -90.05], Louisville: [38.25, -85.76], Columbus: [39.96, -83], Indianapolis: [39.77, -86.16], Chicago: [41.88, -87.63],
  Detroit: [42.33, -83.05], Milwaukee: [43.04, -87.91], 'St. Louis': [38.63, -90.2], 'Kansas City': [39.1, -94.58], Omaha: [41.26, -95.93], Minneapolis: [44.98, -93.27], 'Sioux Falls': [43.55, -96.73],
  Dallas: [32.78, -96.8], Houston: [29.76, -95.37], 'San Antonio': [29.42, -98.49], 'Oklahoma City': [35.47, -97.52], Phoenix: [33.45, -112.07], 'Las Vegas': [36.17, -115.14], 'Los Angeles': [34.05, -118.24],
  Fresno: [36.74, -119.79], Sacramento: [38.58, -121.49], 'San Francisco': [37.77, -122.42], Seattle: [47.61, -122.33], Portland: [45.52, -122.68], Spokane: [47.66, -117.43],
  Miami: [25.76, -80.19], Orlando: [28.54, -81.38], Tampa: [27.95, -82.46], Anchorage: [61.22, -149.9], Honolulu: [21.31, -157.86], 'San Juan': [18.47, -66.11]};
const ABROAD = {DE: {Cologne: [50.94, 6.96], Munich: [48.14, 11.58], Leipzig: [51.34, 12.37]}, GB: {London: [51.51, -0.13], Birmingham: [52.49, -1.89], Manchester: [53.48, -2.24]}, KR: {Seoul: [37.57, 126.98], Daejeon: [36.35, 127.38], Busan: [35.18, 129.08]},
  CN: {Shanghai: [31.23, 121.47], Hangzhou: [30.27, 120.16], Nanjing: [32.06, 118.8]}, JP: {Tokyo: [35.68, 139.69], Nagoya: [35.18, 136.91], Osaka: [34.69, 135.5]}, TW: {Taipei: [25.03, 121.57], Taichung: [24.15, 120.67], Kaohsiung: [22.63, 120.3]},
  BR: {'São Paulo': [-23.55, -46.63], Campinas: [-22.91, -47.06], Curitiba: [-25.43, -49.27]}, MX: {'Mexico City': [19.43, -99.13], Puebla: [19.04, -98.21], Guadalajara: [20.66, -103.35]}, CA: {Toronto: [43.65, -79.38], Ottawa: [45.42, -75.7], Montreal: [45.5, -73.57]},
  CO: {'Bogotá': [4.71, -74.07], 'Medellín': [6.24, -75.58], Cali: [3.45, -76.53]}, FR: {Paris: [48.86, 2.35], Lille: [50.63, 3.06], Lyon: [45.76, 4.84]}, NL: {Amsterdam: [52.37, 4.9], Rotterdam: [51.92, 4.48], Eindhoven: [51.44, 5.47]},
  TR: {Istanbul: [41.01, 28.98], Bursa: [40.18, 29.07], Ankara: [39.93, 32.86]}, HK: {Kowloon: [22.32, 114.17], 'Sha Tin': [22.38, 114.19]}, BE: {Brussels: [50.85, 4.35], Antwerp: [51.22, 4.4], 'Liège': [50.63, 5.57]},
  AE: {Dubai: [25.2, 55.27], 'Abu Dhabi': [24.45, 54.38], Sharjah: [25.35, 55.42]}, AU: {Sydney: [-33.87, 151.21], Newcastle: [-32.93, 151.78], Canberra: [-35.28, 149.13]}, PE: {Lima: [-12.05, -77.04], Ica: [-14.07, -75.73], Trujillo: [-8.11, -79.03]}};
const GOODS = {Clothing: ['running shoes', 'a rain jacket'], Electronics: ['wireless earbuds', 'a phone case'], Beauty: ['a hair dryer', 'face cream'], Toys: ['a puzzle', 'a toy train'], Home: ['a coffee grinder', 'a desk lamp'], Books: ['a cookbook', 'a travel guide']};

export function random(seed) {
  let s = seed >>> 0;
  return () => { s = s + 0x6d2b79f5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
export const km = ([a, b], [c, d]) => { const r = Math.PI / 180, h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

// Read a value from the AI's range. Beyond its ends the last slope carries on.
export function quantile(levels, q, u) {
  let i = levels.findIndex(l => l >= u);
  i = i < 1 ? (i === 0 ? 1 : levels.length - 1) : i;
  return Math.max(q[0] * 0.3, q[i - 1] + (q[i] - q[i - 1]) * (u - levels[i - 1]) / (levels[i] - levels[i - 1]));
}
const cut = (sorted, p) => sorted[Math.max(0, Math.min(sorted.length - 1, Math.round(p * (sorted.length - 1))))];

// One month: the hidden total, and how much of it is scanned each day.
export function makeMonth({levels, range, start, days, seed}) {
  const r = random(seed), total = quantile(levels, range, 0.02 + 0.96 * r()), early = Math.exp(SPREAD * normal(r));
  const week = Array.from({length: days}, (_, i) => WEEK[(start + i) % 7]), sum = week.reduce((a, b) => a + b);
  let c = 0;
  const usual = week.map(w => (c += w / sum));                                          // Share of a normal month scanned by each day.
  const daily = usual.map((u, i) => (u ** early - (i ? usual[i - 1] ** early : 0)) * Math.exp(DAILY * normal(r))), all = daily.reduce((a, b) => a + b);
  return {levels, range, days, usual, total, daily: daily.map(d => d / all * total)};
}

// The range after some days of scans. Each possible total is weighed by how well it explains the cargo seen so far.
export function update(m, day) {
  const guess = Array.from({length: 200}, (_, i) => quantile(m.levels, m.range, (i + 0.5) / 200));
  const seen = m.daily.slice(0, day).reduce((a, b) => a + b, 0), pick = (w, p) => { let s = 0; for (let i = 0; i < w.length; i++) if ((s += w[i]) >= p) return guess[i]; return guess.at(-1); };
  if (day >= m.days) return {day, seen, low: m.total, middle: m.total, high: m.total};
  let w = guess.map(() => 1 / guess.length);
  if (day > 0) {
    const share = m.usual[day - 1], pace = seen / share, wide = Math.hypot(SPREAD * Math.log(share), DAILY * Math.sqrt(1 / day - 1 / m.days));
    w = guess.map(g => -(((Math.log(pace) - Math.log(g)) / wide) ** 2) / 2);
    const top = Math.max(...w); w = w.map(x => Math.exp(x - top));
    const s = w.reduce((a, b) => a + b); w = w.map(x => x / s);
  }
  return {day, seen, low: pick(w, 0.1), middle: pick(w, 0.5), high: pick(w, 0.9)};
}

// What a planner could do about it: buy only space that is very likely needed, release only space that is very likely spare.
export const act = (u, booked) => ({buy: Math.max(0, u.low - booked), release: Math.max(0, booked - u.high)});

// The sample of containers we draw. Every one has a route, contents and eight scans.
export function makeTrips(m, {code, gateways, arrives, places, seed, count = 240}) {
  const r = random(seed + 1), pick = (list, weights) => { let u = r() * weights.reduce((a, b) => a + b); return list[Math.max(0, weights.findIndex(w => (u -= w) <= 0))]; };
  const ports = Object.keys(gateways).filter(a => places[a]).slice(0, 6), to = Object.keys(ABROAD[code]), days = m.daily.map((_, i) => i);
  const near = Object.fromEntries(ports.map(a => [a, Object.keys(US).filter(c => km(US[c], places[a].at) < 800).sort((x, y) => km(US[x], places[a].at) - km(US[y], places[a].at)).slice(0, 4)]));
  return Array.from({length: count}, () => (pick(days, m.daily) + 0.2 + 0.6 * r()) * 24).sort((a, b) => a - b).map((packed, i) => {
    const via = pick(ports, ports.map(a => gateways[a])), from = pick(near[via], near[via].map((_, k) => 1 / (k + 1))), city = pick(to, to.map((_, k) => 1 / (k + 1)));
    const a = US[from], p = places[via].at, q = places[arrives].at, b = ABROAD[code][city], t = [packed];
    t[1] = t[0] + 3 + 7 * r(); t[2] = t[1] + 1 + km(a, p) / 65; t[3] = t[2] + 4 + 7 * r();
    const wave = ports.indexOf(via) * 1.7; t[4] = wave + Math.ceil((t[3] + 1 - wave) / 12) * 12;
    t[5] = t[4] + 0.7 + km(p, q) / 850; t[6] = t[5] + 6 * Math.exp(0.6 * normal(r)) + 3 + (r() < 0.08 ? 30 : 0); t[7] = t[6] + 3 + 9 * r() + km(q, b) / 60;
    const tonnes = 1.2 + 0.8 * r(), parcels = Math.round(tonnes * 1000 / 2.4), mix = Object.keys(GOODS).map(g => [g, 0.3 + r()]), all = mix.reduce((s, x) => s + x[1], 0), kind = pick(Object.keys(GOODS), mix.map(x => x[1]));
    return {id: 'DEMO-' + String(101 + i), via, from, city, route: [a, p, q, b], plan: t, tonnes, parcels, mix: mix.map(([g, w]) => [g, Math.round(w / all * parcels)]).sort((x, y) => y[1] - x[1]),
      sample: {number: 1 + Math.floor(r() * parcels), item: GOODS[kind][Math.floor(r() * 2)]}, missing: r() < 0.05 ? (r() < 0.5 ? 2 : 5) : -1, wave};
  });
}

// Scan times once an airport closure is applied. Held containers take the first flight after it reopens.
export function times(c, hold) {
  if (!hold || c.via !== hold.code || c.plan[4] < hold.from || c.plan[4] >= hold.to) return c.plan;
  const wait = c.wave + Math.ceil((hold.to - c.wave) / 12) * 12 - c.plan[4];
  return c.plan.map((t, i) => i < 4 ? t : t + wait);
}

// Where a container is, and what its scans say. Null when it has not started or was delivered over six hours ago.
export function locate(c, t, hold) {
  const s = times(c, hold), [a, p, q, b] = c.route;
  if (t < s[0] || t > s[7] + 6) return null;
  const step = s.filter(x => x <= t).length - 1, lost = c.missing >= 0 && c.missing === step && t > s[step] + 3, part = Math.min(1, (t - s[step]) / (s[step + 1] - s[step] || 1));
  const spot = step < 1 ? {at: a} : step < 2 ? {road: [a, p], u: part} : step < 4 ? {at: p} : step < 5 ? {via: c.via, u: part, left: s[4]} : step < 6 ? {at: q} : step < 7 ? {road: [q, b], u: part} : {at: b};
  return {...spot, step, lost, late: s[4] - c.plan[4]};
}

// Likely delivery time, learned from containers that have already arrived. Before twelve have, the plan is used.
export function arrival(trips, c, t, hold) {
  const s = times(c, hold), step = s.filter(x => x <= t).length - 1, done = trips.filter(x => x !== c && times(x, hold)[7] <= t);
  if (step >= 7) return {low: s[7], high: s[7], from: done.length};
  const base = step < 4 && s !== c.plan ? 4 : step, left = done.map(x => times(x, hold)).map(x => x[7] - x[base]).sort((x, y) => x - y);
  if (left.length < 12) return {low: s[7] - 12, high: s[7] + 12, from: 0};
  return {low: Math.max(t, s[base] + cut(left, 0.1)), high: Math.max(t + 1, s[base] + cut(left, 0.9)), from: left.length};
}

// Average hours in each stage, over containers delivered so far.
export function stages(trips, t, hold) {
  const done = trips.map(c => times(c, hold)).filter(s => s[7] <= t), mean = (i, j) => done.length ? done.reduce((x, s) => x + s[j] - s[i], 0) / done.length : 0;
  const total = done.map(s => s[7] - s[0]).sort((a, b) => a - b);
  return {count: done.length, parts: [['Packing and truck', mean(0, 2)], ['US airport', mean(2, 4)], ['Flying', mean(4, 5)], ['Customs', mean(5, 6)], ['Delivery', mean(6, 7)]], typical: cut(total, 0.5), slow: cut(total, 0.9)};
}

// Replay many simulated months: how often the scans call for a change, and by which day.
export function replay({levels, range, start, days, booked, seed, runs = 100}) {
  const out = {runs, buy: 0, release: 0, day: 0}, when = [];
  for (let i = 1; i <= runs; i++) {
    const m = makeMonth({levels, range, start, days, seed: seed + i * 7919});
    for (let d = 1; d < days; d++) {
      const a = act(update(m, d), booked), kind = a.buy > booked * 0.01 ? 'buy' : a.release > booked * 0.01 ? 'release' : '';
      if (kind) { out[kind]++; when.push(d); break; }
    }
  }
  out.day = when.sort((a, b) => a - b)[when.length >> 1] || 0;
  return out;
}
