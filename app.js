'use strict';
// The screen. kit.js supplies $, el, t, num, download, onFiles, seal, recall and remember; the other files do the work.
const S = { file: null, main: 0, ref: -1, layout: new Map(), undo: [], sel: new Set(), at: 0, from: 0, type: 'std', problems: [], waiting: null,
  info: { title: '', analyte: '', unit: '' }, opt: { ...Elisa.DEFAULTS, ...recall('options', {}) }, show: { std: true, plate: false, figure2: null, ...recall('show', {}) } };
let read = new Map(), A = null, blocks = [], size = [8, 12];
const TYPES = ['std', 'blank', 'sample', 'ctrl', 'none'];
const N = () => Report.numbers(lang);
const block = () => S.file.values[S.main];

// ---------- calculate, then draw ----------
function blockName(b) { return [b.label || (b.nm ? `${b.nm} nm` : t('unnamed')), b.plate && new Set(S.file.values.map((x) => x.plate)).size > 1 ? b.plate : '', b.calculated ? t('calculated') : ''].filter(Boolean).join(', '); }
function info() {
  const b = block(), r = S.file.values[S.ref];
  return { ...S.info, file: S.file.name, device: S.file.about.device, date: S.file.about.date, nm: b.nm, refNm: r?.nm ?? null, absorbance: b.type === 'absorbance' || (!b.type && !!b.nm && !b.ex), version: TOOL.version, lastOnly: b.values.length > read.size };
}
const figureChoice = () => (A.groups.filter((g) => g.n).length ? S.show.figure2 ?? 'groups' : (S.show.figure2 === 'none' ? 'none' : 'samples'));
function update() {
  read = Elisa.readings(S.file, S.main, S.ref);
  A = Elisa.analyse(S.layout, read, S.opt);
  const ids = [...read.keys(), ...S.layout.keys()], h = Math.max(...ids.map((i) => Math.floor(i / 48))) + 1, w = Math.max(...ids.map((i) => i % 48)) + 1;
  size = [[8, 12], [16, 24], [32, 48]].find(([y, x]) => h <= y && w <= x) ?? [32, 48];
  blocks = Report.build(A, info(), { ...S.show, figure2: figureChoice() }, lang, TEXT[lang]);
  renderPlate(); renderCalc(); renderPaper();
}
function change(work, names = true) { // every change of the layout goes through here, so that it can be undone
  S.undo.push(JSON.stringify([...S.layout]));
  if (S.undo.length > 60) S.undo.shift();
  work();
  update();
  if (names) renderNames();
}

