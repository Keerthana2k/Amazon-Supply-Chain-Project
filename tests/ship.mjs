// Checks the simulated shipments against the route records they are drawn from. Run by test_routes.py.
import assert from 'node:assert';
import fs from 'node:fs';
import * as S from '../site/ship.js';
const read = f => JSON.parse(fs.readFileSync(new URL(`../site/data/routes/${f}.json`, import.meta.url)));
const I = read('index'), D = read(I.data_through);
let seen = 0, held = 0;
for (const [i, r] of I.routes.entries()) {
  const air = D.air[i]; if (!air || i % 9) continue;
  const list = S.all(I, r, I.data_through, air, D.goods[r[2]]), flew = new Set([...air[1], ...air[2]].map(x => I.airlines[x[0]][1]));
  for (const s of list) {
    seen++; held += !!s.trouble;
    assert(flew.has(s.airline), 'the airline really flew this route that month');
    assert(s.times.every((t, k) => !k || t >= s.times[k - 1]), s.id + ' scans are in order');
    assert(s.kg > 0 && s.pieces > 0 && s.value > 0 && s.charge >= s.kg);
    const q = S.parse(s.id.toLowerCase().replaceAll('-', ' '));
    assert.deepEqual([q.from, q.to, q.month, q.n], [r[0], r[1], I.data_through, s.n]);
    assert.deepEqual(S.make(I, r, I.data_through, air, D.goods[r[2]], s.n), s);
    assert.equal(S.where(s, s.times[7] + 1, I.places).step, 7);
  }
}
assert(seen > 1000 && held / seen > .05 && held / seen < .15);
for (const bad of ['', 'SIM-ABC', 'SIM-MEMNRT-2613-001', 'memphis']) assert.equal(S.parse(bad), null);
