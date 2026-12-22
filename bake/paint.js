// يرسم كل الأسطح بالكود (بدون صور خارجية). يشتغل مرة واحدة وقت البناء داخل Chrome، والنتيجة صور جاهزة خفيفة على الجوال.
// التشويش يُحسب على الكرة نفسها حتى لا يظهر خط لحام.
import land from '../src/generated/land.json';

const RAD = Math.PI / 180;

function hash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const row = (j, k) => mix(hash(xi, yi + j, zi + k), hash(xi + 1, yi + j, zi + k), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}
function fbm(x, y, z, octaves = 4) {
  let sum = 0, amplitude = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * noise(x, y, z);
    x *= 2.03; y *= 2.03; z *= 2.03; amplitude *= 0.5;
  }
  return sum / (1 - 0.5 ** octaves);
}
function seededRandom(seed) {
  let n = seed;
  return () => hash(n++, seed, 17);
}

function makeCanvas(width) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = width / 2;
  return canvas;
}

/** shade(x, y, z, lat, lon) يرجع [r,g,b] لكل نقطة على الكرة. */
function paintSphere(width, shade) {
  const canvas = makeCanvas(width);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width, width / 2), { data } = image; // قراءة image.data داخل الحلقة بطيئة جدًا
  let offset = 0;
  for (let row = 0; row < width / 2; row++) {
    const lat = (0.5 - (row + 0.5) / (width / 2)) * Math.PI;
    const y = Math.sin(lat), ringRadius = Math.cos(lat);
    for (let col = 0; col < width; col++) {
      const lon = ((col + 0.5) / width - 0.5) * Math.PI * 2;
      const rgb = shade(Math.cos(lon) * ringRadius, y, -Math.sin(lon) * ringRadius, lat, lon);
      data[offset++] = rgb[0]; data[offset++] = rgb[1]; data[offset++] = rgb[2]; data[offset++] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

const hex = (value) => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)];
const blend = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp01 = (t) => Math.min(1, Math.max(0, t));
function ramp(colors, t) {
  const position = clamp01(t) * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(position));
  return blend(colors[index], colors[index + 1], position - index);
}

/** يرسم فوهات على خريطة اللون وخريطة الارتفاع معًا. */
function stampCraters(colorCanvas, bumpCanvas, { count, min, max, seed }) {
  const random = seededRandom(seed);
  const color = colorCanvas.getContext('2d'), bump = bumpCanvas.getContext('2d');
  const { width, height } = colorCanvas;
  for (let i = 0; i < count; i++) {
    const radius = mix(min, max, random() ** 7) * width, strength = 0.35 + random() * 0.65;
    const x = random() * width, lat = Math.asin(random() * 1.9 - 0.95), y = (0.5 - lat / Math.PI) * height;
    for (const [ctx, floor, rim] of [[color, 'rgba(40,38,34,.13)', 'rgba(255,253,240,.17)'], [bump, 'rgba(0,0,0,.42)', 'rgba(255,255,255,.4)']]) {
      for (const wrap of [-width, 0, width]) {
        if (x + wrap + radius * 4 < 0 || x + wrap - radius * 4 > width) continue;
        ctx.save();
        ctx.translate(x + wrap, y); ctx.scale(1 / Math.max(0.25, Math.cos(lat)), 1);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
        g.addColorStop(0, floor); g.addColorStop(0.5, floor); g.addColorStop(0.8, rim); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = strength; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, radius, 0, 7); ctx.fill();
        ctx.restore();
      }
    }
  }
}

// بحار القمر الحقيقية على الوجه القريب: [خط العرض، خط الطول، نصف القطر] بالدرجات.
const MARIA = [[33, -16, 18], [28, 17, 11], [8, 31, 13], [17, 59, 7], [-8, 51, 11], [-15, 35, 6], [-21, -17, 11], [-24, -39, 7], [18, -56, 20], [-2, -40, 14], [57, -5, 9], [57, 22, 8], [4, -8, 9]];
const RAYED_CRATERS = [[-43, -11, 1.5], [10, -20, 1.1], [8, -38, 0.7]];
const direction = (lat, lon) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.sin(lat * RAD), -Math.cos(lat * RAD) * Math.sin(lon * RAD)];

