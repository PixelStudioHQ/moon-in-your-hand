// يرسم أسطح الكواكب داخل Chrome ويحفظها WebP: node bake.mjs أو node bake.mjs moon earth لإعادة رسم أسطح محددة
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const { outputFiles } = await build({ entryPoints: ['bake/paint.js'], bundle: true, write: false, format: 'iife', globalName: 'Paint' });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext();

async function paintInOwnPage(name) {
  const page = await context.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  return page.evaluate((id) => Object.entries(Paint.paint(id)).map(([key, canvas]) => [key, id === 'saturnRing' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/webp', 0.8)]), name);
}
const probe = await context.newPage();
await probe.addScriptTag({ content: outputFiles[0].text });
const target = new URL('./src/generated/textures.json', import.meta.url);
const requested = process.argv.slice(2);
const names = requested.length ? requested : await probe.evaluate(() => Paint.names);
const kept = requested.length ? JSON.parse(await readFile(target)) : {};
const painted = Object.fromEntries((await Promise.all(names.map(paintInOwnPage))).flat());
await writeFile(target, JSON.stringify({ ...kept, ...painted }));
for (const [name, url] of Object.entries(painted)) console.log(name.padEnd(14), (url.length / 1024).toFixed(0), 'KB');
await browser.close();
