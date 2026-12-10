// One WebGL2 context draws the abzu field (Bayer-dithered water) behind the modules and the glass
// of the keys that sit on it (the page title's actions). Two passes: the water is solved once per dot cell into a tiny texture,
// then each pixel only looks its cell up and draws a round dot. The lens reads the same texture
// at bent coordinates, so it refracts what is really behind it for free. The loop runs only while
// something moves, at 30 fps for the water and 60 while a control travels, and then stops.

const VS = `#version 300 es
in vec2 a;
void main(){ gl_Position = vec4(a, 0., 1.); }`;

const MAXR = 8;
const MAXL = 4;

// Pass 1: one fragment per dot cell. R = dot on, G = crest (gold).
const CELLS = `#version 300 es
precision highp float;
out vec4 o;
uniform float uT; uniform vec2 uFocus; uniform vec3 uPtr; uniform vec3 uWake;
uniform vec4 uRing[${MAXR}]; uniform float uRingS[${MAXR}]; uniform int uRings;
float bayer(vec2 c){
  int x = int(mod(c.x, 4.)), y = int(mod(c.y, 4.));
  int m[16] = int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5);
  return (float(m[y*4+x]) + .5) / 16.;
}
void main(){
  vec2 c = floor(gl_FragCoord.xy);
  float dx = c.x - uFocus.x, dy = (c.y - uFocus.y) * 1.3, dd = sqrt(dx*dx + dy*dy);
  float v = sin(c.x*.07 + uT*.5) + sin(c.y*.11 - uT*.35) + sin((c.x+c.y)*.045 + uT*.25) + 1.4*sin(dd*.16 - uT*1.1);
  v = (v + 4.4) / 8.8; v = v*v*(3. - 2.*v); v *= .62;
  float lit = 0.;
  if (uPtr.z > .5) {
    vec2 pp = c - uPtr.xy;
    lit += .42 * exp(-dot(pp, pp) / 60.);
    if (uWake.z > .02) {
      float along = -(pp.x*uWake.x + pp.y*uWake.y), across = abs(pp.x*uWake.y - pp.y*uWake.x);
      if (along > 0. && along < 40.) lit += uWake.z * .5 * exp(-along/14.) * exp(-(across*across)/(8. + along*1.4));
    }
  }
  for (int i = 0; i < ${MAXR}; i++) {
    if (i >= uRings) break;
    vec4 r = uRing[i];
    float band = length(c - r.xy) - r.z * uRingS[i];
    if (band > -3. && band < 3.) lit += r.w * exp(-r.z*1.3) * (1. - abs(band)/3.);
  }
  v += lit;
  float on = v > bayer(c) ? 1. : 0.;
  float hot = (lit > .32 || (v > .5 && dd < 30.)) ? 1. : 0.;
  o = vec4(on, hot * on, 0., 1.);
}`;

// Pass 2: every pixel. Dots from the cell texture, and the lenses on top.
const DRAW = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uCells; uniform vec2 uRes; uniform float uDpr; uniform float uCell;
uniform vec3 uInk; uniform float uInkA; uniform float uSigA; uniform vec3 uBg; uniform float uDark;
uniform int uN; uniform vec4 uLens[${MAXL}]; uniform vec3 uLensP[${MAXL}]; uniform vec3 uLensC[${MAXL}]; // radius, swell, tint · tint colour
const vec3 GOLD = vec3(0.949, 0.663, 0.0);

vec4 field(vec2 q, float s){
  vec2 c = floor(q / uCell + .5);
  ivec2 size = textureSize(uCells, 0);
  if (c.x < 0. || c.y < 0. || c.x >= float(size.x) || c.y >= float(size.y)) return vec4(0.);
  vec2 st = texelFetch(uCells, ivec2(c.x, float(size.y) - 1. - c.y), 0).rg;
  if (st.r < .5) return vec4(0.);
  bool hot = st.g > .5;
  float d = length(q - c * uCell);
  float rad = hot ? 1.6 : 1.4;
  float aa = .75 / (uDpr * s);
  float al = (hot ? uSigA : uInkA) * smoothstep(rad + aa, rad - aa, d);
  return vec4((hot ? GOLD : uInk) * al, al);
}
float sdBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
vec4 over(vec4 top, vec4 bot){ return top + bot * (1. - top.a); }