function moonMaps(width = 2048) {
  const maria = MARIA.map(([lat, lon, r]) => ({ dir: direction(lat, lon), r }));
  const bright = hex('#dcdacd'), dark = hex('#85867f');
  const colorCanvas = paintSphere(width, (x, y, z) => {
    const wobble = (fbm(x * 4, y * 4, z * 4, 5) - 0.5) * 34, depth = 0.45 + fbm(x * 3 + 5, y * 3, z * 3, 4) * 0.6;
    let sea = 0;
    for (const { dir, r } of maria) {
      const distance = Math.acos(Math.min(1, x * dir[0] + y * dir[1] + z * dir[2])) / RAD + wobble;
      sea = Math.max(sea, clamp01((r - distance) / 8 + 0.5));
    }
    const grain = (noise(x * 38, y * 38, z * 38) - 0.5) * 20 + (noise(x * 14, y * 14, z * 14) - 0.5) * 18;
    const base = blend(bright, dark, sea * depth);
    return [base[0] + grain, base[1] + grain, base[2] + grain];
  });
  const bumpCanvas = paintSphere(width, (x, y, z) => { const v = 110 + noise(x * 30, y * 30, z * 30) * 40; return [v, v, v]; });
  stampCraters(colorCanvas, bumpCanvas, { count: 900, min: 0.0016, max: 0.021, seed: 7 });

  const ctx = colorCanvas.getContext('2d'), random = seededRandom(99);
  for (const [lat, lon, size] of RAYED_CRATERS) {
    ctx.save();
    ctx.translate((lon / 360 + 0.5) * width, (0.5 - lat / 180) * width / 2); ctx.scale(1 / Math.cos(lat * RAD), 1);
    const unit = width / 360;
    for (let i = 0; i < 26; i++) {
      const angle = random() * 6.283, length = unit * size * (6 + random() * 13);
      const g = ctx.createLinearGradient(0, 0, Math.cos(angle) * length, Math.sin(angle) * length);
      g.addColorStop(0, 'rgba(255,253,244,.34)'); g.addColorStop(1, 'rgba(255,253,244,0)');
      ctx.strokeStyle = g; ctx.lineWidth = unit * 0.8; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(angle) * length, Math.sin(angle) * length); ctx.stroke();
    }
    ctx.fillStyle = '#f6f3e6'; ctx.beginPath(); ctx.arc(0, 0, unit * size * 1.4, 0, 7); ctx.fill();
    ctx.restore();
  }
  return { map: colorCanvas, bump: bumpCanvas };
}

/** اليابسة التي تعبر خط 180 (روسيا، فيجي) ترسم خطًا بعرض الخريطة ما لم نجعل خطوط الطول متصلة. القطب الجنوبي مستثنى لأنه يلف الكرة كلها. */
function unwrapLongitudes(ring) {
  if (ring.some(([, lat]) => lat < -85)) return ring;
  let previous = ring[0][0];
  return ring.map(([lon, lat]) => { previous = lon + Math.round((previous - lon) / 360) * 360; return [previous, lat]; });
}

function earthMap(width = 1024) {
  const mask = makeCanvas(width);
  const maskCtx = mask.getContext('2d', { willReadFrequently: true });
  maskCtx.fillStyle = '#fff';
  for (const ring of land) {
    for (const shift of [-360, 0, 360]) {
      maskCtx.beginPath();
      unwrapLongitudes(ring).forEach(([lon, lat], i) => maskCtx[i ? 'lineTo' : 'moveTo'](((lon + shift) / 360 + 0.5) * width, (0.5 - lat / 180) * width / 2));
      maskCtx.fill();
    }
  }
  const isLand = maskCtx.getImageData(0, 0, width, width / 2).data;
  const deep = hex('#1c64ad'), shallow = hex('#3f97d6'), green = hex('#5da04c'), forest = hex('#38793f'), sand = hex('#dcbb77'), ice = hex('#f3f7f5');
  return paintSphere(width, (x, y, z, lat, lon) => {
    const col = Math.min(width - 1, Math.floor((lon / (Math.PI * 2) + 0.5) * width)), row = Math.min(width / 2 - 1, Math.floor((0.5 - lat / Math.PI) * width / 2));
    const coverage = isLand[(row * width + col) * 4 + 3] / 255;
    const n = fbm(x * 4, y * 4, z * 4), degrees = Math.abs(lat / RAD);
    const desert = clamp01(1 - Math.abs(degrees - 23) / 13 + (n - 0.5) * 1.6) * (lat < 0 ? 1 : 0.35 + 0.65 * clamp01((lon / RAD + 24) / 8) * clamp01((86 - lon / RAD) / 24));
    let ground = blend(blend(forest, green, n * 1.3), sand, desert);
    ground = blend(ground, ice, clamp01((degrees - 62 + (n - 0.5) * 14) / 8));
    const water = blend(blend(deep, shallow, n), ice, clamp01((degrees - 78 + (n - 0.5) * 8) / 4));
    return blend(water, ground, coverage);
  });
}

function cloudMap(width = 512) {
  const canvas = paintSphere(width, (x, y, z) => {
    const v = clamp01((fbm(x * 3 + fbm(x * 2, y * 4, z * 2) * 1.5, y * 6, z * 3, 5) - 0.53) * 4.5) * 255;
    return [v, v, v];
  });
  return canvas;
}

