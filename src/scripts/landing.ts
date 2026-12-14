// The landing page's code. index.astro loads it once the HTML is ready.

// set by the small inline script at the top of index.astro, which runs first
declare const heroDeadline: number;
declare const heroFallback: ReturnType<typeof setTimeout> | undefined;

// =====================================================
// Hero parallax: mouse movement + scrolling
// =====================================================

const hero = document.querySelector<HTMLElement>('.hero')!;
const title = hero.querySelector<HTMLElement>('.hero-title')!;
const layers = [...hero.querySelectorAll<HTMLImageElement>('.layer')];
// anything else in the hero with data-scroll (e.g. the sign-up bar) also
// lags behind while scrolling, like the layers. No mouse movement.
const scrollers = [...hero.querySelectorAll<HTMLElement>('[data-scroll]:not(.layer)')];
// how far each of those may drift before it would reach the torn edge of
// the next section (worked out in updateScales, on load and resize)
let room = scrollers.map(() => Infinity);
const tornBelow = document.querySelector<HTMLElement>('.torn-top');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Reveal the lettering in pen order, then leave the original paths unmasked.
type Play = (element: Element, frames: Keyframe[], options?: KeyframeAnimationOptions) => void;
type Pose = (offset: number, scale: number, angle: number, easing: string) => Keyframe;

function animateLogo(logo: Element, play: Play, pose: Pose, out: string) {
  const ink = logo.querySelector('.logo-ink')!;
  ink.setAttribute('mask', 'url(#pen)');
  const strokes = [...logo.querySelectorAll<SVGGeometryElement>('[data-start]')];
  let inkEnd = 0;
  strokes.forEach(stroke => {
    const delay = Number(stroke.dataset.start);
    const duration = Number(stroke.dataset.time);
    inkEnd = Math.max(inkEnd, delay + duration);
    const length = Math.ceil(stroke.getTotalLength()) + 2;
    stroke.style.strokeDasharray = String(length);
    play(stroke, [{strokeDashoffset: length}, {strokeDashoffset: 0}], {
      delay, duration,
      easing: stroke.dataset.easing || 'linear',
      fill: 'both'
    });
  });
  // Clear any subpixel gaps in the trace once the flourish finishes.
  play(logo.querySelector('.ink-finish')!, [{opacity:0}, {opacity:1}], {delay: inkEnd, duration: 35, fill:'forwards'});

  play(logo.querySelector('.logo-star')!, [pose(0,0,-32,out), pose(.6,1.09,4,'ease-in-out'), pose(1,1,0,'linear')],
    {delay: 85, duration: 390, fill:'backwards'});

  play(logo.querySelector('.logo-cap')!, [
    {transform:'translateY(-36%) rotate(14deg)', opacity:0, easing:'cubic-bezier(.3,0,.6,1)'},
    {transform:'translateY(4%) rotate(-6deg) scale(1.04,.92)', opacity:1, offset:.38, easing:out},
    {transform:'translateY(-9%) rotate(5deg) scale(.98,1.04)', offset:.59, easing:'ease-in'},
    {transform:'translateY(1.5%) rotate(-2deg) scale(1.01,.98)', offset:.77, easing:out},
    {transform:'translateY(-1.5%) rotate(1deg)', offset:.88, easing:'ease-in-out'},
    {transform:'none'}
  ], {duration: 620, delay: 25, fill:'backwards'});

  play(logo.querySelector('.logo-parcels')!, [
    {opacity:0, transform:'translateY(30%) scale(.86)', easing:out},
    {opacity:1, transform:'translateY(-5%) scale(1.03)', offset:.62, easing:'ease-in-out'},
    {transform:'none'}
  ], {delay: 235, duration: 310, fill:'backwards'});

  const glint = document.createElement('span');
  glint.className = 'star-glint';
  logo.append(glint);
  play(glint, [pose(0,0,-45,out), pose(.45,1,0,'ease-in'), pose(1,0,45,'linear')],
    {delay: 290, duration: 340, fill:'both'});
  return () => {
    ink.removeAttribute('mask');
    glint.remove();
  };
}

