// One parcel's simulated journey, scan by scan. Pure functions, so the tests can check them.
// The order of steps follows public descriptions of warehouses, air cargo and customs. Times, weights and values are made up.
import {km, random, times} from './track.js';

export const STAGES = ['Warehouse', 'Truck', 'US airport', 'Flight', 'Customs', 'Delivery'];
export const USES = {demand: 'Demand', space: 'Space', date: 'Delivery date', check: 'Safety and rules'};
export const DECK = 30;                                                     // Main-deck positions on the simulated freighter.
export const BOX = {name: 'main-deck container', volume: 17.6, empty: 350, limit: 6804};         // Published figures for the AMA type.
const EU = new Set(['DE', 'FR', 'NL', 'BE']);
const ITEMS = {'running shoes': [0.9, 95, 'Clothing'], 'a rain jacket': [0.6, 70, 'Clothing'], 'wireless earbuds': [0.2, 120, 'Electronics'], 'a phone case': [0.1, 18, 'Electronics'], 'a hair dryer': [0.8, 60, 'Beauty'], 'face cream': [0.2, 24, 'Beauty'],
  'a puzzle': [0.7, 20, 'Toys'], 'a toy train': [1.1, 45, 'Toys'], 'a coffee grinder': [1.6, 80, 'Home'], 'a desk lamp': [1.4, 40, 'Home'], 'a cookbook': [1.2, 35, 'Books'], 'a travel guide': [0.5, 22, 'Books']};

const seedOf = c => [...c.id + c.from + c.city + c.parcels].reduce((h, x) => Math.imul(h ^ x.charCodeAt(0), 16777619), 2166136261) >>> 0;

// Parcel 0 is the sample named on the tracking panel. Others are drawn from the same container.
export function parcel(c, n = 0) {
  const r = random(seedOf(c) + n * 101), names = Object.keys(ITEMS), item = n ? names[Math.floor(r() * names.length)] : c.sample.item, [kg, value, group] = ITEMS[item];
  const number = n ? 1 + Math.floor(r() * c.parcels) : c.sample.number, listed = kg + 0.15 + 0.1 * r();
  return {number, item, group, value: Math.round(value * (0.85 + 0.3 * r())), listed, weighed: listed * (0.985 + 0.03 * r()), order: 3 + 5 * r(), tote: 1000 + Math.floor(r() * 9000), chute: 1 + Math.floor(r() * 40),
    trailer: 1500 + Math.floor(r() * 700), stop: 20 + Math.floor(r() * 80), stops: 120 + Math.floor(r() * 50), layer: Math.max(0.05, Math.min(0.95, number / c.parcels))};
}

// The flight this container is on. Everything on one flight is shared by its containers.
export function flight(c, left) {
  const r = random(Math.round(left * 60) + [...c.via].reduce((a, x) => a * 31 + x.charCodeAt(0), 7)), used = 21 + Math.floor(r() * 9);
  return {name: 'DEMO ' + (400 + Math.floor(r() * 500)), used, spot: 1 + seedOf(c) % used};
}

