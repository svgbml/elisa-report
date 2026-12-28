'use strict';
// Invented data for the example button: a Gen5 export with a reference wavelength, and the layout that goes with it.
// Never put real data here: it ends up in a public repository.
globalThis.Example = (() => {
  const noise = (i) => ((i * 7919) % 97) / 97 - 0.5, L = 'ABCDEFGH', cols = [...Array(12).keys()]; // the same on every computer
  const conc = [500, 250, 125, 62.5, 31.25, 15.6, 7.8];
  const control = [214, 168, 305, 241, 187, 262, 143, 229], treated = [1612, 1489, 3100, 1731, 1248, 1402, 1655, 2080]; // pg/mL before dilution
  const signal = (x) => 2.95 - 2.88 / (1 + (x / 190) ** 1.18);
  const wells = {}, level = {};
  const put = (r, c, w, x) => { wells[L[r] + (c + 1)] = { type: 'sample', name: '', conc: null, dil: 1, group: '', off: false, ...w }; level[r * 12 + c] = x; };
  for (let r = 0; r < 8; r++) for (const c of [0, 1]) {
    if (r < 7) put(r, c, { type: 'std', name: `S${r + 1}`, conc: conc[r] }, conc[r]); else put(r, c, { type: 'blank', name: 'BLK' }, 0);
    put(r, c + 2, { name: `C${r + 1}`, dil: 5, group: 'controle' }, control[r] / 5);
    put(r, c + 4, { name: `T${r + 1}`, dil: 5, group: 'behandeld' }, treated[r] / 5);
  }
  for (const c of [6, 7]) { put(0, c, { name: 'T3', dil: 50, group: 'behandeld' }, 3100 / 50); put(1, c, { type: 'ctrl', name: 'QC laag', conc: 40 }, 41.5); put(2, c, { type: 'ctrl', name: 'QC hoog', conc: 200 }, 188); }
  const od = (r, c) => { const x = level[r * 12 + c]; if (x === undefined) return 0.041 + noise(r * 12 + c) * 0.002; return (0.072 + (signal(x) - 0.07) * (r === 5 && c === 5 ? 1.42 : 1)) * (1 + noise(r * 12 + c) * 0.05); }; // well F6 has a pipetting error
  const ref = (r, c) => 0.038 + noise(r * 7 + c + 3) * 0.003;
  const lines = ['', 'Software Version\t3.11.19', '', '', 'Experiment File Path:\tC:\\Oefening\\ELISA oefening.xpt', 'Protocol File Path:\tC:\\Oefening\\ELISA TMB.prt', '', '', 'Plate Number\tPlate 1', 'Date\t14-9-2026', 'Time\t14:05:12', 'Reader Type:\tEpoch 2', 'Reader Serial Number:\t0000000', 'Reading Type\tReader', '',
    'Procedure Details', '', 'Plate Type\t96 WELL PLATE (Use plate lid)', 'Read\tOD', '\tAbsorbance Endpoint', '\tFull Plate', '\tWavelengths:  450, 620', '', 'Results', 'Actual Temperature:\t22.8', '', `\t${cols.map((c) => c + 1).join('\t')}`];
  for (let r = 0; r < 8; r++) lines.push(`${L[r]}\t${cols.map((c) => (od(r, c) + ref(r, c)).toFixed(3)).join('\t')}\tOD:450`, `\t${cols.map((c) => ref(r, c).toFixed(3)).join('\t')}\tOD:620`);
  const layout = { tool: 'elisa-report', wells, info: { analyte: 'IL-6', unit: 'pg/mL', title: '' } };
  return { files: [{ name: 'elisa-oefening.txt', text: lines.join('\r\n') + '\r\n' }, { name: 'elisa-indeling.json', text: JSON.stringify(layout) }] };
})();
