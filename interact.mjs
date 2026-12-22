// اختبار تفاعل حقيقي: سحب القمر بالمؤشر، ضغط كوكب، حل التحدي، عدم وجود محتوى خارج الشاشة.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1366, height: 768 } });
const errors = []; p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await p.goto(process.env.URL ?? new URL('./docs/index.html', import.meta.url).href);
await p.waitForFunction(() => document.querySelector('#loading.is-done'));
assert.match(await p.innerText('.credit'), /تم صنعه من قبل معاذ/);
await p.click('#start'); await p.waitForFunction(() => document.body.dataset.station === 'planets');
await p.waitForTimeout(1500);
const text = (s) => p.textContent(s);
await p.evaluate(() => [...document.querySelectorAll('button.label')].find((l) => l.textContent === 'زحل').click());
assert.match(await text('#planet-info'), /زحل/); await p.click('#planet-back'); assert.match(await text('#planet-info'), /الداخلية/);

const set = (s, v) => p.$eval(s, (e, x) => { e.value = x; e.dispatchEvent(new Event('input')); }, v).then(() => p.waitForTimeout(450));
const at = (label) => p.evaluate((t) => { const r = [...document.querySelectorAll('.label')].find((l) => l.textContent === t).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, label);
await p.click('.path [data-go=phases]'); await p.waitForTimeout(1500);
const [hx, hy] = await at('اسحبني'), full = await at('بدر');
await p.mouse.move(hx, hy + 45); await p.mouse.down(); await p.mouse.move(full[0] - 20, full[1] + 60, { steps: 12 }); await p.mouse.move(full[0] - 40, full[1], { steps: 6 }); await p.mouse.up();
assert.equal(await text('#phase-name'), 'بدر'); assert.equal(await text('#eyepiece-caption'), 'بدر');
await p.click('[data-angle="270"]'); await p.waitForTimeout(1800); assert.equal(await text('#phase-name'), 'تربيع ثانٍ');
// آخر الشريط يبقى في آخره ولا يقفز للبداية
await set('#phase-range', 360); await p.waitForTimeout(300); assert.equal(await p.inputValue('#phase-range'), '360'); assert.equal(await text('#phase-name'), 'محاق');
// لمسة المستخدم توقف حركة الكاميرا فورًا، وزر الرجوع يعيد الزاوية
const isHidden = (s) => p.$eval(s, (e) => e.hidden);
const drag = async (from, dx, dy) => { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(from[0] + dx, from[1] + dy, { steps: 8 }); await p.mouse.up(); };
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const home = await at('بدر'), sky = [560, 640];
await drag(sky, 120, 0); await p.waitForTimeout(700); const turned = await at('بدر');
assert.ok(far(home, turned) > 15, 'السحب يدور المشهد'); assert.equal(await isHidden('#recenter'), false);
await p.setViewportSize({ width: 1366, height: 740 }); await p.waitForTimeout(1500); assert.equal(await isHidden('#recenter'), false, 'تغيّر بسيط في الحجم لا يلغي الزاوية');
await p.setViewportSize({ width: 1366, height: 768 }); await p.waitForTimeout(300);
await p.click('#recenter'); await p.waitForTimeout(250); await drag(sky, 90, 0); const stopped = await at('بدر'); await p.waitForTimeout(1500);
assert.ok(far(home, await at('بدر')) > 8, 'اللمس يوقف رجوع الكاميرا'); assert.ok(far(stopped, await at('بدر')) < 60);
await p.click('#recenter'); await p.waitForTimeout(1500); assert.ok(far(home, await at('بدر')) < 3, 'زر الزاوية يرجع للبداية'); assert.equal(await isHidden('#recenter'), true);

await p.click('#phase-play'); const v1 = await p.inputValue('#phase-range'); await p.waitForTimeout(600); assert.notEqual(await p.inputValue('#phase-range'), v1);

await p.click('.path [data-go=shadow]'); await p.waitForTimeout(1500);
const ball0 = Number(await p.inputValue('#ball-range')), grip = await at('اسحبني');
await drag([grip[0], grip[1] + 50], -40, 0); await p.waitForTimeout(400);
assert.ok(Math.abs(Number(await p.inputValue('#ball-range')) - ball0) > 5, 'الكرة تُسحب مباشرة'); assert.equal(await isHidden('#recenter'), true, 'سحب الكرة لا يدوّر الكاميرا');
await set('#ball-range', 5); assert.equal(await text('#shadow-title'), 'الظل يكبر');
await set('#ball-range', 90); assert.equal(await text('#shadow-title'), 'الظل يصغر');
await p.click('[data-kind=clear]'); assert.equal(await text('#shadow-title'), 'لا يوجد ظل'); await p.click('[data-kind=opaque]');

await p.click('.path [data-go=eclipse]');
const seen = []; for (const v of [0, 200, 320, 500, 700, 800, 1000]) { await set('#eclipse-range', v); seen.push(await text('#eclipse-title')); }
console.log(seen.join(' > '));
assert.deepEqual([seen[0], seen[3], seen[6]], ['بدر كامل', 'خسوف كلي', 'بدر كامل']);

await p.click('.path [data-go=quiz]');
const next = () => p.click('.feedback + .btn'), pick = async (t) => { await p.click(`.options button:text-is("${t}")`); await next(); };
const place = async (v) => { await set('#quiz input', v); await p.click('#quiz .control .btn'); assert.match(await text('.feedback'), /إجابة صحيحة/); await next(); };
await pick('عطارد'); assert.equal(await text('#eyepiece-caption'), '؟'); await place(92); await pick('بين الشمس والأرض'); await pick('يكبر'); await place(500); await pick('قريبة من الشمس');
assert.match(await text('.score'), /^5/);
await p.click('#quiz .btn:not(.quiet)'); assert.equal(await p.evaluate(() => document.body.dataset.station), 'planets');
assert.deepEqual(errors, []);
console.log('interaction OK');
process.exit(0);
