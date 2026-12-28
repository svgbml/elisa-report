// node look.js    (needs Playwright, which is not part of the tool)
// Opens the finished program in a real browser, uses it like a person would and saves pictures in shots/.
// Fails on an error in the program, a refused connection or a page that is wider than the screen.
const { chromium } = require('playwright');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
(async () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  fs.mkdirSync(`${__dirname}/shots`, { recursive: true });
  const browser = await chromium.launch(), problems = [];
  const check = (ok, what) => { if (!ok) problems.push(what); };
  await Promise.all([['nl-NL', 'light', 1440, 900], ['en-GB', 'dark', 1280, 800], ['nl-NL', 'dark', 390, 844], ['en-GB', 'light', 390, 844]].map(async ([locale, colorScheme, width, height]) => {
    const name = `${locale.slice(0, 2)}-${colorScheme}-${width}`;
    const context = await browser.newContext({ locale, colorScheme, viewport: { width, height }, acceptDownloads: true });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await context.route(/^https?:/, (r) => r.abort()); // no real requests during a test
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
    await page.goto(`file://${__dirname}/dist/${TOOL.file}`);
    const shot = async (part, fullPage) => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check(over <= 0, `${name} ${part}: ${over} px too wide`);
      await page.screenshot({ path: `${__dirname}/shots/${name}-${part}.png`, fullPage });
    };
    const save = async (button, file) => { const [d] = await Promise.all([page.waitForEvent('download'), page.click(button)]); await d.saveAs(`${__dirname}/shots/${name}-${file}`); };
    const paper = () => page.locator('#paper').innerText();
    await shot('start');
    await page.click('#example');
    await shot('example', true);
    check((await paper()).includes('T3'), `${name}: no results`);
    if (width > 1000) {
      await page.check('#showPlate');
      await save('#saveWord', 'report.docx');
      await save('#saveExcel', 'report.xlsx');
      await save('#paper .get button', 'curve.png');
      await page.uncheck('#showPlate');
      // leave out well F6, with a reason, and take it back
      const before = await paper();
      await page.click('#plate [data-id="245"]');
      await page.click('#exclude');
      await page.fill('#leftList input', 'luchtbel');
      await page.press('#leftList input', 'Tab');
      check((await paper()).includes('luchtbel'), `${name}: reason not in the report`);
      await page.click('#undo'); await page.click('#undo');
      check((await paper()) === before, `${name}: undo does not restore the report`);
      // a column from Excel into the names
      await page.evaluate(() => { const i = document.querySelectorAll('#names tbody tr')[8].cells[1].querySelector('input'); const d = new DataTransfer(); d.setData('text', 'Jan\nPiet\r\n'); i.focus(); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
      check(/Jan[\s\S]*Piet/.test(await paper()), `${name}: pasted names missing`);
      await page.click('#compareBox summary');
      await shot('compare', true);
      await page.selectOption('#model', '5pl');
      check((await paper()).includes('5PL'), `${name}: 5PL`);
      await page.selectOption('#model', 'linear');
      await page.selectOption('#figure2', 'samples');
      await shot('linear', true);
      await page.click('#copyTable');
      await page.waitForFunction(() => document.querySelector('#saved').textContent);
      console.log(await page.locator('#saved').innerText());
      check((await page.evaluate(() => navigator.clipboard.readText())).includes('\t'), `${name}: table not copied`);
      // a pasted plate without a layout, filled in with the mouse and the keyboard
      await page.reload();
      const S = [1000, 500, 250, 125, 62.5, 31.25, 15.625, 0], od = (x) => 0.06 + 2.4 * x / (x + 180);
      const grid = S.map((x, r) => Array.from({ length: 12 }, (_, c) => (c < 2 ? od(x) : od(20 + 30 * r + 7 * (c >> 1))).toFixed(3).replace('.', ',')).join('\t')).join('\n');
      await page.evaluate((text) => { const d = new DataTransfer(); d.setData('text', text); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); }, grid);
      await page.waitForSelector('#work:not([hidden])');
      await shot('empty', true);
      const drag = async (a, b) => { await page.locator('#plate').scrollIntoViewIfNeeded(); await page.evaluate(() => scrollTo(0, 0)); const [p, q] = [await page.locator(`[data-id="${a}"]`).boundingBox(), await page.locator(`[data-id="${b}"]`).boundingBox()]; await page.mouse.move(p.x + 9, p.y + 9); await page.mouse.down(); await page.mouse.move(q.x + 9, q.y + 9, { steps: 4 }); await page.mouse.up(); };
      await drag(0, 6 * 48 + 1);
      await page.fill('#aTop', '1000');
      await page.click('#apply');
      await page.click(`[data-id="${7 * 48}"]`); await page.keyboard.press('Shift+ArrowRight');
      await page.click('#types button:nth-of-type(2)'); await page.click('#apply');
      await drag(2, 7 * 48 + 11);
      await page.click('#types button:nth-of-type(3)'); await page.fill('#aDil', '10'); await page.click('#apply');
      await page.fill('#unit', 'ng/mL');
      const text = await paper();
      check(text.includes('M40') && text.includes('ng/mL') && !text.includes('M41'), `${name}: assigned layout`);
      await shot('assigned', true);
      await save('#saveLayout', 'layout.json');
    }
    await page.click('#help');
    await shot('help');
    await context.close();
  }));
  await browser.close();
  console.log(problems.length ? problems.join('\n') : 'No problems. Now look at the pictures in shots/.');
  process.exitCode = problems.length ? 1 : 0;
})();
