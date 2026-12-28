'use strict';
// Writes the report as a list of blocks. The preview, the Word file and the clipboard are all made from the same list.
// Block: { kind: 'title' | 'line' | 'head' | 'text' | 'figure' | 'table' | 'list', ... }
const Report = (() => {
  // Numbers in the language of the report. sig: significant digits; fix: decimals. No separator for thousands.
  function numbers(lang) {
    const loc = lang === 'nl' ? 'nl-NL' : 'en-GB', make = (o) => { const f = new Intl.NumberFormat(loc, { useGrouping: false, ...o }); return (x) => (x === null || x === undefined || !Number.isFinite(x) ? '–' : f.format(x).replace('-', '−')); };
    const small = make({ minimumSignificantDigits: 3, maximumSignificantDigits: 3 }), whole = make({ maximumFractionDigits: 0 });
    return { sig: (x) => (Math.abs(x) >= 1000 ? whole(Number(Number(x).toPrecision(3))) : small(x)), fix: (x, d) => make({ minimumFractionDigits: d, maximumFractionDigits: d })(x), plain: make({ maximumSignificantDigits: 6 }) };
  }
  const say = (T, k, v = {}) => T[k].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
  const boundText = (s, N, T) => (s.state === 'ok' ? N.sig(s.value) : s.state === 'above' ? `> ${N.sig(s.bound)}` : s.state === 'below' ? `< ${N.sig(s.bound)}` : T.r_noResult);
  function noteText(n, T, N) {
    const v = { ...n };
    for (const k of ['conc']) if (typeof v[k] === 'number') v[k] = N.plain(v[k]);
    for (const k of ['rec', 'cv']) if (k in v) v[k] = v[k] === null ? '–' : N.fix(v[k], 0);
    return say(T, n.code === 'stdOut' && n.rec === null ? 'n_stdNone' : n.code === 'noReading' && n.flag === 'none' ? 'n_noValue' : `n_${n.code}`, v);
  }
  const remark = (codes, T) => codes.map((c) => T[`c_${c}`]).join('; ');
  const spread = (list) => (list.length > 3 ? list.join(', ') : list.join(',\u00a0')); // a pair stays on one line

  // info: { title, analyte, unit, file, device, date, nm, refNm, absorbance, version }; show: { std, figure2, plate }
  function build(A, info, show, lang, T) {
    const N = numbers(lang), out = [], unit = info.unit || T.r_noUnit, conc = say(T, 'r_conc', { unit });
    const signal = info.absorbance ? say(T, info.refNm ? 'r_absRef' : info.nm ? 'r_abs' : 'r_absPlain', { nm: info.nm, ref: info.refNm }) : T.r_signal, net = A.blank?.used ? say(T, 'r_net', { signal }) : signal;
    out.push({ kind: 'title', text: info.title || say(T, info.analyte ? 'r_titleOf' : 'r_title', info) });
    const from = [info.file, info.device, info.date].filter(Boolean).join(', ');
    if (from) out.push({ kind: 'line', text: say(T, 'r_from', { from }) });
    if (!A.fit) return out;

    // ----- how it was calculated -----
    const F = A.fit, p = F.p, m = [];
    if (info.absorbance && info.nm) m.push(say(T, info.refNm ? 'm_readRef' : 'm_read', { nm: info.nm, ref: info.refNm }));
    if (A.blank?.used) m.push(say(T, 'm_blank', { mean: N.fix(A.blank.mean, 3), n: A.blank.n }));
    m.push(say(T, 'm_curve', { n: A.std.length, lo: N.plain(A.range[0]), hi: N.plain(A.range[1]), unit, model: T[`model_${F.model}`], weight: T[`mw_${A.options.weight}`] }));
    if (A.zero && A.options.zeroFit && F.model !== 'loglog') m.push(T.m_zero);
    m.push(say(T, `m_eq_${F.model}`, { ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, N.sig(v)])), ...('zero' in p ? { zero: `${p.zero < 0 ? '−' : '+'} ${N.sig(Math.abs(p.zero))}` } : {}) }) + ' ' + say(T, 'm_r2', { r2: N.fix(F.r2, 4) }));
    m.push(T.m_samples);
    if (A.samples.some((s) => s.lines.length > 1)) m.push(T.m_dilutions);
    if (A.lod) m.push(say(T, A.falling ? 'm_lodFalling' : 'm_lod', { n: A.lod.n, x: A.lod.x === null ? say(T, 'm_lodUnder', { lo: N.plain(A.range[0]), unit }) : `${N.sig(A.lod.x)} ${unit}` }));
    m.push(say(T, 'm_tool', { v: info.version }));
    out.push({ kind: 'head', text: T.r_method }, { kind: 'text', text: m.join(' ') });

    // ----- the curve -----
    out.push({ kind: 'head', text: T.r_results });
    for (const n of A.notes.filter((x) => x.code === 'fewGood')) out.push({ kind: 'text', alert: true, text: noteText(n, T, N) });
    const fig = Figure.curve(A, { x: conc, y: net, std: T.f_std, curve: say(T, 'f_curve', { model: T[`short_${F.model}`] }), sample: T.f_sample, ctrl: T.f_ctrl }, N.plain);
    out.push({ kind: 'figure', id: 'curve', ...fig, caption: say(T, 'cap_curve', { of: info.analyte ? say(T, 'cap_of', info) : '', model: T[`short_${F.model}`], n: A.std.length }) + (A.samples.concat(A.ctrl).some((s) => s.value !== null) ? ` ${T.cap_curveSamples}` : '') });
    if (show.std) out.push({ kind: 'table', id: 'std', caption: say(T, 'cap_std', { r: A.options.recovery, r2: A.options.recovery + 5 }),
      head: [conc, T.h_wells, T.h_signal, T.h_cv, say(T, 'h_back', { unit }), T.h_rec], num: [1, 0, 1, 1, 1, 1],
      rows: [...(A.zero ? [['0', spread(A.zero.wells), N.fix(A.zero.y, 3), N.fix(A.zero.cv, 1), '–', '–']] : []), ...A.std.map((s) => [N.plain(s.conc), spread(s.wells), N.fix(s.y, 3), N.fix(s.cv, 1), N.sig(s.back), N.fix(s.rec, 0) + (s.ok ? '' : ' *')])],
      foot: A.std.some((s) => !s.ok) ? T.foot_std : '' });

    // ----- the results -----
    const grouped = A.samples.some((s) => s.group), diluted = A.samples.some((s) => s.lines.some((l) => l.dil !== 1));
    if (A.samples.length) {
      const any = A.samples.some((s) => s.codes.length);
      const cols = [[T.h_sample, 0], ...(grouped ? [[T.h_group, 0]] : []), ...(diluted ? [[T.h_dil, 1]] : []), [T.h_wells, 0], [T.h_signal, 1], [T.h_cvConc, 1], ...(diluted ? [[say(T, 'h_inWell', { unit }), 1]] : []), [conc, 1], ...(any ? [[T.h_remark, 0]] : [])];
      out.push({ kind: 'table', id: 'results', main: true, caption: say(T, 'cap_results', { of: info.analyte ? say(T, 'cap_of', info) : '' }) + (A.samples.some((s) => s.bound !== null) ? ` ${T.cap_bounds}` : ''), head: cols.map((c) => c[0]), num: cols.map((c) => c[1]), strong: cols.length - (any ? 2 : 1),
        rows: A.samples.flatMap((s) => s.lines.map((l, i) => [i ? '' : s.name, ...(grouped ? [i ? '' : s.group] : []), ...(diluted ? [N.plain(l.dil)] : []), spread(l.wells), l.codes.includes('overflow') ? T.r_over : N.fix(l.y, 3), N.fix(l.cvx ?? null, 1),
          ...(diluted ? [l.state === 'ok' ? N.sig(l.x) : l.state === 'above' ? `> ${N.sig(A.range[1])}` : l.state === 'below' ? `< ${N.sig(A.range[0])}` : '–'] : []), i ? '' : boundText(s, N, T), ...(any ? [remark([...l.codes, ...(i ? [] : s.codes.filter((c) => ['dilution', 'conflict'].includes(c)))], T)] : [])])),
        names: A.samples.flatMap((s) => s.lines.map(() => s.name)) });
    }
    if (show.figure2 === 'groups' && A.groups.some((g) => g.n)) out.push({ kind: 'figure', id: 'groups', ...Figure.groups(A, { x: conc }, N.plain), caption: say(T, 'cap_groups', { of: info.analyte ? say(T, 'cap_of', info) : '' }) });
    if (show.figure2 === 'samples' && A.samples.some((s) => s.value !== null) && A.samples.length <= 40) out.push({ kind: 'figure', id: 'samples', ...Figure.bars(A, { x: conc }, N.plain, (s) => boundText(s, N, T)), caption: say(T, 'cap_samples', { of: info.analyte ? say(T, 'cap_of', info) : '' }) });
    if (A.groups.length) out.push({ kind: 'table', id: 'groups', caption: T.cap_groupTable, head: [T.h_group, 'n', say(T, 'h_mean', { unit }), say(T, 'h_sd', { unit }), T.h_left], num: [0, 1, 1, 1, 1], rows: A.groups.map((g) => [g.name, String(g.n), N.sig(g.mean), N.sig(g.sd), String(g.left)]) });
    if (A.ctrl.length) out.push({ kind: 'table', id: 'ctrl', caption: T.cap_ctrl, head: [T.h_ctrl, T.h_wells, say(T, 'h_expected', { unit }), say(T, 'h_found', { unit }), T.h_rec, T.h_remark], num: [0, 0, 1, 1, 1, 0], rows: A.ctrl.map((s) => [s.name, spread(s.wells), N.plain(s.expected), boundText(s, N, T), N.fix(s.rec ?? null, 0), remark(s.codes, T)]) });

    // ----- what the reader has to know -----
    const list = A.notes.filter((n) => n.code !== 'fewGood').map((n) => noteText(n, T, N));
    if (info.lastOnly) list.push(T.n_lastOnly);
    if (list.length) out.push({ kind: 'head', text: T.r_notes }, { kind: 'list', items: list });
    if (A.excluded.length) out.push({ kind: 'head', text: T.r_excluded }, { kind: 'list', items: A.excluded.map((w) => say(T, w.why ? 'x_why' : 'x_noWhy', { well: w.well, name: w.name || T[`type_${w.type}`], y: w.main === null ? '–' : N.fix(w.main, 3), why: w.why })) });
    if (show.plate) out.push(plateTable(A, T, N, signal));
    out.push({ kind: 'head', text: T.r_sources }, { kind: 'list', items: T.sources });
    return out;
  }
  function plateTable(A, T, N, signal) {
    const by = new Map(A.wells.map((w) => [w.id, w])), rows = Math.max(...A.wells.map((w) => Math.floor(w.id / 48))) + 1, cols = Math.max(...A.wells.map((w) => w.id % 48)) + 1;
    return { kind: 'table', id: 'plate', small: true, caption: say(T, 'cap_plate', { signal }), head: ['', ...Array.from({ length: cols }, (_, c) => String(c + 1))], num: [0, ...Array(cols).fill(1)],
      rows: Array.from({ length: rows }, (_, r) => [Plate.wellName(r, 0).slice(0, -1), ...Array.from({ length: cols }, (_, c) => { const w = by.get(r * 48 + c); return !w ? '' : w.y === null ? (w.flag === 'none' ? '–' : w.flag) : N.fix(w.y, 3); })]) };
  }

  // ---------- Excel: numbers stay numbers ----------
  function sheets(A, info, T) {
    const u = info.unit || T.r_noUnit, conc = say(T, 'r_conc', { unit: u }), rem = (c) => remark(c, T);
    const res = [[T.h_sample, T.h_group, T.h_dil, T.h_wells, T.h_signal, T.h_cvSignal, T.h_cvConc, say(T, 'h_inWell', { unit: u }), conc, T.h_bound, T.h_remark]];
    for (const s of [...A.samples, ...A.ctrl]) for (const [i, l] of s.lines.entries()) res.push([s.name, s.group, l.dil, l.wells.join(', '), l.y, l.cv, l.cvx ?? null, l.x, i ? null : s.value, i || s.bound === null ? null : `${s.state === 'above' ? '>' : '<'} ${s.bound}`, rem(i ? l.codes : [...new Set([...l.codes, ...s.codes])])]);
    const std = [[conc, T.h_wells, T.h_signal, T.h_cv, say(T, 'h_back', { unit: u }), T.h_rec], ...(A.zero ? [[0, A.zero.wells.join(', '), A.zero.y, A.zero.cv, null, null]] : []), ...A.std.map((s) => [s.conc, s.wells.join(', '), s.y, s.cv, s.back, s.rec])];
    const wells = [[T.h_well, T.h_type, T.h_name, conc, T.h_dil, T.h_group, T.h_main, T.h_ref, T.h_net, T.h_used, T.h_remark], ...A.wells.map((w) => [w.well, T[`type_${w.type}`], w.name, w.conc, w.type === 'sample' || w.type === 'ctrl' ? w.dil : null, w.group, w.main, w.ref, w.net, T[w.off ? 'no' : 'yes'], w.off ? w.why ?? '' : w.flag === 'none' ? '' : w.flag])];
    const set = [[T.h_setting, T.h_value], [T.r_file, info.file], [T.model, T[`model_${A.options.model}`]], [T.weight, T[`w_${A.options.weight}`]], ...(A.fit ? Object.entries(A.fit.p).filter(([, v]) => v !== true).map(([k, v]) => [k, v]) : []), ['R²', A.fit?.r2 ?? null], [T.blankMean, A.blank?.mean ?? null], [T.blankUsed, T[A.blank?.used ? 'yes' : 'no']], ...(A.zero ? [[T.zeroFit, T[A.options.zeroFit ? 'yes' : 'no']]] : []), ['ELISA', info.version]];
    return [[T.s_results, res], [T.s_std, std], [T.s_wells, wells], [T.s_settings, set]];
  }
  return { build, sheets, numbers, boundText, noteText, remark };
})();
globalThis.Report = Report;
