// The 3D globe: real sunlight, live cargo aircraft, planned cargo flows and airport delays.
// In tracking mode the live aircraft are hidden, and simulated containers and flights are drawn instead.
import * as T from './vendor/three.module.min.js';
import {OrbitControls} from './vendor/OrbitControls.js';

const RAD = Math.PI / 180;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function place(lat, lon, r = 1) {
  const p = (90 - lat) * RAD, t = (lon + 180) * RAD;
  return new T.Vector3(-r * Math.sin(p) * Math.cos(t), r * Math.cos(p), r * Math.sin(p) * Math.sin(t));
}

// Where the sun is overhead at a given time (good to about a degree).
export function sun(ms) {
  const d = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD, gmst = 280.46062 + 360.98564737 * d;
  return [Math.asin(Math.sin(e) * Math.sin(l)) / RAD, ((ra - gmst) % 360 + 540) % 360 - 180];
}

// Move an aircraft along its last heading. Hours may be zero.
export function ahead(p, hours) {
  const s = p.knots * 1.852 * hours / 6371, a = p.lat * RAD, o = p.lon * RAD, b = p.track * RAD;
  const lat = Math.asin(Math.sin(a) * Math.cos(s) + Math.cos(a) * Math.sin(s) * Math.cos(b));
  const lon = o + Math.atan2(Math.sin(b) * Math.sin(s) * Math.cos(a), Math.cos(s) - Math.sin(a) * Math.sin(lat));
  return [lat / RAD, ((lon / RAD + 540) % 360) - 180];
}