void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;
  vec4 col = field(p, 1.);
  for (int i = 0; i < ${MAXL}; i++) {
    if (i >= uN) break;
    vec4 L = uLens[i]; vec3 P = uLensP[i];
    float sw = P.y;
    vec2 hs = L.zw * .5 * (1. + sw * vec2(.18, .3));
    vec2 ctr = L.xy + L.zw * .5;
    float r = min(P.x * (1. + sw * .3), min(hs.x, hs.y));
    vec2 lp = p - ctr;
    float sd = sdBox(lp, hs, r);
    if (sd > 12.) continue;
    if (sd > 0.) { // soft contact shadow
      float sh = sdBox(lp - vec2(0., 2.), hs, r);
      col = over(vec4(0., 0., 0., .07 * (1. - uDark*.4) * pow(clamp(1. - sh/10., 0., 1.), 2.)), col);
      continue;
    }
    vec2 g = normalize(vec2(sdBox(lp + vec2(.5, 0.), hs, r) - sdBox(lp - vec2(.5, 0.), hs, r),
                            sdBox(lp + vec2(0., .5), hs, r) - sdBox(lp - vec2(0., .5), hs, r)) + 1e-5);
    float edge = -sd;
    float tint = P.z * (1. - .45 * smoothstep(.05, .5, sw)); // stays readable while it swells
    float bend = pow(1. - smoothstep(0., 12., edge), 2.);
    float mag = 1.22 + sw * .35;
    vec4 inside = field(ctr + lp / mag + g * bend * 16., mag);
    vec3 frost = mix(uBg, vec3(1.), .55 - uDark * .45);
    vec4 glass = over(inside * (1. - .25 * (1. - uDark)), vec4(frost, 1.) * (.5 - uDark * .3));
    glass = mix(glass, vec4(uLensC[i], 1.), tint);
    float rim = 1. - smoothstep(0., 1.4, edge);
    float lightSide = dot(g, normalize(vec2(-.6, -.8)));
    glass.rgb += glass.a * rim * (max(lightSide, 0.) * (.55 + uDark * .25) + .12 + uDark * .1) * (1. - tint * .6);
    glass.rgb *= 1. - rim * max(-lightSide, 0.) * .18;
    col = mix(col, glass, clamp(.5 - sd * uDpr, 0., 1.));
  }
  o = col;
}`;

// Glass keys: the page title's actions. The gold one is tinted gold at rest; the others are clear.
const LENS_KEYS = '.title .actions .key:not(.ghost), .page-head .actions .key:not(.ghost)';
const PRESS_MS = 420;

/** Starts the field on `canvas`; returns a stop function, or null without WebGL2. */
export function startField(canvas: HTMLCanvasElement) {
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const ctx = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!ctx) return null;
  const gl: WebGL2RenderingContext = ctx;
  const off = new AbortController();
  const on = { passive: true, signal: off.signal } as const;

  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  const vs = sh(gl.VERTEX_SHADER, VS);
  function program(fs: string) {
    const p = gl.createProgram()!;
    gl.attachShader(p, vs);
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const cache: Record<string, WebGLUniformLocation | null> = {};
    const u = (k: string) => (k in cache ? cache[k]! : (cache[k] = gl.getUniformLocation(p, k)));
    return { p, u };
  }
  const cells = program(CELLS);
  const draw = program(DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  const fbo = gl.createFramebuffer();

  const CELL = 11;
  let w = 0, h = 0, cols = 0, rows = 0, dpr = 1;
  let t = Math.random() * 100, speed = 1, last = 0, lastDraw = 0, raf = 0, awakeUntil = 0, fastUntil = 0;
  let quiet = root.classList.contains('quiet');
  const focus = { x: 0.7, y: 0.3 };
  const ptr = { x: -999, y: -999, vx: 0, vy: 0, seen: false, last: 0 };
  const rings: { x: number; y: number; born: number; amp: number; speed: number }[] = [];
  let travelled = 0;
  const slow: number[] = [];
  const pressed = new WeakMap<Element, number>();
  const colors = { ink: [0, 0, 0], bg: [0, 0, 0], sig: [0, 0, 0], inkA: 0.38, sigA: 0.6, dark: 0 };

  const rgb = (v: string) => {
    const n = parseInt(v.trim().replace('#', ''), 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };
  const recolor = () => {
    const cs = getComputedStyle(root);
    const dark = root.dataset.ed === 'negra';
    Object.assign(colors, {
      ink: rgb(cs.getPropertyValue('--abzu')),
      bg: rgb(cs.getPropertyValue('--bg')),
      sig: rgb(cs.getPropertyValue('--sig')),
      inkA: dark ? 0.5 : 0.38,
      sigA: dark ? 0.75 : 0.6,
      dark: dark ? 1 : 0,
    });
    poke(0);
  };
  const resize = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth;
    h = innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    cols = Math.ceil(w / CELL) + 2;
    rows = Math.ceil(h / CELL) + 2;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    poke(0);
  };

  const animated = () => !reduce.matches && !quiet;
  const rv = new Float32Array(MAXR * 4);
  const rs = new Float32Array(MAXR);
  const lv = new Float32Array(MAXL * 4);
  const lp = new Float32Array(MAXL * 3);
  const lc = new Float32Array(MAXL * 3);

  // A pressed key swells once and settles back.
  const swell = (el: Element) => {
    const p = (performance.now() - (pressed.get(el) ?? -1e9)) / PRESS_MS;
    return p >= 0 && p < 1 ? Math.sin(Math.PI * p) * 0.8 : 0;
  };

  function render() {
    if (ptr.seen) {
      focus.x += (ptr.x / (w / CELL) - focus.x) * 0.06;
      focus.y += (ptr.y / (h / CELL) - focus.y) * 0.06;
    }
    if (performance.now() - ptr.last > 60) {
      ptr.vx *= 0.88;
      ptr.vy *= 0.88;
    }
    const sp = Math.hypot(ptr.vx, ptr.vy);
    while (rings.length && t - rings[0]!.born > 3.2) rings.shift();

    // Pass 1: water per cell. Cell rows are stored bottom-up, like the framebuffer.
    const { u: u1 } = cells;
    gl.useProgram(cells.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, cols, rows);
    gl.uniform1f(u1('uT'), t);
    gl.uniform2f(u1('uFocus'), focus.x * (w / CELL), focus.y * (h / CELL));
    gl.uniform3f(u1('uPtr'), ptr.x, ptr.y, ptr.seen && animated() ? 1 : 0);
    gl.uniform3f(u1('uWake'), sp > 0.01 ? ptr.vx / sp : 0, sp > 0.01 ? ptr.vy / sp : 0, Math.min(sp / 90, 1));
    rings.forEach((r, i) => {
      rv.set([r.x, r.y, t - r.born, r.amp], i * 4);
      rs[i] = r.speed;
    });
    gl.uniform4fv(u1('uRing[0]'), rv);
    gl.uniform1fv(u1('uRingS[0]'), rs);
    gl.uniform1i(u1('uRings'), rings.length);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: dots and glass at full resolution.
    const { u } = draw;
    gl.useProgram(draw.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1i(u('uCells'), 0);
    gl.uniform2f(u('uRes'), w, h);
    gl.uniform1f(u('uDpr'), dpr);
    gl.uniform1f(u('uCell'), CELL);
    gl.uniform3fv(u('uInk'), colors.ink);
    gl.uniform3fv(u('uBg'), colors.bg);
    gl.uniform1f(u('uInkA'), colors.inkA);
    gl.uniform1f(u('uSigA'), colors.sigA);
    gl.uniform1f(u('uDark'), colors.dark);
    let n = 0;
    if (root.classList.contains('glass')) {
      for (const el of document.querySelectorAll(LENS_KEYS)) {
        if (n === MAXL) break;
        const b = el.getBoundingClientRect();
        if (!b.width || b.bottom < -20 || b.top > h + 20) continue;
        const gold = el.classList.contains('go');
        lv.set([b.left, b.top, b.width, b.height], n * 4);
        lp.set([parseFloat(getComputedStyle(el).borderTopLeftRadius) || 12, swell(el), gold ? 1 : 0], n * 3);
        lc.set(colors.sig, n * 3);
        n++;
      }
    }
    gl.uniform1i(u('uN'), n);
    gl.uniform4fv(u('uLens[0]'), lv);
    gl.uniform3fv(u('uLensP[0]'), lp);
    gl.uniform3fv(u('uLensC[0]'), lc);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function frame(now: number) {
    raf = 0;
    if (document.hidden) return;
    const live = animated() && (now < awakeUntil || speed > 0.01);
    // Water at 30 fps; a pressed key gets every frame.
    if (live && now >= fastUntil && now - lastDraw < 31) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const dt = last ? Math.min(now - last, 100) : 16;
    last = now;
    lastDraw = now;
    if (animated()) {
      // A device that cannot keep up goes quiet for good.
      slow.push(dt);
      if (slow.length > 20) slow.shift();
      if (slow.length === 20 && slow.filter((d) => d > 50).length > 6) {
        quiet = true;
        root.classList.add('quiet');
        root.classList.remove('glass');
      }
      speed += ((now < awakeUntil ? 1 : 0) - speed) * 0.08;
      t += (dt / 1000) * speed;
    }
    render();
    if (live || now < fastUntil) raf = requestAnimationFrame(frame);
    else {
      last = 0;
      slow.length = 0;
    }
  }

  /** Keep the water moving for `ms` more (0 = redraw once). `fast` = a key is swelling. */
  function poke(ms = 8000, fast = false) {
    const now = performance.now();
    if (animated() && ms) awakeUntil = Math.max(awakeUntil, now + ms);
    if (fast) fastUntil = Math.max(fastUntil, now + ms);
    if (!raf) raf = requestAnimationFrame(frame);
  }

  const drop = (x: number, y: number, amp: number, s: number) => {
    rings.push({ x, y, born: t, amp, speed: s });
    if (rings.length > MAXR) rings.shift();
  };
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const x = e.clientX / CELL, y = e.clientY / CELL, now = performance.now();
    if (ptr.seen) {
      const dts = Math.max(8, now - ptr.last) / 1000;
      const dx = x - ptr.x, dy = y - ptr.y;
      ptr.vx = ptr.vx * 0.7 + (dx / dts) * 0.3;
      ptr.vy = ptr.vy * 0.7 + (dy / dts) * 0.3;
      travelled += Math.hypot(dx, dy);
      // A ring every few cells of travel; faster strokes make stronger, faster rings.
      if (travelled > 3.5) {
        travelled = 0;
        const s = Math.min(Math.hypot(ptr.vx, ptr.vy), 160);
        drop(x, y, 0.25 + Math.min(s / 160, 1) * 0.55, 10 + s * 0.12);
      }
    }
    ptr.x = x; ptr.y = y; ptr.seen = true; ptr.last = now;
    poke();
  }, on);
  addEventListener('pointerdown', (e) => {
    drop(e.clientX / CELL, e.clientY / CELL, 1.1, 28);
    const key = e.target instanceof Element && e.target.closest(LENS_KEYS);
    if (key) {
      pressed.set(key, performance.now());
      poke(PRESS_MS, true);
    } else poke();
  }, on);
  document.addEventListener('pointerleave', () => { ptr.seen = false; }, { signal: off.signal });
  addEventListener('scroll', () => poke(0), on);
  addEventListener('resize', resize, on);
  document.addEventListener('visibilitychange', () => !document.hidden && poke(2000), { signal: off.signal });
  reduce.addEventListener('change', () => { syncGlass(); poke(0); }, { signal: off.signal });
  canvas.addEventListener('webglcontextlost', () => {
    quiet = true;
    root.classList.remove('glass');
  }, { signal: off.signal });
  // Views change without the pointer moving (keyboard, data): redraw so the glass follows its key.
  const seen = new MutationObserver(() => poke(0));
  seen.observe(document.body, { childList: true, subtree: true });
  const edition = new MutationObserver(recolor);
  edition.observe(root, { attributes: true, attributeFilter: ['data-ed'] });

  function syncGlass() {
    root.classList.toggle('glass', animated());
  }

  syncGlass();
  recolor();
  resize();
  poke(6000);
  return () => {
    off.abort();
    seen.disconnect();
    edition.disconnect();
    cancelAnimationFrame(raf);
    root.classList.remove('glass');
  };
}
