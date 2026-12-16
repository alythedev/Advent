// The prize pools' little effects, shared by the landing page
// (src/scripts/landing.ts) and the prizes page (src/pages/app/prizes.astro),
// so they look and feel the same everywhere:
//   edgeWobble: where the mouse crosses the edge of a pool shape, that part
//               of the edge wobbles slightly and settles
//   itemJiggle: items swiped through quickly jiggle and spring back
//   touchPop:   on touch screens, the item under your finger pops up
//
// Each takes an optional AbortSignal: aborting it stops the effect (the
// prizes page does that when you leave it, since platform pages swap
// without reloading).

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const hasMouse = () => matchMedia('(any-hover: hover)').matches;

type Point = [number, number];

export function edgeWobble(paths: SVGPathElement[], signal?: AbortSignal) {
  const SPLASH = 0.12;      // how strongly the edge reacts to the mouse
  const MAX_BULGE = 7;      // biggest dent/bulge, in px
  const SPLASH_WIDTH = 28;  // how much of the edge one hit moves, in px
  const STIFFNESS = 0.06;   // how strongly it pulls back into shape
  const SPREAD = 0.2;       // how much the wobble travels along the edge
  const CALM = 0.9;         // how quickly it settles (closer to 1 = longer)
  const SPACING = 5;        // distance between edge points (smaller = smoother)

  if (reduceMotion() || !hasMouse() || !paths.length) return;

  interface Edge {
    path: SVGPathElement; svg: SVGSVGElement; original: string;
    pts: Point[]; normals: Point[]; count: number;
    off: Float32Array; vel: Float32Array;
    wasInside: boolean | null; active: boolean; maxOff?: number;
  }

  const edges = paths.map((path): Edge => {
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

  // mouse position -> the shape's own coordinates
  function toShape(e: Edge, mx: number, my: number) {
    const r = e.svg.getBoundingClientRect();
    const vb = e.svg.viewBox.baseVal;
    // preserveAspectRatio="none": the shape is stretched to fill its box
    if (e.svg.preserveAspectRatio.baseVal.align === SVGPreserveAspectRatio.SVG_PRESERVEASPECTRATIO_NONE) {
      const sx = r.width / vb.width, sy = r.height / vb.height;
      return { x: vb.x + (mx - r.left) / sx, y: vb.y + (my - r.top) / sy, scale: Math.sqrt(sx * sy), r };
    }
    // otherwise it's centred in its box (default SVG fitting)
    const scale = Math.min(r.width / vb.width, r.height / vb.height);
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
  }, { passive: true, signal });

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
}

/** Items swiped through quickly give a little jiggle and spring back to
 *  their spot. (It moves them with "transform": place items with the
 *  translate / rotate / scale properties instead, so the two add up.) */
export function itemJiggle(elements: HTMLElement[], signal?: AbortSignal) {
  const KNOCK_SPEED = 10;   // how fast the mouse must move to push an item
  const PUSH = 0.05;        // how hard a push is
  const SPRING = 0.04;      // how strongly items pull back (lower = slower)
  const DRAG = 0.88;        // how long they glide (closer to 1 = longer)
  const MAX_DRIFT = 14;     // furthest an item can be pushed, in px

  if (reduceMotion() || !hasMouse() || !elements.length) return;

  const items = elements.map((el) => ({
    el, x: 0, y: 0, vx: 0, vy: 0, spin: 0, vspin: 0, lastHit: 0,
  }));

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
  }, { passive: true, signal });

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
}

/** Touch screens: whichever item is under your finger pops up (class
 *  "is-touched"), so dragging across a pool enlarges each one in turn.
 *  Listeners are passive, so scrolling over it still works. */
export function touchPop(pool: HTMLElement, itemSelector: string, signal?: AbortSignal) {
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
    show(hit && pool.contains(hit) ? hit.closest(itemSelector) : null);
  }

  pool.addEventListener('touchstart', track, { passive: true, signal });
  pool.addEventListener('touchmove', track, { passive: true, signal });
  pool.addEventListener('touchend', () => show(null), { signal });
  pool.addEventListener('touchcancel', () => show(null), { signal });
}