export function createGlobe(box, {onLane, onAirport, onHover, onBox, onDrag}) {
  const canvas = box.querySelector('canvas'), labels = box.querySelector('.labels');
  const draw = new T.WebGLRenderer({canvas, antialias: true, alpha: true});
  draw.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(32, 1, 0.1, 50), look = new OrbitControls(camera, canvas);
  Object.assign(look, {enablePan: false, enableDamping: !still, dampingFactor: 0.08, minDistance: 1.7, maxDistance: 7,
    rotateSpeed: 0.5, enableZoom: false});
  const images = new T.TextureLoader(), light = new T.Vector3(1, 0, 0);
  const load = f => {                 // Fetched first, so the picture also works inside a sandboxed frame.
    const t = new T.Texture(); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    fetch(f).then(r => r.blob()).then(b => images.loadAsync(URL.createObjectURL(b)))
      .then(p => { t.image = p.image; t.needsUpdate = true; }).catch(console.error);
    return t;
  };

  const earth = new T.Mesh(new T.SphereGeometry(1, 96, 64), new T.ShaderMaterial({
    uniforms: {day: {value: load('img/earth-blue-marble.jpg')}, night: {value: load('img/earth-night.jpg')}, relief: {value: load('img/earth-relief.jpg')}, light: {value: light}},
    vertexShader: 'varying vec2 u;varying vec3 n;void main(){u=uv;n=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D day,night,relief;uniform vec3 light;varying vec2 u;varying vec3 n;
      void main(){vec3 up=normalize(n),e=normalize(vec3(up.z,0.,-up.x)+1e-5),w=cross(up,e);vec2 p=vec2(1./2048.,1./1024.);
      float h=texture2D(relief,u).r,a=texture2D(relief,u+vec2(p.x,0.)).r-texture2D(relief,u-vec2(p.x,0.)).r,b=texture2D(relief,u+vec2(0.,p.y)).r-texture2D(relief,u-vec2(0.,p.y)).r;
      vec3 q=normalize(up-(e*a+w*b)*2.6);                                   // Mountains catch the light.
      float s=dot(q,light),k=smoothstep(-.12,.18,s);
      vec3 g=pow(texture2D(day,u).rgb,vec3(.86))*1.12,d=g*(.38+.95*max(s,0.))+vec3(.5,.6,.7)*pow(max(dot(reflect(-light,up),normalize(cameraPosition-up)),0.),26.)*.07*step(h,.004),c=texture2D(night,u).rgb*1.9+g*(.17+.25*max(dot(q,up)-.93,0.));
      gl_FragColor=vec4(mix(c,d,k),1.);
      #include <colorspace_fragment>
      }`}));
  const air = new T.Mesh(new T.SphereGeometry(1.13, 64, 48), new T.ShaderMaterial({
    side: T.BackSide, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: 'varying vec3 n;void main(){n=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 n;void main(){float a=pow(max(0.,-n.z)*2.1,2.6)*.55;gl_FragColor=vec4(.3,.5,1.,1.)*a;}'}));
  const dots = new Float32Array(2400);
  for (let i = 0; i < dots.length; i += 3) {
    const v = new T.Vector3().randomDirection().multiplyScalar(18 + Math.random() * 12);
    dots.set([v.x, v.y, v.z], i);
  }
  const stars = new T.Points(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(dots, 3)),
    new T.PointsMaterial({color: 0xaab8dd, size: 1.3, sizeAttenuation: false}));
  const flows = new T.Group(), ports = new T.Group();
  scene.add(stars, earth, air, flows, ports);

  // A simple aircraft outline, nose pointing to +Y.
  const half = [[0, 10], [1, 7], [1, 3], [9, -2], [9, -4], [1, -1.5], [.8, -6], [3.4, -8], [3.4, -9.2], [0, -8.2]];
  const shape = new T.Shape([...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => new T.Vector2(x, y)));
  const fleet = new T.InstancedMesh(new T.ShapeGeometry(shape), new T.MeshBasicMaterial({color: 0xffffff, side: T.DoubleSide}), 900);
  fleet.count = 0; fleet.frustumCulled = false; scene.add(fleet);

  // Containers: small boxes, lighter on top. The chosen one gets a ring and a name.
  const cube = new T.BoxGeometry(1, 0.7, 0.7), shade = [.72, .72, .55, .9, 1, .5].flatMap(v => Array(12).fill(v));
  cube.setAttribute('color', new T.BufferAttribute(new Float32Array(shade), 3));
  const boxes = new T.InstancedMesh(cube, new T.MeshBasicMaterial({vertexColors: true}), 300);
  boxes.setColorAt(0, new T.Color('#fff')); boxes.count = 0; boxes.frustumCulled = false;
  const halo = new T.Mesh(new T.RingGeometry(1.25, 1.5, 40), new T.MeshBasicMaterial({color: 0xffffff, side: T.DoubleSide, depthTest: false, transparent: true}));
  const roads = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({color: 0x9ff0cf, transparent: true, opacity: .55}));
  const pin = document.createElement('div'); pin.className = 'pin'; pin.hidden = true; box.append(pin);
  halo.visible = roads.visible = false; scene.add(boxes, halo, roads);
  const web = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({vertexColors: true, transparent: true, depthWrite: false, opacity: .3}));
  web.visible = false; web.frustumCulled = false; scene.add(web);
  // Country borders, and the outline of the country in view. A post shows one plan: the forecast range, its safe zone and the space planned.
  const edges = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: .2, depthWrite: false})), ring = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({color: 0xff5db8, depthWrite: false}));
  const pole = (color, opacity) => { const q = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 24).translate(0, .5, 0), new T.MeshBasicMaterial({color, transparent: opacity < 1, opacity, depthWrite: opacity === 1}), 240); q.count = 0; q.frustumCulled = false; return q; };
  const posts = [pole(0xffffff, .5), pole(0x4aa3ff, 1), pole(0xff3da8, 1)];
  let lines = null, wanted = null;
  scene.add(edges, ring, ...posts);
  const trace = ids => { const v = []; for (const i of ids) { const a = lines.arcs[i]; for (let k = 0; k + 3 < a.length; k += 2) v.push(...place(a[k + 1] / lines.scale, a[k] / lines.scale, 1.0018), ...place(a[k + 3] / lines.scale, a[k + 2] / lines.scale, 1.0018)); } return new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(v, 3)); };
  function outline(code) { wanted = code; if (!lines) return; ring.geometry.dispose(); ring.geometry = trace(lines.by[code] || []); }
  fetch('vendor/borders.json').then(r => r.json()).then(b => { lines = b; edges.geometry = trace(b.arcs.keys()); outline(wanted); }).catch(console.error);
  const board = document.createElement('div'); board.className = 'labels'; board.setAttribute('aria-hidden', 'true'); labels.after(board);
  let signs = [];
  function setPosts(list) {                                    // The full height of a post is the top of its own forecast range.
    for (const q of signs) q.el.remove();
    signs = [];
    const m = new T.Matrix4(), turn = new T.Quaternion();
    list.forEach((p, i) => {
      const v = place(...p.at), k = p.selected ? 1.5 : 1, tall = x => (p.selected ? .5 : .2) * x / p.high, bar = (q, from, to, wide, at = i) => { m.compose(v.clone().multiplyScalar(1 + from), turn, new T.Vector3(wide * k, Math.max(.004, to - from), wide * k)); q.setMatrixAt(at, m); };
      turn.setFromUnitVectors(new T.Vector3(0, 1, 0), v.clone().normalize());
      bar(posts[0], tall(p.low), tall(p.high), .0085); bar(posts[0], 0, tall(p.low), .0016, list.length + i); bar(posts[1], tall(p.zone[0]), tall(p.zone[1]), .0125); bar(posts[2], tall(p.plan) - .0035, tall(p.plan) + .0035, .021);
      if (p.selected) signs = p.signs.map(([x, text, side, kind]) => { const el = document.createElement('span'); el.className = `sign ${side} ${kind}`; el.textContent = text; board.append(el); return {el, side, v: v.clone().multiplyScalar(1 + tall(x)), foot: v}; });
    });
    for (const q of posts) { q.count = list.length * (q === posts[0] ? 2 : 1); q.instanceMatrix.needsUpdate = true; }
  }
  function setSigns() {
    for (const q of signs) {
      q.el.hidden = !seen(q.foot); if (q.el.hidden) continue;
      const [x, y] = flat(q.v), w = q.wide ||= q.el.offsetWidth, a = Math.max(4, Math.min(box.clientWidth - w - 4, q.side === 'left' ? x - 18 - w : x + 18));
      q.el.style.transform = `translate(${a.toFixed(1)}px,${(y - 11).toFixed(1)}px)`;
    }
  }
  const paths = new Map(), GOOD = new T.Color('#4fe0ae'), BAD = new T.Color('#ff7a52');
  let cargo = null, shown = [], chosen = null, follow = false;

  let planes = [], lanes = [], airports = [], clock = () => Date.now(), hot = null, wide = 1;
  const m4 = new T.Matrix4(), up = new T.Vector3(0, 1, 0);

  function setLanes(list) {
    lanes = list;
    for (const f of flows.children) { f.geometry.dispose(); f.material.dispose(); }
    flows.clear(); paths.clear();
    for (const l of list) for (const g of l.from) {
      const a = place(...g.at), b = place(...l.to), far = a.angleTo(b), mid = a.clone().add(b);
      if (mid.length() < 0.2) mid.copy(a).cross(up);
      mid.normalize().multiplyScalar(1 + far * 0.2);
      const path = new T.CubicBezierCurve3(a, a.clone().lerp(mid, .72).setLength(1 + far * .17), b.clone().lerp(mid, .72).setLength(1 + far * .17), b);
      if (l.selected) paths.set(g.code, path);
      const color = new T.Color(g.cut ? web.visible ? '#ff5db8' : '#ff7a52' : l.now ? '#7f9aff' : '#c9d3ea');
      const faded = l.dim ? 0.16 : l.selected ? 1 : 0.62;
      const tube = new T.Mesh(new T.TubeGeometry(path, 56, 0.0016 + 0.0075 * g.size, 6), new T.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: {c: {value: color}, t: {value: 0}, o: {value: faded}, k: {value: Math.max(3, Math.round(far * 9))}},
        vertexShader: 'varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `uniform vec3 c;uniform float t,o,k;varying float u;
          void main(){float d=fract(u*k-t);float a=.3+.7*smoothstep(.45,1.,d);gl_FragColor=vec4(c,a*o);
          #include <colorspace_fragment>
          }`}));
      flows.add(tube);
    }
    labels.innerHTML = '';
    for (const l of [...list].sort((a, b) => b.selected - a.selected || b.weight - a.weight)) {
      const e = document.createElement('button');
      e.textContent = l.name; e.className = (l.now ? 'now ' : '') + (l.selected ? 'sel' : ''); e.tabIndex = -1;
      e.onclick = () => onLane(l.code);
      labels.append(e); l.el = e; l.v = place(...l.to, 1.012);
    }
  }

  // Every route in the network as one set of thin lines. Heavier routes are brighter.
  function setWeb(routes) {
    web.visible = !!routes; web.geometry.dispose(); web.geometry = new T.BufferGeometry();
    const at = [], tint = [];
    for (const [from, to, t] of routes || []) {
      const a = place(...from), b = place(...to), far = a.angleTo(b), s = Math.sin(far) || 1, glow = Math.min(1, .3 + Math.sqrt(t) / 90), n = 28;
      const point = u => a.clone().multiplyScalar(Math.sin((1 - u) * far) / s).addScaledVector(b, Math.sin(u * far) / s).setLength(1.003 + far * .13 * Math.sin(Math.PI * u));
      let last = point(0);
      for (let i = 1; i <= n; i++) { const next = point(i / n); at.push(...last, ...next); tint.push(.42 * glow, .56 * glow, glow, .42 * glow, .56 * glow, glow); last = next; }
    }
    web.geometry.setAttribute('position', new T.Float32BufferAttribute(at, 3)); web.geometry.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
  }

  function setAirports(list) {
    airports = list.map(a => ({...a, v: place(...a.at, 1.004)}));
    for (const p of ports.children) { p.geometry.dispose(); p.material.dispose(); }
    ports.clear();
    for (const a of airports) {
      const color = a.state === 'closed' || a.state === 'now' ? 0xff7a52 : a.state === 'ahead' ? 0xffc2a8 : 0xffffff;
      const dot = new T.Mesh(new T.CircleGeometry(0.004 + 0.007 * a.size, 20), new T.MeshBasicMaterial({color, transparent: true, opacity: a.state ? 1 : .8, depthWrite: false}));
      dot.position.copy(a.v); dot.lookAt(a.v.clone().multiplyScalar(2)); ports.add(dot);
      if (!a.state) continue;
      const ring = new T.Mesh(new T.RingGeometry(0.015, 0.0185, 32), new T.MeshBasicMaterial({color, transparent: true, depthWrite: false, side: T.DoubleSide}));
      ring.position.copy(a.v); ring.lookAt(a.v.clone().multiplyScalar(2)); ring.userData.pulse = a.state !== 'ahead'; ports.add(ring);
    }
  }

  function movePlanes(now) {
    const size = 0.00155 * Math.min(1, camera.position.length() / 3.6);
    fleet.count = Math.min(planes.length, 900);
    planes.slice(0, 900).forEach((p, i) => {
      const h = Math.max(0, (now - p.heard * 1000) / 36e5), [lat, lon] = ahead(p, h), [la, lo] = ahead(p, h + 0.02);
      p.v = place(lat, lon, 1.012); p.here = [lat, lon];
      const out = p.v.clone().normalize(), nose = place(la, lo, 1.012).sub(p.v);
      nose.addScaledVector(out, -nose.dot(out)).normalize();
      m4.makeBasis(nose.clone().cross(out), nose, out).scale(new T.Vector3(size, size, size)).setPosition(p.v);
      fleet.setMatrixAt(i, m4);
    });
    fleet.instanceMatrix.needsUpdate = true;
  }

  function moveBoxes() {
    const {items, flights} = cargo(), close = Math.min(1, camera.position.length() / 3.6), size = 0.0135 * close;
    shown = items.slice(0, 300); boxes.count = shown.length;
    halo.visible = false; pin.hidden = true;
    shown.forEach((b, i) => {
      if (b.at) b.v = place(...b.at, 1.008);
      else if (b.road) b.v = place(...b.road[0]).lerp(place(...b.road[1]), b.u).setLength(1.008);
      else b.v = (paths.get(b.via) || [...paths.values()][0]).getPoint(b.u);
      const out = b.v.clone().normalize(), east = up.clone().cross(out).normalize(), north = out.clone().cross(east);
      if (b.at) b.v.addScaledVector(east, (b.slot % 5 - 2) * size * 1.25).addScaledVector(north, (Math.floor(b.slot / 5) % 5 - 1) * size * 1.05);   // Waiting containers sit side by side.
      m4.makeBasis(east, north, out).scale(new T.Vector3(size, size, size)).setPosition(b.v);
      boxes.setMatrixAt(i, m4); boxes.setColorAt(i, b.bad ? BAD : GOOD);
      if (b.id !== chosen) return;
      halo.visible = true; halo.position.copy(b.v); halo.quaternion.copy(camera.quaternion); halo.scale.setScalar(size);
      if (follow) { camera.position.lerp(out.clone().setLength(2.3), still ? 1 : .07).setLength(T.MathUtils.lerp(camera.position.length(), 2.3, still ? 1 : .07)); }
      if (seen(b.v)) { const [x, y] = flat(b.v); pin.hidden = false; pin.textContent = b.id; pin.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-34px)`; }
    });
    boxes.instanceMatrix.needsUpdate = true; boxes.instanceColor.needsUpdate = true;
    const wing = 0.0022 * close; fleet.count = Math.min(flights.length, 900);
    flights.forEach((f, i) => {
      const path = paths.get(f.via) || [...paths.values()][0], v = path.getPoint(f.u), out = v.clone().normalize(), nose = path.getTangent(f.u);
      nose.addScaledVector(out, -nose.dot(out)).normalize();
      m4.makeBasis(nose.clone().cross(out), nose, out).scale(new T.Vector3(wing, wing, wing)).setPosition(v.addScaledVector(out, .004));
      fleet.setMatrixAt(i, m4);
    });
    fleet.instanceMatrix.needsUpdate = true;
  }
  function setCargo(read, lines = []) {
    cargo = read; shown = []; boxes.count = 0; halo.visible = false; pin.hidden = true; roads.visible = !!read; follow = false;
    roads.geometry.dispose(); roads.geometry = new T.BufferGeometry().setFromPoints(lines.flat().map(p => place(...p, 1.0035)));
  }

  const seen = v => v.dot(camera.position) > v.length() * 1.02;      // On the near side of the Earth.
  const flat = v => { const p = v.clone().project(camera); return [(p.x + 1) / 2 * box.clientWidth, (1 - p.y) / 2 * box.clientHeight]; };

  function setLabels() {
    const taken = [];
    for (const l of lanes) l.el.hidden = true;
    for (const e of labels.children) {
      const l = lanes.find(q => q.el === e);
      if (!seen(l.v)) continue;
      const [x, y] = flat(l.v), w = e.dataset.w ||= l.name.length * 7.6 + 18, r = [x + 6, y - 13, x + 6 + +w, y + 13];
      if (!l.selected && (r[2] > box.clientWidth || (r[2] > box.clientWidth - 72 && r[1] < 124)) || !l.selected && taken.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
      taken.push(r); e.hidden = false; e.style.transform = `translate(${r[0].toFixed(1)}px,${r[1].toFixed(1)}px)`;
    }
  }

  function nearest(e) {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    let best = null, near = 15;
    for (const [kind, list] of [['box', shown], ['airport', airports], ['plane', cargo || web.visible ? [] : planes]]) for (const q of list) {
      if (!q.v || !seen(q.v)) continue;
      const [a, c] = flat(q.v), d = Math.hypot(a - x, c - y) + (kind === 'airport' ? 1 : 0);
      if (d < near) { near = d; best = {kind, item: q}; }
    }
    return best;
  }
  let down = [0, 0];
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; fly = null; if (follow) { follow = false; onDrag(); } });
  canvas.addEventListener('pointermove', e => { hot = nearest(e); canvas.style.cursor = hot ? 'pointer' : 'grab'; onHover(hot, e); });
  canvas.addEventListener('pointerleave', () => onHover(null));
  canvas.addEventListener('click', e => {
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const q = nearest(e); onHover(q, e);
    if (q?.kind === 'airport') onAirport(q.item.code);
    if (q?.kind === 'box') onBox(q.item.id);
  });

  let fly = null, distance = 3.7;
  function focus(at, instant) {
    follow = false;
    const to = place(Math.max(-35, Math.min(55, at[0])), at[1]).multiplyScalar(distance);
    if (instant || still) { camera.position.copy(to); look.update(); fly = null; } else fly = {from: camera.position.clone(), to, start: performance.now()};
  }
  function route(a, b) {                                      // Turn to the middle of a route.
    const m = place(...a).add(place(...b)).normalize();
    focus([Math.asin(m.y) / RAD, Math.atan2(m.z, -m.x) / RAD - 180]);
  }
  function post(a, b) {                                        // Look at the end of a route from the south, so that its post stands up.
    const turn = ((a[1] - b[1] + 540) % 360) - 180;
    focus([Math.max(-35, b[0] - 30), b[1] + Math.sign(turn) * Math.min(26, Math.abs(turn) * .3)]);
  }
  let low = false;
  function drop(on) {                                          // Lower the Earth in the frame, to leave sky for the posts.
    low = on; const w = box.clientWidth, h = box.clientHeight;
    if (low) camera.setViewOffset(w, h, 0, -h * (wide < 1.25 ? .2 : .27), w, h); else camera.clearViewOffset();
  }
  function zoom(f) { distance = Math.max(1.9, Math.min(6.5, camera.position.length() * f)); camera.position.setLength(distance); look.update(); }

  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    wide = w / h; draw.setSize(w, h, false); camera.aspect = wide; camera.updateProjectionMatrix(); drop(low);
    distance = wide < 1 ? 3.75 / Math.max(wide, .62) : 3.75; camera.position.setLength(distance);
  }
  const watch = new ResizeObserver(resize); watch.observe(box);
  camera.position.copy(place(30, -78).multiplyScalar(distance)); resize();

  let on = true, last = 0;
  const visible = new IntersectionObserver(e => { on = e[0].isIntersecting; }); visible.observe(box);
  draw.setAnimationLoop(t => {
    if (!on || document.hidden || t - last < 30) return;
    last = t;
    const now = clock();
    light.copy(place(...sun(now)));
    if (fly) {
      const k = Math.min(1, (t - fly.start) / 1100), e = k * k * (3 - 2 * k);
      camera.position.copy(fly.from.clone().normalize().lerp(fly.to.clone().normalize(), e).setLength(T.MathUtils.lerp(fly.from.length(), distance, e)));
      if (k === 1) fly = null;
    }
    look.update(); if (cargo) moveBoxes(); else if (web.visible) fleet.count = 0; else movePlanes(now);
    if (!still) {
      for (const f of flows.children) f.material.uniforms.t.value = t / 2600;
      for (const r of ports.children) if (r.userData.pulse) { const k = t / 1700 % 1; r.scale.setScalar(1 + 1.4 * k); r.material.opacity = 1 - k; }
    }
    draw.render(scene, camera); setLabels(); setSigns();
  });
  return {setLanes, setAirports, setPlanes: p => { planes = p; }, setClock: f => { clock = f; }, focus, route, post, drop, zoom, setWeb, setPosts, outline,
    setCargo, choose: (id, go) => { chosen = id; follow = go; if (go) fly = null; }};
}