// Measure the glide in viewport pixels, leaving the title’s CSS scale intact.
async function enterLogo() {
  const root = document.documentElement;

  const logo = title.querySelector('.hero-logo')!;
  const signup = hero.querySelector('.signup')!;
  if (!root.classList.contains('entering')) return;
  root.classList.remove('entering');
  if (scrollY || signup.matches(':focus-within')) return;

  const box = logo.getBoundingClientRect();
  const x = innerWidth / 2 - box.left - box.width / 2;
  const y = Math.min(innerHeight, hero.clientHeight) / 2 - box.top - box.height / 2;
  const zoom = Math.min(1.65, innerWidth * .89 / box.width, innerHeight * .85 / box.height);
  if (zoom <= 1) return;

  const duration = 1150;
  const center = `${x}px ${y}px`;
  const glide = 'cubic-bezier(.65,0,.15,1)';
  const out = 'cubic-bezier(.18,.8,.25,1)';
  const animations: Animation[] = [];
  const play: Play = (element, frames, options = {}) => {
    animations.push(element.animate(frames, { duration, ...options }));
  };

  play(title, [
    { translate: center, opacity: 0, easing: out },
    { translate: center, opacity: 1, offset: .14 },
    { translate: center, offset: .38, easing: glide },
    { translate: '0px 0px' }
  ]);
  const pose: Pose = (offset, scale, angle, easing) => ({
    offset, transform: `rotate(${angle}deg) scale(${scale})`, easing
  });
  play(logo, [
    pose(0, zoom * .93, 0, out),
    pose(.38, zoom, 0, glide),
    pose(1, 1, 0, 'linear')
  ]);

  const restore = animateLogo(logo, play, pose, out);
  play(signup, [{opacity:0, transform:'translateY(12px)'}, {opacity:1, transform:'none'}],
    {delay: duration * .48, duration: 290, easing: out, fill:'backwards'});
  const start = duration * .77;
  title.querySelectorAll('.tag-line').forEach((line, i) => {
    play(line, [
      {opacity:0, transform:'translate(-.35em, .48em) rotate(2deg)'},
      {opacity:1, transform:'none'}
    ], {delay: start + i * 95, duration: 315, easing: out, fill:'backwards'});
  });
  play(title.querySelector('.big')!, [
    pose(0,.74,-9,out), pose(.62,1.07,2,'ease-in-out'), pose(1,1,0,'linear')
  ], {delay: start, duration: 325, fill:'backwards'});
  const finish = () => animations.forEach(animation => animation.finish());
  window.addEventListener('resize', finish);
  signup.addEventListener('focusin', finish);
  await Promise.allSettled(animations.map(animation => animation.finished));
  restore();
  animations.forEach(animation => animation.cancel());
  window.removeEventListener('resize', finish);
  signup.removeEventListener('focusin', finish);
}

async function waitForHero() {
  clearTimeout(heroFallback);
  const assets: Promise<unknown>[] = [...hero.querySelectorAll('img')].map(image => image.decode());
  for (const element of hero.querySelectorAll('.hero-tagline, .signup-bar input, .signup-bar button, .signup-who, .signup-continue')) {
    const style = getComputedStyle(element);
    assets.push(document.fonts.load(`${style.fontStyle} ${style.fontWeight} 16px ${style.fontFamily}`));
  }

  // A failed asset shouldn't skip the others. All share one deadline.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>(resolve => {
    timer = setTimeout(resolve, Math.max(0, heroDeadline - performance.now()));
  });
  await Promise.race([Promise.allSettled(assets), timeout]);
  clearTimeout(timer);
}

let playing = false;
async function startIntro() {
  if (reduceMotion) return;
  playing = true;
  try {
    await waitForHero();
    await enterLogo();
  } finally {
    playing = false;
    document.documentElement.classList.remove('entering');
  }
}
const introDone = startIntro();

