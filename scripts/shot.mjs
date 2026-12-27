// Screenshots the built app in headless Chromium (no window), e.g.:
//   node scripts/shot.mjs "?demo&tab=Patch" out.png [width] [height]
// Set KIWI_CLICK to a ';'-separated list of selectors to click first.
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';

const [query = '?demo', out = 'shot.png', w = '1500', h = '1100'] = process.argv.slice(2);
const base = process.env.KIWI_URL ?? 'http://localhost:4173/';

function cachedChromium() {
  const dir = `${homedir()}/.cache/ms-playwright`;
  for (const d of readdirSync(dir).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) {
    const p = `${dir}/${d}/chrome-linux64/chrome`;
    if (existsSync(p)) return p;
  }
  return undefined;
}

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME ?? cachedChromium() });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
page.on('console', (m) => console.log(new Date().toISOString(), 'console:', m.text()));
page.on('pageerror', (e) => console.log(new Date().toISOString(), 'pageerror:', e.message));
await page.goto(base + query);
await page.waitForTimeout(800);
// KIWI_CLICK="button:has-text('READ GROUP 1');..." clicks each selector in turn before the shot.
for (const sel of (process.env.KIWI_CLICK ?? '').split(';').filter(Boolean)) {
  await page.click(sel);
  await page.waitForTimeout(+(process.env.KIWI_WAIT ?? 600));
}
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(new Date().toISOString(), 'wrote', out);
