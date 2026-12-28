// node --test    (only invented data)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
for (const f of ['kit-text', 'kit', 'read', 'plate', 'elisa', 'figure', 'report', 'office', 'example', 'text']) require(`./${f}.js`);
const read = (f) => fs.readFileSync(`${__dirname}/${f}`, 'utf8');

const near = (a, b, rel = 1e-6) => assert.ok(Math.abs(a - b) <= Math.abs(b) * rel, `${a} is not ${b}`);
const well = (type, more = {}) => ({ type, name: type, conc: null, dil: 1, group: '', off: false, ...more });
// A plate from a list of [well type and fields, signal]; every item gets the next well.
function plate(list, options) {
  const layout = new Map(), read = new Map();
  list.forEach(([w, y, flag = ''], i) => { layout.set(i, w); read.set(i, { y, main: y, ref: null, flag }); });
  return Elisa.analyse(layout, read, options);
}
const curve = (x, { a = 0.05, b = 1.2, c = 90, d = 2.6, g = 1 } = {}) => d + (a - d) / (1 + (x / c) ** b) ** g;
const LEVELS = [500, 250, 125, 62.5, 31.25, 15.625, 7.8125];
const standards = (f = curve, levels = LEVELS) => levels.flatMap((x) => [[well('std', { conc: x }), f(x)], [well('std', { conc: x }), f(x)]]);
const codes = (A) => A.notes.map((n) => n.code);
function example() {
  const f = Plate.parse(Read.text(Example.files[0].text), Example.files[0].name), c = Elisa.choose(f), d = JSON.parse(Example.files[1].text);
  const layout = new Map(Object.entries(d.wells).map(([k, w]) => { const p = Plate.wellOf(k); return [Elisa.idOf(p.row, p.col), w]; }));
  return { f, c, layout, read: Elisa.readings(f, c.main, c.ref) };
}
const INFO = { title: '', analyte: 'IL-6', unit: 'pg/mL', file: 'x.txt', device: '', date: '', nm: 450, refNm: 620, absorbance: true, version: '1' };