// ---- Settings ----
const TITLE_DEPTH = 3.5; // mouse only, just below the sky’s 4px
const VERTICAL = 0.5; // up/down mouse movement, compared to left/right
const SAFETY = 6;     // extra pixels of cover on each edge, just in case
const EASE = 0.08;    // how quickly layers follow the mouse (0-1)

// ---- State ----
// Mouse position from -1 to 1. Y rests at -1 (= top), where the top
// of the art is fully visible.
let targetX = 0, targetY = -1;
let currentX = 0, currentY = -1;
let scrolled = 0;                  // px scrolled past the top of the hero
let scales = layers.map(() => 1);  // zoom per layer (see updateScales)
let running = false;

// ---- Size the hero to the shape of the art (taken from the sky layer) ----
function fitToArt() {
  const sky = layers[0];
  if (sky.naturalWidth) {
    hero.style.aspectRatio = `${sky.naturalWidth} / ${sky.naturalHeight}`;
  }
  updateScales();
}

// A layer that moves needs a tiny bit of zoom so its edge never slides
// into view. This works out the smallest zoom each layer needs.
function updateScales() {
  const w = hero.clientWidth, h = hero.clientHeight;
  if (!w || !h) return;
  // room below each drifting element: hero bottom, minus the torn edge
  // that overlaps it, minus a small gap. offsetTop/offsetHeight ignore the
  // drift itself, so this is measured from the element's resting spot.
  const edge = tornBelow ? -parseFloat(getComputedStyle(tornBelow).marginTop) || 0 : 0;
  // the gap to keep above the edge is --drift-gap in style.css
  room = scrollers.map((el) => {
    const gap = parseFloat(getComputedStyle(el).getPropertyValue('--drift-gap')) || 8;
    return Math.max(0, h - edge - (el.offsetTop + el.offsetHeight) - gap);
  });

  scales = layers.map((layer) => {
    if (reduceMotion) return 1;
    const depth = Number(layer.dataset.depth);
    const side = depth + SAFETY;               // room to move left & right
    const bottom = depth * VERTICAL + SAFETY;  // room to move up
    return 1 + Math.max((2 * side) / w, bottom / h);
  });
  render();
}

// ---- Draw the layers in their current positions ----
function render() {
  // The title drifts less than the sky (4px). Keep transform separate
  // from the entrance's translate so the glide lands without a jump.
  const driftX = -currentX * TITLE_DEPTH;
  const driftY = -((currentY + 1) / 2) * TITLE_DEPTH * VERTICAL;
  title.style.transform = `translate3d(${driftX}px, ${driftY}px, 0)`;

  layers.forEach((layer, i) => {
    const depth = Number(layer.dataset.depth);
    const lag = Number(layer.dataset.scroll || 0);

    const x = -currentX * depth;
    // mouse: layers only ever move UP from the top edge, never down
    const mouseY = -((currentY + 1) / 2) * depth * VERTICAL;
    // scroll: far layers rise more slowly than the page. Their top edge
    // is above the screen by then, so no gap can show.
    const scrollY = scrolled * lag;

    layer.style.transform =
      `translate3d(${x}px, ${mouseY + scrollY}px, 0) scale(${scales[i]})`;
  });

  // (data-max = the furthest it may drift, in px)
  scrollers.forEach((el, i) => {
    // drift, but never past data-max or into the torn edge below
    const y = Math.min(scrolled * Number(el.dataset.scroll), Number(el.dataset.max || Infinity), room[i]);
    const value = `0 ${Math.round(y)}px`;
    if (el.style.translate !== value) el.style.translate = value;  // only touch it when it changes
  });
}

// ---- Animation loop (only runs while something is moving) ----
function tick() {
  currentX += (targetX - currentX) * EASE;
  currentY += (targetY - currentY) * EASE;
  render();

  const moving =
    Math.abs(targetX - currentX) > 0.001 || Math.abs(targetY - currentY) > 0.001;
  if (moving) requestAnimationFrame(tick);
  else running = false;
}

