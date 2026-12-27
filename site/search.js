// Turns a typed search, such as "chips to taiwan in june", into airports, countries, airlines, goods and a month.
export const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const ALSO = {US: ['usa'], GB: ['uk', 'britain', 'england'], KR: ['korea'], AE: ['uae', 'emirates'], TR: ['turkey'], NL: ['holland'], CZ: ['czech republic']};      // Other names people type.
const WORDS = [['semiconductor', 'microchip', 'processor'], ['laptop', 'server'], ['graphics card', 'gpu'], ['smartphone', 'cell phone', 'router'], ['wafer', 'semiconductor machine'], ['turbine'], ['plane parts', 'aerospace'], ['pump', 'valve'], ['battery', 'cable', 'motor'], ['surgical', 'catheter'], ['sensor', 'lab equipment', 'optical'], ['vaccine', 'blood', 'antibody'], ['medicine', 'pharma', 'drugs', 'insulin'], ['reagent', 'solvent'], ['plastic'], ['fastener', 'pipe'], ['car', 'auto parts', 'automotive'], ['shoes', 'apparel', 'fashion'], ['game', 'toy'], ['cosmetics', 'perfume'], ['salmon', 'lobster', 'crab', 'seafood'], ['cherry', 'cherries', 'strawberries', 'almond', 'fruit'], ['painting', 'art'], ['jewelry', 'jewellery', 'diamond', 'gold']];
const SKIP = new Set('to from in the a an of for and by on at with shipment shipments route routes flight flights cargo flown air month airline airport carrying'.split(' '));

export function createReader(index, country) {
  const R = index.routes, A = index.places;
  const E = [];                                                 // Everything a word can mean: {kind, value, text, names}.
  for (const c of new Set(R.map(r => r[2]))) E.push({kind: 'country', value: c, text: country(c), names: [country(c), ...(ALSO[c] || [])].map(plain)});
  for (const a in A) E.push({kind: 'place', value: a, text: `${A[a][2]} (${a})`, names: [a, A[a][2], A[a][3]].map(plain)});
  index.airlines.forEach(([, n], i) => E.push({kind: 'airline', value: i, text: n, names: [plain(n)]}));
  index.goods.forEach((n, i) => E.push({kind: 'goods', value: i, text: n, names: [plain(n), ...WORDS[i]]}));
  return text => {
    const q = plain(text).split(' ').filter(Boolean), found = {}, lost = []; let i = 0;
    while (i < q.length) {
      const y = /^(20\d\d) (\d\d?)$/.exec(q.slice(i, i + 2).join(' ')), name = q[i].length > 2 ? MONTHS.findIndex(x => x.startsWith(q[i])) : -1;
      if (y) { found.month = `${y[1]}-${y[2].padStart(2, '0')}`; i += 2; continue; }
      if (name >= 0 && !(q[i] === 'mar' && q.length === 1)) { const yr = /^20\d\d$/.test(q[i + 1] || '') ? q[i + 1] : null, mm = String(name + 1).padStart(2, '0'); found.month = yr ? `${yr}-${mm}` : [...index.months].reverse().find(x => x.endsWith(mm)); i += yr ? 2 : 1; continue; }
      let hit = null;
      for (let n = Math.min(4, q.length - i); n && !hit; n--) {
        const g = q.slice(i, i + n).join(' '); if (n === 1 && SKIP.has(g)) break; if (g.length < 2) continue;
        const score = e => Math.max(...e.names.map((x, j) => x === g ? 5 - (j ? .5 : 0) : g.length > 2 && x.startsWith(g + ' ') ? 3.5 : g.length > 2 && x.startsWith(g) ? 3 : g.length > 3 && (' ' + x).includes(' ' + g) ? 2 : n === 1 && x.length > 3 && g.startsWith(x) ? 2 : 0));
        const all = E.map(e => [e, score(e)]).filter(x => x[1]); if (!all.length) continue;
        const top = Math.max(...all.map(x => x[1])), kind = ['country', 'place', 'goods', 'airline'].find(k => all.some(x => x[0].kind === k && x[1] === top));
        hit = {kind, all: all.filter(x => x[0].kind === kind && x[1] >= Math.min(top, 3)).map(x => x[0]), n};
        if (hit.kind === 'place' && top === 5 && g.length === 3) hit.all = all.filter(x => x[0].value === g.toUpperCase()).map(x => x[0]);
      }
      if (!hit) { if (!SKIP.has(q[i])) lost.push(q[i]); i++; continue; }
      if (hit.kind === 'place') { const us = hit.all.filter(e => R.some(r => r[0] === e.value)), out = hit.all.filter(e => R.some(r => r[1] === e.value)); if (us.length && !(found.from && out.length)) found.from = us; else found.to = out; }
      else found[hit.kind] = [...(found[hit.kind] || []), ...hit.all];
      i += hit.n;
    }
    return {...found, lost};
  };
}
