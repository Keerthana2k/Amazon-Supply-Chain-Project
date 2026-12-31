// The control tower's two 3D scenes.
// 1. Data arriving: every report leaves its airport at the time it describes and lands in the database at the time it really came in.
// 2. Cargo in 3D: months of official cargo as blocks, and the forecast as a see-through block from low to high.
import * as T from './vendor/three.module.min.js';
import {place, sun} from './globe.js';

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BLUE = new T.Color('#6cb1ff'), PINK = new T.Color('#ff3da8'), LOW = new T.Color('#3d5a8a'), HIGH = new T.Color('#d6e6ff');
export const LATE = 15, SILENT = 120;            // Minutes.

export function createTower(box, {onHover}) {
  const canvas = box.querySelector('canvas'), labels = box.querySelector('.labels');
  const draw = new T.WebGLRenderer({canvas, antialias: true, alpha: true});
  draw.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(30, 1, .1, 60), images = new T.TextureLoader();
  const light = new T.DirectionalLight(0xffffff, 2.6); light.position.set(-4, 7, 3); scene.add(light, new T.AmbientLight(0xbfd0ee, 1.1));
  const load = f => { const t = images.load(f); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };

  // Scene 1. The globe turns. The database stands still.
  const first = new T.Group(), globe = new T.Group(), base = new T.Group(); first.add(globe, base); scene.add(first);
  const sky = new T.Vector3(1, 0, 0);
  globe.add(new T.Mesh(new T.SphereGeometry(1, 96, 64), new T.ShaderMaterial({
    uniforms: {day: {value: load('img/earth-blue-marble.jpg')}, night: {value: load('img/earth-night.jpg')}, light: {value: sky}},
    vertexShader: 'varying vec2 u;varying vec3 n;void main(){u=uv;n=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D day,night;uniform vec3 light;varying vec2 u;varying vec3 n;void main(){float s=dot(normalize(n),light);vec3 g=texture2D(day,u).rgb;
      gl_FragColor=vec4(mix(texture2D(night,u).rgb*1.7+g*.3,g*(.55+.75*max(s,0.)),smoothstep(-.12,.2,s)),1.);
      #include <colorspace_fragment>
      }`})));
  const air = new T.Mesh(new T.SphereGeometry(1.12, 64, 48), new T.ShaderMaterial({side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: 'varying vec3 n;void main(){n=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 n;void main(){float a=pow(max(0.,-n.z)*2.1,2.6)*.5;gl_FragColor=vec4(.3,.5,1.,1.)*a;}'}));
  globe.add(air);
  fetch('vendor/borders.json').then(r => r.json()).then(b => {
    const v = []; for (const a of b.arcs) for (let k = 0; k + 3 < a.length; k += 2) v.push(...place(a[k + 1] / b.scale, a[k] / b.scale, 1.002), ...place(a[k + 3] / b.scale, a[k + 2] / b.scale, 1.002));
    globe.add(new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(v, 3)), new T.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: .22, depthWrite: false})));
  }).catch(console.error);

  const many = (shape, stuff, n) => { const m = new T.InstancedMesh(shape, stuff, n); m.count = 0; m.frustumCulled = false; m.setColorAt(0, BLUE); return m; };
  const posts = many(new T.CylinderGeometry(1, 1, 1, 10).translate(0, .5, 0), new T.MeshBasicMaterial(), 260); globe.add(posts);
  const DOTS = 2400, dots = many(new T.SphereGeometry(1, 10, 8), new T.MeshBasicMaterial({transparent: true, opacity: .95}), DOTS); first.add(dots);
  const m4 = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), v3 = () => new T.Vector3();
  let airports = [], events = [], discs = [], names = [], time = 0, dirty = true;

  const span = (from, to) => { const g = new T.RingGeometry(.45, .53, 72, 1, Math.PI / 2 - to * Math.PI * 2, (to - from) * Math.PI * 2); g.rotateX(-Math.PI / 2); return g; };
  function setData(live) {
    airports = live.airports.map(a => ({...a, at: place(a.lat, a.lon), last: -999, heard: false}));
    events = live.events.map(([a, at, late]) => ({a, at, end: at + Math.max(4, late ?? 4), late: (late ?? 0) > LATE})).sort((x, y) => x.end - y.end);
    posts.count = airports.length;
    airports.forEach((a, i) => { q.setFromUnitVectors(up, a.at.clone().normalize()); const w = .0055, h = .012 + Math.sqrt(a.tonnes_day) * .0042; posts.setMatrixAt(i, m4.compose(a.at, q, new T.Vector3(w, h, w))); a.top = 1 + h; });
    posts.instanceMatrix.needsUpdate = true;
    base.clear(); labels.replaceChildren(); names = [];
    const n = live.regions.length, gap = 1.9 / n;
    discs = live.regions.map((r, i) => {
      const y = .86 - i * gap, own = airports.map((a, k) => [a, k]).filter(([a]) => a.region === r.region).map(([, k]) => k);
      const body = new T.Mesh(new T.CylinderGeometry(.42, .42, gap * .52, 72), new T.MeshStandardMaterial({color: 0x1d4f8c, emissive: 0x2f7fe0, emissiveIntensity: 0, metalness: .25, roughness: .42}));
      const rail = new T.Mesh(span(0, 1), new T.MeshBasicMaterial({color: 0x26303d, side: T.DoubleSide})), full = new T.Mesh(span(0, 1), new T.MeshBasicMaterial({color: BLUE, side: T.DoubleSide}));
      body.position.y = y; rail.position.y = y; full.position.y = y + .002; base.add(body, rail, full);
      const el = document.createElement('span'); labels.append(el);
      return {region: r.region, y, own, body, full, el, share: -1, glow: 0, point: new T.Vector3(.58, y, 0), hub: new T.Vector3(0, y, 0)};
    });
    const cap = document.createElement('span'); cap.className = 'cap'; cap.textContent = 'Central database'; labels.append(cap); names.push({el: cap, v: new T.Vector3(-.5, 1.17, 0)});
    const byName = Object.fromEntries(discs.map(d => [d.region, d])); airports.forEach(a => { a.disc = byName[a.region]; });
    dirty = true;
  }
  // What the database knew at a minute of the day: the newest report of each airport that had arrived by then.
  function known(t) {
    const last = airports.map(() => null);
    for (const e of events) { if (e.end > t) break; if (last[e.a] == null || e.at > last[e.a]) last[e.a] = e.at; }
    return last;
  }
  function state(t) {
    const last = known(t), quiet = i => t > SILENT && (last[i] == null || t - last[i] > SILENT);
    airports.forEach((a, i) => { a.quiet = quiet(i); posts.setColorAt(i, a.quiet ? PINK : BLUE); }); posts.instanceColor.needsUpdate = true;
    return discs.map(d => {
      const times = d.own.map(i => last[i]).filter(x => x != null), good = d.own.filter(i => !airports[i].quiet && last[i] != null).length, share = good / d.own.length;
      if (Math.abs(share - d.share) > .001) { d.share = share; d.full.geometry.dispose(); d.full.geometry = span(0, Math.max(.001, share)); d.full.material.color.copy(share < .9 && t > SILENT ? PINK : BLUE); }
      d.el.innerHTML = box.clientWidth < 620 ? d.region : `${d.region} <small>${good} of ${d.own.length}</small>`;
      return {region: d.region, good, all: d.own.length, newest: times.length ? Math.max(...times) : null};
    });
  }
  function flow(t) {
    let n = 0, moving = 0; const from = v3(), out = v3(), mid = v3(), to = v3(), p = v3();
    for (const e of events) {
      if (e.at > t || e.end <= t - 3 || n > DOTS - 6) continue;
      const a = airports[e.a], d = a.disc; if (e.end <= t) { d.glow = Math.min(1, d.glow + .04); continue; }
      moving++;
      from.copy(a.at).multiplyScalar(a.top).applyMatrix4(globe.matrixWorld); out.copy(from).sub(globe.getWorldPosition(p)).normalize();
      base.localToWorld(to.copy(d.hub)); mid.copy(from).addScaledVector(out, .55).lerp(to, .25); mid.y += .35;
      const u = (t - e.at) / (e.end - e.at);
      for (let k = 0; k < 5; k++) {
        const w = Math.max(0, u - k * .022), i = 1 - w, size = (e.late ? .017 : .0115) * (1 - k * .17);
        p.copy(from).multiplyScalar(i * i).addScaledVector(mid, 2 * i * w).addScaledVector(to, w * w);
        dots.setMatrixAt(n, m4.makeScale(size, size, size).setPosition(p)); dots.setColorAt(n++, e.late ? PINK : BLUE);
      }
    }
    dots.count = n; dots.instanceMatrix.needsUpdate = true; dots.instanceColor.needsUpdate = true;
    for (const d of discs) { d.body.material.emissiveIntensity = d.glow * .9; d.glow *= .93; }
    return moving;
  }

  // Scene 2. One row for each country, one block for each month.
  const second = new T.Group(); second.visible = false; scene.add(second);
  let blocks = null, ghosts = null, mids = null, land = [], marks = [];
  const STEP = .088, DEEP = .135, TALL = 1.25;
  function setLand(rows, months, split) {
    second.clear(); marks.forEach(k => k.el.remove()); marks = []; land = [];
    const most = Math.max(...rows.flatMap(r => r.values.map(x => x.high ?? x.t))), W = months.length * STEP, D = rows.length * DEEP, cube = new T.BoxGeometry(1, 1, 1).translate(0, .5, 0);
    const solid = c => new T.MeshStandardMaterial({color: c, roughness: .6, metalness: .05});
    blocks = many(cube, solid(0xffffff), 1200); ghosts = many(cube, new T.MeshStandardMaterial({color: 0x4aa3ff, transparent: true, opacity: .42, depthWrite: false}), 400); mids = many(cube, new T.MeshBasicMaterial({color: 0xffffff}), 400);
    const floor = new T.Mesh(new T.PlaneGeometry(W + .1, D + .1).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({color: 0x10151c, roughness: 1})); floor.position.y = -.002;
    const today = new T.Mesh(new T.PlaneGeometry(.006, D + .1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({color: 0xffffff})); today.position.set(split * STEP - W / 2, .001, 0);
    second.add(floor, today, blocks, ghosts, mids);
    let a = 0, b = 0; blocks.userData.at = []; ghosts.userData.at = [];
    rows.forEach((r, j) => r.values.forEach((x, i) => {
      const px = (i + .5) * STEP - W / 2, pz = D / 2 - (rows.length - j - .5) * DEEP, h = k => Math.max(.002, k / most * TALL);
      if (x.high == null) { blocks.setMatrixAt(a, m4.makeScale(STEP * .78, h(x.t), DEEP * .5).setPosition(px, 0, pz)); blocks.setColorAt(a, LOW.clone().lerp(HIGH, Math.sqrt(x.t / most))); blocks.userData.at[a++] = [j, i]; }
      else {
        ghosts.setMatrixAt(b, m4.makeScale(STEP * .78, Math.max(.004, h(x.high) - h(x.low)), DEEP * .62).setPosition(px, h(x.low), pz)); ghosts.setColorAt(b, new T.Color('#fff'));
        mids.setMatrixAt(b, m4.makeScale(STEP * .84, .006, DEEP * .66).setPosition(px, h(x.t) - .003, pz)); mids.setColorAt(b, new T.Color('#fff')); ghosts.userData.at[b++] = [j, i];
      }
    }));
    blocks.count = a; ghosts.count = mids.count = b; for (const m of [blocks, ghosts, mids]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); }
    const mark = (text, x, y, z, side) => { const el = document.createElement('span'); el.textContent = text; labels.append(el); marks.push({el, v: new T.Vector3(x, y, z), side}); };
    rows.forEach((r, j) => (box.clientWidth > 620 || j % 3 === 0) && mark(r.name, W / 2 + .06, 0, D / 2 - (rows.length - j - .5) * DEEP, 'right'));
    months.forEach((m, i) => { if (/-01$/.test(m)) mark(m.slice(0, 4), (i + .5) * STEP - W / 2, 0, D / 2 + .16, 'mid'); });
    mark('Forecast', (split + 1.5) * STEP - W / 2, 0, D / 2 + .3, 'mid');
    land = rows;
  }

  let mode = 'arrive', zoom = 1, spin = .4, tilt = .28, turn = -.42, lean = .56, touched = 0, seenMove = 0;
  function size() {
    const w = box.clientWidth, h = box.clientHeight; draw.setSize(w, h, false); camera.aspect = w / h; dirty = true;
    const narrow = w / h < 1.15; globe.position.set(narrow ? -.62 : -.86, 0, 0); base.position.set(narrow ? .86 : 1.18, -.02, 0); base.scale.setScalar(narrow ? .72 : .86); base.rotation.x = .3;
    camera.position.set(0, .35, (narrow ? 7.6 / Math.max(.75, w / h) : Math.max(5.6, 9 / (w / h))) / zoom); camera.lookAt(0, 0, 0); camera.updateProjectionMatrix();
  }
  new ResizeObserver(size).observe(box);
  let hold = null;
  canvas.addEventListener('pointerdown', e => { hold = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointerup', () => { hold = null; });
  canvas.addEventListener('pointermove', e => {
    if (hold) { nudge((e.clientX - hold[0]) * .006, (e.clientY - hold[1]) * .004); hold = [e.clientX, e.clientY]; onHover(null); return; }
    if (performance.now() - seenMove < 40) return; seenMove = performance.now(); hover(e);
  });
  canvas.addEventListener('pointerleave', () => onHover(null));
  canvas.addEventListener('keydown', e => { const k = {ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, -.08], ArrowDown: [0, .08]}[e.key]; if (k) { e.preventDefault(); nudge(...k); } });
  const nudge = (x, y) => { touched = performance.now(); if (mode === 'arrive') { spin += x; tilt = Math.max(-1, Math.min(1.2, tilt + y)); } else { turn += x; lean = Math.max(.12, Math.min(1.35, lean + y)); } dirty = true; };
  const ray = new T.Raycaster(), spot = new T.Vector2();
  function hover(e) {
    const r = canvas.getBoundingClientRect(); spot.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
    if (mode === 'land') {
      ray.setFromCamera(spot, camera); const hit = ray.intersectObjects([blocks, ghosts].filter(Boolean))[0];
      onHover(hit ? {row: land[hit.object.userData.at[hit.instanceId][0]], i: hit.object.userData.at[hit.instanceId][1], x: e.clientX, y: e.clientY} : null); return;
    }
    let best = null, near = 11; const p = v3(), c = globe.getWorldPosition(v3());
    for (const a of airports) {
      p.copy(a.at).multiplyScalar(a.top).applyMatrix4(globe.matrixWorld); if (p.clone().sub(c).normalize().dot(camera.position.clone().sub(p).normalize()) < .05) continue;
      p.project(camera); const d = Math.hypot((p.x + 1) / 2 * r.width - (e.clientX - r.left), (1 - p.y) / 2 * r.height - (e.clientY - r.top)); if (d < near) { near = d; best = a; }
    }
    onHover(best ? {airport: best, x: e.clientX, y: e.clientY} : null);
  }
  function label(el, v, side, on) {
    el.hidden = !on; if (!on) return; const p = v.project(camera), w = side === 'mid' ? el.offsetWidth / 2 : 0;
    el.style.transform = `translate(${((p.x + 1) / 2 * box.clientWidth - w).toFixed(1)}px,${((1 - p.y) / 2 * box.clientHeight - 9).toFixed(1)}px)`;
  }
  function frame(t, now, date) {                 // t: minutes since the start of the day shown.
    if (!still && !hold && performance.now() - touched > 4000 && mode === 'arrive') { spin += .0011; dirty = true; }
    if (t === time && !dirty) return 0;
    time = t; dirty = false; first.visible = mode === 'arrive'; second.visible = mode === 'land';
    globe.rotation.set(tilt, spin, 0); second.rotation.set(0, turn, 0); let moving = 0;
    if (mode === 'arrive') { camera.position.y = .35; camera.position.x = 0; sky.copy(place(...sun(date))).normalize(); }
    else { const far = 6.3 / zoom / Math.min(1, camera.aspect / 1.35); camera.position.set(0, Math.sin(lean) * far + .1, Math.cos(lean) * far); }
    second.position.set(camera.aspect > 1.15 ? .12 : 0, 0, 0); camera.lookAt(0, mode === 'arrive' ? .02 : .3, 0); if (mode === 'arrive') camera.position.z = Math.abs(camera.position.z); camera.updateMatrixWorld(); scene.updateMatrixWorld();
    if (mode === 'arrive') moving = flow(t);
    for (const d of discs) label(d.el, base.localToWorld(d.point.clone()), 'right', mode === 'arrive');
    for (const k of names) label(k.el, base.localToWorld(k.v.clone()), 'right', mode === 'arrive');
    for (const k of marks) label(k.el, second.localToWorld(k.v.clone()), k.side, mode === 'land');
    draw.render(scene, camera); return moving;
  }
  return {setData, setLand, state, frame, known, zoomBy: k => { zoom = Math.max(.6, Math.min(2.4, zoom * k)); size(); }, setMode: m => { mode = m; size(); dirty = true; }, touch: () => { dirty = true; }};
}
