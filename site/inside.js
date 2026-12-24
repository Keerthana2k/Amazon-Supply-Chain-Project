// The step-by-step view: one simulated parcel moving through drawn scenes, with every scan explained.
import * as J from './journey.js';
const $ = i => document.getElementById(i), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const C = {floor: '#151d38', edge: '#2a3354', belt: '#36426b', pod: '#4a63c4', robot: '#e07a3f', steel: '#aab4cf', white: '#dfe5f5', card: '#b58a5c', dark: '#0c1122', glass: '#6f8dff', hero: '#4fe0ae', road: '#1b2340', green: '#2c5a4c'};
const shade = (h, k) => '#' + [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(h.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');

export function createInside({M, num, esc, tip}) {
  const canvas = $('scene'), g = canvas.getContext('2d');
  let now = null, list = [], n = 0, pos = 0, playing = false, last = 0, seen = false, K = 40, cam = 0, ox = 0, oy = 0, W = 0, H = 0, drawn = -1;

  // Flat floor, 24 wide and 10 deep, seen from the front and a little above.
  const at = (x, y, z = 0) => [ox + (x + y * 0.42) * K - cam, oy + (y * 0.5 - z) * K];
  const face = (pts, c, a = 1) => { g.globalAlpha = a; g.fillStyle = c; g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.fill(); g.globalAlpha = 1; };
  const flat = (x, y, w, d, c, a) => face([at(x, y), at(x + w, y), at(x + w, y + d), at(x, y + d)], c, a);
  function box(x, y, z, w, d, h, c, a = 1) {
    face([at(x, y, z), at(x, y + d, z), at(x, y + d, z + h), at(x, y, z + h)], shade(c, .62), a);
    face([at(x, y, z + h), at(x + w, y, z + h), at(x + w, y + d, z + h), at(x, y + d, z + h)], shade(c, 1.12), a);
    face([at(x, y + d, z), at(x + w, y + d, z), at(x + w, y + d, z + h), at(x, y + d, z + h)], shade(c, .84), a);
  }
  const text = (s, x, y, z = 0, c = '#aab4cf') => { const [a, b] = at(x, y, z); g.font = '500 13px "Red Hat Text", sans-serif'; g.textAlign = 'center'; const w = g.measureText(s).width; g.fillStyle = '#080b16b0'; g.beginPath(); g.roundRect(a - w / 2 - 7, b - 14, w + 14, 20, 5); g.fill(); g.fillStyle = c; g.fillText(s, a, b); };
  const sort = parts => parts.sort((a, b) => a[1] - b[1] || b[0] - a[0] || a[2] - b[2]).forEach(p => box(...p));       // Back to front, right to left.
  const belt = (x, y, w) => [x, y - .3, 0, w, .6, .35, C.belt];
  const flowing = (t, from, to, y, gap, speed) => Array.from({length: Math.floor((to - from) / gap)}, (_, i) => [from + ((i * gap + t * speed) % (to - from)), y - .16, .35, .34, .32, .26, C.card]);
  const wheels = (x, y, w) => [[x + .25, y, 0, .35, .15, .3, C.dark], [x + w - .7, y, 0, .35, .15, .3, C.dark]];
  const truck = (x, y) => [[x, y, .3, 4, 1.3, 1.5, C.white], [x + 4.1, y + .05, .3, .95, 1.2, 1.15, C.glass], ...wheels(x, y + 1.3, 4), ...wheels(x + 3.2, y + 1.3, 1.9)];

  // The cut-away container fills with parcels as the flight is built.
  function container(x, y, full, closed) {
    const out = [];
    if (closed) return [[x, y, .15, 2.4, 1.8, 1.9, C.steel]];
    out.push([x, y, .15, 2.4, .08, 1.9, C.steel], [x, y, .1, 2.4, 1.8, .06, C.steel]);
    for (let i = 0; i < Math.round(full * 90); i++) { const lay = Math.floor(i / 18), k = i % 18; out.push([x + .1 + (k % 6) * .37, y + .15 + Math.floor(k / 6) * .5, .18 + lay * .34, .34, .46, .31, i % 7 ? C.card : shade(C.card, 1.2)]); }
    return out;
  }
  // Freighter seen with its roof off: thirty positions in two rows.
  function plane(x, y, z, used, spot) {
    face([at(x + 6.2, y + .9, z), at(x + 4.6, y - 3.4, z), at(x + 3.6, y - 3.4, z), at(x + 3.6, y + .9, z)], shade(C.white, .55));
    box(x - .1, y, z, 11.6, 2.2, .35, C.white);
    face([at(x + 11.5, y, z + .35), at(x + 13.2, y + 1.1, z + .2), at(x + 11.5, y + 2.2, z + .35), at(x + 11.5, y + 2.2, z)], C.white);
    box(x - .5, y + .95, z + .35, 1.3, .2, 1.7, C.glass);
    for (let i = 0; i < J.DECK; i++) { const col = Math.floor(i / 2), row = i % 2, on = i < used; const X = x + 1 + col * .68, Y = y + .2 + row * .95; if (on) box(X, Y, z + .35, .6, .82, .62, i + 1 === spot ? C.hero : C.steel); else flat2(X, Y, z + .36); }
    face([at(x + 6.2, y + 2.2, z + .1), at(x + 4.4, y + 6, z), at(x + 3.4, y + 6, z), at(x + 3.4, y + 2.2, z + .1)], shade(C.white, .72));
  }
  const flat2 = (x, y, z) => face([at(x, y, z), at(x + .6, y, z), at(x + .6, y + .82, z), at(x, y + .82, z)], C.dark, .8);

  const e = () => list[Math.min(list.length - 1, Math.floor(pos))], has = name => list.findIndex(q => q.name === name) <= Math.floor(pos);
  const SCENES = [
    t => {                                                                                                     // Warehouse
      flat(0, 0, 24, 10, C.floor); const parts = [];
      for (let i = 0; i < 28; i++) { const x = .6 + (i % 7) * 1.05, y = 2 + Math.floor(i / 7) * 1.9; if (i === 12 || i === 20) continue; parts.push([x, y, .2, .75, .75, 1.35, C.pod], [x + .1, y + .1, 0, .55, .55, .2, C.robot]); }
      for (let i = 0; i < 3; i++) { const k = (t * .13 + i / 3) % 1, x = 8.6 - 7.6 * Math.abs(2 * k - 1), y = 3.05 + i * 1.9; parts.push([x, y, 0, .55, .55, .2, C.robot]); if (k < .5) parts.push([x - .1, y - .1, .2, .75, .75, 1.35, shade(C.pod, 1.25)]); }
      for (let i = 0; i < 3; i++) parts.push([9.6, 2.2 + i * 2.6, 0, .9, .7, .8, C.steel]);
      parts.push(belt(10.4, 5, 10.2), ...flowing(t, 10.6, 20.2, 5, 1.1, .8));
      for (let i = 0; i < 3; i++) parts.push([12.6 + i * .95, 3.2, 0, .7, .8, .8, C.steel]);
      parts.push([16.1, 4.5, .35, .15, .2, 1.3, C.glass], [16.1, 5.3, .35, .15, .2, 1.3, C.glass], [16.1, 4.5, 1.65, 1, 1, .25, C.glass]);
      for (let i = 0; i < 4; i++) parts.push([19.2 + i * .1, 1.2 + i * 2.1, 0, 1.6, .5, .3, C.belt]);
      parts.push([21.4, 1, .3, 2.3, 1.3, 1.5, C.white], [21.4, 4.4, .3, 2.3, 1.3, 1.5, C.white], [21.4, 7.6, .3, 2.3, 1.3, 1.5, C.white]); sort(parts);
      return [['Orders', 1.9, 1], ['Shelves on robots', 4, 10], ['Pick', 10, 9.4], ['Pack', 13.9, 7], ['Weigh and label', 17, 7], ['Sort', 19.8, 9.6], ['Trucks', 22.6, 9.9]];
    },
    t => {                                                                                                     // Truck
      flat(0, 0, 24, 10, C.green, .55); flat(0, 3.6, 24, 3, C.road); const move = playing || !still ? t * 1.5 : 0, parts = [];
      for (let i = 0; i < 12; i++) flat((i * 2 - move % 2 + 24) % 24, 5.05, 1, .1, C.steel);
      parts.push([.4, .5, 0, 3.6, 1.8, 1.6, C.pod], [20.2, .3, 0, 3.4, 1.8, 1, C.steel], [21.6, .6, 1, .6, .6, 1.6, C.white]);
      for (let i = 0; i < 9; i++) parts.push([5 + i * 1.65, .6 + (i % 3) * .5, 0, .5, .5, .6 + (i * 7 % 5) * .3, shade(C.belt, 1.1)]);
      parts.push(...truck(hero()[0] - 2, 4)); sort(parts);
      return [['Warehouse', 2.4, 3.2], ['Road', 12, 7.6], ['Airport', 22, 3.2]];
    },
    t => {                                                                                                     // US airport
      flat(0, 0, 24, 10, C.floor); flat(17, 0, 7, 10, C.road); const parts = [], p = J.parcel(now.c, n), placed = has('Placed in the container'), closed = has('Container closed'), full = Math.min(.97, now.c.tonnes / 2.05);
      parts.push([.1, 4.4, .3, 1.6, 1.3, 1.5, C.white], [.1, 1.4, .3, 1.6, 1.3, 1.5, C.white], belt(1.8, 5, 9.6), ...flowing(t, 1.9, 11, 5, .9, .7));
      parts.push([4.9, 4.3, .3, 1.5, .25, 1.3, C.glass], [4.9, 5.45, .3, 1.5, .25, 1.3, C.glass], [4.9, 4.3, 1.6, 1.5, 1.4, .25, C.glass]);
      for (let i = 0; i < 4; i++) parts.push([8.2 + i * .75, 2.1, 0, .45, 2.4, .3, C.belt]);
      const loaded = has('Loaded on the aircraft');
      if (!loaded) parts.push(...container(11.6, 4.1, closed ? 1 : placed ? full * p.layer : full * p.layer * .5, closed && Math.floor(pos) > list.findIndex(q => q.name === 'Container closed')));
      parts.push([14.6, 1, .1, 2.2, 1.6, 1.8, C.steel], [14.6, 7.1, 0, 1.8, .9, .7, C.pod], [14.9, 7.3, .7, .5, .12, .5, C.glass]);
      const back = parts.filter(q => q[0] < 17); sort(back); const f = J.flight(now.c, now.s[4]);
      const [px, py] = at(17.2, 3.6), old = [K, ox, oy, cam]; K *= .5; ox = px; oy = py; cam = 0; plane(0, 0, 0, loaded ? f.used : Math.round(f.used * .55), loaded ? f.spot : -1); [K, ox, oy, cam] = old;
      return [['Unload', 1.8, 7.2], ['Screen', 5.8, 7.2], ['Sort', 9, 9.6], ['Build container', 12.8, 7.6], ['Checks', 15.6, 9.6], ['Aircraft', 20.6, 9.6]];
    },
    t => {                                                                                                     // Flight
      flat(0, 0, 24, 10, '#0f2447'); const f = J.flight(now.c, now.s[4]), x = hero()[0];
      for (let i = 0; i < 9; i++) box((i * 3.1 - t * .5 % 27 + 27) % 27 - 2, (i * 37 % 10), .1, 1.6 + i % 3 * .5, .8, .16, C.white, .16);
      flat(0, 0, 2.2, 10, C.green, .7); flat(22, 0, 2, 10, C.green, .7); plane(x - 5.6, 3.6, 1.3 - Math.abs(x - 12) * .1, f.used, f.spot);
      return [[now.port, 1.2, 9.6], ['Container positions, roof removed', 12, 9.8], [now.land, 22.6, 9.6]];
    },
    t => {                                                                                                     // Customs
      flat(0, 0, 24, 10, C.floor); const parts = [...container(.8, 4.1, has('Container opened') ? .35 : .95, false), belt(4, 5, 16), ...flowing(t, 4.2, 19.6, 5, 1.3, .6)];
      parts.push([7.2, 2.6, 0, 1.6, 1, .8, C.steel], [7.4, 2.8, .8, .5, .12, .5, C.glass], [11.7, 2.6, 0, 1.6, 1, .8, C.steel], [11.9, 2.8, .8, .5, .12, .5, C.glass], [14.7, 7.1, 0, 1.8, 1, .7, C.robot]);
      parts.push([18.9, 4.2, .35, .2, .2, 1.4, C.hero], [18.9, 5.7, .35, .2, .2, 1.4, C.hero], [20.6, 4, .3, 2.6, 1.4, 1.5, C.white]); sort(parts);
      return [['Open', 2.4, 7.6], ['Declaration', 8.2, 7.2], ['Taxes', 12.6, 7.2], ['Inspection', 15.7, 9.6], ['Released', 19.4, 7.6]];
    },
    t => {                                                                                                     // Delivery
      flat(0, 0, 24, 10, C.green, .55); flat(0, 4.2, 24, 1.8, C.road); const parts = [[.6, .8, 0, 4.6, 2.4, 1.5, C.pod]], x = Math.max(3, hero()[0]);
      for (let i = 0; i < 9; i++) { const X = 6.6 + i * 1.9; parts.push([X, 1.4, 0, 1.1, 1.2, .8 + i % 3 * .25, shade(C.steel, .75)], ...(X > 17.5 ? [] : [[X + .1, 7.4, 0, 1.1, 1.1, .7 + i % 2 * .3, shade(C.steel, .65)]])); }
      parts.push([19.6, 7, 0, 1.6, 1.5, 1.2, C.hero], [x - .9, 4.5, .25, 1.5, .85, 1, C.white], [x + .6, 4.55, .25, .5, .75, .65, C.glass], ...wheels(x - 1, 5.35, 2.2)); sort(parts);
      return [['Local station', 3.4, 4], ['Route', 12.6, 6.8], ['Customer', 20.6, 9.7]];
    }];

  // Where the parcel is now, gliding between scans of the same stage.
  function hero() {
    const i = Math.floor(pos), a = list[i], b = list[i + 1], k = Math.min(1, (pos - i) / .55), u = k * k * (3 - 2 * k), prev = list[i - 1];
    if (!prev || prev.stage !== a.stage) return a.at;
    return [prev.at[0] + (a.at[0] - prev.at[0]) * u, prev.at[1] + (a.at[1] - prev.at[1]) * u];
  }
  function draw(time) {
    const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = w * d; canvas.height = h * d; }
    if (!list.length || !w) return;
    W = w; H = h; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H);
    K = Math.max(26, W / 28.6); let [x, y] = hero(); const world = 28.2 * K;
    ox = 6; oy = H - 5.15 * K - 8; cam = world <= W ? (W - world) / -2 : Math.max(0, Math.min(world - W, (x + y * .42) * K - W / 2));
    const names = SCENES[e().stage](time / 1000); names.forEach(q => text(...q));
    if (e().stage === 3) { const spot = J.flight(now.c, now.s[4]).spot - 1; x += -4.3 + Math.floor(spot / 2) * .68; y = 4.2 + spot % 2 * .95; }      // Point at the container's own position.
    const [a, b] = at(x, y, e().stage === 1 ? 2.2 : e().stage === 3 ? 2.35 : e().stage === 5 && x > 5 ? 1.7 : .9), p = b - (still ? 0 : Math.sin(time / 260) * 2.5);
    g.fillStyle = C.hero; g.strokeStyle = C.dark; g.lineWidth = 2; g.beginPath(); g.moveTo(a, p); g.lineTo(a - 9, p - 14); g.arc(a, p - 18, 10, Math.PI * .86, Math.PI * .14); g.closePath(); g.stroke(); g.fill();
    g.fillStyle = C.dark; g.fillRect(a - 4.5, p - 23, 9, 8);
  }

  function panel() {
    const i = Math.floor(pos), q = e(), c = now.c, p = J.parcel(c, n), w = J.promise(now.trips, c, q.t, now.hold), first = J.promise(now.trips, c, list[0].t, now.hold), hours = v => v.high - v.low, date = now.date;
    if (i === drawn) return;
    drawn = i;
    const minute = {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'};
    $('insideTitle').textContent = `${q.name}: ${p.item} for ${c.city}`;
    $('insideText').textContent = `Parcel ${p.number} of ${num(c.parcels)} in ${c.id}, on flight ${J.flight(c, now.s[4]).name}. Scan ${i + 1} of ${list.length}, ${date(q.t, minute)} UTC.`;
    $('stages2').innerHTML = J.STAGES.map((s, k) => { const own = list.filter(x => x.stage === k), end = list.find(x => x.stage === k + 1) || own.at(-1), h = end.t - own[0].t; return `<li><button data-go="${list.indexOf(own[0])}"${k === q.stage ? ' aria-current="step"' : ''} class="${k < q.stage || i === list.length - 1 ? 'done' : ''}"><b>${s}</b><span>${h < 10 ? h.toFixed(1) : Math.round(h)} hours</span></button></li>`; }).join('');
    $('note').innerHTML = `<b>${esc(q.name)}</b><span>${esc(q.note)}</span>`;
    $('steps2').innerHTML = list.map((x, k) => x.stage !== q.stage ? '' : `<li><button data-go="${k}" class="${k < i ? 'done' : ''}"${k === i ? ' aria-current="step"' : ''}><em>${date(x.t, {hour: 'numeric', minute: '2-digit'})}</em><span><b>${esc(x.name)}</b>${esc(x.note)}</span></button></li>`).join('');
    $('stageName').textContent = `${J.STAGES[q.stage]}, scan by scan`;
    $('why').innerHTML = `<span class="use u-${q.use}">Updates: ${J.USES[q.use]}</span><p>${esc(q.why)}</p>`;
    $('slide').max = list.length - 1; $('slide').value = i;
    const done = i === list.length - 1;
    $('funnelTitle').textContent = done ? 'Delivered. The guess became a fact' : `Delivery could still vary by ${hours(w) < 48 ? Math.round(hours(w)) + ' hours' : (hours(w) / 24).toFixed(1) + ' days'}`;
    $('funnelText').textContent = done ? `At the order, the range was ${Math.round(hours(first))} hours wide. Most scans removed some doubt.` : `Eight in ten similar trips would arrive between ${date(w.low, {month: 'short', day: 'numeric', hour: 'numeric'})} and ${date(w.high, {month: 'short', day: 'numeric', hour: 'numeric'})}.`;
    funnel(i);
  }
  function funnel(i) {
    const all = list.map(q => J.promise(now.trips, now.c, q.t, now.hold)), svg = $('funnel'), Wd = svg.clientWidth || 420, Hg = 210, left = 52, hi = Math.max(...all.map(a => a.high)), lo = Math.min(...all.map(a => a.low)), pad = (hi - lo) * .06;
    const x = k => left + k / (list.length - 1) * (Wd - left - 8), y = v => 10 + (hi + pad - v) / (hi - lo + 2 * pad) * (Hg - 42), band = (a, b) => all.slice(a, b + 1).map((q, k) => `${k ? 'L' : 'M'}${x(a + k)} ${y(q.high)}`).join('') + all.slice(a, b + 1).map((q, k) => `L${x(a + k)} ${y(q.low)}`).reverse().join('') + 'Z';
    const days = []; const gap = hi - lo < 72 ? 12 : 24; for (let d = Math.ceil(lo / gap) * gap; d <= hi; d += gap) days.push(d);
    const every = Math.ceil(days.length / 5), starts = J.STAGES.map((s, k) => list.findIndex(q => q.stage === k));
    svg.innerHTML = days.filter((_, k) => k % every === 0).map(d => `<line x1="${left}" x2="${Wd}" y1="${y(d)}" y2="${y(d)}" stroke="var(--line)"/><text x="${left - 6}" y="${y(d) + 4}" text-anchor="end">${d % 24 ? 'noon' : now.date(d, {month: 'short', day: 'numeric'})}</text>`).join('')
      + starts.slice(1).map(k => `<line x1="${x(k)}" x2="${x(k)}" y1="6" y2="${Hg - 26}" stroke="var(--line)" stroke-dasharray="2 4"/>`).join('')
      + `<path d="${band(0, list.length - 1)}" fill="#6f8dff" opacity=".13"/>${i ? `<path d="${band(0, i)}" fill="#6f8dff" opacity=".45"/>` : ''}<line x1="${x(i)}" x2="${x(i)}" y1="${y(all[i].high)}" y2="${y(all[i].low)}" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/><text x="${left}" y="${Hg - 6}">First scan</text><text x="${Wd}" y="${Hg - 6}" text-anchor="end">Last scan</text>`;
    svg.onpointermove = ev => { const k = Math.max(0, Math.min(list.length - 1, Math.round((ev.clientX - svg.getBoundingClientRect().left - left) / (Wd - left - 8) * (list.length - 1)))); tip(`${list[k].name}\nLikely ${now.date(all[k].low)} to ${now.date(all[k].high)}`, ev); };
    svg.onpointerleave = () => tip();
  }

  function go(k, play = false) { pos = Math.max(0, Math.min(list.length - 1, k)) + (play ? 0 : .6); if (pos > list.length - 1) pos = list.length - 1 + .6; run(play); drawn = -1; panel(); draw(performance.now()); }
  function run(on) { playing = on; last = 0; $('run').textContent = on ? 'Pause' : Math.floor(pos) >= list.length - 1 ? 'Play again' : 'Play every step'; }
  function frame(time) {
    requestAnimationFrame(frame);
    if (!seen || document.hidden || !list.length || time - (frame.last || 0) < 33) return;
    frame.last = time;
    if (playing) { pos += last ? Math.min(.1, (time - last) / 1000) / 2.4 : 0; last = time; if (pos >= list.length - .4) { pos = list.length - .4; run(false); } panel(); }
    else if (still && draw.done === pos + W) return;
    draw(time); draw.done = pos + W;
  }
  new IntersectionObserver(x => { seen = x[0].isIntersecting; }).observe(canvas); requestAnimationFrame(frame);
  $('run').onclick = () => { if (Math.floor(pos) >= list.length - 1) pos = 0; run(!playing); drawn = -1; panel(); };
  $('prev').onclick = () => go(Math.floor(pos) - 1); $('next').onclick = () => go(Math.floor(pos) + 1);
  $('slide').addEventListener('input', x => go(+x.target.value));
  $('other').onclick = () => { n++; load(); go(0, !still); };
  $('inside').addEventListener('click', x => { const b = x.target.closest('[data-go]'); if (b) { const k = b.dataset.go; go(+k); $('inside').querySelector(`${b.closest('ol') === $('stages2') ? '#stages2' : '#steps2'} [data-go="${k}"]`)?.focus({preventScroll: true}); } });
  function load() { list = J.scans(now.c, n, now); }
  return {
    set(next) {
      const same = now && next.c === now.c && next.hold === now.hold && next.trips === now.trips;
      if (same) return;
      const other = !now || next.c !== now.c; now = next; if (other) { n = 0; pos = 0; } load(); go(Math.min(Math.floor(pos), list.length - 1), other ? false : playing);
    },
    goTo(t, play) { go(Math.max(0, list.filter(q => q.t <= t).length - 1), play); },
    redraw() { drawn = -1; if (now) panel(); }
  };
}