function start() {
  if (!running) {
    running = true;
    requestAnimationFrame(tick);
  }
}

// ---- Wire everything up ----
layers.forEach((layer) => {
  if (layer.complete) fitToArt();
  else layer.addEventListener('load', fitToArt);
});
new ResizeObserver(updateScales).observe(hero);

if (!reduceMotion) {
  // Keep the hit area stationary while the ribbon and boxes move.
  const giftTouch = title.querySelector<HTMLButtonElement>('.gift-touch')!;
  const parcels = title.querySelector('.logo-parcels')!;
  giftTouch.hidden = false;
  const bounceGifts = (event: MouseEvent) => {
    if (playing || parcels.getAnimations().length) return;
    const box = giftTouch.getBoundingClientRect();
    const tilt = event.clientX > box.left + box.width / 2 ? -2 : 2;
    parcels.animate([
      { transform: 'none', easing: 'cubic-bezier(.2,.8,.3,1)' },
      { transform: `translateY(-10%) rotate(${tilt}deg)`, offset: .38, easing: 'ease-in' },
      { transform: 'scale(1.01,.97)', offset: .72, easing: 'ease-out' },
      { transform: 'none' }
    ], { duration: 380 });
  }
  giftTouch.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') bounceGifts(event);
  });
  giftTouch.addEventListener('click', bounceGifts);

  hero.addEventListener('mousemove', (e) => {
    const rect = hero.getBoundingClientRect();
    targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    targetY = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    start();
  });

  hero.addEventListener('mouseleave', () => {
    targetX = 0;
    targetY = -1;
    start();
  });

  addEventListener('scroll', () => {
    // only matters while the hero is on screen
    const s = Math.min(Math.max(scrollY, 0), hero.offsetHeight);
    if (s !== scrolled) {
      scrolled = s;
      start();
    }
  }, { passive: true });
}

// =====================================================
// Footer: show a maker's name when hovering their picture
// =====================================================
const makerName = document.querySelector('.maker-name');

document.querySelectorAll<HTMLElement>('.makers li').forEach((person) => {
  if (!makerName) return;
  const show = () => { makerName.textContent = person.dataset.name ?? ''; };
  const hide = () => { makerName.innerHTML = '&nbsp;'; };
  person.addEventListener('mouseenter', show);
  person.addEventListener('mouseleave', hide);
  person.addEventListener('focus', show);  // keyboard users too
  person.addEventListener('blur', hide);
});

