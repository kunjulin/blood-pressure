/* 七段顯示器辨識：全部在手機上執行，照片不會上傳。
   readBP(imageData) → {sys,dia,pulse,sure} 或 null（找不到三列數字）。 */
const readBP = (() => {
  // 節段位置（單位方框，上寬下窄皆以外框正規化）
  const SEGS = { 0: 'abcdef', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 77: 'abcf', 8: 'abcdefg', 9: 'abcdfg', 99: 'abcfg', 66: 'fgedc' };
  const GW = 14, GH = 24;
  const inSeg = (k, x, y) => { // x,y 0..1；筆畫寬約 0.19w、0.1h
    const w = .2, h = .105;
    switch (k) {
      case 'a': return y < h && x > .06 && x < .94; case 'd': return y > 1 - h && x > .06 && x < .94;
      case 'g': return Math.abs(y - .5) < h / 2 && x > .1 && x < .9;
      case 'f': return x < w && y > .03 && y < .47; case 'b': return x > 1 - w && y > .03 && y < .47;
      case 'e': return x < w && y > .53 && y < .97; case 'c': return x > 1 - w && y > .53 && y < .97;
    }
  };
  // 每個數字以多種傾斜度產生樣板
  const TPL = [];
  for (const d in SEGS) for (const sh of [-.12, 0, .12, .24, .36]) {
    const g = new Float32Array(GW * GH), on = [...SEGS[d]];
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      let n = 0;
      for (const a of [.25, .75]) for (const b of [.25, .75]) {
        const y = (j + b) / GH, W = 1 + Math.abs(sh), x = (i + a) / GW * W - (sh >= 0 ? sh * (1 - y) : -sh * y);
        if (x >= 0 && x <= 1 && on.some(k => inSeg(k, x, y))) n++;
      }
      g[j * GW + i] = n / 4;
    }
    TPL.push({ d: +String(d)[0], g });
  }

  function gray(im) {
    const { data, width: w, height: h } = im, g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = .3 * data[i * 4] + .59 * data[i * 4 + 1] + .11 * data[i * 4 + 2];
    return { g, w, h };
  }
  function box(a, w, h, r) { // 方框平均
    const s = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let t = 0; for (let x = 0; x < w; x++) { t += a[y * w + x]; s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + t; } }
    const o = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      o[y * w + x] = (s[y1 * (w + 1) + x1] - s[y0 * (w + 1) + x1] - s[y1 * (w + 1) + x0] + s[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
    }
    return o;
  }
  function dilate(m, w, h, r) { // 方形膨脹，水平後垂直
    const a = new Uint8Array(w * h), o = new Uint8Array(w * h), last = new Int32Array(w);
    for (let y = 0; y < h; y++) {
      const q = y * w;
      for (let x = 0, l = -1e9; x < w; x++) { if (m[q + x]) l = x; if (x - l <= r) a[q + x] = 1; }
      for (let x = w - 1, l = 1e9; x >= 0; x--) { if (m[q + x]) l = x; if (l - x <= r) a[q + x] = 1; }
    }
    last.fill(-1e9); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (a[y * w + x]) last[x] = y; if (y - last[x] <= r) o[y * w + x] = 1; }
    last.fill(1e9); for (let y = h - 1; y >= 0; y--) for (let x = 0; x < w; x++) { if (a[y * w + x]) last[x] = y; if (last[x] - y <= r) o[y * w + x] = 1; }
    return o;
  }
  function comps(m, w, h) {
    const lab = new Int32Array(w * h), out = [], st = [];
    for (let i = 0; i < m.length; i++) if (m[i] && !lab[i]) {
      const c = { id: out.length + 1, x0: w, x1: 0, y0: h, y1: 0, n: 0 };
      st.push(i); lab[i] = c.id;
      while (st.length) {
        const p = st.pop(), x = p % w, y = (p - x) / w; c.n++;
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy, q = Y * w + X;
          if (X >= 0 && Y >= 0 && X < w && Y < h && m[q] && !lab[q]) { lab[q] = c.id; st.push(q); }
        }
      }
      c.w = c.x1 - c.x0 + 1; c.h = c.y1 - c.y0 + 1; out.push(c);
    }
    return { lab, out };
  }
  // 用原始（未膨脹）遮罩裁切後與樣板比對
  function classify(c, m, lab, w) {
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1, n = 0;
    for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) { const p = y * w + x; if (m[p] && lab[p] === c.id) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (!n) return null;
    const W = x1 - x0 + 1, H = y1 - y0 + 1, b = { x0, x1, y0, y1, w: W, h: H, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    if (H / W > 2.75) { const f = n / (W * H); return { ...b, d: 1, s: f > .3 && H / W < 9 ? .8 : 0, gap: .3 }; }
    if (H / W < 1.15) return null;
    const g = new Float32Array(GW * GH), k = new Float32Array(GW * GH);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = Math.min(GW - 1, ((x - x0) * GW / W) | 0), j = Math.min(GH - 1, ((y - y0) * GH / H) | 0), p = y * w + x;
      k[j * GW + i]++; if (m[p] && lab[p] === c.id) g[j * GW + i]++;
    }
    for (let i = 0; i < g.length; i++) g[i] = k[i] ? g[i] / k[i] : 0;
    const best = {};
    const mg = g.reduce((a, v) => a + v, 0) / g.length;
    for (const t of TPL) {
      const mt = t.g.reduce((a, v) => a + v, 0) / g.length; let ab = 0, aa = 0, bb = 0;
      for (let i = 0; i < g.length; i++) { const u = g[i] - mg, v = t.g[i] - mt; ab += u * v; aa += u * u; bb += v * v; }
      const s = ab / Math.sqrt(aa * bb || 1); if (!(best[t.d] >= s)) best[t.d] = s;
    }
    const r = Object.entries(best).sort((a, z) => z[1] - a[1]);
    return { ...b, d: +r[0][0], s: r[0][1], gap: r[0][1] - r[1][1] };
  }
  const LIM = [[60, 260], [30, 160], [30, 220]];
  function attempt(m, w, h, rad) {
    const dil = dilate(m, w, h, rad);
    const { lab, out } = comps(dil, w, h), ds = [];
    for (const c of out) {
      if (c.h < h * .035 || c.h > h * .4 || c.w > w * .4 || c.h < c.w) continue;
      const d = classify(c, m, lab, w); if (d && d.s > .55) ds.push(d);
    }
    // 同列：高度相近、水平相鄰
    ds.sort((a, b) => a.x0 - b.x0);
    const rows = [], used = new Set();
    for (const d of ds) {
      if (used.has(d)) continue; const r = [d]; used.add(d);
      for (const e of ds) {
        const l = r[r.length - 1];
        if (!used.has(e) && e.h / l.h > .8 && e.h / l.h < 1.25 && Math.abs(e.cy - l.cy) < l.h * .4 && e.x0 > l.cx && e.x1 - l.x1 < l.h * 1.05) { r.push(e); used.add(e); }
      }
      if (r.length === 2 || r.length === 3) rows.push({ v: +r.map(q => q.d).join(''), n: r.length, s: r.reduce((a, q) => a + q.s, 0) / r.length, gap: Math.min(...r.map(q => q.gap)), min: Math.min(...r.map(q => q.s)), h: Math.max(...r.map(q => q.h)), x1: r[r.length - 1].x1, cy: r.reduce((a, q) => a + q.cy, 0) / r.length });
    }
    rows.sort((a, b) => a.cy - b.cy);
    let best = null;
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) for (let k = j + 1; k < rows.length; k++) {
      const R = [rows[i], rows[j], rows[k]], H = R[0].h;
      if (R.some((r, q) => r.v < LIM[q][0] || r.v > LIM[q][1]) || R[0].v <= R[1].v) continue;
      const g1 = R[1].cy - R[0].cy, g2 = R[2].cy - R[1].cy;
      if (R[1].h / H < .6 || R[1].h / H > 1.4 || R[2].h / H < .4 || R[2].h / H > 1.4 || g1 < H * .8 || g1 > H * 2.6 || g2 < H * .6 || g2 > H * 2.6) continue;
      if (Math.abs(R[1].x1 - R[0].x1) > H * .7 || Math.abs(R[2].x1 - R[1].x1) > H * .9) continue;
      const s = (R[0].s + R[1].s + R[2].s) / 3 + Math.min(.15, H / h * .5);
      if (!best || s > best.s) best = { s, sys: R[0].v, dia: R[1].v, pulse: R[2].v, gap: Math.min(...R.map(r => r.gap)), min: Math.min(...R.map(r => r.min)) };
    }
    return best;
  }
  return function (im) {
    const { g, w, h } = gray(im), S = Math.max(w, h), votes = new Map();
    const sm = box(g, w, h, 1);
    for (const win of [.04, .07]) {
      const mean = box(sm, w, h, Math.round(S * win));
      for (const k of [.72, .8, .87]) {
        const m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = sm[i] < mean[i] * k ? 1 : 0;
        for (const rad of [1, 2, 3, 5]) {
          const r = attempt(m, w, h, rad); if (!r) continue;
          const key = r.sys + '/' + r.dia + '/' + r.pulse, o = votes.get(key) || { ...r, n: 0, t: 0 };
          o.n++; o.t += r.s; o.min = Math.max(o.min, r.min); o.gap = Math.max(o.gap, r.gap); votes.set(key, o);
        }
      }
    }
    const v = [...votes.values()].sort((a, b) => b.t - a.t);
    if (!v.length) return null;
    const { sys, dia, pulse } = v[0], tot = v.reduce((a, o) => a + o.n, 0);
    return { sys, dia, pulse, sure: v[0].n >= 3 && v[0].n / tot > .7 && v[0].min > .65 };
  };
})();
if (typeof module !== 'undefined') module.exports = readBP;