// Every scan, in order: stage, time in hours, name, place in the drawing, what is recorded, and what it is used for.
export function scans(c, n, {code, port, land, places, hold, km: far}) {
  const s = times(c, hold), p = parcel(c, n), f = flight(c, s[4]), out = [], mid = (a, b, u) => a + (b - a) * u, kg = Math.round(c.tonnes * 1000), full = Math.min(0.97, c.tonnes / 2.05), late = s[4] - c.plan[4];
  const add = (stage, t, name, at, note, use, why) => out.push({stage, t, name, at, note, use, why});
  const o = s[0] - p.order, truck = km(c.route[0], c.route[1]), ready = late > 0 ? c.plan[4] : s[3];
  add(0, o, 'Order placed', [1, 1], `One order for ${p.item}, $${p.value}, going to ${c.city}`, 'demand', 'One more unit of demand for this destination, hours before anything moves.');
  add(0, o + 0.05, 'Route chosen', [3, 1], `Truck to ${port}, flight to ${land}, local delivery in ${c.city}`, 'space', 'Holds a small share of space on a planned flight.');
  add(0, mid(o, s[0], 0.55), 'Shelf brought by robot', [8, 5], `The shelf holding ${p.item} moves to a picking station`, 'date', 'Shows how long the queue inside the warehouse is.');
  add(0, mid(o, s[0], 0.6), 'Picked', [10, 5], `Item scanned into tote ${p.tote}`, 'demand', 'Stock drops by one, so the stock plan knows what to refill.');
  add(0, s[0] - 0.12, 'Packed', [13.5, 5], 'Box size suggested by the system, then taped and given a barcode', 'space', 'Box size, not product size, is what fills an aircraft.');
  add(0, s[0], 'Weighed and labelled', [16.5, 5], `${p.weighed.toFixed(2)} kg measured, ${p.listed.toFixed(2)} kg expected`, 'space', 'Real weight replaces the guess in the space forecast.');
  add(0, s[0] + 0.15, 'Sorted to a truck', [20, 5], `Chute ${p.chute}, for the ${port} trailer`, 'date', 'Confirms the parcel made the planned truck.');
  add(1, s[1] - 0.2, 'Loaded on the trailer', [2, 5], `${p.trailer.toLocaleString('en-US')} parcels on board, door sealed`, 'space', 'First firm count of what will arrive at the airport tonight.');
  add(1, s[1], 'Truck left', [4, 5], `${Math.round(truck)} km to drive`, 'date', 'Starts the clock for the airport arrival.');
  add(1, mid(s[1], s[2], 0.5), 'GPS position', [11, 5], `${Math.round(truck * 0.45)} km left, about ${Math.round((s[2] - mid(s[1], s[2], 0.5)) * 60)} minutes away with the gate queue`, 'date', 'Traffic shows up here first, while there is still time to react.');
  add(1, s[2], 'Reached the airport', [20.5, 5], `Checked in at ${port}`, 'date', 'Compared with the flight cutoff. Late trucks are moved to the next flight.');
  add(2, mid(s[2], s[3], 0.2), 'Unloaded', [2, 5], 'Scanned off the trailer', 'space', 'Matches what left the warehouse, so a missing parcel is found now.');
  add(2, mid(s[2], s[3], 0.45), 'Security screening', [5.5, 5], 'Parcel screened on its own, as US rules require for freighters going abroad', 'check', 'Unscreened cargo cannot fly.');
  add(2, mid(s[2], s[3], 0.65), 'Sorted by flight', [9, 5], `Sent to the ${land} container line`, 'space', 'Shows how many containers this flight will need.');
  add(2, mid(s[2], s[3], 0.65 + 0.3 * p.layer), 'Placed in the container', [12.6, 5], `Parcel ${p.number} of ${c.parcels}, into ${c.id}`, 'space', `The container is ${Math.round(full * p.layer * 100)}% full at this point.`);
  add(2, s[3], 'Container closed', [12.6, 5], `${(kg + BOX.empty).toLocaleString('en-US')} kg with contents, limit ${BOX.limit.toLocaleString('en-US')} kg. ${Math.round(full * 100)}% of its ${BOX.volume} cubic metres used`, 'space', 'Online orders are light and bulky. Space runs out long before weight does.');
  if (late > 0) add(2, c.plan[4], 'Held: airport closed', [15.5, 7.5], `Waits ${Math.round(late)} hours for the next open flight`, 'date', 'Every parcel inside gets a new delivery date at once.');
  add(2, mid(ready, s[4], 0.3), 'Export record', [15.5, 7.5], 'Goods under $2,500 per product code, so no US export filing is needed', 'check', 'Above that value, a filing is due at least two hours before departure.');
  add(2, mid(ready, s[4], 0.5), EU.has(code) ? 'EU security data cleared' : 'Customs data sent ahead', [15.5, 7.5], EU.has(code) ? 'Parcel details sent before loading. Answer: free to load' : 'Parcel details sent to customs before arrival', 'check', EU.has(code) ? 'The EU can answer "do not load". Then this parcel is taken out.' : 'Lets customs decide early which parcels to inspect.');
  add(2, mid(ready, s[4], 0.85), 'Loaded on the aircraft', [20, 4], `Flight ${f.name}, position ${f.spot} of ${DECK}`, 'space', `${f.used} of ${DECK} positions are used. Empty ones were paid for and wasted.`);
  add(3, s[4], 'Took off', [4, 5], `${Math.round(far).toLocaleString('en-US')} km to ${land}`, 'date', 'Most of the uncertainty is gone once the aircraft has left.');
  add(3, mid(s[4], s[5], 0.5), 'Position report', [12, 5], `Halfway, about ${Math.round((s[5] - s[4]) / 2 * 60)} minutes to go`, 'date', 'Wind can change arrival by many minutes. Ground crews plan from this.');
  add(3, s[5], 'Landed', [20, 5], land, 'date', 'Flight time is saved to improve the next estimate.');
  add(4, mid(s[5], s[6], 0.15), 'Container opened', [3.5, 5], `${c.parcels} parcels scanned out`, 'space', 'The empty container joins the pool for the flight back.');
  add(4, mid(s[5], s[6], 0.35), 'Customs declaration', [8, 5], `${p.group}, value $${p.value}, made for ${c.city}`, 'check', 'Wrong product codes cause many delays, so they are checked early.');
  add(4, mid(s[5], s[6], 0.6), 'Taxes and duty', [12.5, 5], 'Calculated and paid for the customer', 'check', 'A change in duty changes what people order. The forecast needs to know.');
  if (s[6] - s[5] > 24) add(4, mid(s[5], s[6], 0.75), 'Picked for inspection', [15.5, 7.5], `${Math.round(s[6] - s[5])} hours in customs instead of the usual ten or so`, 'date', 'The slow tail. This is why the page gives a range of dates.');
  add(4, s[6], 'Released', [19.5, 5], 'Free to enter the country', 'date', 'After this scan the delivery date is nearly certain.');
  add(5, mid(s[6], s[7], 0.3), 'Reached the local station', [4, 5], `Near ${c.city}`, 'date', 'Tells the station how many drivers it needs tomorrow.');
  add(5, mid(s[6], s[7], 0.55), 'Put on a route', [6, 5], `Stop ${p.stop} of ${p.stops}`, 'date', 'Sets the time window the customer sees.');
  add(5, mid(s[6], s[7], 0.92), 'Driver nearby', [14.5, 5], 'Four stops away, shown on a map', 'date', 'From here the van\'s GPS gives a time to the minute.');
  add(5, s[7], 'Delivered', [20, 5], `${((s[7] - o) / 24).toFixed(1)} days after the order`, 'demand', 'Every step time is saved. Tomorrow\'s forecasts start from these.');
  return out.sort((a, b) => a.t - b.t);
}

// Likely delivery time as seen from one scan, learned from the other trips on this lane.
// Only trips that had also waited this long in the current stage are compared.
export function promise(trips, c, t, hold) {
  const s = times(c, hold), step = Math.max(0, s.filter(x => x <= t + 1e-9).length - 1);
  if (step >= 7) return {low: s[7], high: s[7]};
  const all = trips.filter(x => x !== c).map(x => x.plan), cut = (left, p) => left.sort((a, b) => a - b)[Math.round(p * (left.length - 1))];
  if (step === 3 && s !== c.plan) { const after = all.map(x => x[7] - x[4]); return {low: s[4] + cut(after, 0.1), high: s[4] + cut(after, 0.9)}; }        // Held, with the next flight known.
  const wait = t - s[step], like = all.filter(x => x[step + 1] - x[step] > wait), left = (like.length >= 40 ? like : all).map(x => Math.max(0, x[7] - x[step] - wait));
  return {low: t + cut(left, 0.1), high: t + cut(left, 0.9)};
}