// =====================================================
// Puddle edges: where the mouse crosses the edge of a pool shape,
// that part of the edge wobbles slightly and settles. The rest of the
// shape stays exactly as drawn.
// =====================================================
(function edgeWobble() {
  const SPLASH = 0.12;      // how strongly the edge reacts to the mouse
  const MAX_BULGE = 7;      // biggest dent/bulge, in px
  const SPLASH_WIDTH = 28;  // how much of the edge one hit moves, in px
  const STIFFNESS = 0.06;   // how strongly it pulls back into shape
  const SPREAD = 0.2;       // how much the wobble travels along the edge
  const CALM = 0.9;         // how quickly it settles (closer to 1 = longer)
  const SPACING = 5;        // distance between edge points (smaller = smoother)

  if (reduceMotion || !matchMedia('(any-hover: hover)').matches) return;

  type Point = [number, number];
  interface Edge {
    path: SVGPathElement; svg: SVGSVGElement; original: string;
    pts: Point[]; normals: Point[]; count: number;
    off: Float32Array; vel: Float32Array;
    wasInside: boolean | null; active: boolean; maxOff?: number;
  }

  const edges = [...document.querySelectorAll<SVGPathElement>('.puddle-svg path')].map((path): Edge => {
    const svg = path.ownerSVGElement!;
    const original = path.getAttribute('d') ?? '';
    const len = path.getTotalLength();
    const count = Math.max(24, Math.round(len / SPACING));
    const pts: Point[] = [];
    for (let i = 0; i < count; i++) {
      const p = path.getPointAtLength((i / count) * len);
      pts.push([p.x, p.y]);
    }
    // outward direction at each point
    const normals = pts.map((_, i): Point => {
      const a = pts[(i - 1 + count) % count], b = pts[(i + 1) % count];
      let nx = b[1] - a[1], ny = -(b[0] - a[0]);
      const l = Math.hypot(nx, ny) || 1;
      nx /= l; ny /= l;
      // make sure it points outwards
      const test = new DOMPoint(pts[i][0] + nx * 2, pts[i][1] + ny * 2);
      if (path.isPointInFill(test)) { nx = -nx; ny = -ny; }
      return [nx, ny];
    });
    return {
      path, svg, original, pts, normals, count,
      off: new Float32Array(count), vel: new Float32Array(count),
      wasInside: null, active: false,
    };
  });
  if (!edges.length) return;

  // mouse position -> the shape's own coordinates
  function toShape(e: Edge, mx: number, my: number) {
    const r = e.svg.getBoundingClientRect();
    const vb = e.svg.viewBox.baseVal;
    const scale = Math.min(r.width / vb.width, r.height / vb.height);
    // the shape is centred in its box (default SVG fitting)
    const ox = r.left + (r.width - vb.width * scale) / 2;
    const oy = r.top + (r.height - vb.height * scale) / 2;
    return { x: vb.x + (mx - ox) / scale, y: vb.y + (my - oy) / scale, scale, r };
  }

  function smoothPath(pts: Point[]) {
    const n = pts.length;
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i];
      const p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)}` +
           ` ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)}` +
           ` ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d + 'Z';
  }

  let lastX: number | null = null, lastY = 0, running = false;

  addEventListener('mousemove', (ev) => {
    const mx = ev.clientX, my = ev.clientY;
    if (lastX === null) { lastX = mx; lastY = my; return; }
    const mvx = mx - lastX, mvy = my - lastY;
    lastX = mx; lastY = my;
    if (!mvx && !mvy) return;

    edges.forEach((e) => {
      const { x, y, scale, r } = toShape(e, mx, my);
      if (r.bottom < -50 || r.top > innerHeight + 50) return; // off screen
      const inside = e.path.isPointInFill(new DOMPoint(x, y));
      const crossed = e.wasInside !== null && inside !== e.wasInside;
      e.wasInside = inside;
      if (!crossed) return;

      // nearest edge point
      let best = 0, bestD = Infinity;
      e.pts.forEach(([px, py], k) => {
        const d = (px - x) ** 2 + (py - y) ** 2;
        if (d < bestD) { bestD = d; best = k; }
      });
      // push along the mouse direction: going in dents, coming out bulges
      const [nx, ny] = e.normals[best];
      const hit = (mvx * nx + mvy * ny) * SPLASH / scale;
      const width = SPLASH_WIDTH / (SPACING * scale);
      const reach = Math.ceil(width * 2.5);
      for (let k = -reach; k <= reach; k++) {
        const i = (best + k + e.count) % e.count;
        e.vel[i] += hit * Math.exp(-(k * k) / (2 * width * width));
      }
      e.maxOff = MAX_BULGE / scale;
      e.active = true;
      if (!running) { running = true; requestAnimationFrame(animate); }
    });
  }, { passive: true });

  function animate() {
    let busy = false;
    edges.forEach((e) => {
      if (!e.active) return;
      const { off, vel, count } = e;
      let moving = false;
      for (let k = 0; k < count; k++) {
        const l = off[(k - 1 + count) % count], r = off[(k + 1) % count];
        vel[k] = (vel[k] - STIFFNESS * off[k] + SPREAD * (l + r - 2 * off[k])) * CALM;
      }
      for (let k = 0; k < count; k++) {
        const max = e.maxOff ?? MAX_BULGE;
        off[k] = Math.max(-max, Math.min(max, off[k] + vel[k]));
        if (Math.abs(off[k]) > 0.02 || Math.abs(vel[k]) > 0.02) moving = true;
      }
      if (moving) {
        e.path.setAttribute('d', smoothPath(e.pts.map(([x, y], k): Point => [
          x + e.normals[k][0] * off[k],
          y + e.normals[k][1] * off[k],
        ])));
        busy = true;
      } else {
        // settled: put the exact original shape back
        off.fill(0); vel.fill(0);
        e.path.setAttribute('d', e.original);
        e.active = false;
      }
    });
    if (busy) requestAnimationFrame(animate);
    else running = false;
  }
})();

