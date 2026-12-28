'use strict';
// The figures, as SVG text. Always dark on white, because they go into a report. One unit is 1/100 cm: 1600 is 16 cm wide.
const Figure = (() => {
  const INK = '#1d1f24', DIM = '#5a5f69', GRID = '#e3e5e9', STD = '#1f5fbf', SAMPLE = '#c2410c', CTRL = '#0f766e';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const n1 = (x) => Math.round(x * 10) / 10;
  const text = (x, y, s, o = {}) => `<text x="${n1(x)}" y="${n1(y)}" font-size="${o.size ?? 32}" fill="${o.fill ?? INK}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.turn ? ` transform="rotate(${o.turn} ${n1(x)} ${n1(y)})"` : ''}>${esc(s)}</text>`;
  const rule = (x1, y1, x2, y2, c, w = 2) => `<line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}" stroke="${c}" stroke-width="${w}"/>`;
  const wrap = (w, h, body) => ({ w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${n1(h)}" width="${w}" height="${n1(h)}" font-family="Arial, Helvetica, sans-serif"><rect width="${w}" height="${n1(h)}" fill="#fff"/>${body.join('')}</svg>` });
  const widthOf = (s, size = 32) => String(s).length * size * 0.56;
  function ticks(max, n = 5) {
    const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find((m) => m * p >= raw) * p, out = [];
    for (let i = 0; i * step <= max * 1.0001; i++) out.push(Number((i * step).toPrecision(12)));
    return out;
  }
  function logTicks(lo, hi) {
    const all = [];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of [1, 2, 5]) { const v = Number(`${m}e${e}`); if (v >= lo * 0.999 && v <= hi * 1.001) all.push({ v, m }); }
    const tens = all.filter((t) => t.m === 1);
    return tens.length >= 3 ? tens.map((t) => t.v) : all.map((t) => t.v);
  }
  const SHAPE = { // each kind has its own shape too, so that it can be told apart in black and white
    std: (x, y) => `<circle cx="${n1(x)}" cy="${n1(y)}" r="11" fill="${STD}" stroke="#fff" stroke-width="3"/>`,
    sample: (x, y) => `<path d="M${n1(x)} ${n1(y - 16)}l16 16l-16 16l-16 -16z" fill="${SAMPLE}" stroke="#fff" stroke-width="3"/>`,
    ctrl: (x, y) => `<path d="M${n1(x)} ${n1(y - 17)}l16 29h-32z" fill="${CTRL}" stroke="#fff" stroke-width="3"/>`,
  };
  // t: { x, y, std, curve, sample, ctrl } texts; fmt: number to text
  function curve(A, t, fmt) {
    const W = 1600, L = 170, R = 1560, T = 90, B = 800, H = 930, F = A.fit, linear = F.model === 'linear', ly = F.model === 'loglog';
    const pts = A.wells.filter((w) => !w.off && w.type === 'std' && w.conc > 0 && w.net !== null).map((w) => [w.conc, w.net]);
    const items = [['sample', A.samples], ['ctrl', A.ctrl]].map(([k, list]) => [k, list.flatMap((s) => s.lines.filter((l) => l.x !== null).map((l) => ({ x: l.x, y: l.y, name: s.name, dil: l.dil })))]);
    const [lo, hi] = A.range, x0 = linear ? 0 : lo / 1.6, x1 = linear ? hi * 1.05 : hi * 1.6;
    const ys = pts.map((p) => p[1]), top = Math.max(...ys, F.f(lo), F.f(hi)), low = Math.min(...ys, F.f(lo), F.f(hi));
    const yt = ly ? logTicks(low / 1.3, top * 1.3) : ticks(top * 1.04), y0 = ly ? low / 1.3 : Math.min(0, low * 1.1), y1 = ly ? top * 1.3 : Math.max(yt.at(-1), top * 1.04);
    const X = (v) => L + (linear ? (v - x0) / (x1 - x0) : Math.log(v / x0) / Math.log(x1 / x0)) * (R - L), Y = (v) => B - (ly ? Math.log(v / y0) / Math.log(y1 / y0) : (v - y0) / (y1 - y0)) * (B - T);
    const o = [];
    for (const v of yt) o.push(rule(L, Y(v), R, Y(v), GRID), text(L - 18, Y(v) + 11, fmt(v), { anchor: 'end', fill: DIM }));
    for (const v of linear ? ticks(x1) : logTicks(x0, x1)) o.push(rule(X(v), B, X(v), B + 10, INK), text(X(v), B + 48, fmt(v), { anchor: 'middle', fill: DIM }));
    o.push(rule(L, B, R, B, INK));
    const path = [];
    for (let i = 0; i <= 160; i++) { const v = linear ? lo + (hi - lo) * i / 160 : lo * (hi / lo) ** (i / 160); path.push(`${n1(X(v))} ${n1(Y(F.f(v)))}`); }
    o.push(`<path d="M${path.join('L')}" fill="none" stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`);
    for (const [x, y] of pts) if (!ly || y > 0) o.push(`<g>${SHAPE.std(X(x), Y(y))}<title>${esc(`${fmt(x)}: ${fmt(y)}`)}</title></g>`);
    for (const [k, list] of items) for (const p of list) o.push(`<g data-name="${esc(p.name)}">${SHAPE[k](X(p.x), Y(p.y))}<title>${esc(`${p.name}${p.dil === 1 ? '' : ` (${fmt(p.dil)}×)`}: ${fmt(p.x)}; ${fmt(p.y)}`)}</title></g>`);
    let at = L;
    const key = (mark, s) => { o.push(mark(at + 24), text(at + 60, 47, s)); at += 60 + widthOf(s) + 44; };
    key((x) => SHAPE.std(x, 36), t.std);
    key((x) => rule(x - 24, 36, x + 24, 36, INK, 5), t.curve);
    if (items[0][1].length) key((x) => SHAPE.sample(x, 36), t.sample);
    if (items[1][1].length) key((x) => SHAPE.ctrl(x, 36), t.ctrl);
    o.push(text((L + R) / 2, H - 22, t.x, { anchor: 'middle' }), text(44, (T + B) / 2, t.y, { anchor: 'middle', turn: -90 }));
    return wrap(W, H, o);
  }
  const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  // One bar per sample. A sample outside the curve gets its text instead of a bar.
  function bars(A, t, fmt, bound) {
    const list = A.samples, names = list.map((s) => cut(s.name, 24)), W = 1600, row = list.length > 24 ? 46 : 58, thick = list.length > 24 ? 28 : 36;
    const L = Math.min(480, Math.max(...names.map((n) => widthOf(n)))) + 50, R = 1420, T = 20, B = T + row * list.length, max = Math.max(...list.map((s) => s.value ?? 0)), tk = ticks(max), end = Math.max(max, tk.at(-1)), X = (v) => L + v / end * (R - L), o = [];
    for (const v of tk) o.push(rule(X(v), T, X(v), B, GRID), text(X(v), B + 44, fmt(v), { anchor: 'middle', fill: DIM }));
    list.forEach((s, i) => {
      const y = T + row * i + (row - thick) / 2, x = s.value === null ? 0 : X(s.value) - L, r = Math.min(6, x);
      o.push(text(L - 16, y + thick / 2 + 11, names[i], { anchor: 'end' }));
      if (s.value !== null) o.push(`<path data-name="${esc(s.name)}" d="M${n1(L)} ${n1(y)}h${n1(x - r)}q${r} 0 ${r} ${r}v${thick - 2 * r}q0 ${r} ${-r} ${r}h${n1(r - x)}z" fill="${SAMPLE}"/>`);
      o.push(text(L + x + 12, y + thick / 2 + 11, bound(s), { fill: s.value === null ? DIM : INK }));
    });
    o.push(rule(L, T, L, B, INK), text((L + R) / 2, B + 100, t.x, { anchor: 'middle' }));
    return wrap(W, B + 125, o);
  }
  // One dot per sample, with the mean and the standard deviation of the group.
  function groups(A, t, fmt) {
    const list = A.groups.filter((g) => g.n), W = 1600, L = 190, R = 1560, T = 30, B = 700, H = 840, slot = (R - L) / list.length, half = Math.min(80, slot * 0.28), o = [];
    const max = Math.max(...list.flatMap((g) => [...g.values, g.mean + (g.sd ?? 0)])), tk = ticks(max * 1.03), end = Math.max(max * 1.03, tk.at(-1)), Y = (v) => B - v / end * (B - T);
    for (const v of tk) o.push(rule(L, Y(v), R, Y(v), GRID), text(L - 18, Y(v) + 11, fmt(v), { anchor: 'end', fill: DIM }));
    o.push(rule(L, B, R, B, INK));
    list.forEach((g, i) => {
      const x = L + slot * (i + 0.5);
      if (g.sd !== null) { // without a lower cap when it runs below zero
        o.push(rule(x, Y(g.mean + g.sd), x, Y(Math.max(0, g.mean - g.sd)), INK, 4));
        for (const v of [g.mean + g.sd, g.mean - g.sd]) if (v >= 0) o.push(rule(x - half / 3, Y(v), x + half / 3, Y(v), INK, 4));
      }
      o.push(rule(x - half, Y(g.mean), x + half, Y(g.mean), INK, 7));
      g.values.forEach((v, k) => o.push(SHAPE.sample(x + (g.n > 1 ? ((k * 0.618 + 0.2) % 1 - 0.5) * half * 1.7 : 0), Y(v))));
      const room = Math.max(4, Math.floor(slot / 18));
      o.push(text(x, B + 46, cut(g.name, room), { anchor: 'middle' }), text(x, B + 86, `n = ${g.n}`, { anchor: 'middle', fill: DIM, size: 28 }));
    });
    o.push(text(48, (T + B) / 2, t.x, { anchor: 'middle', turn: -90 }));
    return wrap(W, H, o);
  }
  return { curve, bars, groups };
})();
globalThis.Figure = Figure;