test('curves: known parameters come back, rising and falling, 4PL and 5PL', () => {
  for (const p of [{}, { a: 2.4, d: 0.1, b: 0.8 }, { c: 700, b: 1.6 }]) {
    const F = Elisa.fit(LEVELS.map((x) => ({ x, y: curve(x, p) })), '4pl'), want = { a: 0.05, b: 1.2, c: 90, d: 2.6, ...p };
    for (const k of 'abcd') near(F.p[k], want[k], 1e-5);
    for (const x of [9, 60, 480]) near(F.inv(curve(x, p)), x, 1e-6);
  }
  const five = Elisa.fit(LEVELS.map((x) => ({ x, y: curve(x, { g: 0.6 }) })), '5pl');
  near(five.p.g, 0.6, 1e-3);
  near(five.inv(curve(60, { g: 0.6 })), 60, 1e-5);
});
test('curves: the DNase ELISA, run 1, gives the parameters of R', () => {
  // R's own example data and help page: SSlogis(log(conc)) has Asym 2.34518, xmid 1.48309 and scal 1.04146. That is a 4PL with a = 0.
  // The 4PL with a free lower end must fit at least as well as that; the residual standard error of R is 0.01919 on 13 degrees of freedom.
  const conc = [0.04882812, 0.1953125, 0.390625, 0.78125, 1.5625, 3.125, 6.25, 12.5], y = [0.017, 0.018, 0.121, 0.124, 0.206, 0.215, 0.377, 0.374, 0.614, 0.609, 1.019, 1.001, 1.334, 1.364, 1.73, 1.71];
  const F = Elisa.fit(y.map((v, i) => ({ x: conc[i >> 1], y: v })), '4pl');
  const sse = y.reduce((s, v, i) => s + (v - F.f(conc[i >> 1])) ** 2, 0);
  assert.ok(sse <= 0.01919 ** 2 * 13 && sse > 0.01919 ** 2 * 13 * 0.9, String(sse));
  near(F.p.d, 2.34518, 0.05);
});
test('curves: straight lines, weights, and too few standards', () => {
  const pts = [[1, 3], [2, 5], [4, 9.5], [8, 16]].map(([x, y]) => ({ x, y }));
  near(Elisa.fit(pts, 'linear').p.slope, 53.375 / 28.75); // by hand: sum of products / sum of squares
  near(Elisa.fit([1, 10, 100].map((x) => ({ x, y: 2 * x ** 0.7 })), 'loglog').p.slope, 0.7);
  const heavy = Elisa.fit(pts.map((p, i) => ({ ...p, w: i < 2 ? 1e9 : 1 })), 'linear');
  near(heavy.p.slope, 2, 1e-4);
  assert.equal(Elisa.fit(LEVELS.slice(0, 4).map((x) => ({ x, y: curve(x) })), '4pl'), null);
});
test('samples: dilution, blank, and nothing outside the standards', () => {
  const list = [...standards((x) => curve(x) + 0.1), [well('blank'), 0.15], [well('blank'), 0.15], [well('sample', { name: 'M1', dil: 10 }), curve(40) + 0.1], [well('sample', { name: 'M1', dil: 10 }), curve(40) + 0.1],
    [well('sample', { name: 'High', dil: 4 }), curve(900) + 0.1], [well('sample', { name: 'Low', dil: 4 }), curve(2) + 0.1], [well('sample', { name: 'Over', dil: 2 }), null, 'OVRFLW']];
  for (const blank of [true, false]) for (const weight of ['0', '1', '2']) {
    const A = plate(list, { blank, weight }), [m1, high, low, over] = A.samples;
    near(m1.value, 400, 1e-5);
    assert.deepEqual([high.value, high.state, high.bound, low.state, low.bound, over.state, over.bound], [null, 'above', 2000, 'below', 31.25, 'above', 1000]);
  }
});
test('samples: several dilutions, one out of range or not in agreement', () => {
  const A = plate([...standards(), ...[[5, 700], [50, 70]].map(([dil, x]) => [well('sample', { name: 'A', dil }), curve(x)]), ...[[5, 100], [50, 30]].map(([dil, x]) => [well('sample', { name: 'B', dil }), curve(x)])]);
  const [a, b] = A.samples;
  near(a.value, 3500, 1e-5);
  assert.deepEqual(a.lines.map((l) => l.state), ['above', 'ok']);
  near(b.value, 1000, 1e-5); // 500 and 1500
  assert.ok(b.codes.includes('dilution') && !a.codes.includes('dilution'));
});
test('competitive assay: a high signal is a low concentration', () => {
  const f = (x) => curve(x, { a: 2.5, d: 0.08 }), A = plate([...standards(f), ...[2.51, 2.49, 2.5].map((y) => [well('std', { conc: 0 }), y]), [well('sample', { name: 'x' }), f(50)], [well('sample', { name: 'little' }), 2.48], [well('sample', { name: 'much' }), 0.1]]);
  assert.equal(A.falling, true);
  assert.equal(A.blank, null); // the zero standard is the highest signal here, not a background
  near(A.samples.find((s) => s.name === 'x').value, 50, 1e-5);
  assert.deepEqual(['little', 'much'].map((n) => A.samples.find((s) => s.name === n).state), ['below', 'above']);
});
test('remarks: standards outside the limit, hook, few levels, CV, left out wells', () => {
  const bad = standards().map(([w, y]) => [w, w.conc === 62.5 ? y * 1.6 : w.conc === 500 ? curve(250) * 0.9 : y]);
  const A = plate(bad);
  assert.ok(codes(A).includes('hook') && codes(A).includes('stdOut'));
  assert.ok(codes(plate(standards(curve, LEVELS.slice(0, 5)))).includes('fewLevels'));
  const B = plate([...standards(), [well('sample', { name: 's' }), curve(20)], [well('sample', { name: 's' }), curve(60)], [well('sample', { name: 's', off: true, why: 'air bubble' }), 2]]);
  assert.ok(B.samples[0].codes.includes('cv'));
  assert.deepEqual([B.samples[0].wells.length, B.excluded.length], [2, 1]);
  const report = Report.build(B, INFO, { std: true, figure2: 'samples', plate: true }, 'en', TEXT.en);
  assert.ok(report.some((b) => b.kind === 'list' && b.items.some((x) => x.includes('air bubble'))));
});
test('every remark of the calculation has a text', () => {
  const src = read('elisa.js'), have = (k) => assert.ok(k in TEXT.nl, k);
  for (const [, c] of src.matchAll(/\bnote\('(\w+)'/g)) have(`n_${c}`);
  for (const [, c] of src.matchAll(/codes\.push\('(\w+)'\)/g)) have(`c_${c}`);
});
test('detection limit: only with three blanks, and not below the lowest standard', () => {
  const blanks = (ys) => ys.map((y) => [well('blank'), y]);
  assert.equal(plate([...standards(), ...blanks([0.05, 0.05])]).lod, undefined);
  assert.equal(plate([...standards(), ...blanks([0.05, 0.051, 0.049])]).lod.x, null);
  const A = plate([...standards(), ...blanks([0.05, 0.15, 0.1])], { blank: false });
  near(A.lod.x, A.fit.inv(0.1 + 3 * 0.05), 1e-9);
});
test('layouts: names, Gen5 dilutions and pasted grids', () => {
  assert.deepEqual([10, '1:10', '1/10', 0.1, '0,1', 1, 0, 'x'].map(Elisa.dilution), [10, 10, 10, 10, 10, 1, null, null]);
  const l = Elisa.fromLayouts([Plate.layoutFrom('S1\tS1\tM1\tM1\nS2\tS2\tM2\tM2\nB\tB\tQC high\tB1')]);
  assert.deepEqual([...l.values()].map((w) => w.type), ['std', 'std', 'sample', 'sample', 'std', 'std', 'sample', 'sample', 'blank', 'blank', 'ctrl', 'sample']);
  const list = Elisa.fromLayouts([Plate.layoutFrom('A1\tS1\nA2\tS1\nB1\tM1')]);
  assert.deepEqual([...list].map(([id, w]) => [id, w.name]), [[0, 'S1'], [1, 'S1'], [48, 'M1']]);
  const cell = (row, col, text) => ({ row, col, text, plate: '' }), g = Elisa.fromLayouts([{ layout: 'sample', label: 'Well ID', cells: [cell(0, 0, 'STD1'), cell(0, 1, 'SPL1:1'), cell(0, 2, 'SPL1:2')] }, { layout: 'conc', label: 'Conc/Dil', cells: [cell(0, 0, '500'), cell(0, 1, '1'), cell(0, 2, '0.25')] }]);
  assert.deepEqual([...g.values()].map((w) => [w.type, w.name, w.conc, w.dil]), [['std', 'STD1', 500, 1], ['sample', 'SPL1', null, 1], ['sample', 'SPL1', null, 4]]);
  assert.deepEqual(Elisa.blocks([0, 1, 48, 49], { size: 2 }), [[0, 1], [48, 49]]);
  assert.deepEqual(Elisa.blocks([0, 1, 48, 49], { size: 2, along: 'col' }), [[0, 48], [1, 49]]);
  assert.deepEqual(Elisa.blocks([0, 1, 2, 3, 48, 49, 50, 51], { size: 2, order: 'right' }), [[0, 1], [2, 3], [48, 49], [50, 51]]);
});
test('a pasted grid with names that look like wells, such as S1', () => {
  const got = (text) => Object.fromEntries(Plate.layoutFrom(text).cells.map((x) => [Plate.wellName(x.row, x.col), x.text]));
  assert.deepEqual(got('S1\tS1\tM1\nS2\tS2\tM2\nB\tB\tB1'), { A1: 'S1', A2: 'S1', A3: 'M1', B1: 'S2', B2: 'S2', B3: 'M2', C1: 'B', C2: 'B', C3: 'B1' });
  assert.deepEqual(got('S1\tS2\tS3\nS4\tS5\tS6'), { A1: 'S1', A2: 'S2', A3: 'S3', B1: 'S4', B2: 'S5', B3: 'S6' });
  assert.deepEqual(got('S1\tblanco\nS2\tcontrole'), { A1: 'S1', A2: 'blanco', B1: 'S2', B2: 'controle' });
  assert.deepEqual(got('M1\tM1\nB\tB'), { A1: 'M1', A2: 'M1', B1: 'B', B2: 'B' });
  assert.deepEqual(got('M1\tx\nM1\ty'), { A1: 'M1', A2: 'x', B1: 'M1', B2: 'y' });
  // lists stay lists, also when the names look like wells
  assert.deepEqual(got('A1\tS1\nA2\tS1\nB1\tM1'), { A1: 'S1', A2: 'S1', B1: 'M1' });
  assert.deepEqual(got('A1\tm1\t10\t10\nA2\tm2\t5\t10'), { A1: 'm1', A2: 'm2' });
  assert.deepEqual(got('Well\tNaam\tPlaat\nS1\tm1\tP2\nT1\tm2\tP2'), { S1: 'm1', T1: 'm2' });
  assert.deepEqual(got('\t1\t2\nA\tS1\tS1\nB\tM1\tM1'), { A1: 'S1', A2: 'S1', B1: 'M1', B2: 'M1' });
});
test('the example: reference wavelength, results close to the invented concentrations', () => {
  const { c, layout, read, f } = example(), A = Elisa.analyse(layout, read);
  assert.deepEqual([f.values[c.main].nm, f.values[c.ref].nm], [450, 620]);
  const a1 = read.get(0);
  near(a1.y, a1.main - a1.ref);
  assert.deepEqual(A.samples.map((s) => s.name), ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8']);
  near(A.samples[0].value, 214, 0.05);
  near(A.samples.find((s) => s.name === 'T3').value, 3100, 0.05);
  assert.ok(A.samples.find((s) => s.name === 'T6').codes.includes('cv'));
  assert.deepEqual(A.groups.map((g) => [g.name, g.n]), [['controle', 8], ['behandeld', 8]]);
  near(A.groups[0].mean, Elisa.mean(A.samples.slice(0, 8).map((s) => s.value)));
});
test('the report: no text is missing, in both languages and for every curve', () => {
  const { layout, read } = example();
  for (const lang of ['nl', 'en']) for (const model of ['4pl', '5pl', 'linear', 'loglog']) for (const figure2 of ['groups', 'samples', 'none']) {
    const A = Elisa.analyse(layout, read, { model }), blocks = Report.build(A, INFO, { std: true, figure2, plate: true }, lang, TEXT[lang]), all = JSON.stringify(blocks);
    assert.doesNotMatch(all, /undefined|NaN|Infinity|\{\w+\}/, `${lang} ${model}`);
    for (const t of blocks.filter((b) => b.kind === 'table')) for (const r of t.rows) assert.equal(r.length, t.head.length, t.id);
  }
});
test('Word and Excel files: a sound zip with every part, and text that cannot break the XML', () => {
  const { layout, read } = example();
  layout.set(2, { ...layout.get(2), name: 'A<b> & "c"' });
  const A = Elisa.analyse(layout, read), blocks = Report.build(A, INFO, { std: true, figure2: 'groups', plate: true }, 'nl', TEXT.nl).map((b) => (b.kind === 'figure' ? { ...b, png: new Uint8Array([1, 2, 3]) } : b));
  const parts = (b) => { // reads the zip back and checks the checksums
    const d = new DataView(b.buffer), out = {};
    for (let at = 0; d.getUint32(at, true) === 0x04034b50;) { const n = d.getUint16(at + 26, true), size = d.getUint32(at + 18, true), body = b.subarray(at + 30 + n, at + 30 + n + size); assert.equal(zlib.crc32(body), d.getUint32(at + 14, true)); out[new TextDecoder().decode(b.subarray(at + 30, at + 30 + n))] = new TextDecoder().decode(body); at += 30 + n + size; }
    return out;
  };
  const w = parts(Office.docx(blocks, { figure: 'Figuur', table: 'Tabel' }, 'nl', 'x')), doc = w['word/document.xml'];
  assert.ok(doc.includes('A&lt;b&gt; &amp; &quot;c&quot;') && !doc.includes('A<b>'));
  assert.ok('word/media/image2.png' in w && doc.includes('SEQ Tabel'));
  const x = parts(Office.xlsx(Report.sheets(A, INFO, TEXT.nl)));
  assert.match(x['xl/worksheets/sheet1.xml'], /<v>21\d\.\d+<\/v>/);
});

// ---------- the same in every tool: keep these ----------

test('tables: separators, quotes and numbers', () => {
  assert.deepEqual(Kit.parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
  assert.deepEqual(Kit.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(['12,4', '1.234,5', '1,234.5', '1.234.567', '-0.5', '1e-3', 'A1', '', '1,2,3'].map(Kit.number), [12.4, 1234.5, 1234.5, 1234567, -0.5, 0.001, null, null, null]);
  assert.equal(Kit.toCsv([['a;b', 1.5, '=1+1', '-3', null]], 'nl'), `\uFEFF"a;b";1,5;'=1+1;-3;\r\n`);
  assert.ok(Kit.isNewer('1.10.0', '1.9.3') && !Kit.isNewer('1.0.0', '1.0.0') && !Kit.isNewer('0.9.9', '1.0.0'));
});

test('Dutch and English have the same texts, and every text that is used exists', () => {
  const gaps = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const T of [TEXT, KIT_TEXT]) {
    assert.deepEqual(Object.keys(T.nl).sort(), Object.keys(T.en).sort());
    for (const k of Object.keys(T.nl)) {
      assert.deepEqual(gaps(T.nl[k]), gaps(T.en[k]), k);
      assert.equal(Array.isArray(T.nl[k]) && T.nl[k].length, Array.isArray(T.en[k]) && T.en[k].length, k);
    }
  }
  const source = read('index.html') + read('app.js') + read('report.js') + read('kit.js');
  for (const [, k] of source.matchAll(/(?:data-t="|\bt\(')(\w+)["']/g)) if (!k.endsWith('_')) assert.ok(k in TEXT.nl || k in KIT_TEXT.nl, k);
});

test('every element that the code asks for is on the page', () => {
  const html = read('index.html');
  for (const [, id] of (read('app.js') + read('kit.js')).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('the build is one file that loads nothing from elsewhere', () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const html = read(`dist/${TOOL.file}`);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)|@import/);
});