// =====================================================
// Prizes: items swiped through quickly give a little jiggle and
// spring back to their spot.
// =====================================================
(function prizeJiggle() {
  const KNOCK_SPEED = 10;   // how fast the mouse must move to push an item
  const PUSH = 0.05;        // how hard a push is
  const SPRING = 0.04;      // how strongly items pull back (lower = slower)
  const DRAG = 0.88;        // how long they glide (closer to 1 = longer)
  const MAX_DRIFT = 14;     // furthest an item can be pushed, in px

  if (reduceMotion || !matchMedia('(any-hover: hover)').matches) return;

  const items = [...document.querySelectorAll<HTMLElement>('.pool-item')].map((el) => ({
    el, x: 0, y: 0, vx: 0, vy: 0, spin: 0, vspin: 0, lastHit: 0,
  }));
  if (!items.length) return;

  let lastX: number | null = null, lastY = 0, running = false;

  addEventListener('mousemove', (e) => {
    const mx = e.clientX, my = e.clientY;
    if (lastX === null) { lastX = mx; lastY = my; return; }
    const mvx = mx - lastX, mvy = my - lastY;
    const speed = Math.hypot(mvx, mvy);
    lastX = mx; lastY = my;
    if (speed <= KNOCK_SPEED) return;

    const now = performance.now();
    items.forEach((it) => {
      const r = it.el.getBoundingClientRect();
      if (mx < r.left || mx > r.right || my < r.top || my > r.bottom) return;
      if (now - it.lastHit < 300) return; // one push per swipe
      it.lastHit = now;
      const force = Math.min(speed, 50) * PUSH;
      it.vx += (mvx / speed) * force;
      it.vy += (mvy / speed) * force;
      // a little spin, depending on where it was hit
      const ox = (mx - (r.left + r.width / 2)) / (r.width / 2);
      const oy = (my - (r.top + r.height / 2)) / (r.height / 2);
      it.vspin += (ox * mvy - oy * mvx) / speed * force * 0.8;
    });

    if (!running) { running = true; requestAnimationFrame(animate); }
  }, { passive: true });

  function animate() {
    let busy = false;
    items.forEach((it) => {
      it.vx = (it.vx - it.x * SPRING) * DRAG;
      it.vy = (it.vy - it.y * SPRING) * DRAG;
      it.vspin = (it.vspin - it.spin * SPRING) * DRAG;
      it.x += it.vx; it.y += it.vy; it.spin += it.vspin;
      const dist = Math.hypot(it.x, it.y);
      if (dist > MAX_DRIFT) { it.x *= MAX_DRIFT / dist; it.y *= MAX_DRIFT / dist; }
      const moving = Math.abs(it.x) + Math.abs(it.y) + Math.abs(it.spin) +
                     Math.abs(it.vx) + Math.abs(it.vy) > 0.05;
      it.el.style.transform = moving
        ? `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px) rotate(${it.spin.toFixed(2)}deg)`
        : '';
      if (moving) busy = true;
    });
    if (busy) requestAnimationFrame(animate);
    else running = false;
  }
})();

