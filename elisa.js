'use strict';
// From readings and a plate layout to concentrations. No screen here, so that test.js can run it.
// A layout is a Map from well id (row * 48 + column) to { type, name, conc, dil, group, off }.
// type: 'std', 'blank', 'sample' or 'ctrl'. conc: the known concentration of a standard, or the expected one of a control.
const Elisa = (() => {
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sd = (a) => { const m = mean(a); return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : null; };
  const cv = (a) => { const m = mean(a); return a.length > 1 && m !== 0 ? Math.abs(sd(a) / m) * 100 : null; };
  const idOf = (row, col) => row * 48 + col;
  const nameOf = (id) => Plate.wellName(Math.floor(id / 48), id % 48);

  // ---------- which measurement in the file ----------
  // The raw plate at the measuring wavelength, and a reference (540 to 690 nm) on the same plate if there is one.
  function choose(file) {
    const raw = file.values.filter((b) => b.include && !b.calculated), list = raw.length ? raw : file.values;
    const main = list.find((b) => b.nm === 450) ?? list.find((b) => b.nm && b.nm < 540) ?? list[0];
    const ref = list.find((b) => b !== main && b.plate === main.plate && main.nm && main.nm < 540 && b.nm >= 540 && b.nm <= 690);
    return { main: file.values.indexOf(main), ref: ref ? file.values.indexOf(ref) : -1 };
  }
  // One reading per well; of a kinetic measurement only the last one. Returns a Map id -> { y, main, ref, flag }.
  function readings(file, mainIndex, refIndex) {
    const last = (b) => { const m = new Map(); for (const v of b?.values ?? []) { const id = idOf(v.row, v.col), old = m.get(id); if (!old || (v.cycle ?? v.time ?? 0) >= (old.cycle ?? old.time ?? 0)) m.set(id, v); } return m; };
    const b = file.values[mainIndex], r = file.values[refIndex], refs = last(r), out = new Map();
    for (const [id, v] of last(b)) {
      const main = Plate.readingOf(b, v), rv = refs.get(id), ref = rv ? Plate.readingOf(r, rv) : null;
      const lost = r && ref === null; // without its reference the reading can't be corrected
      out.set(id, { main, ref, y: main === null || lost ? null : main - (ref ?? 0), flag: main === null ? v.flag : lost ? 'ref' : '' });
    }
    return out;
  }
  const isOver = (flag) => /^(ov|>|sat|high|\*?out)/i.test(flag);

  // ---------- the layout that is already in the file ----------
  const KIND = [['blank', /^(b|bl|(blk|blanks?|blanco|nsb|bg|background|achtergrond)([ _-]?[a-z]?\d*))$/i], ['ctrl', /^(ctl|ctrls?|controls?|controle|qc|pos(itive|itief)?|neg(ative|atief)?|[pn]c)\b[ _-]?.*$|^(ctl|ctrl|qc)\d+$/i], ['std', /^(std|standard|standaard|cal|calibrator|kalibrator|st)\b.*$|^(std|cal|st)[ _-]?\d+$/i]];
  function typeOf(name, hasConc, sIsStd) {
    const hit = KIND.find(([, re]) => re.test(name.trim()));
    if (hit) return hit[0];
    if (/^s[ _-]?\d+$/i.test(name) && (hasConc || sIsStd)) return 'std';
    return 'sample';
  }
  // A dilution can be written as 10, 1:10, 1/10 or, as Gen5 does, as the part that is left: 0.1. All of them mean 10 times.
  function dilution(v) {
    const n = typeof v === 'number' ? v : Kit.number(String(v).trim().replace(/^1\s*[:/]\s*(?=\d)/, ''));
    return n === null || n <= 0 ? null : n < 1 ? Number((1 / n).toPrecision(6)) : n;
  }
  function fromLayouts(layouts, plate = '') {
    const info = new Map();
    for (const l of layouts) for (const x of l.cells) {
      const p = x.plate || l.plate || '';
      if (p && plate && p !== plate) continue;
      const id = idOf(x.row, x.col), w = info.get(id) ?? {};
      w[l.layout] ??= x.text;
      if (l.layout === 'conc') w.shared = /dil/i.test(l.label ?? '');
      info.set(id, w);
    }
    const names = [...info.values()].map((w) => w.sample ?? ''), sIsStd = names.some((n) => /^(m|spl|sample|monster|un|unk|x)[ _-]?\w*\d+$/i.test(n)) && names.some((n) => /^s[ _-]?\d+$/i.test(n));
    const out = new Map();
    for (const [id, w] of info) {
      if (!w.sample && w.conc === undefined) continue;
      const n = w.conc === undefined ? null : Kit.number(w.conc), name = w.sample === undefined ? `STD ${w.conc}` : w.shared ? w.sample.replace(/^(SPL\d+):\d+$/i, '$1') : w.sample; // Gen5: SPL1:2 is the second dilution of SPL1
      const type = w.sample ? typeOf(name, n !== null && !w.shared, sIsStd) : 'std';
      const dil = w.dilution !== undefined ? dilution(w.dilution) : type === 'sample' && w.shared && n !== null ? dilution(n) : null;
      out.set(id, { type, name, conc: type === 'std' || type === 'ctrl' ? n : null, dil: dil ?? 1, group: w.group ?? '', off: false });
    }
    return out;
  }
  // Gives a block of wells their names. size: wells per name; along: 'row' (next to each other) or 'col' (below each other);
  // order: 'down' or 'right', the way the numbers go. Returns the wells of each name, in order.
  function blocks(ids, { size = 1, along = 'row', order = 'down' } = {}) {
    if (size === Infinity) return [[...ids]];
    const cells = ids.map((id) => ({ id, r: Math.floor(id / 48), c: id % 48 })), byLine = new Map();
    for (const x of cells) { const k = along === 'row' ? x.r : x.c; if (!byLine.has(k)) byLine.set(k, []); byLine.get(k).push(x); }
    const sets = [];
    for (const line of byLine.values()) { line.sort((a, b) => a.c - b.c || a.r - b.r); for (let i = 0; i < line.length; i += size) sets.push(line.slice(i, i + size)); }
    sets.sort(([a], [b]) => (order === 'down' ? a.c - b.c || a.r - b.r : a.r - b.r || a.c - b.c));
    return sets.map((s) => s.map((x) => x.id));
  }

  // ---------- the curve ----------
  // y = d + (a - d) / (1 + (x/c)^b)^g. a is the signal at zero, d the plateau, g = 1 for 4PL.
  // a and d follow from c, b and g by linear regression, so only those are searched.
  const NEED = { '4pl': 5, '5pl': 6, linear: 3, loglog: 3 };
  function line(xs, ys, ws) {
    let s = 0, sx = 0, sy = 0;
    for (let i = 0; i < xs.length; i++) { s += ws[i]; sx += ws[i] * xs[i]; sy += ws[i] * ys[i]; }
    const mx = sx / s, my = sy / s;
    let sxx = 0, sxy = 0;
    for (let i = 0; i < xs.length; i++) { sxx += ws[i] * (xs[i] - mx) ** 2; sxy += ws[i] * (xs[i] - mx) * (ys[i] - my); }
    const k = sxy / sxx;
    return { k, b: my - k * mx };
  }
  function simplex(f, start, step) { // Nelder and Mead
    let pts = [start, ...start.map((_, i) => start.map((v, j) => (i === j ? v + step : v)))].map((p) => ({ p, v: f(p) }));
    const n = start.length, mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
    for (let k = 0; k < 2000; k++) {
      pts.sort((a, b) => a.v - b.v);
      if (Math.max(...pts.slice(1).flatMap((q) => q.p.map((x, i) => Math.abs(x - pts[0].p[i])))) < 1e-10) break;
      const worst = pts[n], mid = pts[0].p.map((_, i) => pts.slice(0, n).reduce((s, q) => s + q.p[i], 0) / n);
      const at = (t) => { const p = mix(mid, worst.p, t); return { p, v: f(p) }; };
      const r = at(-1);
      if (r.v < pts[0].v) { const e = at(-2); pts[n] = e.v < r.v ? e : r; }
      else if (r.v < pts[n - 1].v) pts[n] = r;
      else { const c = r.v < worst.v ? at(-0.5) : at(0.5); if (c.v < Math.min(r.v, worst.v)) pts[n] = c; else pts = [pts[0], ...pts.slice(1).map((q) => { const p = mix(pts[0].p, q.p, 0.5); return { p, v: f(p) }; })]; }
    }
    return pts.sort((a, b) => a.v - b.v)[0];
  }
  // points: [{ x, y, w }]. Returns { f, inv, p, r2 } or null when there is no usable fit.
  function fit(points, model) {
    const use = points.filter((p) => p.x >= 0 && Number.isFinite(p.y) && (model !== 'loglog' || (p.x > 0 && p.y > 0)));
    if (new Set(use.map((p) => p.x).filter((x) => x > 0)).size < NEED[model]) return null;
    const xs = use.map((p) => p.x), ys = use.map((p) => p.y), ws = use.map((p) => p.w ?? 1);
    let p, f, inv;
    if (model === 'linear') {
      const { k, b } = line(xs, ys, ws);
      p = { slope: k, zero: b }; f = (x) => b + k * x; inv = (y) => (y - b) / k;
    } else if (model === 'loglog') {
      const { k, b } = line(xs.map(Math.log10), ys.map(Math.log10), ws);
      p = { slope: k, zero: b }; f = (x) => 10 ** (b + k * Math.log10(x)); inv = (y) => (y > 0 ? 10 ** ((Math.log10(y) - b) / k) : NaN);
    } else {
      const lx = xs.map(Math.log), lo = Math.min(...lx.filter(Number.isFinite)), hi = Math.max(...lx), five = model === '5pl', gs = new Array(xs.length);
      const solve = ([lc, lb, lg = 0]) => {
        if (lc < lo - 12 || lc > hi + 12 || Math.abs(lb) > 3 || Math.abs(lg) > 3) return null;
        const b = Math.exp(lb), g = Math.exp(lg);
        for (let i = 0; i < lx.length; i++) gs[i] = (1 + Math.exp(b * (lx[i] - lc))) ** -g;
        const l = line(gs, ys, ws);
        let e = 0;
        for (let i = 0; i < gs.length; i++) e += ws[i] * (ys[i] - l.b - l.k * gs[i]) ** 2;
        return Number.isFinite(e) ? { e, a: l.b + l.k, d: l.b, c: Math.exp(lc), b, g } : null;
      };
      const cost = (q) => solve(q)?.e ?? Infinity, starts = [];
      for (let i = 0; i <= 24; i++) for (let j = 0; j <= 12; j++) for (const lg of five ? [-1.6, -0.7, 0, 0.7, 1.6] : [0]) { const q = [lo - 2 + (hi - lo + 6) * i / 24, -1.6 + 3.2 * j / 12, ...(five ? [lg] : [])]; starts.push({ q, v: cost(q) }); }
      starts.sort((x, y) => x.v - y.v);
      let best = starts.slice(0, 3).map(({ q }) => simplex(cost, q, 0.2)).sort((x, y) => x.v - y.v)[0];
      best = simplex(cost, best.p, 0.05); // once more from the best point, against a simplex that collapsed too early
      const s = solve(best.p);
      if (!s) return null;
      p = { a: s.a, b: s.b, c: s.c, d: s.d, g: s.g };
      if (Math.abs(best.p[1]) > 2.99 || best.p[0] > hi + 11.9 || best.p[0] < lo - 11.9 || Math.abs(best.p[2] ?? 0) > 2.99) p.edge = true;
      f = (x) => s.d + (s.a - s.d) / (1 + (x / s.c) ** s.b) ** s.g;
      inv = (y) => { const q = (s.a - s.d) / (y - s.d); return q >= 1 ? s.c * (q ** (1 / s.g) - 1) ** (1 / s.b) : NaN; };
    }
    if (!Object.values(p).every((v) => v === true || Number.isFinite(v))) return null;
    const my = mean(ys), res = ys.reduce((s, y, i) => s + (y - f(xs[i])) ** 2, 0);
    return { model, p, f, inv, r2: 1 - res / ys.reduce((s, y) => s + (y - my) ** 2, 0), n: use.length, dropped: points.filter((p) => p.x > 0).length - use.filter((p) => p.x > 0).length };
  }

  // The order in which the samples were put on the plate: down the columns or along the rows, whichever keeps M1, M2, M3 together.
  function inOrder(list) {
    const at = (s) => Math.min(...s.ids), col = (s) => Math.min(...s.ids.map((i) => (i % 48) * 48 + Math.floor(i / 48))), natural = new Intl.Collator('en', { numeric: true });
    const down = list.toSorted((a, b) => col(a) - col(b)), right = list.toSorted((a, b) => at(a) - at(b));
    const jumps = (l) => l.reduce((n, s, i) => n + (i > 0 && natural.compare(l[i - 1].name, s.name) > 0), 0);
    return jumps(right) < jumps(down) ? right : down;
  }

  // ---------- the whole plate ----------
  const DEFAULTS = { model: '4pl', weight: '0', blank: true, zeroFit: false, cvMax: 20, recovery: 20 };
  function analyse(layout, read, options = {}) {
    const o = { ...DEFAULTS, ...options }, notes = [], note = (code, v = {}) => notes.push({ code, ...v });
    const wells = [...layout].map(([id, w]) => ({ id, well: nameOf(id), ...w, ...(read.get(id) ?? { y: null, main: null, ref: null, flag: 'none' }) })).sort((a, b) => a.id - b.id);
    const on = wells.filter((w) => !w.off), good = on.filter((w) => w.y !== null);
    const A = { options: o, wells, notes, excluded: wells.filter((w) => w.off), std: [], ctrl: [], samples: [], groups: [], fit: null };
    // Standards and blanks. A standard with concentration 0 is a blank; in a competitive assay it is the maximum signal.
    const std = good.filter((w) => w.type === 'std' && w.conc > 0), zero = good.filter((w) => w.type === 'std' && w.conc === 0), nsb = good.filter((w) => w.type === 'blank');
    const noConc = [...new Set(on.filter((w) => w.type === 'std' && w.conc === null).map((w) => w.name))];
    if (noConc.length) note('noConc', { names: noConc.join(', ') });
    const levels = [...Map.groupBy(std, (w) => w.conc)].sort((a, b) => a[0] - b[0]);
    const top = levels.length > 1 ? Math.sign(mean(levels.at(-1)[1].map((w) => w.y)) - mean(levels[0][1].map((w) => w.y))) : 1;
    A.falling = top < 0;
    const blanks = nsb.length ? nsb : A.falling ? [] : zero;
    A.blank = blanks.length ? { mean: mean(blanks.map((w) => w.y)), sd: sd(blanks.map((w) => w.y)), n: blanks.length, wells: blanks.map((w) => w.well), used: o.blank } : null;
    if (!A.blank) note('noBlank');
    const shift = A.blank && o.blank ? A.blank.mean : 0;
    for (const w of wells) w.net = w.y === null ? null : w.y - shift;
    for (const w of on) if (w.y === null && w.type !== 'sample' && w.type !== 'ctrl') note('noReading', { well: w.well, flag: w.flag });
    // The weights use the reading before blank correction: after it a low standard can be zero or negative.
    const weigh = (kind) => (o.zeroFit ? [...zero, ...std] : std).map((w) => ({ x: w.conc, y: w.y - shift, w: kind === '0' ? 1 : 1 / Math.max(Math.abs(w.y), 1e-6) ** Number(kind) }));
    A.levels = levels.length;
    A.need = NEED[o.model];
    A.fit = fit(weigh(o.weight), o.model);
    const recover = (F, x, ws) => { const v = F.inv(mean(ws.map((w) => w.y - shift))); return Number.isFinite(v) ? v : null; };
    const limit = (i) => o.recovery + (i === 0 || i === levels.length - 1 ? 5 : 0);
    A.std = levels.map(([conc, ws], i) => {
      const back = A.fit ? recover(A.fit, conc, ws) : null, rec = back === null ? null : back / conc * 100;
      return { conc, name: [...new Set(ws.map((w) => w.name))].join(', '), wells: ws.map((w) => w.well), n: ws.length, y: mean(ws.map((w) => w.net)), sd: sd(ws.map((w) => w.net)), cv: cv(ws.map((w) => w.net)), back, rec, limit: limit(i), ok: rec !== null && Math.abs(rec - 100) <= limit(i) };
    });
    A.zero = zero.length ? { conc: 0, wells: zero.map((w) => w.well), n: zero.length, y: mean(zero.map((w) => w.net)), cv: cv(zero.map((w) => w.net)), sd: sd(zero.map((w) => w.net)) } : null;
    if (!A.fit) { if (levels.length >= NEED[o.model]) note('noFit'); return A; }

    // How the other models would do: the deviation of the standards from their own concentration.
    A.compare = ['4pl', '5pl', 'linear', 'loglog'].flatMap((model) => (model === 'loglog' ? ['0'] : ['0', '1', '2']).map((weight) => {
      const F = model === o.model && weight === o.weight ? A.fit : fit(weigh(weight), model);
      if (!F) return { model, weight, mean: null };
      const dev = levels.map(([x, ws]) => { const v = recover(F, x, ws); return v === null ? Infinity : Math.abs(v / x - 1) * 100; });
      return { model, weight, mean: mean(dev), worst: Math.max(...dev), good: dev.filter((d, i) => d <= limit(i)).length };
    }));

    const F = A.fit, lo = levels[0][0], hi = levels.at(-1)[0], yLo = F.f(lo), yHi = F.f(hi);
    A.range = [lo, hi];
    if (yLo === yHi || (yHi > yLo) === A.falling) { note('noFit'); A.fit = null; return A; }
    const inside = A.std.filter((s) => s.ok).length;
    A.accepted = inside;
    if (inside / A.std.length < 0.75) note('fewGood', { n: inside, of: A.std.length });
    for (const s of A.std) {
      if (!s.ok) note('stdOut', { conc: s.conc, rec: s.rec, limit: s.limit, wells: s.wells.join(', ') });
      if (s.cv > o.cvMax) note('stdCv', { conc: s.conc, cv: s.cv, wells: s.wells.join(', ') });
    }
    if (levels.length < 6) note('fewLevels', { n: levels.length });
    if (F.p.edge) note('edge');
    else if (F.p.c > hi || F.p.c < lo) note('noPlateau');
    const [up, before] = [A.std.at(-1), A.std.at(-2)];
    if (A.falling ? up.y > before.y : up.y < before.y) note('hook');
    if (F.dropped) note('dropped', { n: F.dropped });
    // Detection limit: blank + 3 SD, or the zero standard - 3 SD in a competitive assay.
    const base = A.falling ? zero : blanks;
    if (base.length >= 3) {
      const y = mean(base.map((w) => w.net)) + (A.falling ? -3 : 3) * sd(base.map((w) => w.net)), x = F.inv(y);
      A.lod = { n: base.length, y, x: Number.isFinite(x) && x > lo ? x : null }; // null: below the lowest standard
      if (x > hi || (A.falling ? y < yHi : y > yHi)) A.lod = null;
    }

    // Samples and controls: first per dilution, then per sample.
    const where = (y) => (A.falling ? (y > yLo ? 'below' : y < yHi ? 'above' : 'ok') : y < yLo ? 'below' : y > yHi ? 'above' : 'ok');
    const slack = (y) => { const w = where(y), e = 1e-9 * Math.abs(yHi - yLo); return w !== 'ok' && (Math.abs(y - yLo) < e || Math.abs(y - yHi) < e) ? 'ok' : w; };
    function item(name, ws) {
      const lines = [...Map.groupBy(ws, (w) => w.dil || 1)].sort((a, b) => a[0] - b[0]).map(([dil, list]) => {
        const got = list.filter((w) => w.y !== null), over = list.filter((w) => w.y === null && isOver(w.flag)), l = { dil, wells: list.map((w) => w.well), n: got.length, y: null, cv: null, x: null, state: 'none', codes: [] };
        const lost = list.length - got.length - over.length;
        if (lost) l.codes.push('lost');
        if (got.length) { l.y = mean(got.map((w) => w.net)); l.cv = cv(got.map((w) => w.net)); }
        if (over.length) { l.state = A.falling ? 'below' : 'above'; l.codes.push('overflow'); }
        else if (got.length) {
          l.state = slack(l.y);
          if (l.state === 'ok') {
            l.x = F.inv(l.y);
            const each = got.map((w) => F.inv(w.net));
            if (got.some((w) => slack(w.net) !== 'ok')) l.codes.push('oneOut');
            if (each.every(Number.isFinite)) l.cvx = cv(each);
          }
        }
        if ((l.cvx ?? l.cv) > o.cvMax) l.codes.push('cv');
        if (list.length === 1) l.codes.push('single');
        return l;
      });
      const ok = lines.filter((l) => l.state === 'ok'), values = ok.map((l) => l.x * l.dil), s = { name, type: ws[0].type, group: ws.find((w) => w.group)?.group ?? '', expected: ws[0].conc, wells: ws.map((w) => w.well), ids: ws.map((w) => w.id), lines, value: null, bound: null, state: 'none', codes: [...new Set(lines.flatMap((l) => l.codes))] };
      if (ok.length) {
        s.state = 'ok'; s.value = mean(values);
        if (ok.length > 1) { s.cvDil = cv(values); if (s.cvDil > o.cvMax) s.codes.push('dilution'); }
      } else {
        const above = lines.filter((l) => l.state === 'above'), below = lines.filter((l) => l.state === 'below');
        if (above.length && below.length) { s.state = 'conflict'; s.codes.push('conflict'); }
        else if (above.length) { s.state = 'above'; s.bound = hi * Math.max(...above.map((l) => l.dil)); }
        else if (below.length) { s.state = 'below'; s.bound = lo * Math.min(...below.map((l) => l.dil)); }
      }
      if (s.type === 'ctrl' && s.expected > 0 && s.value !== null) { s.rec = s.value / s.expected * 100; if (Math.abs(s.rec - 100) > o.recovery) s.codes.push('ctrlOut'); }
      return s;
    }
    for (const type of ['sample', 'ctrl']) A[type === 'sample' ? 'samples' : 'ctrl'] = inOrder([...Map.groupBy(on.filter((w) => w.type === type), (w) => w.name)].map(([name, ws]) => item(name, ws)));
    if (A.samples.length && A.samples.every((s) => !s.group)) return A;
    A.groups = [...Map.groupBy(A.samples.filter((s) => s.group), (s) => s.group)].map(([name, list]) => {
      const v = list.filter((s) => s.value !== null).map((s) => s.value);
      return { name, values: v, n: v.length, left: list.length - v.length, mean: v.length ? mean(v) : null, sd: sd(v) };
    });
    return A;
  }
  return { choose, readings, dilution, fromLayouts, blocks, fit, analyse, idOf, nameOf, mean, sd, cv, DEFAULTS, NEED };
})();
globalThis.Elisa = Elisa;