function bandedMap(colors, { frequency, turbulence, spot }, width = 512) {
  const palette = colors.map(hex), red = hex('#c5573a');
  return paintSphere(width, (x, y, z, lat, lon) => {
    const warp = (fbm(x * 3, y * 9, z * 3) - 0.5) * turbulence;
    const t = 0.5 + 0.5 * Math.sin((lat + warp) * frequency) * Math.cos((lat + warp) * frequency * 0.37 + 1);
    const base = ramp(palette, t + (fbm(x * 9, y * 26, z * 9, 3) - 0.5) * 0.35);
    if (!spot) return base;
    const d = Math.hypot((lon - 0.5) / 0.3, (lat + 0.38) / 0.14);
    return blend(base, red, clamp01((1.05 - d) * 5) * 0.9);
  });
}

function rockyMaps(colors, scale, craters, seed) {
  const palette = colors.map(hex), width = 512;
  const colorCanvas = paintSphere(width, (x, y, z) => ramp(palette, (fbm(x * scale + seed, y * scale, z * scale, 5) - 0.5) * 2.1 + 0.5));
  const bumpCanvas = paintSphere(width, (x, y, z) => { const v = fbm(x * 9, y * 9, z * 9, 3) * 170; return [v, v, v]; });
  stampCraters(colorCanvas, bumpCanvas, { count: craters, min: 0.004, max: 0.04, seed });
  return { map: colorCanvas, bump: bumpCanvas };
}

function marsMaps() {
  const palette = ['#8c3a22', '#c4532e', '#dd7a47', '#eba56e'].map(hex), ice = hex('#f7efe6'), width = 512;
  const colorCanvas = paintSphere(width, (x, y, z, lat) => {
    const n = fbm(x * 2.4 + 9, y * 2.4, z * 2.4, 5);
    return blend(ramp(palette, (n - 0.5) * 2.3 + 0.55), ice, clamp01((Math.abs(lat / RAD) - 76 + (n - 0.5) * 22) / 3));
  });
  return { map: colorCanvas };
}

const planetMaps = {
  mercury: () => rockyMaps(['#6f665d', '#9d9184', '#c2b6a5'], 3, 170, 31),
  venus: () => ({ map: bandedMap(['#c98d42', '#e9bb6b', '#f7e2ae'], { frequency: 7, turbulence: 1.5 }) }),
  mars: marsMaps,
  jupiter: () => ({ map: bandedMap(['#a8693f', '#d9a272', '#f2dfc1', '#c98a5c'], { frequency: 17, turbulence: 0.17, spot: true }) }),
  saturn: () => ({ map: bandedMap(['#c7a566', '#e6cf95', '#f5e8c2'], { frequency: 14, turbulence: 0.05 }) }),
  uranus: () => ({ map: bandedMap(['#8ad3d6', '#a9e6e3', '#c2f0ea'], { frequency: 5, turbulence: 0.05 }) }),
  neptune: () => ({ map: bandedMap(['#2c52c0', '#4577e4', '#86b0f6'], { frequency: 9, turbulence: 0.35 }) }),
};

function sunMap() {
  const palette = ['#f08a12', '#ffb21f', '#ffd24d', '#fff0a8'].map(hex);
  return paintSphere(512, (x, y, z) => ramp(palette, (fbm(x * 6 + fbm(x * 3, y * 3, z * 3) * 2, y * 6, z * 6, 5) - 0.5) * 2.2 + 0.5));
}

function saturnRingMap() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 1;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < 256; i++) {
    const t = i / 255, gap = t > 0.62 && t < 0.69 ? 0.05 : 1;
    const alpha = gap * (0.45 + 0.5 * noise(i * 0.14, 3, 1)) * clamp01(t * 8) * clamp01((1 - t) * 10);
    ctx.fillStyle = `rgba(${mix(196, 240, noise(i * 0.3, 1, 1))},${mix(170, 218, noise(i * 0.3, 1, 1))},145,${alpha})`;
    ctx.fillRect(i, 0, 1, 1);
  }
  return canvas;
}

/** كل سطح لوحده حتى يُرسم بالتوازي. يرجع لوحة أو لوحتين (اللون + البروز). */
const painters = {
  ...planetMaps, moon: moonMaps,
  sun: () => ({ map: sunMap() }), saturnRing: () => ({ map: saturnRingMap() }), earth: () => ({ map: earthMap() }), clouds: () => ({ map: cloudMap() }),
};
export const names = Object.keys(painters);
export function paint(name) {
  const { map, bump } = painters[name]();
  return { [name]: map, ...(bump && { [`${name}_bump`]: bump }) };
}