// =====================================================
// Prizes on touch screens: whichever prize is under your finger pops up,
// so dragging across the collage enlarges each one in turn. Listeners are
// passive, so scrolling over the collage still works.
// =====================================================
(function prizeTouchPop() {
  const pool = document.querySelector<HTMLElement>('.pool-items');
  if (!pool) return;
  let current: Element | null = null;

  function show(target: Element | null) {
    if (target === current) return;
    current?.classList.remove('is-touched');
    target?.classList.add('is-touched');
    current = target;
  }
  function track(event: TouchEvent) {
    const touch = event.touches[0];
    if (!touch) return show(null);
    const hit = document.elementFromPoint(touch.clientX, touch.clientY);
    show(hit && pool!.contains(hit) ? hit.closest('.pool-item') : null);
  }

  pool.addEventListener('touchstart', track, { passive: true });
  pool.addEventListener('touchmove', track, { passive: true });
  pool.addEventListener('touchend', () => show(null));
  pool.addEventListener('touchcancel', () => show(null));
})();

// =====================================================
// Snow: a subtle snowfall over the hero
// =====================================================
(function snow() {
  const DENSITY = 0.00006;  // flakes per pixel of hero area (more = busier)
  const MAX_FLAKES = 160;   // cap, so huge screens don't get too many
  const SIZE = [0.8, 2.6];  // smallest and biggest flake radius, in px
  const SPEED = [0.25, 0.9];// slowest and fastest fall, in px per frame
  const OPACITY = 0.7;      // how visible the biggest flakes are (0-1)

  const found = document.querySelector<HTMLCanvasElement>('.hero .snow');
  if (!found || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = found;
  const ctx = canvas.getContext('2d')!;
  const hero = canvas.parentElement!;
  type Flake = ReturnType<typeof makeFlake>;
  let w = 0, h = 0, flakes: Flake[] = [], visible = true, running = false;

  const rand = (a: number, b: number) => a + Math.random() * (b - a);

  function makeFlake(anywhere: boolean) {
    const depth = Math.random();             // 0 = far away, 1 = close
    return {
      x: rand(0, w),
      y: anywhere ? rand(0, h) : rand(-20, -5),
      r: SIZE[0] + depth * (SIZE[1] - SIZE[0]),
      vy: SPEED[0] + depth * (SPEED[1] - SPEED[0]),
      sway: rand(0, Math.PI * 2),            // where it is in its side-to-side drift
      swaySpeed: rand(0.005, 0.02),
      swayWidth: rand(0.2, 0.7),
      alpha: OPACITY * (0.35 + depth * 0.65),
    };
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = hero.clientWidth; h = hero.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(MAX_FLAKES, Math.round(w * h * DENSITY));
    while (flakes.length < count) flakes.push(makeFlake(true));
    flakes.length = count;
  }

  function frame() {
    if (!visible) { running = false; return; }
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    for (const f of flakes) {
      f.sway += f.swaySpeed;
      f.x += Math.sin(f.sway) * f.swayWidth;
      f.y += f.vy;
      if (f.y > h + 5 || f.x < -10 || f.x > w + 10) Object.assign(f, makeFlake(false));
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }

  function start() {
    if (!running && visible) { running = true; requestAnimationFrame(frame); }
  }

  new ResizeObserver(resize).observe(hero);
  // only animate while the hero is on screen (saves battery)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    start();
  }).observe(hero);
  resize();
  start();
})();


// Speech bubble above the sign-up: shows one message, pops it away,
// then pops back with the next one. Times are in milliseconds.
(function bubbleMessages() {
  const found = document.querySelector('.signup-bubble');
  if (!found) return;
  const bubble = found;
  const messages = [...bubble.querySelectorAll<HTMLElement>('.bubble-msg')];
  const SHOW = 6000;   // how long each message stays
  const HIDDEN = 600; // how long the bubble is gone between messages
  const FADE = 400;    // matches the transition in style.css
  let i = 0;

  function next() {
    messages.forEach((m, k) => { m.hidden = k !== i; });
    bubble.classList.add('show');
    if (messages.length === 1 || reduceMotion) return;
    setTimeout(() => {
      bubble.classList.remove('show');
      setTimeout(() => {
        i = (i + 1) % messages.length;
        next();
      }, FADE + HIDDEN);
    }, SHOW);
  }

  setTimeout(next, 600);  // first pop-in, shortly after the page loads
})();

