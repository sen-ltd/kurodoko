// Headless check + screenshot. Drives the cached Chrome-for-Testing through
// playwright-core (there is no global playwright CLI on this machine).
//
//   node tools/shoot.mjs <url> <out.png>

import { chromium } from '/Users/me-mbp/Code/sen/portfolio/repos/slitherlink/node_modules/playwright-core/index.mjs';

const url = process.argv[2];
const out = process.argv[3];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

await page.goto(url, { waitUntil: 'networkidle' });

const cells = await page.locator('.cell').count();
const clues = await page.locator('.cell.clue').count();
console.log(`cells=${cells} clues=${clues}`);

// A hint must actually deduce something.
await page.selectOption('#rules', 'rays');
await page.click('#hint');
const hintText = await page.locator('#status').textContent();
console.log(`hint: ${hintText}`);

// Solving must reach the win state and draw a closed loop.
await page.click('#solve');
await page.waitForTimeout(300);
const status = await page.locator('#status').textContent();
const black = await page.locator('.cell.black').count();
const white = await page.locator('.cell.white').count();
console.log(`after solve: status="${status}" black=${black} white=${white}`);

if (out) {
  await page.screenshot({ path: out });
  console.log(`wrote ${out}`);
}

console.log(errors.length === 0 ? 'JS errors: none' : `JS ERRORS:\n${errors.join('\n')}`);
await browser.close();
process.exit(errors.length === 0 ? 0 : 1);
