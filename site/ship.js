// Simulated single shipments for the Routes view. No company publishes its shipments, so every one here is made up.
// What is real: the route, the month, the airlines and aircraft that flew it, and the mix of goods flown to that country. The rest is drawn at random around those facts.
// Every shipment is worked out from its own number, so the same number always gives the same shipment and nothing needs to be stored.
import {random, km, US} from './track.js';

export const STEPS = ['Booked', 'Picked up', 'Reached the airport', 'Screened and loaded', 'Took off', 'Landed', 'Cleared customs', 'Delivered'];
const HOUR = 36e5, MOST = 60;
// For each group of goods, in the order of the data: assumed dollars a kilogram, handling, and examples.
const KINDS = [[1500, 'Anti-static packing', ['processor chips', 'memory chips', 'power chips']], [250, 'Lithium batteries (ELI)', ['rack servers', 'laptops', 'storage systems']], [300, 'Anti-static packing', ['graphics cards', 'circuit boards', 'server cooling units']],
  [200, 'Lithium batteries (ELI)', ['smartphones', 'network routers', 'base station radios']], [400, 'Shock sensors, keep upright', ['etching machine modules', 'wafer handling robots', 'vacuum chambers']], [500, 'Heavy cargo (HEA)', ['turbine blades', 'an overhauled jet engine', 'fuel nozzles']],
  [300, 'Urgent: aircraft on ground', ['landing gear parts', 'flight control units', 'cabin panels']], [60, 'Heavy cargo (HEA)', ['hydraulic pumps', 'oilfield valves', 'packaging machines']], [70, 'General cargo', ['electric motors', 'cable sets', 'battery chargers']],
  [150, 'General cargo', ['catheters', 'surgical instruments', 'patient monitors']], [200, 'Fragile', ['lab analyzers', 'optical sensors', 'microscope lenses']], [3000, 'Keep at 2 to 8°C (COL)', ['vaccines', 'antibody medicines', 'blood plasma products']],
  [600, 'Keep at 15 to 25°C (CRT)', ['insulin pens', 'cancer medicines', 'eye drops']], [60, 'Dangerous goods check', ['lab reagents', 'specialty solvents', 'catalysts']], [25, 'General cargo', ['medical tubing', 'plastic film', 'molded fittings']],
  [30, 'Heavy cargo (HEA)', ['pipe fittings', 'fasteners', 'drilling tools']], [25, 'General cargo', ['brake parts', 'gearboxes', 'car electronics']], [40, 'General cargo', ['running shoes and shirts', 'jackets', 'jeans']], [25, 'General cargo', ['board games', 'golf clubs', 'game consoles']],
  [35, 'Flammable goods check', ['face creams', 'perfume', 'hair products']], [15, 'Perishable (PER)', ['live lobsters', 'fresh salmon', 'king crab']], [5, 'Perishable (PER)', ['cherries', 'strawberries', 'almonds']], [1000, 'Fragile, climate controlled', ['paintings', 'museum loans', 'sculptures']], [20000, 'Valuable cargo (VAL), under guard', ['gold bars', 'diamond jewelry', 'watches']]];
const TROUBLE = [['Missed its flight', 'The truck arrived after the cutoff, so the shipment took a later flight.', 4, 14, 30], ['Held in customs', 'Customs asked for a corrected invoice.', 6, 20, 70], ['Left behind', 'The flight was full, so the shipment was moved to the next one.', 4, 20, 48]];

