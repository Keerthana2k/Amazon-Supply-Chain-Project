// Checks the container simulation. Run by test_track.py.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as K from '../site/track.js';
import * as J from '../site/journey.js';

const M = JSON.parse(readFileSync(new URL('../site/data/model.json', import.meta.url)));
let held = 0, all = 0, wide = [0, 0];
for (const l of M.lanes) for (let seed = 1; seed <= 25; seed++) {
  const m = K.makeMonth({levels: M.levels, range: l.range[5], start: seed % 7, days: 30, seed: seed * 977});
  assert(Math.abs(m.daily.reduce((a, b) => a + b) - m.total) < 1e-6 * m.total);
  const start = K.update(m, 0), mid = K.update(m, 10), end = K.update(m, 30);
  assert.equal(end.middle, m.total);
  wide[0] += start.high - start.low; wide[1] += mid.high - mid.low;
  held += mid.low <= m.total && m.total <= mid.high; all++;
}
assert(wide[1] < wide[0] * 0.8, 'ten days of scans should narrow the range');
assert(Math.abs(held / all - 0.8) < 0.07, 'the 80% range should hold about 80% of the time, held ' + held / all);

for (const l of M.lanes) {                      // Every lane must have places to start and finish.
  const m = K.makeMonth({levels: M.levels, range: l.range[5], start: 2, days: 30, seed: 5});
  const trips = K.makeTrips(m, {code: l.code, gateways: l.gateways, arrives: l.arrives, places: M.places, seed: 5});
  assert.equal(trips.length, 240);
  for (const c of trips) {
    assert(c.route.flat().every(Number.isFinite) && c.plan.every((t, i) => !i || t > c.plan[i - 1]), l.code);
    for (let t = c.plan[0]; t < c.plan[7]; t += 7) { const w = K.locate(c, t); assert(w && (w.at || w.u >= 0 && w.u <= 1)); }
  }
  const hold = {code: trips[60].via, from: trips[60].plan[4] - 1, to: trips[60].plan[4] + 71}, s = K.times(trips[60], hold);
  assert(s[4] >= hold.to && s[4] < hold.to + 12 && s[3] === trips[60].plan[3] && s[7] > trips[60].plan[7]);
  assert.equal(K.locate(trips[60], hold.to - 1, hold).step, 3);
  for (const [c, h] of [[trips[60], hold], ...trips.slice(0, 40).map(c => [c, null])]) {          // Scans stay in order, and agree with the container's own times.
    const at = K.times(c, h), log = J.scans(c, 1, {code: l.code, port: 'A', land: 'B', hold: h, km: 5000});
    assert(log.length >= 28 && log.every((q, i) => Number.isFinite(q.t) && (!i || q.t >= log[i - 1].t && q.stage >= log[i - 1].stage) && !/NaN|undefined/.test(q.note + q.why)), l.code);
    assert.equal(log.some(q => q.name.startsWith('Held')), !!h);
    assert.equal(log.at(-1).t, at[7]); assert.equal(log.find(q => q.name === 'Took off').t, at[4]);
    const f = J.flight(c, at[4]), first = J.promise(trips, c, log[0].t, h), near = J.promise(trips, c, log.at(-2).t, h);
    assert(f.spot >= 1 && f.spot <= f.used && f.used <= J.DECK && near.high - near.low < first.high - first.low);
    assert(c.tonnes * 1000 + J.BOX.empty < J.BOX.limit);
  }
  const e = K.arrival(trips, trips[200], trips[200].plan[4] + 1); assert(e.from > 12 && e.low < e.high);
}
assert.deepEqual(K.act({low: 110, high: 130}, 100), {buy: 10, release: 0});
assert.deepEqual(K.act({low: 80, high: 95}, 100), {buy: 0, release: 5});
const o = K.replay({levels: M.levels, range: M.lanes[0].range[5], start: 2, days: 30, booked: M.lanes[0].range[5][4], seed: 1});
assert(o.buy > o.release && o.buy + o.release <= o.runs && o.day > 0 && o.day < 30);
console.log('ok', (held / all).toFixed(3));