// ---------- the plate ----------
function renderPlate() {
  const [R, C] = size, ys = [...read.values()].map((r) => r.main).filter((v) => v !== null), lo = Math.min(...ys), hi = Math.max(...ys), wells = new Map(A.wells.map((w) => [w.id, w])), n = N(), many = C > 12;
  const plate = $('plate');
  plate.style.setProperty('--n', C);
  plate.classList.toggle('many', many);
  plate.setAttribute('aria-label', t('plateLabel'));
  const edge = (text, pick) => { const b = el('button', { type: 'button', className: 'edge', textContent: text, tabIndex: -1, onclick: () => { S.sel = new Set(pick()); marks(); } }); return b; };
  const line = (len, f) => () => Array.from({ length: len }, (_, i) => f(i));
  const kids = [el('span'), ...Array.from({ length: C }, (_, c) => edge(String(c + 1), line(R, (r) => r * 48 + c)))];
  for (let r = 0; r < R; r++) {
    kids.push(edge(Plate.wellName(r, 0).slice(0, -1), line(C, (c) => r * 48 + c)));
    for (let c = 0; c < C; c++) {
      const id = r * 48 + c, w = wells.get(id), v = read.get(id), e = el('div', { className: `well ${w?.type ?? ''}${w?.off ? ' off' : ''}` });
      if (v?.main !== undefined && v.main !== null) e.style.background = `color-mix(in oklab, #ffcb05 ${Math.round(hi > lo ? (v.main - lo) / (hi - lo) * 100 : 0)}%, #fff)`;
      if (!many) e.append(el('b', {}, short(w)), el('i', {}, v ? (v.main === null ? v.flag.slice(0, 5) : Math.abs(v.main) < 10 ? n.fix(v.main, 2) : n.sig(v.main)) : ''));
      e.dataset.id = id;
      kids.push(e);
    }
  }
  plate.replaceChildren(...kids);
  marks();
}
const short = (w) => (!w ? '' : w.type === 'std' ? (w.conc === null ? '?' : N().plain(w.conc)) : w.type === 'blank' ? 'B' : w.name.length > 5 ? `${w.name.slice(0, 4)}…` : w.name);
function marks() {
  for (const e of $('plate').querySelectorAll('.well')) e.classList.toggle('sel', S.sel.has(Number(e.dataset.id)));
  const ids = [...S.sel].sort((a, b) => a - b), n = N();
  if (!ids.length) $('picked').textContent = t(S.layout.size ? 'selectHint' : 'noLayout');
  else if (ids.length === 1) {
    const w = A.wells.find((x) => x.id === ids[0]), v = read.get(ids[0]), d = (x) => (Math.abs(x) < 10 ? n.fix(x, 3) : n.sig(x));
    const what = w ? [t(`type_${w.type}`), w.type === 'std' ? n.plain(w.conc) : w.name, w.type === 'sample' && w.dil !== 1 ? `${n.plain(w.dil)}×` : '', w.group].filter(Boolean).join(' ') : t('nothingHere');
    $('picked').textContent = t('pickedOne', { well: Elisa.nameOf(ids[0]), what, main: !v ? t('noValue') : v.main === null ? v.flag : d(v.main), ref: v && v.ref !== null ? t('pickedRef', { ref: d(v.ref) }) : '', net: w && w.net !== null ? t('pickedNet', { net: d(w.net) }) : '' });
  } else $('picked').textContent = t('picked', { n: ids.length, list: ids.slice(0, 12).map(Elisa.nameOf).join(', ') + (ids.length > 12 ? '…' : '') });
  const known = ids.filter((id) => S.layout.has(id));
  $('apply').disabled = !ids.length;
  $('exclude').disabled = !known.length;
  $('exclude').textContent = t(known.length && known.every((id) => S.layout.get(id).off) ? 'include' : 'exclude');
  $('undo').disabled = !S.undo.length;
}
function rectangle(a, b, add) {
  const [r0, r1] = [Math.floor(a / 48), Math.floor(b / 48)].sort((x, y) => x - y), [c0, c1] = [a % 48, b % 48].sort((x, y) => x - y), s = new Set(add);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) s.add(r * 48 + c);
  return s;
}
let drag = null;
$('plate').onpointerdown = (e) => {
  const id = e.target.closest('.well')?.dataset.id;
  if (id === undefined || e.button) return;
  drag = { from: e.shiftKey ? S.from : Number(id), keep: e.ctrlKey || e.metaKey ? [...S.sel] : [] };
  S.from = drag.from; S.at = Number(id);
  S.sel = rectangle(drag.from, S.at, drag.keep);
  $('plate').focus({ preventScroll: true });
  e.preventDefault();
  marks();
};
addEventListener('pointermove', (e) => {
  if (!drag) return;
  const id = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.well')?.dataset.id;
  if (id === undefined || Number(id) === S.at) return;
  S.at = Number(id);
  S.sel = rectangle(drag.from, S.at, drag.keep);
  marks();
});
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointercancel', () => { drag = null; });
$('plate').onkeydown = (e) => {
  const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
  if (e.key === 'Escape') { S.sel = new Set(); return marks(); }
  if (!step) return;
  e.preventDefault();
  const r = Math.min(size[0] - 1, Math.max(0, Math.floor(S.at / 48) + step[0])), c = Math.min(size[1] - 1, Math.max(0, S.at % 48 + step[1]));
  if (S.sel.size) S.at = r * 48 + c;
  if (!e.shiftKey) S.from = S.at;
  S.sel = rectangle(S.from, S.at);
  marks();
};