const hash = s => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
const normal = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const choose = (r, list, weight) => { const sum = list.reduce((s, x) => s + weight(x), 0); let u = r() * sum; return list.find(x => (u -= weight(x)) <= 0) ?? list.at(-1); };
export const idOf = ([from, to], month, n) => `SIM-${from}${to}-${month.slice(2, 4)}${month.slice(5)}-${String(n).padStart(3, '0')}`;
// Read a number typed by a person. Dashes and capitals do not matter.
export function parse(text) {
  const q = /^SIM([A-Z]{3})([A-Z]{3})(\d\d)(0[1-9]|1[0-2])(\d{1,3})$/.exec(text.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  return q && {from: q[1], to: q[2], month: `20${q[3]}-${q[4]}`, n: +q[5]};
}
// How many shipments are made up for a route in a month: more on busy routes, at most sixty.
export const count = tonnes => tonnes > 0 ? Math.min(MOST, Math.max(3, Math.round(tonnes / 1.5))) : 0;

// route: an entry of index.routes. air: that route's month, [mail, [[airline, tonnes]], [[airline, aircraft, freighter, flights, tonnes, space, hours]]]. goods: dollars flown to the country, by group.
export function make(index, route, month, air, goods, n) {
  const id = idOf(route, month, n), r = random(hash(id)), [from, to, , far] = route, P = index.places, a = P[from], b = P[to];
  const g = choose(r, KINDS.map((k, i) => i), i => (goods?.[i] || (goods ? 0 : 1)) / KINDS[i][0] + 1e-9), [dollars, handling, items] = KINDS[g];
  const direct = air[2].reduce((s, x) => s + x[4], 0) / air[1].reduce((s, x) => s + x[1], 0);        // The rest stopped on the way.
  const leg = r() < direct ? choose(r, air[2], x => x[4]) : null, airline = leg ? leg[0] : choose(r, air[1], x => x[1])[0];
  const kg = Math.round(Math.min(9000, Math.max(30, 650 * Math.exp(1.0 * normal(r)))) * (g === 23 ? .05 : g === 11 ? .4 : 1)), volume = +(kg / (90 + 190 * r())).toFixed(1), pieces = Math.max(1, Math.round(kg / (g === 5 ? 700 : 60 + 240 * r())));
  const near = Object.keys(US).filter(c => km(US[c], a) < 450).sort((x, y) => km(US[x], a) - km(US[y], a)).slice(0, 4), city = near.length ? choose(r, near, x => 1 / (near.indexOf(x) + 1)) : a[2], door = near.length ? US[city] : a.slice(0, 2);
  const [y, m] = month.split('-').map(Number), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), start = Date.UTC(y, m - 1, 1), fly = leg?.[6] || (far || km(a, b)) / 850 + .4;
  const t = []; t[4] = start + Math.floor(r() * days * 24 * 60) * 6e4;
  t[3] = t[4] - (2 + 3 * r()) * HOUR; t[2] = t[3] - (4 + 10 * r()) * HOUR; t[1] = t[2] - (1 + km(door, a) / 65 + 2 * r()) * HOUR; t[0] = t[1] - (20 + 90 * r()) * HOUR;
  t[5] = t[4] + (fly + (leg ? 0 : 9 + 6 * r())) * HOUR; t[6] = t[5] + (3 + 6 * Math.exp(.6 * normal(r))) * HOUR; t[7] = t[6] + (3 + 14 * r()) * HOUR;
  const promised = t[7] + 8 * HOUR, bad = r() < .1 ? TROUBLE[Math.floor(r() * 3)] : null;
  if (bad) { const wait = (bad[3] + (bad[4] - bad[3]) * r()) * HOUR; for (let i = bad[2]; i < 8; i++) t[i] += wait; }
  const value = Math.round(kg * dollars * Math.exp(.35 * normal(r)));
  return {id, n, route, month, group: g, goods: index.goods[g], item: items[Math.floor(r() * 3)], handling, kg, volume, charge: Math.round(Math.max(kg, volume * 1000 / 6)), pieces, value, filing: value > 2500,
    airline: index.airlines[airline][1], aircraft: leg ? index.aircraft[leg[1]] : null, freighter: !!leg?.[2], city, door, times: t.map(x => Math.round(x / 6e4) * 6e4), promised, late: Math.max(0, t[7] - promised), trouble: bad && {name: bad[0], why: bad[1], step: bad[2]}};
}
export const all = (index, route, month, air, goods) => Array.from({length: count(air[1].reduce((s, x) => s + x[1], 0))}, (_, i) => make(index, route, month, air, goods, i + 1));

// Where it is at a moment. The globe draws this.
export function where(s, at, places) {
  const step = Math.max(0, s.times.filter(x => x <= at).length - 1), a = places[s.route[0]].slice(0, 2), b = places[s.route[1]].slice(0, 2), u = step < 7 ? (at - s.times[step]) / (s.times[step + 1] - s.times[step] || 1) : 1;
  return {step, ...(step < 1 ? {at: s.door} : step < 2 ? {road: [s.door, a], u} : step < 4 ? {at: a} : step < 5 ? {via: 'ship', u} : {at: b})};
}
