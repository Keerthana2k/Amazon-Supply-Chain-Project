// The 3D globe: real sunlight, live cargo aircraft, planned cargo flows and airport delays.
// In tracking mode the live aircraft are hidden, and simulated containers and flights are drawn instead.
// In the Routes view every airport-to-airport line can be pointed at and clicked, and the flights shown match the month's real count.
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

export function createGlobe(box, {onLane, onAirport, onHover, onBox, onDrag, onRoute}) {
  const canvas = box.querySelector('canvas'), labels = box.querySelector('.labels');
  const draw = new T.WebGLRenderer({canvas, antialias: true, alpha: true});
  draw.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(32, 1, 0.1, 50), look = new OrbitControls(camera, canvas);
  Object.assign(look, {enablePan: false, enableDamping: !still, dampingFactor: 0.08, minDistance: 1.32, maxDistance: 7,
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
  // US state lines, shown once the reader zooms in.
  const states = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: .13, depthWrite: false}));
  scene.add(states);
  fetch('vendor/states.json').then(r => r.json()).then(b => { const v = []; for (const a of b.arcs) for (let k = 0; k + 3 < a.length; k += 2) v.push(...place(a[k + 1] / b.scale, a[k] / b.scale, 1.0018), ...place(a[k + 3] / b.scale, a[k + 2] / b.scale, 1.0018)); states.geometry = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(v, 3)); }).catch(console.error);

  // Routes: each line is a flat ribbon that keeps its width in pixels at any zoom. One mesh holds them all.
  const BEND = 40, ribbon = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({transparent: true, depthWrite: false, side: T.DoubleSide,
    uniforms: {size: {value: new T.Vector2(1, 1)}, t: {value: 0}, picked: {value: -1}, over: {value: -1}},
    vertexShader: `attribute vec3 next;attribute vec4 look;attribute float side,along,id;uniform vec2 size;uniform float picked,over;varying float u,o,e,p;varying vec3 c;
      void main(){vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.),b=projectionMatrix*modelViewMatrix*vec4(next,1.);
      vec2 d=(b.xy/b.w-a.xy/a.w)*size;d=length(d)<1e-5?vec2(1.,0.):normalize(d);p=abs(id-picked)<.5?1.:0.;float h=abs(id-over)<.5?1.:0.,w=mod(look.w,100.)*.1;
      w=max(w,max(p*2.6,h*2.4))+1.;a.xy+=vec2(-d.y,d.x)*side*w*2./size*a.w;gl_Position=a;u=along;e=side;o=floor(look.w/100.)*.01;o=max(o,max(p,h*.95));c=p>.5?vec3(1.,.82,.29):h>.5?vec3(1.):look.rgb;}`,
    fragmentShader: `uniform float t;varying float u,o,e,p;varying vec3 c;void main(){float k=1.-smoothstep(1.-1.6*fwidth(e),1.,abs(e)),d=fract(u-t),a=.62+.38*smoothstep(.55,1.,d);gl_FragColor=vec4(c,o*k*mix(a,1.,p));
      #include <colorspace_fragment>
      }`}));
  ribbon.visible = false; ribbon.frustumCulled = false; scene.add(ribbon);
  let ways = [], jets = [], picked = null, over = null, sparkle = null;
  const traffic = new T.InstancedMesh(fleet.geometry, new T.MeshBasicMaterial({color: 0xffffff, side: T.DoubleSide}), 1200);
  traffic.setColorAt(0, new T.Color('#fff')); traffic.count = 0; traffic.frustumCulled = false; scene.add(traffic);
  const arc = (a, b) => {                                       // The great circle, lifted in the middle. Longer routes rise higher.
    const far = Math.max(.002, a.angleTo(b)), s = Math.sin(far);
    return {far, at: u => a.clone().multiplyScalar(Math.sin((1 - u) * far) / s).addScaledVector(b, Math.sin(u * far) / s).setLength(1.0025 + far * .13 * Math.sin(Math.PI * u))};
  };
  // list: [{id, from, to}]. Called once, since the lines never move. paintRoutes then sets how each one looks.
  function setRoutes(list) {
    ribbon.visible = !!list; traffic.count = 0; ways = []; jets = []; picked = over = null; ribbon.material.uniforms.picked.value = ribbon.material.uniforms.over.value = -1;
    if (!list) { paths.delete('ship'); return; }
    const n = list.length * BEND * 2, pos = new Float32Array(n * 3), nxt = new Float32Array(n * 3), side = new Float32Array(n), along = new Float32Array(n), id = new Float32Array(n), face = [];
    ways = list.map((r, i) => {
      const {far, at} = arc(place(...r.from), place(...r.to)), pts = Array.from({length: BEND}, (_, k) => at(k / (BEND - 1)));
      pts.forEach((p, k) => {
        const q = k < BEND - 1 ? pts[k + 1] : p.clone().multiplyScalar(2).sub(pts[k - 1]);
        for (const s of [0, 1]) { const v = (i * BEND + k) * 2 + s; pos.set([p.x, p.y, p.z], v * 3); nxt.set([q.x, q.y, q.z], v * 3); side[v] = s * 2 - 1; along[v] = k / (BEND - 1) * Math.max(1, Math.round(far * 7)); id[v] = i; }
        if (k < BEND - 1) { const v = (i * BEND + k) * 2; face.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
      });
      return {id: r.id, pts, at, far, on: true};
    });
    const g = new T.BufferGeometry(); for (const [k, a, w] of [['position', pos, 3], ['next', nxt, 3], ['side', side, 1], ['along', along, 1], ['id', id, 1], ['look', new Float32Array(n * 4), 4]]) g.setAttribute(k, new T.BufferAttribute(a, w));
    g.setIndex(face); ribbon.geometry.dispose(); ribbon.geometry = g;
  }
  // looks: for each line, {color, wide in pixels, strong 0 to 1, flights a month, hours, freight} or null when it did not fly.
  function paintRoutes(looks, chosen) {
    const a = ribbon.geometry.attributes.look, tint = new T.Color(); jets = [];
    looks.forEach((q, i) => {
      const w = ways[i]; w.on = !!q && q.strong > .1;
      tint.set(q?.color || '#000'); const v = [tint.r, tint.g, tint.b, q ? Math.round(q.strong * 100) * 100 + Math.min(99, Math.round(q.wide * 5)) : 0];
      for (let k = 0; k < BEND * 2; k++) a.array.set(v, (i * BEND * 2 + k) * 4);
      if (w.on) for (const [flights, hours, freight] of q.jets || []) for (let j = 0; j < flights; j++) jets.push({w, i, hours, freight, start: (j + ((i * 7919 + j * 104729) % 1000) / 1000) / flights * 730});
    });
    a.needsUpdate = true; pickRoute(chosen);
  }
  function pickRoute(i) { picked = i ?? null; ribbon.material.uniforms.picked.value = picked ?? -1; if (picked == null) paths.delete('ship'); else paths.set('ship', {getPoint: u => ways[picked].at(u)}); }
  // Flights are spread over a 730-hour month, so the number in the air at once is the month's true average.
  function moveJets(t) {
    const hour = still ? 100 : t / 1000 * .5, size = .0011 * Math.min(1.15, camera.position.length() / 3.2), F = FREIGHT, B = BELLY; let n = 0;
    for (const j of jets) {
      const age = (hour + j.start) % 730; if (age > j.hours || n >= 1200) continue;
      if (picked != null && sparkle && j.i !== picked) continue;
      const u = age / j.hours, v = j.w.at(u), out = v.clone().normalize(), nose = j.w.at(Math.min(1, u + .01)).sub(j.w.at(Math.max(0, u - .01)));
      nose.addScaledVector(out, -nose.dot(out)).normalize(); const k = size * (j.i === picked ? 1.7 : 1);
      m4.makeBasis(nose.clone().cross(out), nose, out).scale(new T.Vector3(k, k, k)).setPosition(v.addScaledVector(out, .003));
      traffic.setMatrixAt(n, m4); traffic.setColorAt(n, j.freight ? F : B); n++;
    }
    traffic.count = n; traffic.instanceMatrix.needsUpdate = true; traffic.instanceColor.needsUpdate = true;
  }
  const FREIGHT = new T.Color('#ffffff'), BELLY = new T.Color('#8fa6c9');
  // The line closest to the pointer, measured on the screen.
  function nearestRoute(x, y, reach = 9) {
    const m = m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements, W = box.clientWidth / 2, H = box.clientHeight / 2, cam = camera.position; let best = null, near = reach;
    ways.forEach((w, i) => {
      if (!w.on) return;
      let px = 0, py = 0, ok = false;
      for (const p of w.pts) {
        const inside = cam.x * p.x + cam.y * p.y + cam.z * p.z > p.length() * 1.0, d = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15], sx = ((m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12]) / d + 1) * W, sy = (1 - (m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13]) / d) * H;
        if (ok && inside) { const vx = sx - px, vy = sy - py, k = Math.max(0, Math.min(1, ((x - px) * vx + (y - py) * vy) / (vx * vx + vy * vy || 1))), q = Math.hypot(px + vx * k - x, py + vy * k - y) - (i === picked ? .5 : 0); if (q < near) { near = q; best = i; } }
        px = sx; py = sy; ok = inside;
      }
    });
    return best;
  }

  const paths = new Map(), GOOD = new T.Color('#4fe0ae'), BAD = new T.Color('#ff7a52');
  let cargo = null, shown = [], chosen = null, follow = false;

  const byEl = new Map();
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
    labels.innerHTML = ''; byEl.clear();
    for (const l of [...list].sort((a, b) => b.selected - a.selected || b.weight - a.weight)) {
      const e = document.createElement('button');
      e.textContent = l.name; e.className = (l.now ? 'now ' : '') + (l.selected ? 'sel' : ''); e.tabIndex = -1;
      e.onclick = () => onLane(l.code);
      labels.append(e); byEl.set(e, l); l.el = e; l.v = place(...l.to, 1.012);
    }
  }

  // Every route in the network as one set of thin lines. Heavier routes are brighter.
  let links = [], threads = [];
  const nearestWeb = (x, y) => { const keep = ways, was = picked; ways = threads; picked = null; const i = nearestRoute(x, y, 6); ways = keep; picked = was; return i; };
  function setWeb(routes) {
    links = routes || []; threads = links.map(() => ({on: true, pts: []}));
    web.visible = !!routes; web.geometry.dispose(); web.geometry = new T.BufferGeometry();
    const at = [], tint = [];
    for (const [k, [from, to, t]] of links.entries()) {
      const a = place(...from), b = place(...to), far = a.angleTo(b), s = Math.sin(far) || 1, glow = Math.min(1, .3 + Math.sqrt(t) / 90), n = 28;
      const point = u => a.clone().multiplyScalar(Math.sin((1 - u) * far) / s).addScaledVector(b, Math.sin(u * far) / s).setLength(1.003 + far * .13 * Math.sin(Math.PI * u));
      let last = point(0); threads[k].pts.push(last);
      for (let i = 1; i <= n; i++) { const next = point(i / n); at.push(...last, ...next); threads[k].pts.push(next); tint.push(.42 * glow, .56 * glow, glow, .42 * glow, .56 * glow, glow); last = next; }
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
      const l = byEl.get(e);
      if (!l || l.near && camera.position.length() > l.near || !seen(l.v)) continue;
      const [x, y] = flat(l.v), w = e.dataset.w ||= l.name.length * 7.6 + 18, r = [x + 6, y - 13, x + 6 + +w, y + 13];
      if (!l.selected && (r[2] > box.clientWidth || (r[2] > box.clientWidth - 72 && r[1] < 124)) || !l.selected && taken.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
      taken.push(r); e.hidden = false; e.style.transform = `translate(${r[0].toFixed(1)}px,${r[1].toFixed(1)}px)`;
    }
  }

  function nearest(e) {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    let best = null, near = 15;
    for (const [kind, list] of [['box', shown], ['airport', airports], ['plane', cargo || web.visible || ribbon.visible ? [] : planes]]) for (const q of list) {
      if (!q.v || !seen(q.v)) continue;
      const [a, c] = flat(q.v), d = Math.hypot(a - x, c - y) + (kind === 'airport' ? 1 : 0);
      if (d < near) { near = d; best = {kind, item: q}; }
    }
    if (ribbon.visible && (!best || best.kind === 'airport' && near > 8)) { const i = nearestRoute(x, y, e.pointerType === 'touch' ? 16 : 9); if (i != null) best = {kind: 'route', item: i}; }
    if (web.visible && !best) { const i = nearestWeb(x, y); if (i != null) best = {kind: 'web', item: links[i]}; }
    return best;
  }
  let down = [0, 0];
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; fly = null; if (follow) { follow = false; onDrag(); } });
  let due = 0;
  canvas.addEventListener('pointermove', e => {
    if (e.buttons || performance.now() < due) return;
    due = performance.now() + 30; hot = nearest(e); canvas.style.cursor = hot ? 'pointer' : 'grab'; ribbon.material.uniforms.over.value = hot?.kind === 'route' ? hot.item : -1; onHover(hot, e);
  });
  canvas.addEventListener('pointerleave', () => { ribbon.material.uniforms.over.value = -1; onHover(null); });
  canvas.addEventListener('click', e => {
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const q = nearest(e); onHover(q, e);
    if (q?.kind === 'airport') onAirport(q.item.code);
    if (q?.kind === 'box') onBox(q.item.id);
    if (q?.kind === 'route' || q?.kind === 'web') { onHover(null); onRoute(q.kind, q.item); }
  });

  let fly = null, distance = 3.7;
  function focus(at, instant) {
    follow = false;
    const to = place(Math.max(-35, Math.min(55, at[0])), at[1]).multiplyScalar(distance);
    if (instant || still) { camera.position.copy(to); look.update(); fly = null; } else fly = {from: camera.position.clone(), to, start: performance.now()};
  }
  function route(a, b, fit) {                                 // Turn to the middle of a route. Fit moves closer for a short one.
    const p = place(...a), q = place(...b), m = p.clone().add(q); if (m.length() < .01) m.copy(p); m.normalize();
    if (fit) distance = Math.min(wide < 1 ? 7 : 5.2, Math.max(1.6, 1.4 + p.angleTo(q) * 1.75) * (aside ? 1.28 : 1) * (wide < 1 ? 1.3 : 1));
    focus([Math.asin(m.y) / RAD, Math.atan2(m.z, -m.x) / RAD - 180]);
  }
  function post(a, b) {                                        // Look at the end of a route from the south, so that its post stands up.
    const turn = ((a[1] - b[1] + 540) % 360) - 180;
    focus([Math.max(-35, b[0] - 30), b[1] + Math.sign(turn) * Math.min(26, Math.abs(turn) * .3)]);
  }
  let low = false, aside = 0;
  function shift(px) { aside = px; drop(low); }                // Move the Earth left, to make room for the details.
  function drop(on) {                                          // Lower the Earth in the frame, to leave sky for the posts.
    low = on; const w = box.clientWidth, h = box.clientHeight;
    if (low) camera.setViewOffset(w, h, 0, -h * (wide < 1.25 ? .2 : .27), w, h); else if (aside) camera.setViewOffset(w, h, aside, 0, w, h); else camera.clearViewOffset();
  }
  const far0 = () => wide < 1 ? 3.75 / Math.max(wide, .62) : 3.75;
  function away() { distance = far0(); camera.position.setLength(distance); look.update(); }
  function zoom(f) { distance = Math.max(1.4, Math.min(6.5, camera.position.length() * f)); camera.position.setLength(distance); look.update(); }

  let sized = false;
  function resize() {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    if (Math.abs(w / h / wide - 1) > .25) sized = false;         // Keep the reader's zoom unless the shape really changed.
    wide = w / h; draw.setSize(w, h, false); camera.aspect = wide; camera.updateProjectionMatrix(); drop(low);
    ribbon.material.uniforms.size.value.set(w, h); if (!sized) { distance = far0(); camera.position.setLength(distance); sized = true; }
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
    look.update(); states.visible = camera.position.length() < 3.1; if (ribbon.visible) moveJets(t); if (cargo) moveBoxes(); else if (web.visible || ribbon.visible) fleet.count = 0; else movePlanes(now);
    if (!still) {
      ribbon.material.uniforms.t.value = t / 2600 % 1;
      for (const f of flows.children) f.material.uniforms.t.value = t / 2600;
      for (const r of ports.children) if (r.userData.pulse) { const k = t / 1700 % 1; r.scale.setScalar(1 + 1.4 * k); r.material.opacity = 1 - k; }
    }
    draw.render(scene, camera); setLabels(); setSigns();
  });
  return {setRoutes, paintRoutes, pickRoute, away, shift, quiet: on => { sparkle = on; }, setLanes, setAirports, setPlanes: p => { planes = p; }, setClock: f => { clock = f; }, focus, route, post, drop, zoom, setWeb, setPosts, outline,
    setCargo, choose: (id, go) => { chosen = id; follow = go; if (go) fly = null; }};
}
