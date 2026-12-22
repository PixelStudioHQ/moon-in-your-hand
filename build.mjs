// يجمع كل شيء (الكود، الخطوط، خريطة الأرض) في ملف HTML واحد يشتغل بدون إنترنت.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { feature } from 'topojson-client';

const read = (path) => readFile(new URL(path, import.meta.url));
const fontUrl = async (path) => `data:font/woff2;base64,${(await read(path)).toString('base64')}`;

const atlas = JSON.parse(await read('./node_modules/world-atlas/land-110m.json'));
const landRings = feature(atlas, atlas.objects.land).features
  .flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates))
  .map((polygon) => polygon[0].map(([lon, lat]) => [Math.round(lon * 10) / 10, Math.round(lat * 10) / 10]));
await mkdir(new URL('./src/generated/', import.meta.url), { recursive: true });
await writeFile(new URL('./src/generated/land.json', import.meta.url), JSON.stringify(landRings));

const bundle = await build({
  entryPoints: ['src/main.js'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2020', legalComments: 'none',
});
const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script');

const fonts = '@fontsource';
let css = await read('./src/style.css').then(String);
for (const [token, path] of [
  ['__LALEZAR_AR__', `./node_modules/${fonts}/lalezar/files/lalezar-arabic-400-normal.woff2`],
  ['__LALEZAR_LAT__', `./node_modules/${fonts}/lalezar/files/lalezar-latin-400-normal.woff2`],
  ['__READEX_AR__', `./node_modules/${fonts}-variable/readex-pro/files/readex-pro-arabic-wght-normal.woff2`],
  ['__READEX_LAT__', `./node_modules/${fonts}-variable/readex-pro/files/readex-pro-latin-wght-normal.woff2`],
]) css = css.replace(token, await fontUrl(path));

const html = String(await read('./src/index.html'))
  .replace('/*__CSS__*/', () => css)
  .replace('/*__JS__*/', () => script);
await mkdir(new URL('./docs/', import.meta.url), { recursive: true });
await writeFile(new URL('./docs/index.html', import.meta.url), html);
console.log(`docs/index.html ${(html.length / 1024).toFixed(0)} KB`);
