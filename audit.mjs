// قياس: node audit.mjs perf | node audit.mjs layout <مجلد>
import { chromium } from 'playwright-core';
const [, , mode, out] = process.argv;
const url = process.env.URL ?? new URL('./docs/index.html', import.meta.url).href;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const STATIONS = ['planets', 'phases', 'shadow', 'eclipse', 'quiz'];
async function open(options) {
  const page = await browser.newPage(options);
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#loading.is-done'));
  return page;
}
const enter = async (page) => { await page.click('#start'); await page.waitForFunction(() => document.body.dataset.station === 'planets', null, { timeout: 40000 }); };

if (mode === 'perf') {
  const page = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.waitForTimeout(2500);
  const measure = (action, ms = 1700) => page.evaluate(([selector, duration]) => new Promise((resolve) => {
    const gaps = []; let last = performance.now(); const end = last + duration;
    if (selector) document.querySelector(selector).click();
    const step = (now) => { gaps.push(now - last); last = now; if (now < end) requestAnimationFrame(step); else { gaps.sort((a, b) => a - b); resolve({ frames: gaps.length, p95: Math.round(gaps[Math.floor(gaps.length * 0.95)]), worst: Math.round(gaps.at(-1)) }); } };
    requestAnimationFrame(step);
  }), [action, ms]);
  await enter(page);
  for (const s of ['.path [data-go=planets]', '[data-planet=saturn]', '[data-planet=mars]', '#planet-back', '.path [data-go=phases]', '#phase-play', '.path [data-go=shadow]', '.path [data-go=eclipse]', '#eclipse-play', '.path [data-go=phases]']) console.log(s.padEnd(28), JSON.stringify(await measure(s)));
}

if (mode === 'layout') {
  const sizes = { fhd: [1920, 1080], laptop: [1280, 620], split: [900, 760], tablet: [768, 1024], phone: [412, 915] };
  await Promise.all(Object.entries(sizes).map(async ([name, [width, height]]) => {
    const page = await open({ viewport: { width, height } });
    await enter(page);
    for (const station of STATIONS) {
      await page.click(`.path [data-go=${station}]`); await page.waitForTimeout(1700);
      const issues = await page.evaluate(() => {
        const found = [], box = (e) => e.getBoundingClientRect(), panel = document.querySelector('#panel');
        const visible = (e) => e.offsetParent && box(e).width > 0;
        if (panel.scrollWidth > panel.clientWidth + 1) found.push('panel overflows sideways');
        for (const b of document.querySelectorAll('button, summary, input')) if (visible(b) && !b.classList.contains('label') && box(b).height < 44) found.push(`small target ${b.textContent.trim().slice(0, 16)} ${Math.round(box(b).height)}px`);
        const blocks = [...document.querySelectorAll('.panel article:not([hidden]) > *')].filter(visible);
        found.push('gaps ' + blocks.slice(1).map((e, i) => Math.round(box(e).top - box(blocks[i]).bottom)).join(','));
        const eye = document.querySelector('#eyepiece');
        if (!eye.hidden) for (const l of document.querySelectorAll('.label:not(.is-hidden)')) { const a = box(l), c = box(eye); if (a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top) found.push('label under eyepiece: ' + l.textContent); }
        found.push(`scroll ${panel.scrollHeight}/${panel.clientHeight}`);
        return found;
      });
      console.log(name, station, JSON.stringify(issues));
      await page.screenshot({ path: `${out}/audit-${name}-${station}.png` });
    }
  }));
}
process.exit(0);