// =====================================================
// Sign-up form: send the browser's time zone along; it's saved on the
// account (missions themselves open at midnight ET for everyone).
// =====================================================
const tzField = document.querySelector<HTMLInputElement>('.signup input[name="tz"]');
if (tzField) tzField.value = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

// =====================================================
// RSVPs (before the platform opens the form posts to the landing page):
// send it in the background and swap in the thanks, so the page (and its
// animations) don't start over. Organisers' emails go off to sign in.
// =====================================================
const rsvpForm = document.querySelector<HTMLFormElement>('form.signup[method="post"]');
rsvpForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = rsvpForm;
  const bar = form.querySelector<HTMLElement>('.signup-bar')!;
  const input = form.querySelector<HTMLInputElement>('input[name="email"]')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  button.disabled = true;
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body: new FormData(form),
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`RSVP failed (${response.status})`);
    const result: { status: 'thanks' | 'invalid' | 'signin'; url: string } = await response.json();
    if (result.status === 'signin') {
      location.href = result.url;
    } else if (result.status === 'thanks') {
      const thanks = document.createElement('p');
      thanks.className = 'signup-who signup-done';
      thanks.setAttribute('role', 'status');
      thanks.textContent = "You're on the list! See you on Dec 15.";
      bar.replaceChildren(thanks);
    } else {
      input.value = '';
      input.placeholder = "That email didn't work, try again";
      input.focus();
    }
  } catch {
    // didn't work in the background: send it the normal way instead
    form.submit();
  } finally {
    button.disabled = false;
  }
});

// =====================================================
// Prefill: if the visitor is signed in to Hack Club Auth, fill the email
// box with their address and play a light sweep across it. Hack Club Auth
// only answers this origin (advent.hackclub.com), so it does nothing
// locally. Never overwrites something the visitor has started typing.
// =====================================================
(async function prefillEmail() {
  const form = document.querySelector<HTMLFormElement>('form.signup[data-whoami]');
  const input = form?.querySelector<HTMLInputElement>('input[name="email"]');
  if (!form || !input) return;
  try {
    const response = await fetch(form.dataset.whoami!, {
      credentials: 'include',
      signal: AbortSignal.timeout(3000),
    });
    const who: { signed_in: boolean; email: string | null } = await response.json();
    if (!who.signed_in || !who.email) return;
    await introDone.catch(() => {}); // fill it in once the box has appeared
    if (input.value) return;
    input.value = who.email;
    const bar = input.closest<HTMLElement>('.signup-bar')!;
    bar.classList.remove('prefilled');
    void bar.offsetWidth; // restart the sweep if it already ran
    bar.classList.add('prefilled');
  } catch {
    // not allowed here, timed out or offline: leave the box empty
  }
})();

// Collapse FAQ answers on phones and restore them on wider screens.
const phone = matchMedia('(max-width: 700px)');
const questions = [...document.querySelectorAll<HTMLElement>('.faq-box h3')];

function updateFaqLayout() {
  for (const heading of questions) {
    const answer = heading.nextElementSibling as HTMLElement;
    const label = heading.querySelector('i')!;
    if (!phone.matches) {
      heading.replaceChildren(label);
      answer.hidden = false;
      continue;
    }
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.append(label);
    heading.replaceChildren(toggle);
    answer.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.onclick = () => {
      answer.hidden = !answer.hidden;
      toggle.setAttribute('aria-expanded', String(!answer.hidden));
    };
  }
}
updateFaqLayout();
phone.addEventListener('change', updateFaqLayout);