// ---------- what is in the wells ----------
function renderAssign() {
  const legend = $('types').querySelector('legend');
  $('types').replaceChildren(legend, ...TYPES.map((k) => { const b = el('button', { type: 'button', textContent: t(`type_${k}`), onclick: () => { S.type = k; renderAssign(); } }); b.setAttribute('aria-pressed', S.type === k); b.style.setProperty('--c', k === 'none' ? 'var(--rule)' : `var(--${k})`); return b; }));
  for (const l of document.querySelectorAll('#assign [data-for]')) l.hidden = !l.dataset.for.split(' ').includes(S.type);
  const keep = [$('aRep').value || '2row', $('aOrder').value || 'down'];
  $('aRep').replaceChildren(...['1', '2row', '3row', '2col', '3col', 'all'].map((k) => el('option', { value: k, selected: k === keep[0] }, t(`rep_${k}`))));
  $('aOrder').replaceChildren(...['down', 'right'].map((k) => el('option', { value: k, selected: k === keep[1] }, t(`order_${k}`))));
}
const amount = (id, fallback = null) => { const n = Kit.number($(id).value); return n !== null && n > 0 ? n : fallback; };
function countUp(name, i) { // M1, M2 ... or C08, C09 ...; a name without a number gets one from the second on
  const m = name.match(/^(.*?)(\d+)$/);
  return m ? m[1] + String(Number(m[2]) + i).padStart(m[2].length, '0') : i ? `${name} ${i + 1}` : name;
}
$('assign').onsubmit = (e) => {
  e.preventDefault();
  const ids = [...S.sel].sort((a, b) => a - b), rep = $('aRep').value;
  if (!ids.length) return;
  const sets = Elisa.blocks(ids, rep === 'all' ? { size: Infinity } : { size: parseInt(rep, 10), along: rep.endsWith('col') ? 'col' : 'row', order: $('aOrder').value });
  change(() => {
    if (S.type === 'none') { for (const id of ids) S.layout.delete(id); return; }
    const base = { type: S.type, name: '', conc: null, dil: 1, group: '', off: false };
    if (S.type === 'blank') for (const id of ids) S.layout.set(id, { ...base, name: 'BLK' });
    if (S.type === 'ctrl') for (const id of ids) S.layout.set(id, { ...base, name: $('aCtrl').value.trim() || 'QC', conc: amount('aExpected'), dil: Elisa.dilution($('aDil').value) ?? 1 });
    const top = amount('aTop'), step = amount('aStep', 2), name = $('aName').value.trim() || 'M1';
    if (S.type === 'std') sets.forEach((s, i) => { for (const id of s) S.layout.set(id, { ...base, name: `S${i + 1}`, conc: top === null ? null : Number((top / step ** i).toPrecision(4)) }); });
    if (S.type === 'sample') {
      sets.forEach((s, i) => { for (const id of s) S.layout.set(id, { ...base, name: countUp(name, i), dil: Elisa.dilution($('aDil').value) ?? 1, group: $('aGroup').value.trim() }); });
      $('aName').value = countUp(name, sets.length); // ready for the next block
    }
  });
};
$('exclude').onclick = () => { const ids = [...S.sel].filter((id) => S.layout.has(id)), off = !ids.every((id) => S.layout.get(id).off); change(() => { for (const id of ids) S.layout.set(id, { ...S.layout.get(id), off }); }); };
$('undo').onclick = () => { if (!S.undo.length) return; S.layout = new Map(JSON.parse(S.undo.pop())); update(); renderNames(); };

