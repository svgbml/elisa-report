'use strict';
// Writes .docx and .xlsx. Both are a zip file with XML inside.
const Office = (() => {
  const enc = new TextEncoder();
  const esc = (s) => String(s).replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) { // [[name, text or bytes]], stored without compression
    const parts = [], list = [];
    let at = 0;
    for (const [name, body] of files) {
      const n = enc.encode(name), b = typeof body === 'string' ? enc.encode(body) : body, h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46)), sum = crc(b);
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, sum, true); h.setUint32(18, b.length, true); h.setUint32(22, b.length, true); h.setUint16(26, n.length, true);
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 33, true); d.setUint32(16, sum, true); d.setUint32(20, b.length, true); d.setUint32(24, b.length, true); d.setUint16(28, n.length, true); d.setUint32(42, at, true);
      parts.push(h, n, b); list.push(d, n);
      at += 30 + n.length + b.length;
    }
    const size = list.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
    const out = new Uint8Array(at + size + 22);
    let k = 0;
    for (const p of [...parts, ...list, e]) { out.set(p instanceof DataView ? new Uint8Array(p.buffer) : p, k); k += p.byteLength; }
    return out;
  }
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', PKG = 'http://schemas.openxmlformats.org/package/2006/', DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', SML = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const types = (list, extra = '') => `${XML}<Types xmlns="${PKG}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${extra}${list.map(([n, t]) => `<Override PartName="/${n}" ContentType="${t}"/>`).join('')}</Types>`;
  const rels = (list) => `${XML}<Relationships xmlns="${PKG}relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${DOC}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

  // ---------- Word ----------
  const run = (s, o = '') => `<w:r>${o ? `<w:rPr>${o}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(s)}</w:t></w:r>`;
  const para = (inner, style = '', more = '') => `<w:p>${style || more ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${more}</w:pPr>` : ''}${inner}</w:p>`;
  // The number is a Word field, so it counts on when the text is pasted into another document.
  const label = (word, n) => `${run(`${word} `, '<w:b/>')}<w:fldSimple w:instr=" SEQ ${word} \\* ARABIC "><w:r><w:rPr><w:b/></w:rPr><w:t>${n}</w:t></w:r></w:fldSimple>${run('. ', '<w:b/>')}`;
  const WIDTH = 9070; // 16 cm between the margins, in twentieths of a point
  function table(b) {
    const size = (s) => Math.max(...String(s).split(/ +/).map((w) => w.length)) + 1, need = b.head.map((h, c) => Math.max(size(h), ...b.rows.map((r) => Math.min(24, Math.max(size(r[c]), String(r[c]).length * 0.7))), 4)), sum = need.reduce((x, y) => x + y, 0), ws = need.map((n) => Math.floor(WIDTH * n / sum));
    const edge = (side) => `<w:${side} w:val="single" w:sz="8" w:space="0" w:color="1D1F24"/>`;
    const row = (cells, head, last) => `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map((c, i) => `<w:tc><w:tcPr><w:tcW w:w="${ws[i]}" w:type="dxa"/>${head || last ? `<w:tcBorders>${head ? edge('top') : ''}${edge('bottom')}</w:tcBorders>` : ''}<w:vAlign w:val="${head ? 'bottom' : 'top'}"/></w:tcPr>${para(run(c, head || i === b.strong ? '<w:b/>' : ''), b.small ? 'TableSmall' : 'TableText', `${last ? '' : '<w:keepNext/>'}<w:jc w:val="${b.num[i] ? 'right' : 'left'}"/>`)}</w:tc>`).join('')}</w:tr>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${ws.reduce((x, y) => x + y, 0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${ws.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${row(b.head, true)}${b.rows.map((r, i) => row(r, false, i === b.rows.length - 1)).join('')}</w:tbl>`;
  }
  // blocks: from Report.build, where every figure has got png: Uint8Array. words: { figure, table }
  function docx(blocks, words, lang, title) {
    const media = [], body = [];
    let figs = 0, tabs = 0;
    for (const b of blocks) {
      if (b.kind === 'title') body.push(para(run(b.text), 'Title'));
      if (b.kind === 'line') body.push(para(run(b.text), 'Source'));
      if (b.kind === 'head') body.push(para(run(b.text), 'Heading1'));
      if (b.kind === 'text') body.push(para(run(b.text, b.alert ? '<w:b/>' : '')));
      if (b.kind === 'list') for (const s of b.items) body.push(para(run(s), 'ListParagraph'));
      if (b.kind === 'table') body.push(para(label(words.table, ++tabs) + run(b.caption), 'Caption', '<w:keepNext/>'), table(b), b.foot ? para(run(b.foot), 'Note') : '', para('', 'Gap'));
      if (b.kind === 'figure') {
        figs++;
        const cx = Math.round(b.w * 3600), cy = Math.round(b.h * 3600), alt = esc(`${words.figure} ${figs}. ${b.caption}`); // 1/100 cm is 3600 units
        media.push([`word/media/image${figs}.png`, b.png]);
        body.push(para(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${figs}" name="${words.figure} ${figs}" descr="${alt}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${figs}" name="image${figs}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${figs}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, '', '<w:keepNext/>'), para(label(words.figure, figs) + run(b.caption), 'Caption'));
      }
    }
    const loc = lang === 'nl' ? 'nl-NL' : 'en-GB';
    const style = (id, name, ppr, rpr, base = 'Normal') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === 'Normal' ? '' : `<w:basedOn w:val="${base}"/>`}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
    const styles = `${XML}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="${loc}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${
      style('Normal', 'Normal', '', '').replace('<w:style ', '<w:style w:default="1" ')}${style('Title', 'Title', '<w:spacing w:after="60"/>', '<w:b/><w:sz w:val="36"/>')}${style('Heading1', 'heading 1', '<w:keepNext/><w:spacing w:before="280" w:after="80"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="26"/>')}${
      style('Caption', 'caption', '<w:spacing w:before="60" w:after="100"/>', '<w:sz w:val="19"/>')}${style('Source', 'Source line', '', '<w:color w:val="5A5F69"/><w:sz w:val="19"/>')}${style('Note', 'Table note', '<w:spacing w:before="40" w:after="0"/>', '<w:sz w:val="17"/>')}${style('Gap', 'Gap', '<w:spacing w:after="80"/>', '<w:sz w:val="8"/>')}${
      style('TableText', 'Table text', '<w:spacing w:before="30" w:after="30" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="18"/>')}${style('TableSmall', 'Table text small', '<w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="15"/>')}${style('ListParagraph', 'List Paragraph', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="50"/>', '')}</w:styles>`;
    const numbering = `${XML}<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="260"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
    const doc = `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${DOC}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1418" w:bottom="1300" w:left="1418" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    return zip([['[Content_Types].xml', types([['word/document.xml', `${WML}document.main+xml`], ['word/styles.xml', `${WML}styles+xml`], ['word/numbering.xml', `${WML}numbering+xml`], ['docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml']], '<Default Extension="png" ContentType="image/png"/>')],
      ['_rels/.rels', rels([['r1', 'officeDocument', 'word/document.xml']]).replace('</Relationships>', `<Relationship Id="r2" Type="${PKG}relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`)],
      ['docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="${PKG}metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:language>${loc}</dc:language></cp:coreProperties>`],
      ['word/document.xml', doc], ['word/styles.xml', styles], ['word/numbering.xml', numbering], ['word/_rels/document.xml.rels', rels([['s1', 'styles', 'styles.xml'], ['n1', 'numbering', 'numbering.xml'], ...media.map((_, i) => [`img${i + 1}`, 'image', `media/image${i + 1}.png`])])], ...media]);
  }

  // ---------- Excel ----------
  const col = (i) => (i < 26 ? '' : String.fromCharCode(64 + Math.floor(i / 26))) + String.fromCharCode(65 + i % 26);
  function xlsx(sheets) { // [[name, rows]]; the first row is the heading
    const cell = (v, r, c) => (v === null || v === undefined || v === '' ? '' : typeof v === 'number' ? (Number.isFinite(v) ? `<c r="${col(c)}${r + 1}"><v>${v}</v></c>` : '') : `<c r="${col(c)}${r + 1}" t="inlineStr"${r ? '' : ' s="1"'}><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const sheet = (rows) => `${XML}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${rows[0].map((_, c) => `<col min="${c + 1}" max="${c + 1}" width="${Math.min(60, Math.max(...rows.map((r) => (typeof r[c] === 'number' ? 11 : String(r[c] ?? '').length + 2))))}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, y, x)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    return zip([['[Content_Types].xml', types([['xl/workbook.xml', `${SML}sheet.main+xml`], ['xl/styles.xml', `${SML}styles+xml`], ...sheets.map((_, i) => [`xl/worksheets/sheet${i + 1}.xml`, `${SML}worksheet+xml`])])],
      ['_rels/.rels', rels([['r1', 'officeDocument', 'xl/workbook.xml']])],
      ['xl/workbook.xml', `${XML}<workbook xmlns="${NS}" xmlns:r="${DOC}"><sheets>${sheets.map(([n], i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', rels([...sheets.map((_, i) => [`r${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), ['st', 'styles', 'styles.xml']])],
      ['xl/styles.xml', `${XML}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ...sheets.map(([, rows], i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(rows)])]);
  }
  return { docx, xlsx, zip };
})();
globalThis.Office = Office;
