// أين يذهب الوقت عند أول دخول لمحطة: node profile.mjs phases
import { chromium } from 'playwright-core';
const station = process.argv[2] ?? 'phases';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await page.goto(new URL('./docs/index.html', import.meta.url).href);
await page.waitForFunction(() => document.querySelector('#loading.is-done'));
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await page.click('#start');
await page.waitForFunction(() => document.body.dataset.station === 'planets', null, { timeout: 30000 });
await page.waitForTimeout(2000);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
await cdp.send('Profiler.start');
await page.evaluate((name) => document.querySelector(`.path [data-go=${name}]`).click(), station);
await page.waitForTimeout(250);
const { profile } = await cdp.send('Profiler.stop');
const self = new Map(), step = (profile.endTime - profile.startTime) / profile.samples.length / 1000;
const byId = new Map(profile.nodes.map((node) => [node.id, node]));
for (const id of profile.samples) {
  const { functionName, url, lineNumber } = byId.get(id).callFrame;
  const key = `${functionName || '(anonymous)'} ${url ? lineNumber : ''}`;
  self.set(key, (self.get(key) ?? 0) + step);
}
console.log(station, [...self].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, ms]) => `${name}: ${ms.toFixed(0)}ms`).join(' | '));
process.exit(0);
