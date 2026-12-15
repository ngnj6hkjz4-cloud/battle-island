'use strict';
// Building grid: pieces, slots, collision shapes, ray tests, support, crosshair targeting, and editing.
//
// Grid cell is S x S x S. Every piece lives in a unique slot, so two pieces can never overlap:
//   wall  'z' : plane z = gz*S, spanning x in [gx*S, gx*S+S]       key Zgx,gy,gz
//   wall  'x' : plane x = gx*S, spanning z in [gz*S, gz*S+S]       key Xgx,gy,gz
//   floor     : plane y = gy*S across cell (gx, gz)                 key Fgx,gy,gz
//   ramp/cone : the volume of cell (gx, gy, gz); they share a slot  key Vgx,gy,gz
// Ramp dir: 0 rises toward +z, 1 toward +x, 2 toward -z, 3 toward -x.

const Build = (() => {
  const HT = WALL_T / 2;
  const DX = [0, 1, 0, -1], DZ = [1, 0, -1, 0];
  const FULL = { wall: 511, floor: 15, cone: 15, ramp: 0 };
  const MAX_REACH_XZ = S * 2.05;
  const MAX_REACH_UP = S * 2.05;
  const MAX_REACH_DOWN = S * 1.85;
  let activeStructs = null;

  function keyOf(p) {
    if (p.type === 'wall') return (p.axis === 'x' ? 'X' : 'Z') + p.gx + ',' + p.gy + ',' + p.gz;
    if (p.type === 'floor') return 'F' + p.gx + ',' + p.gy + ',' + p.gz;
    return 'V' + p.gx + ',' + p.gy + ',' + p.gz;
  }

  function aabb(p) {
    const x0 = p.gx * S, y0 = p.gy * S, z0 = p.gz * S;
    switch (p.type) {
      case 'wall': return p.axis === 'z' ? [x0, y0, z0 - HT, x0 + S, y0 + S, z0 + HT] : [x0 - HT, y0, z0, x0 + HT, y0 + S, z0 + S];
      case 'floor': return [x0, y0 - HT, z0, x0 + S, y0 + HT, z0 + S];
      case 'ramp': return [x0, y0 - HT, z0, x0 + S, y0 + S + HT, z0 + S];
      default: return [x0, y0 - HT, z0, x0 + S, y0 + HT + CONE_H, z0 + S];
    }
  }

  function pieceCenter(p) {
    const b = p.box || aabb(p);
    return { x: (b[0] + b[3]) * 0.5, y: (b[1] + b[4]) * 0.5, z: (b[2] + b[5]) * 0.5 };
  }

  // True 3D reach check from player torso to the closest point on the piece's AABB.
  function inRange(desc, pl) {
    if (!pl) return true;
    const b = desc.box || aabb(desc);
    const py = pl.y + 1.1;
    const cx = U.clamp(pl.x, b[0], b[3]);
    const cy = U.clamp(py, b[1], b[4]);
    const cz = U.clamp(pl.z, b[2], b[5]);
    const dxz = Math.hypot(cx - pl.x, cz - pl.z);
    const dy = cy - py;
    return dxz <= MAX_REACH_XZ && dy <= MAX_REACH_UP && dy >= -MAX_REACH_DOWN;
  }

  // Collision boxes for walls and floors, merged along rows so edited pieces stay cheap.
  function boxes(p) {
    const x0 = p.gx * S, y0 = p.gy * S, z0 = p.gz * S;
    const out = [];
    if (p.type === 'wall') {
      const t = S / 3;
      for (let r = 0; r < 3; r++) {
        let c = 0;
        while (c < 3) {
          if (p.mask & (1 << (r * 3 + c))) { c++; continue; }
          let e = c;
          while (e + 1 < 3 && !(p.mask & (1 << (r * 3 + e + 1)))) e++;
          const a = c * t, b = (e + 1) * t;
          if (p.axis === 'z') out.push([x0 + a, y0 + r * t, z0 - HT, x0 + b, y0 + (r + 1) * t, z0 + HT]);
          else out.push([x0 - HT, y0 + r * t, z0 + a, x0 + HT, y0 + (r + 1) * t, z0 + b]);
          c = e + 1;
        }
      }
    } else if (p.type === 'floor') {
      const h = S / 2;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        if (p.mask & (1 << (j * 2 + i))) continue;
        out.push([x0 + i * h, y0 - HT, z0 + j * h, x0 + (i + 1) * h, y0 + HT, z0 + (j + 1) * h]);
      }
    }
    return out;
  }

  function activeBoxes(p) {
    if (!p.mask) return [p.box || aabb(p)];
    if (p.type === 'wall' || p.type === 'floor') return (p.cb && p.cb.length) ? p.cb : boxes(p);
    if (p.type === 'cone') {
      const x0 = p.gx * S, y0 = p.gy * S, z0 = p.gz * S, h = S / 2;
      const out = [];
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        if (p.mask & (1 << (j * 2 + i))) continue;
        out.push([x0 + i * h, y0 - HT, z0 + j * h, x0 + (i + 1) * h, y0 + CONE_H, z0 + (j + 1) * h]);
      }
      return out.length ? out : [p.box || aabb(p)];
    }
    return [p.box || aabb(p)];
  }

  function boxesTouch(A, B) {
    let pos = 0;
    for (let i = 0; i < 3; i++) {
      const ov = Math.min(A[i + 3], B[i + 3]) - Math.max(A[i], B[i]);
      if (ov < -0.08) return false;
      if (ov > 0.06) pos++;
    }
    return pos >= 2;
  }

  // ramp: mid-plane height y = y0 + u, where u = a*x + b*z + c ranges 0..S across the cell
  function rampCoef(p) {
    const x0 = p.gx * S, z0 = p.gz * S;
    switch (p.dir) {
      case 0: return [0, 1, -z0];
      case 1: return [1, 0, -x0];
      case 2: return [0, -1, z0 + S];
      default: return [-1, 0, x0 + S];
    }
  }

  // Top walking surface of a ramp or roof at (x, z), or null.
  function surfaceAt(p, x, z) {
    const x0 = p.gx * S, z0 = p.gz * S;
    if (x < x0 || x > x0 + S || z < z0 || z > z0 + S) return null;
    const y0 = p.gy * S;
    if (p.type === 'ramp') {
      const [a, b, c] = rampCoef(p);
      return y0 + HT + U.clamp(a * x + b * z + c, 0, S);
    }
    if (p.type === 'cone') {
      const i = x < x0 + S / 2 ? 0 : 1, j = z < z0 + S / 2 ? 0 : 1;
      if (p.mask & (1 << (j * 2 + i))) return null;
      const m = Math.max(Math.abs(x - x0 - S / 2), Math.abs(z - z0 - S / 2));
      return y0 + HT + CONE_H * (1 - m / (S / 2));
    }
    return null;
  }

  // ---------- ray tests ----------
  function rayBox(o, d, b, maxT) {
    let t0 = 0, t1 = maxT, n = 0;
    for (let a = 0; a < 3; a++) {
      const oa = a === 0 ? o.x : a === 1 ? o.y : o.z;
      const da = a === 0 ? d.x : a === 1 ? d.y : d.z;
      const lo = b[a], hi = b[a + 3];
      if (Math.abs(da) < 1e-9) { if (oa < lo || oa > hi) return null; continue; }
      let ta = (lo - oa) / da, tb = (hi - oa) / da;
      let na = -(a + 1);
      if (ta > tb) { const s = ta; ta = tb; tb = s; na = a + 1; }
      if (ta > t0) { t0 = ta; n = na; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return null;
    }
    if (n === 0) return { t: 0, n: { x: -d.x, y: -d.y, z: -d.z } };
    const ax = Math.abs(n) - 1, sg = n > 0 ? 1 : -1;
    return { t: t0, n: { x: ax === 0 ? sg : 0, y: ax === 1 ? sg : 0, z: ax === 2 ? sg : 0 } };
  }

  function rayTri(o, d, a, b, c, maxT) {
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) return null;
    const inv = 1 / det;
    const tx = o.x - a[0], ty = o.y - a[1], tz = o.z - a[2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) return null;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
    if (v < 0 || u + v > 1) return null;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t < 0 || t > maxT) return null;
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    if (nx * d.x + ny * d.y + nz * d.z > 0) { nx = -nx; ny = -ny; nz = -nz; }
    return { t, n: { x: nx, y: ny, z: nz } };
  }

  function coneTris(p) {
    const x0 = p.gx * S, y0 = p.gy * S, z0 = p.gz * S;
    const cx = x0 + S / 2, cz = z0 + S / 2;
    const A = [cx, y0 + CONE_H, cz];
    const tris = [];
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      if (p.mask & (1 << (j * 2 + i))) continue;
      const C = [x0 + i * S, y0, z0 + j * S];
      tris.push([C, [cx, y0, z0 + j * S], A], [C, A, [x0 + i * S, y0, cz]]);
    }
    return tris;
  }

  function rayPiece(p, o, d, maxT) {
    if (!rayBox(o, d, p.box, maxT)) return null;
    let best = null;
    if (p.type === 'wall' || p.type === 'floor') {
      for (const b of p.cb) { const h = rayBox(o, d, b, maxT); if (h && (!best || h.t < best.t)) best = h; }
    } else if (p.type === 'ramp') {
      const [a, b, c] = rampCoef(p);
      const y0 = p.gy * S;
      const den = d.y - a * d.x - b * d.z;
      if (Math.abs(den) > 1e-9) {
        const t = (y0 + a * o.x + b * o.z + c - o.y) / den;
        if (t >= 0 && t <= maxT) {
          const x = o.x + d.x * t, z = o.z + d.z * t;
          const x0 = p.gx * S, z0 = p.gz * S;
          if (x >= x0 - 0.01 && x <= x0 + S + 0.01 && z >= z0 - 0.01 && z <= z0 + S + 0.01) {
            let nx = -a, ny = 1, nz = -b;
            const l = Math.hypot(nx, ny, nz);
            nx /= l; ny /= l; nz /= l;
            if (nx * d.x + ny * d.y + nz * d.z > 0) { nx = -nx; ny = -ny; nz = -nz; }
            best = { t, n: { x: nx, y: ny, z: nz } };
          }
        }
      }
    } else {
      for (const tr of p.tris) { const h = rayTri(o, d, tr[0], tr[1], tr[2], maxT); if (h && (!best || h.t < best.t)) best = h; }
    }
    return best;
  }

  function rayTerrain(T, o, d, maxT) {
    if (!T || typeof T.h !== 'function') return null;
    const step = 0.25;
    let prevT = 0;
    for (let t = step; t <= maxT; t += step) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      if (y <= T.h(x, z)) {
        let lo = prevT, hi = t;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) * 0.5;
          const mx = o.x + d.x * mid, my = o.y + d.y * mid, mz = o.z + d.z * mid;
          if (my <= T.h(mx, mz)) hi = mid; else lo = mid;
        }
        const ht = (lo + hi) * 0.5;
        const hx = o.x + d.x * ht, hy = o.y + d.y * ht, hz = o.z + d.z * ht;
        const eps = 0.2;
        const nx = T.h(hx - eps, hz) - T.h(hx + eps, hz);
        const nz = T.h(hx, hz - eps) - T.h(hx, hz + eps);
        const ny = 2 * eps;
        const l = Math.hypot(nx, ny, nz) || 1;
        return { t: ht, point: { x: hx, y: hy, z: hz }, n: { x: nx / l, y: ny / l, z: nz / l }, terrain: true };
      }
      prevT = t;
    }
    return null;
  }

  // ---------- structure store ----------
  class Structs {
    constructor(T) {
      this.T = T;
      this.map = new Map();
      this.cols = new Map();
      this.stamp = 1;
      activeStructs = this;
    }
    colKeys(p) {
      if (p.type === 'wall') {
        if (p.axis === 'z') return [p.gx + ',' + (p.gz - 1), p.gx + ',' + p.gz];
        return [(p.gx - 1) + ',' + p.gz, p.gx + ',' + p.gz];
      }
      return [p.gx + ',' + p.gz];
    }
    refresh(p) {
      p.box = aabb(p);
      p.cb = boxes(p);
      p.tris = p.type === 'cone' ? coneTris(p) : null;
    }
    add(p) {
      p.k = keyOf(p);
      if (this.map.has(p.k)) return null;
      if (p.mask === undefined) p.mask = 0;
      if (p.born === undefined) p.born = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const defHp = (typeof MATS !== 'undefined' && MATS[p.mat]) ? MATS[p.mat].hp : 150;
      if (p.max === undefined) p.max = p.maxHp !== undefined ? p.maxHp : defHp;
      if (p.maxHp === undefined) p.maxHp = p.max;
      if (p.hp === undefined) p.hp = p.max;
      this.refresh(p);
      this.map.set(p.k, p);
      for (const c of this.colKeys(p)) {
        let s = this.cols.get(c);
        if (!s) { s = new Set(); this.cols.set(c, s); }
        s.add(p);
      }
      return p;
    }
    remove(k) {
      const p = this.map.get(k);
      if (!p) return null;
      this.map.delete(k);
      for (const c of this.colKeys(p)) {
        const s = this.cols.get(c);
        if (s) { s.delete(p); if (!s.size) this.cols.delete(c); }
      }
      return p;
    }
    get(k) { return this.map.get(k); }
    forRect(minx, minz, maxx, maxz, fn) {
      const st = ++this.stamp;
      const cx0 = Math.floor(minx / S), cx1 = Math.floor(maxx / S);
      const cz0 = Math.floor(minz / S), cz1 = Math.floor(maxz / S);
      for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
        const s = this.cols.get(cx + ',' + cz);
        if (!s) continue;
        for (const p of s) { if (p._s === st) continue; p._s = st; if (fn(p) === true) return; }
      }
    }
    raycast(o, d, maxT, skip) {
      let best = null;
      const st = ++this.stamp;
      ddaCols(o.x, o.z, d.x, d.z, maxT, S, (cx, cz, tIn) => {
        if (best && tIn > best.t + 0.5) return true;
        const s = this.cols.get(cx + ',' + cz);
        if (!s) return false;
        for (const p of s) {
          if (p._s === st) continue;
          p._s = st;
          if (skip && skip(p)) continue;
          const h = rayPiece(p, o, d, best ? best.t : maxT);
          if (h && (!best || h.t < best.t)) { best = h; best.piece = p; }
        }
        return false;
      });
      return best;
    }
    terrainStats(p) {
      const T = this.T, b = p.box;
      if (!T || typeof T.h !== 'function') return { hmin: -1e9, hmax: -1e9, hmid: -1e9 };
      const midX = (b[0] + b[3]) * 0.5, midZ = (b[2] + b[5]) * 0.5;
      const hmid = T.h(midX, midZ);
      let hmin = hmid, hmax = hmid;
      for (const q of [[b[0], b[2]], [b[3], b[2]], [b[0], b[5]], [b[3], b[5]]]) {
        const h = T.h(q[0], q[1]);
        if (h < hmin) hmin = h;
        if (h > hmax) hmax = h;
      }
      return { hmin, hmax, hmid };
    }
    grounded(p) {
      const b = p.box;
      const { hmin, hmax, hmid } = this.terrainStats(p);
      return b[1] <= hmax + 0.38 && b[4] > Math.min(hmin, hmid) + 0.15;
    }
    connected(a, b) {
      if (!a.mask && !b.mask) return boxesTouch(a.box, b.box);
      const ab = activeBoxes(a), bb = activeBoxes(b);
      for (let i = 0; i < ab.length; i++) {
        for (let j = 0; j < bb.length; j++) {
          if (boxesTouch(ab[i], bb[j])) return true;
        }
      }
      return false;
    }
    neighbors(p) {
      const out = [], b = p.box;
      this.forRect(b[0] - 0.2, b[2] - 0.2, b[3] + 0.2, b[5] + 0.2, q => { if (q !== p && this.connected(p, q)) out.push(q); });
      return out;
    }
    supported(p) { return this.grounded(p) || this.neighbors(p).length > 0; }
    unsupportedAfter(neigh) {
      const doomed = [];
      const seen = new Set();
      for (const n of neigh) {
        if (seen.has(n.k) || !this.map.has(n.k)) continue;
        const comp = [];
        const queue = [n];
        const local = new Set([n.k]);
        let ok = false;
        while (queue.length) {
          const q = queue.pop();
          comp.push(q);
          if (q.world || this.grounded(q) || comp.length > 2500) { ok = true; break; }
          for (const m of this.neighbors(q)) if (!local.has(m.k)) { local.add(m.k); queue.push(m); }
        }
        for (const k of local) seen.add(k);
        if (!ok) for (const q of comp) doomed.push(q);
      }
      return doomed;
    }
    check(desc, pl) {
      if (desc.gy < -3 || desc.gy > 45) return 'Out of bounds';
      const p = { ...desc, mask: 0 };
      const k = keyOf(p);
      if (this.map.has(k)) return 'Occupied';
      p.k = k;
      this.refresh(p);
      if (pl && !inRange(p, pl)) return 'Out of range';
      const { hmin, hmid } = this.terrainStats(p);
      if (p.box[4] <= Math.min(hmin, hmid) + 0.1) return 'Blocked by terrain';
      if (!this.grounded(p)) {
        let any = false;
        const b = p.box;
        this.forRect(b[0] - 0.2, b[2] - 0.2, b[3] + 0.2, b[5] + 0.2, q => { if (this.connected(p, q)) { any = true; return true; } });
        if (!any) return 'No support';
      }
      return '';
    }
  }

  function ddaCols(ox, oz, dx, dz, maxT, cs, fn) {
    let cx = Math.floor(ox / cs), cz = Math.floor(oz / cs);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const adx = Math.abs(dx), adz = Math.abs(dz);
    const tdx = adx > 1e-9 ? cs / adx : Infinity, tdz = adz > 1e-9 ? cs / adz : Infinity;
    let tmx = adx > 1e-9 ? ((dx > 0 ? (cx + 1) * cs - ox : ox - cx * cs) / adx) : Infinity;
    let tmz = adz > 1e-9 ? ((dz > 0 ? (cz + 1) * cs - oz : oz - cz * cs) / adz) : Infinity;
    let t = 0, guard = 0;
    while (t <= maxT && guard++ < 2000) {
      if (fn(cx, cz, t)) return;
      if (tmx < tmz) { t = tmx; tmx += tdx; cx += sx; } else { t = tmz; tmz += tdz; cz += sz; }
    }
  }

  // ---------- Fortnite-accurate crosshair grid targeting ----------
  // Returns ONE deterministic grid slot based on where the crosshair is aiming.
  // Never falls back to random adjacent slots when occupied (prevents turbo-build spam).
  function cardinal(yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (Math.abs(fx) > Math.abs(fz)) return fx > 0 ? 1 : 3;
    return fz > 0 ? 0 : 2;
  }

  function wallOnEdge(cx, cz, d, gy) {
    if (d === 0) return { type: 'wall', axis: 'z', gx: cx, gy, gz: cz + 1 };
    if (d === 2) return { type: 'wall', axis: 'z', gx: cx, gy, gz: cz };
    if (d === 1) return { type: 'wall', axis: 'x', gx: cx + 1, gy, gz: cz };
    return { type: 'wall', axis: 'x', gx: cx, gy, gz: cz };
  }

  // Clamp a grid cell (gx, gz) into the player's true horizontal reach while preserving aim direction.
  function clampCellToReach(gx, gz, pl) {
    const cx = Math.floor(pl.x / S), cz = Math.floor(pl.z / S);
    let tx = gx, tz = gz;
    for (let step = 0; step < 6; step++) {
      const nearX = U.clamp(pl.x, tx * S, (tx + 1) * S);
      const nearZ = U.clamp(pl.z, tz * S, (tz + 1) * S);
      if (Math.hypot(nearX - pl.x, nearZ - pl.z) <= MAX_REACH_XZ - 0.08) break;
      if (tx === cx && tz === cz) break;
      if (Math.abs(tx - cx) >= Math.abs(tz - cz)) tx += tx > cx ? -1 : 1;
      else tz += tz > cz ? -1 : 1;
    }
    return [tx, tz];
  }

  // Choose which edge of targeted cell (gx, gz) gets the wall:
  // - If targeting the player's own cell (gx === cx && gz === cz), snap to the edge near the crosshair
  //   (or forward edge if aiming in the center) so boxing up works cleanly.
  // - If targeting an adjacent/forward cell (e.g., looking across a floor placed at the top of a stair),
  //   NEVER snap to the near seam between the player and that cell (which would block the player's face);
  //   instead place on the FAR edge of that cell (or its left/right side edges when turning for 90s).
  function wallEdgeForCell(gx, gz, gy, qx, qz, pl, dir, fallbackDir) {
    const cx = Math.floor(pl.x / S), cz = Math.floor(pl.z / S);
    const fx = U.clamp(qx / S - gx, 0, 1);
    const fz = U.clamp(qz / S - gz, 0, 1);

    if (gx === cx && gz === cz) {
      const dists = [
        { d: 0, v: 1 - fz }, // +z
        { d: 1, v: 1 - fx }, // +x
        { d: 2, v: fz },     // -z
        { d: 3, v: fx }      // -x
      ];
      dists.sort((a, b) => a.v - b.v);
      const chosen = dists[0].v < 0.28 ? dists[0].d : fallbackDir;
      return wallOnEdge(gx, gz, chosen, gy);
    }

    // Near edges (separating player cell from target cell) are excluded so walls never cut off your stair/floor.
    const blocked = new Set();
    if (gz > cz) blocked.add(2);
    if (gz < cz) blocked.add(0);
    if (gx > cx) blocked.add(3);
    if (gx < cx) blocked.add(1);

    // Determine primary far edge along the look direction
    let farDir = fallbackDir;
    if (blocked.has(farDir)) {
      if (Math.abs(dir.x) > Math.abs(dir.z)) farDir = dir.x >= 0 ? 1 : 3;
      else farDir = dir.z >= 0 ? 0 : 2;
    }

    // Allow side-edge snapping (for 90s / side walls) when aiming near the lateral edges of the targeted cell
    const sideCandidates = [
      { d: 0, v: 1 - fz },
      { d: 1, v: 1 - fx },
      { d: 2, v: fz },
      { d: 3, v: fx }
    ].filter(e => !blocked.has(e.d) && e.d !== farDir && e.v < 0.22);
    sideCandidates.sort((a, b) => a.v - b.v);

    let chosen = sideCandidates.length ? sideCandidates[0].d : farDir;
    let cand = wallOnEdge(gx, gz, chosen, gy);

    // If the far edge of a distant cell exceeds reach, fall back to the reachable edge of that cell
    if (!inRange(cand, pl)) {
      for (const dAlt of [0, 1, 2, 3]) {
        const alt = wallOnEdge(gx, gz, dAlt, gy);
        if (inRange(alt, pl)) { cand = alt; break; }
      }
    }
    return cand;
  }

  function traceLook(st, o, dir, maxT) {
    let hit = st ? st.raycast(o, dir, maxT) : null;
    if (hit) hit.point = { x: o.x + dir.x * hit.t, y: o.y + dir.y * hit.t, z: o.z + dir.z * hit.t };
    const tHit = (st && st.T) ? rayTerrain(st.T, o, dir, hit ? hit.t : maxT) : null;
    if (tHit && (!hit || tHit.t < hit.t)) hit = tHit;
    return hit;
  }

  // Align local player aim ray with the third-person camera crosshair to eliminate parallax offset.
  function getAimRay(pl, yaw, pitch, st, eye) {
    const cp = Math.cos(pitch);
    const rawDir = { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
    const eyeH = (pl && pl.eyeH !== undefined) ? pl.eyeH : Math.min(1.65, S * 0.55);
    const o = eye
      ? { x: eye.x, y: eye.y, z: eye.z }
      : (pl && pl.eye)
        ? { x: pl.eye.x, y: pl.eye.y, z: pl.eye.z }
        : { x: pl.x, y: (pl && pl.eyeY !== undefined ? pl.eyeY : pl.y + eyeH), z: pl.z };

    if (!eye && pl && typeof window !== 'undefined' && pl.id === window.LOCAL_ID && window.Render && Render.camera && typeof THREE !== 'undefined') {
      const cam = Render.camera;
      const cd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
      const co = { x: cam.position.x, y: cam.position.y, z: cam.position.z };
      const skip = Math.max(0, (o.x - co.x) * cd.x + (o.y - co.y) * cd.y + (o.z - co.z) * cd.z) + 0.25;
      const so = { x: co.x + cd.x * skip, y: co.y + cd.y * skip, z: co.z + cd.z * skip };
      const reach = MAX_REACH_XZ + 0.35;
      const camHit = traceLook(st, so, { x: cd.x, y: cd.y, z: cd.z }, reach);
      const aimPt = camHit
        ? camHit.point
        : { x: so.x + cd.x * reach, y: so.y + cd.y * reach, z: so.z + cd.z * reach };
      const dx = aimPt.x - o.x, dy = aimPt.y - o.y, dz = aimPt.z - o.z;
      const len = Math.hypot(dx, dy, dz);
      if (len > 1e-4) return { o, dir: { x: dx / len, y: dy / len, z: dz / len } };
    }
    return { o, dir: rawDir };
  }

  // sup: {y, piece} support under the player's feet (or null)
  function target(type, pl, yaw, pitch, rot, sup, structs, eye) {
    const st = structs || activeStructs;
    const d = cardinal(yaw);
    const cx = Math.floor(pl.x / S), cz = Math.floor(pl.z / S);
    const feet = sup ? sup.y : pl.y;
    let H = feet - HT;
    const sp = sup && sup.piece;
    if (sp && sp.type === 'ramp') {
      if (sp.dir === d) H = (sp.gy + 1) * S;
      else if (sp.dir === ((d + 2) & 3)) H = sp.gy * S;
    }
    const L = Math.floor((H + 0.6) / S);
    const rampDir = (d + rot) & 3;
    const { o, dir } = getAimRay(pl, yaw, pitch, st, eye);

    const reach = MAX_REACH_XZ;
    const hit = traceLook(st, o, dir, reach);

    // 1. Crosshair is aiming directly at an existing Wall
    if (hit && hit.piece && hit.piece.type === 'wall') {
      const W = hit.piece;
      const P = hit.point;
      const N = hit.n;
      const frontX = P.x + N.x * (S * 0.35);
      const frontZ = P.z + N.z * (S * 0.35);
      const fgx = Math.floor(frontX / S), fgz = Math.floor(frontZ / S);
      const u = U.clamp(W.axis === 'z' ? (P.x / S - W.gx) : (P.z / S - W.gz), 0, 1);
      const v = U.clamp(P.y / S - W.gy, 0, 1);

      if (type === 'wall') {
        // Looking near top edge -> stack high wall above
        if (v > 0.72 || pitch > 0.44) {
          return { type: 'wall', axis: W.axis, gx: W.gx, gy: W.gy + 1, gz: W.gz };
        }
        // Looking near bottom edge -> wall below
        if (v < 0.20 && pitch < -0.35) {
          return { type: 'wall', axis: W.axis, gx: W.gx, gy: W.gy - 1, gz: W.gz };
        }
        // Looking near left/right edge -> 90-degree box corner turn or lateral extension
        if (u < 0.22 || u > 0.78) {
          const side = u < 0.5 ? -1 : 1;
          const tangDot = W.axis === 'z' ? dir.x * side : dir.z * side;
          const sideDir = W.axis === 'z' ? (side > 0 ? 1 : 3) : (side > 0 ? 0 : 2);
          if (fgx === cx && fgz === cz && tangDot > 0.25) {
            return wallOnEdge(fgx, fgz, sideDir, W.gy);
          }
          return W.axis === 'z'
            ? { type: 'wall', axis: 'z', gx: W.gx + side, gy: W.gy, gz: W.gz }
            : { type: 'wall', axis: 'x', gx: W.gx, gy: W.gy, gz: W.gz + side };
        }
        // Aiming at center of existing wall -> returns this wall slot (occupied -> no spam)
        return { type: 'wall', axis: W.axis, gx: W.gx, gy: W.gy, gz: W.gz };
      }

      if (type === 'floor' || type === 'cone') {
        const [gx, gz] = clampCellToReach(fgx, fgz, pl);
        const gy = v >= 0.45 ? W.gy + 1 : W.gy;
        return { type, gx, gy, gz };
      }

      // Ramp bracing against wall
      const [gx, gz] = clampCellToReach(fgx, fgz, pl);
      const gy = (v > 0.75 && pitch > 0.38) ? W.gy + 1 : W.gy;
      return { type: 'ramp', gx, gy, gz, dir: rampDir };
    }

    // 2. Crosshair is aiming at a Floor, Ramp, Cone, or Terrain
    if (hit && (!hit.piece || hit.piece.type !== 'wall')) {
      const P = hit.point;
      const Qx = P.x + hit.n.x * 0.04;
      const Qz = P.z + hit.n.z * 0.04;
      const [gx, gz] = clampCellToReach(Math.floor(Qx / S), Math.floor(Qz / S), pl);
      const hp = hit.piece;

      if (hp && hp.type === 'ramp') {
        const [a, b, c] = rampCoef(hp);
        const prog = U.clamp((a * P.x + b * P.z + c) / S, 0, 1);
        const [nx, nz] = clampCellToReach(hp.gx + DX[hp.dir], hp.gz + DZ[hp.dir], pl);

        if (type === 'wall') {
          const gy = pitch > 0.58 ? hp.gy + 1 : hp.gy;
          if (prog > 0.52) return wallOnEdge(hp.gx, hp.gz, hp.dir, gy);
          return wallEdgeForCell(hp.gx, hp.gz, gy, Qx, Qz, pl, dir, d);
        }
        if (type === 'floor') {
          if (prog > 0.52) return { type: 'floor', gx: nx, gy: hp.gy + 1, gz: nz };
          return { type: 'floor', gx: hp.gx, gy: hp.gy, gz: hp.gz };
        }
        if (type === 'cone') {
          if (prog > 0.76) return { type: 'cone', gx: nx, gy: hp.gy + 1, gz: nz };
          if (prog > 0.48) return { type: 'cone', gx: hp.gx, gy: hp.gy + 1, gz: hp.gz };
          return { type: 'cone', gx: hp.gx, gy: hp.gy, gz: hp.gz };
        }
        // Ramp chaining
        if (hit.n.y < -0.25) return { type: 'ramp', gx: hp.gx, gy: hp.gy - 1, gz: hp.gz, dir: rampDir };
        if (prog > 0.48) return { type: 'ramp', gx: nx, gy: hp.gy + 1, gz: nz, dir: rampDir };
        return { type: 'ramp', gx: hp.gx, gy: hp.gy, gz: hp.gz, dir: rampDir };
      }

      // Existing floor or cone
      if (hp && (hp.type === 'floor' || hp.type === 'cone')) {
        const fx = U.clamp(P.x / S - hp.gx, 0, 1);
        const fz = U.clamp(P.z / S - hp.gz, 0, 1);
        const gy = (hp.type === 'floor' && P.y < hp.gy * S - 0.01) ? hp.gy - 1 : hp.gy;

        if (type === 'wall') {
          return wallEdgeForCell(hp.gx, hp.gz, gy, Qx, Qz, pl, dir, d);
        }
        if (type === 'floor' || (type === 'cone' && hp.type === 'cone')) {
          let bx = hp.gx, bz = hp.gz;
          if (fx > 0.82 && dir.x > 0.2) bx += 1;
          else if (fx < 0.18 && dir.x < -0.2) bx -= 1;
          else if (fz > 0.82 && dir.z > 0.2) bz += 1;
          else if (fz < 0.18 && dir.z < -0.2) bz -= 1;
          const [tx, tz] = clampCellToReach(bx, bz, pl);
          return { type, gx: tx, gy, gz: tz };
        }
        // Placing cone on floor, or ramp on floor/cone -> same cell
        return { type, gx: hp.gx, gy, gz: hp.gz, ...(type === 'ramp' ? { dir: rampDir } : {}) };
      }

      // Terrain hit
      const gy = Math.round(P.y / S);
      if (type === 'wall') return wallEdgeForCell(gx, gz, gy, Qx, Qz, pl, dir, d);
      return { type, gx, gy, gz, ...(type === 'ramp' ? { dir: rampDir } : {}) };
    }

    // 3. Open-air projection (project along crosshair ray into the grid cell you are looking at in range)
    const airDist = S * 1.35;
    const ax = o.x + dir.x * airDist;
    const ay = o.y + dir.y * airDist;
    const az = o.z + dir.z * airDist;
    const [agx, agz] = clampCellToReach(Math.floor(ax / S), Math.floor(az / S), pl);

    if (type === 'wall') {
      let gy = L;
      if (pitch > 0.55) gy = L + 1;
      else if (pitch < -0.82) gy = L - 1;
      return wallEdgeForCell(agx, agz, gy, ax, az, pl, dir, d);
    }
    if (type === 'floor' || type === 'cone') {
      if (pitch > 0.52) return { type, gx: cx, gy: L + 1, gz: cz };
      if (pitch < -0.78) return { type, gx: cx, gy: Math.floor((feet - HT + 0.6) / S), gz: cz };
      const gy = pitch > 0.22 ? L + 1 : L;
      const [gx, gz] = (agx === cx && agz === cz) ? clampCellToReach(cx + DX[d], cz + DZ[d], pl) : [agx, agz];
      return { type, gx, gy, gz };
    }
    if (pitch > 0.66) return { type: 'ramp', gx: cx + DX[d], gy: L + 1, gz: cz + DZ[d], dir: rampDir };
    if (pitch < -0.80) return { type: 'ramp', gx: cx, gy: Math.floor((feet - HT + 0.6) / S), gz: cz, dir: rampDir };
    const [rgx, rgz] = (agx === cx && agz === cz) ? clampCellToReach(cx + DX[d], cz + DZ[d], pl) : [agx, agz];
    const rgy = Math.max(L, Math.floor((ay + 0.25 * S) / S));
    return { type: 'ramp', gx: rgx, gy: rgy, gz: rgz, dir: rampDir };
  }

  // ---------- editing ----------
  function editGrid(p) {
    if (p.type === 'wall') return { cols: 3, rows: 3 };
    return { cols: 2, rows: 2 };
  }

  // Ray vs the piece's edit surface -> tile index (loose=true widens drag border so fast flicks stay locked).
  function editTileAt(p, o, d, loose = false) {
    const x0 = p.gx * S, y0 = p.gy * S, z0 = p.gz * S;
    const pad = loose ? 0.32 : 0.12;
    let t = -1, u, v;
    if (p.type === 'wall') {
      if (p.axis === 'z') {
        if (Math.abs(d.z) < 1e-6) return -1;
        t = (z0 - o.z) / d.z; if (t < 0) return -1;
        u = (o.x + d.x * t - x0) / S; v = (o.y + d.y * t - y0) / S;
      } else {
        if (Math.abs(d.x) < 1e-6) return -1;
        t = (x0 - o.x) / d.x; if (t < 0) return -1;
        u = (o.z + d.z * t - z0) / S; v = (o.y + d.y * t - y0) / S;
      }
      if (u < -pad || u > 1 + pad || v < -pad || v > 1 + pad) return -1;
      const c = U.clamp(Math.floor(u * 3), 0, 2), r = U.clamp(Math.floor(v * 3), 0, 2);
      return r * 3 + c;
    }

    if (p.type === 'cone') {
      const fullTris = coneTris({ ...p, mask: 0 });
      let bestT = Infinity;
      for (const tr of fullTris) {
        const h = rayTri(o, d, tr[0], tr[1], tr[2], 32);
        if (h && h.t < bestT) bestT = h.t;
      }
      if (bestT < Infinity) {
        t = bestT;
      } else {
        if (Math.abs(d.y) < 1e-6) return -1;
        t = (y0 + CONE_H * 0.35 - o.y) / d.y;
      }
    } else if (p.type === 'ramp') {
      const [a, b, c] = rampCoef(p);
      const den = d.y - a * d.x - b * d.z;
      if (Math.abs(den) < 1e-6) return -1;
      t = (y0 + a * o.x + b * o.z + c - o.y) / den;
    } else {
      if (Math.abs(d.y) < 1e-6) return -1;
      t = (y0 - o.y) / d.y;
    }

    if (t < 0) return -1;
    u = (o.x + d.x * t - x0) / S; v = (o.z + d.z * t - z0) / S;
    if (u < -pad || u > 1 + pad || v < -pad || v > 1 + pad) return -1;
    const i = U.clamp(Math.floor(u * 2), 0, 1), j = U.clamp(Math.floor(v * 2), 0, 1);
    return j * 2 + i;
  }

  // Interpolate intermediate tiles along a fast mouse drag so corner/center tiles aren't skipped.
  function editLineTiles(p, a, b) {
    if (a < 0 || b < 0 || a === b) return b >= 0 ? [b] : [];
    const cols = p.type === 'wall' ? 3 : 2;
    const ac = a % cols, ar = (a / cols) | 0;
    const bc = b % cols, br = (b / cols) | 0;
    const steps = Math.max(Math.abs(bc - ac), Math.abs(br - ar));
    const out = [];
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const c = Math.round(ac + (bc - ac) * t);
      const r = Math.round(ar + (br - ar) * t);
      const idx = r * cols + c;
      if (!out.includes(idx)) out.push(idx);
    }
    return out;
  }

  function tileCenter(p, idx) {
    const x0 = p.gx * S, y0 = p.gy * S, z0 = p.gz * S;
    if (p.type === 'wall') {
      const c = idx % 3, r = (idx / 3) | 0, t = S / 3;
      if (p.axis === 'z') return { x: x0 + (c + 0.5) * t, y: y0 + (r + 0.5) * t, z: z0 };
      return { x: x0, y: y0 + (r + 0.5) * t, z: z0 + (c + 0.5) * t };
    }
    const i = idx % 2, j = (idx / 2) | 0, h = S / 2;
    const x = x0 + (i + 0.5) * h, z = z0 + (j + 0.5) * h;
    if (p.type === 'floor') return { x, y: y0 + HT + 0.02, z };
    const sy = surfaceAt({ ...p, mask: 0 }, x, z);
    return { x, y: (sy !== null ? sy : y0) + 0.05, z };
  }

  function rampDirFromDrag(a, b) {
    const ai = a % 2, aj = (a / 2) | 0, bi = b % 2, bj = (b / 2) | 0;
    const di = bi - ai, dj = bj - aj;
    if (di === 0 && dj === 0) return -1;
    if (Math.abs(di) >= Math.abs(dj)) return di > 0 ? 1 : 3;
    return dj > 0 ? 0 : 2;
  }

  // Enforce Fortnite structural validity for edits (no split islands, floating top-only walls, or diagonal floors).
  function validMask(type, mask) {
    if (type === 'ramp') return true;
    const full = FULL[type];
    const m = mask & full;
    if (m === full) return false;
    if (type === 'cone') return true;

    const cols = type === 'wall' ? 3 : 2;
    const rows = type === 'wall' ? 3 : 2;
    const total = cols * rows;
    const rem = [];
    for (let i = 0; i < total; i++) if (!(m & (1 << i))) rem.push(i);
    if (!rem.length) return false;

    const vis = new Set([rem[0]]);
    const q = [rem[0]];
    while (q.length) {
      const cur = q.pop();
      const c = cur % cols, r = (cur / cols) | 0;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const ni = nr * cols + nc;
        if (!(m & (1 << ni)) && !vis.has(ni)) { vis.add(ni); q.push(ni); }
      }
    }
    if (vis.size !== rem.length) return false;
    if (type === 'wall' && !rem.some(idx => ((idx / 3) | 0) <= 1)) return false;
    return true;
  }

  return {
    keyOf, aabb, boxes, pieceCenter, inRange, surfaceAt, rayBox, rayPiece, rayTerrain, traceLook, getAimRay,
    Structs, ddaCols, cardinal, target, editGrid, editTileAt, editLineTiles, tileCenter,
    rampDirFromDrag, validMask, rampCoef, coneTris, DX, DZ, FULL
  };
})();
