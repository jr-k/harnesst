// Renders resources/dmg-background.html into the @1x + @2x TIFF electron-builder uses.
// Needs Playwright from the web workspace (npm install in web/) and macOS tiffutil.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const resources = fileURLToPath(new URL('../resources/', import.meta.url));
const { chromium } = await import(new URL('../../web/node_modules/playwright/index.mjs', import.meta.url).href);
const work = mkdtempSync(join(tmpdir(), 'dmg-background-'));
const browser = await chromium.launch();

for (const scale of [1, 2]) {
    const page = await browser.newPage({ viewport: { width: 660, height: 380 }, deviceScaleFactor: scale });
    await page.goto(`file://${join(resources, 'dmg-background.html')}`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(work, `bg${scale === 2 ? '@2x' : ''}.png`) });
}

await browser.close();
execFileSync('tiffutil', ['-cathidpicheck', join(work, 'bg.png'), join(work, 'bg@2x.png'), '-out', join(resources, 'dmg-background.tiff')]);
rmSync(work, { recursive: true });
console.log('resources/dmg-background.tiff');