// ---------- names, concentrations and dilutions ----------
function renderNames() {
  const all = [...S.layout].map(([id, w]) => ({ id, ...w })), rows = [];
  const set = (ids, props) => change(() => { for (const id of ids) S.layout.set(id, { ...S.layout.get(id), ...props }); }, false);
  const field = (label, value, save) => { const i = el('input', { type: 'text', value, spellcheck: false }); i.setAttribute('aria-label', label); i.onchange = () => save(i.value.trim(), i); return i; };
  const show = (v) => (v === null ? '' : N().plain(v));
  const amountField = (label, value, save, empty) => field(label, show(value), (s, i) => { const n = s === '' ? empty : Kit.number(s); if (n !== null && n < 0 || (s !== '' && n === null)) { i.value = show(value); return; } value = n; save(n); });
  for (const type of TYPES.slice(0, 4)) {
    const sets = [...Map.groupBy(all.filter((w) => w.type === type), (w) => `${w.name}\n${w.dil}\n${type === 'std' ? w.conc : ''}`).values()];
    if (type === 'std') sets.sort((a, b) => (b[0].conc ?? 0) - (a[0].conc ?? 0));
    for (const ws of sets) {
      const w = ws[0], ids = ws.map((x) => x.id), wells = ids.map(Elisa.nameOf).join(' '), dot = el('span', { className: 'dot' });
      dot.style.setProperty('--c', `var(--${type})`);
      rows.push(el('tr', {}, el('td', { title: t(`type_${type}`) }, dot, el('span', { className: 'sr' }, t(`type_${type}`))), el('td', {}, field(`${t('h_name')} ${wells}`, w.name, (name) => name && set(ids, { name }))), el('td', { className: 'dim' }, wells),
        el('td', {}, ...(type === 'std' || type === 'ctrl' ? [amountField(`${t('f_conc')} ${wells}`, w.conc, (conc) => set(ids, { conc }), null)] : [])),
        el('td', {}, ...(type === 'sample' || type === 'ctrl' ? [amountField(`${t('h_dil')} ${wells}`, w.dil, (dil) => { set(ids, { dil: Elisa.dilution(dil) ?? 1 }); if (dil < 1) renderNames(); }, 1)] : [])),
        el('td', {}, ...(type === 'sample' ? [field(`${t('h_group')} ${wells}`, w.group, (group) => set(ids, { group }))] : []))));
    }
  }
  $('names').replaceChildren(rows.length ? el('table', {}, el('thead', {}, el('tr', {}, ...['', t('h_name'), t('h_wells'), t('r_conc', { unit: S.info.unit || '?' }), t('h_dil'), t('h_group')].map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, ...rows)) : el('p', {}, t('noWellsYet')));
  const off = all.filter((w) => w.off).sort((a, b) => a.id - b.id);
  $('left').hidden = !off.length;
  $('leftList').replaceChildren(...off.map((w) => { const i = el('input', { type: 'text', value: w.why ?? '', placeholder: t('why'), onchange: () => change(() => S.layout.set(w.id, { ...S.layout.get(w.id), why: i.value.trim() }), false) }); return el('label', {}, `${Elisa.nameOf(w.id)} (${w.name})`, i); }));
}
$('names').addEventListener('paste', (e) => { // a column copied from Excel fills the fields below each other
  const lines = e.clipboardData.getData('text').replace(/\r?\n$/, '').split(/\r?\n/), td = e.target.closest('td');
  if (lines.length < 2 || !td) return;
  e.preventDefault();
  const col = td.cellIndex, inputs = [...$('names').querySelectorAll('tbody tr')].map((r) => r.cells[col].querySelector('input')).filter(Boolean), start = inputs.indexOf(e.target), before = JSON.stringify([...S.layout]), depth = S.undo.length;
  lines.forEach((s, i) => { const f = inputs[start + i]; if (f) { f.value = s.split('\t')[0]; f.onchange(); } });
  S.undo.length = depth; S.undo.push(before); // one step back for the whole column
  renderNames();
});

// ---------- the calculation ----------
function renderCalc() {
  const pick = (id, list, now, name) => $(id).replaceChildren(...list.map((k) => el('option', { value: k, selected: k === now }, t(`${name}_${k}`))));
  pick('model', ['4pl', '5pl', 'linear', 'loglog'], S.opt.model, 'model');
  pick('weight', ['0', '1', '2'], S.opt.weight, 'w');
  $('weight').disabled = S.opt.model === 'loglog';
  $('blank').checked = S.opt.blank;
  $('blank').disabled = !A.blank;
  $('zeroLine').hidden = !A.zero || S.opt.model === 'loglog';
  $('zeroFit').checked = S.opt.zeroFit;
  if (document.activeElement !== $('cvMax')) $('cvMax').value = num(S.opt.cvMax);
  $('compareBox').hidden = !A.compare;
  const n = N();
  if (A.compare) $('compareTable').replaceChildren(el('thead', {}, el('tr', {}, ...[t('model'), t('weight'), t('compareMean'), t('compareGood'), ''].map((h) => el('th', { scope: 'col' }, h)))), el('tbody', {}, ...A.compare.map((c) => {
    const used = c.model === S.opt.model && c.weight === S.opt.weight, go = el('button', { type: 'button', disabled: used || c.mean === null, onclick: () => option({ model: c.model, weight: c.weight }) }, t(used ? 'used' : 'use'));
    go.setAttribute('aria-label', `${t(used ? 'used' : 'use')}: ${t(`model_${c.model}`)}, ${t('weight')} ${t(`w_${c.weight}`)}`);
    return el('tr', {}, el('td', {}, t(`short_${c.model}`)), el('td', {}, t(`w_${c.weight}`)), el('td', {}, c.mean === null ? t('tooFew') : Number.isFinite(c.mean) ? `${n.fix(c.mean, 1)}%` : '–'), el('td', {}, c.mean === null ? '' : `${c.good} / ${A.std.length}`), el('td', {}, go));
  })));
}
function option(o) { Object.assign(S.opt, o); if (S.opt.model === 'loglog') S.opt.weight = '0'; remember('options', S.opt); update(); }
$('model').onchange = () => option({ model: $('model').value });
$('weight').onchange = () => option({ weight: $('weight').value });
$('blank').onchange = () => option({ blank: $('blank').checked });
$('zeroFit').onchange = () => option({ zeroFit: $('zeroFit').checked });
$('cvMax').onchange = () => { option({ cvMax: amount('cvMax', 20) }); $('cvMax').value = num(S.opt.cvMax); };

// ---------- the report ----------
const tableOf = (b) => el('table', { className: b.small ? 'small' : '' }, el('thead', {}, el('tr', {}, ...b.head.map((h, c) => el('th', { scope: 'col', className: b.num[c] ? 'n' : '' }, h)))), el('tbody', {}, ...b.rows.map((r, i) => {
  const tr = el('tr', {}, ...r.map((v, c) => el('td', { className: `${b.num[c] ? 'n' : ''}${c === b.strong ? ' main' : ''}` }, v)));
  if (b.names) { tr.dataset.name = b.names[i]; tr.onclick = () => { S.sel = new Set(A.wells.filter((w) => w.name === b.names[i] && w.type === 'sample').map((w) => w.id)); marks(); }; }
  return tr;
})));
function renderPaper() {
  const out = [], count = { figure: 0, table: 0 }, word = (k) => el('b', {}, `${t(`word_${k}`)} ${++count[k]}. `);
  for (const b of blocks) {
    if (b.kind === 'title') out.push(el('h2', {}, b.text));
    if (b.kind === 'line') out.push(el('p', { className: 'line' }, b.text));
    if (b.kind === 'head') out.push(el('h3', {}, b.text));
    if (b.kind === 'text') out.push(el('p', { className: b.alert ? 'alert' : '' }, b.text));
    if (b.kind === 'list') out.push(el('ul', {}, ...b.items.map((x) => el('li', {}, x))));
    if (b.kind === 'table') { out.push(el('p', { className: 'cap' }, word('table'), b.caption), el('div', { className: 'scroll' }, tableOf(b))); if (b.foot) out.push(el('p', { className: 'foot' }, b.foot)); }
    if (b.kind === 'figure') {
      const pic = el('div', { innerHTML: b.svg }), save = (k) => el('button', { type: 'button', textContent: t(k), onclick: () => saveFigure(b, k) });
      pic.firstChild.setAttribute('role', 'img');
      pic.firstChild.setAttribute('aria-label', b.caption);
      out.push(el('figure', {}, pic, el('figcaption', {}, word('figure'), b.caption), el('div', { className: 'get' }, t('saveFigure'), save('png'), save('svg'))));
    }
  }
  if (!A.fit) out.push(el('p', { className: 'wait' }, !S.layout.size ? t('noLayout') : A.levels < A.need ? t('needStd', { n: A.need - A.levels, need: A.need, have: A.levels }) : t('noFit')), el('ul', {}, ...A.notes.filter((n) => n.code === 'noConc' || n.code === 'noReading').map((n) => el('li', {}, Report.noteText(n, TEXT[lang], N())))));
  else if (!S.info.unit) out.splice(2, 0, el('p', { className: 'wait' }, t('noUnit')));
  $('paper').replaceChildren(...out);
  for (const id of ['saveWord', 'saveExcel']) $(id).disabled = !A.fit;
  $('copyTable').disabled = !blocks.some((b) => b.main);
  const groups = A.groups.some((g) => g.n);
  $('figure2').replaceChildren(...['none', 'samples', ...(groups ? ['groups'] : [])].map((k) => el('option', { value: k, selected: k === figureChoice() }, t(`fig_${k}`))));
  $('showStd').checked = S.show.std;
  $('showPlate').checked = S.show.plate;
}
for (const [id, k] of [['analyte', 'analyte'], ['unit', 'unit'], ['reportName', 'title']]) $(id).oninput = () => { seal(); S.info[k] = $(id).value.trim(); update(); };
$('unit').addEventListener('change', () => renderNames());
const showing = (o) => { Object.assign(S.show, o); remember('show', S.show); update(); };
$('showStd').onchange = () => showing({ std: $('showStd').checked });
$('showPlate').onchange = () => showing({ plate: $('showPlate').checked });
$('figure2').onchange = () => showing({ figure2: $('figure2').value });

// ---------- saving ----------
async function png(b, scale = 1.5) { // 1600 units are 16 cm, so 2400 pixels are 380 per inch
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([b.svg], { type: 'image/svg+xml' }));
  try {
    await img.decode();
    const c = el('canvas', { width: Math.round(b.w * scale), height: Math.round(b.h * scale) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((done) => { c.toBlob(done, 'image/png'); });
    return new Uint8Array(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(img.src); }
}
const outName = () => (S.info.title || S.info.analyte ? (S.info.title || `${S.info.analyte} ELISA`).replace(/[\\/:*?"<>|\0-\x1f]+/g, '-').slice(0, 80) : t('outName'));
const saving = (work) => async () => { $('saved').textContent = ''; try { await work(); } catch (e) { console.error(e); $('saved').textContent = t('failed'); } };
async function saveFigure(b, kind) { await saving(async () => (kind === 'svg' ? download(`${outName()} ${b.id}.svg`, b.svg, 'image/svg+xml') : download(`${outName()} ${b.id}.png`, await png(b), 'image/png')))(); }
$('saveWord').onclick = saving(async () => {
  const list = [];
  for (const b of blocks) list.push(b.kind === 'figure' ? { ...b, png: await png(b) } : b);
  download(`${outName()}.docx`, Office.docx(list, { figure: t('word_figure'), table: t('word_table') }, lang, blocks[0].text), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
});
$('saveExcel').onclick = saving(async () => download(`${outName()}.xlsx`, Office.xlsx(Report.sheets(A, info(), TEXT[lang])), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
$('copyTable').onclick = async () => {
  const b = blocks.find((x) => x.main), html = tableOf(b).outerHTML, text = [b.head, ...b.rows].map((r) => r.join('\t')).join('\r\n');
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); $('saved').textContent = t('copied'); } catch { $('saved').textContent = t('copyFail'); }
};

// ---------- a layout as a file, or pasted from Excel ----------
$('saveLayout').onclick = () => download(t('layoutFile'), JSON.stringify({ tool: TOOL.id, info: S.info, wells: Object.fromEntries([...S.layout].map(([id, w]) => [Elisa.nameOf(id), { ...w, off: false, why: undefined }])) }, null, 1), 'application/json');
function readLayout(text) { // the file can come from anywhere, so only the known fields are used
  const d = JSON.parse(text), map = new Map(), s = (v) => (typeof v === 'string' ? v.slice(0, 200) : ''), n = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  if (d?.tool !== TOOL.id || typeof d.wells !== 'object') throw new Error('layout');
  for (const [k, w] of Object.entries(d.wells)) { const p = Plate.wellOf(k); if (p && TYPES.slice(0, 4).includes(w?.type)) map.set(Elisa.idOf(p.row, p.col), { type: w.type, name: s(w.name), conc: n(w.conc), dil: n(w.dil) || 1, group: s(w.group), off: false }); }
  return { map, info: { title: s(d.info?.title), analyte: s(d.info?.analyte), unit: s(d.info?.unit) } };
}
const layoutNow = () => ($('layoutText').value.trim() ? Plate.layoutFrom($('layoutText').value) : null);
$('pasteLayout').onclick = () => {
  $('layoutText').value = '';
  $('layoutText').setAttribute('aria-label', t('layoutText'));
  $('layoutState').textContent = '';
  $('layoutAdd').disabled = true;
  $('layoutField').replaceChildren(...['name', 'conc', 'dil', 'group'].map((k) => el('option', { value: k }, t(`f_${k}`))));
  $('layoutBox').showModal();
};
$('layoutText').oninput = () => {
  const l = layoutNow(), ids = l?.cells.map((x) => Elisa.idOf(x.row, x.col)).sort((a, b) => a - b);
  $('layoutAdd').disabled = !l;
  $('layoutState').textContent = l ? t('layoutRead', { n: ids.length, a: Elisa.nameOf(ids[0]), b: Elisa.nameOf(ids.at(-1)) }) : $('layoutText').value.trim() ? t('layoutBad') : '';
};
$('layoutAdd').onclick = () => {
  const l = layoutNow(), k = $('layoutField').value;
  change(() => {
    if (k === 'name') { S.layout = new Map([...Elisa.fromLayouts([l])].map(([id, w]) => { const old = S.layout.get(id); return [id, old && old.type === w.type ? { ...old, name: w.name } : w]; })); return; }
    for (const x of l.cells) { const id = Elisa.idOf(x.row, x.col), w = S.layout.get(id), v = k === 'dil' ? Elisa.dilution(x.text) : Kit.number(x.text); if (!w) continue; if (k === 'group') { if (w.type === 'sample') w.group = x.text; } else if (v !== null && v >= 0) { if (k === 'dil') w.dil = v; else if (w.type === 'std' || w.type === 'ctrl') w.conc = v; } }
  });
  $('layoutBox').close();
};
$('layoutCancel').onclick = () => $('layoutBox').close();

// ---------- opening ----------
async function open(list) {
  S.problems = [];
  let file = null, layout = null, layoutName = '';
  for (const { name, bytes } of list) {
    try {
      if (/\.json$/i.test(name)) { try { layout = readLayout(new TextDecoder().decode(bytes)); layoutName = name; } catch { S.problems.push(['e_layout', { name }]); } continue; }
      const f = Plate.parse(await Read.sheets(bytes), name);
      if (!f.values.length) S.problems.push(['e_noWells', { name }]);
      else if (file) S.problems.push(['e_many', { name: file.name }]);
      else file = f;
    } catch (e) { if (!e.code) console.error(e); S.problems.push([['broken', 'notExcel', 'emptyFile', 'oldExcel', 'xml', 'binary'].includes(e.code) ? `e_${e.code}` : 'e_other', { name }]); }
  }
  if (file) {
    S.file = file;
    Object.assign(S, Elisa.choose(file), { sel: new Set(), undo: [] });
    const own = Elisa.fromLayouts(file.layouts, block().plate);
    if (own.size) S.layout = own; // without a layout in the file, the one of the previous plate stays
    layout ??= S.waiting;
  }
  if (layout) {
    if (S.file) { S.layout = layout.map; for (const k of ['title', 'analyte', 'unit']) if (layout.info[k]) S.info[k] = layout.info[k]; S.waiting = null; } else { S.waiting = layout; S.problems.push(['e_onlyLayout', { name: layoutName }]); }
  }
  if (S.file && !S.layout.size) { S.type = 'std'; }
  render();
}
$('main').onchange = () => { S.main = Number($('main').value); if (S.ref === S.main) S.ref = -1; const own = Elisa.fromLayouts(S.file.layouts, block().plate); if (own.size && !S.undo.length) S.layout = own; render(); };
$('ref').onchange = () => { S.ref = Number($('ref').value); render(); };
$('repair').onchange = () => { for (const b of S.file.values) if (b.thousand) b.repair = $('repair').checked; render(); };
function render() { // called at the start, after a change of language and after opening a file
  $('start').hidden = !!S.file;
  $('work').hidden = !S.file;
  $('clear').disabled = !S.file && !S.problems.length;
  $('problems').hidden = !S.problems.length;
  $('problems').replaceChildren(...S.problems.map(([k, v]) => el('li', {}, t(k, v))));
  if (!S.file) return renderStart();
  $('main').replaceChildren(...S.file.values.map((b, i) => el('option', { value: i, selected: i === S.main }, blockName(b))));
  $('ref').replaceChildren(el('option', { value: -1, selected: S.ref < 0 }, t('noReference')), ...S.file.values.map((b, i) => [b, i]).filter(([, i]) => i !== S.main).map(([b, i]) => el('option', { value: i, selected: i === S.ref }, blockName(b))));
  $('warnings').replaceChildren(...S.file.warnings.filter((w) => w.code === 'thousands' || w.code === 'bare').map((w) => el('li', {}, t(`w_${w.code}`, w))));
  $('repairLine').hidden = !S.file.values.some((b) => b.thousand);
  $('repair').checked = S.file.values.some((b) => b.repair);
  for (const [id, k] of [['analyte', 'analyte'], ['unit', 'unit'], ['reportName', 'title']]) $(id).value = S.info[k];
  renderAssign();
  update();
  renderNames();
}
function renderStart() { // the curve of the example, really calculated
  const f = Plate.parse(Read.text(Example.files[0].text), ''), c = Elisa.choose(f), l = readLayout(Example.files[1].text), a = Elisa.analyse(l.map, Elisa.readings(f, c.main, c.ref));
  $('startFigure').innerHTML = Figure.curve(a, { x: t('r_conc', { unit: 'pg/mL' }), y: t('r_net', { signal: t('r_absRef', { nm: 450, ref: 620 }) }), std: t('f_std'), curve: t('f_curve', { model: '4PL' }), sample: t('f_sample'), ctrl: t('f_ctrl') }, N().plain).svg;
  $('startFigure').firstChild.setAttribute('role', 'img');
  $('startFigure').firstChild.setAttribute('aria-label', t('startFigure'));
}
$('example').onclick = () => open(Example.files.map((f) => ({ name: f.name, bytes: new TextEncoder().encode(f.text) })));
onFiles(async (list) => open(await Promise.all(list.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))));
addEventListener('paste', (e) => { // a plate copied from Excel
  if (e.target.closest?.('input, textarea') || document.querySelector('dialog[open]')) return;
  const text = e.clipboardData.getData('text');
  if (!text.trim()) return;
  seal();
  open([{ name: t('pasted'), bytes: new TextEncoder().encode(text) }]);
});
start();
