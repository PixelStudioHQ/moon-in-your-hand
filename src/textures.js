// يحمّل صور الأسطح الجاهزة (مرسومة مسبقًا في bake/paint.js ومضمّنة في الصفحة).
import * as THREE from 'three';
import images from './generated/textures.json';

const loader = new THREE.TextureLoader();
const cache = new Map();

/** يرجع Promise حتى نقدر ننتظر صورة القمر قبل إظهار الغلاف. */
export function loadSurface(name) {
  if (!cache.has(name)) cache.set(name, loader.loadAsync(images[name]).then((texture) => {
    if (!name.endsWith('_bump') && name !== 'clouds') texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  }));
  return cache.get(name);
}

export const loadAllSurfaces = () => Promise.all(Object.keys(images).map(async (name) => [name, await loadSurface(name)])).then(Object.fromEntries);
