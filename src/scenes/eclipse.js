import * as THREE from 'three';
import { createEarth, createMoon, createRays, createStars, createSun, faceOrigin, lineThrough } from '../bodies.js';
import { makeLabel } from '../stage.js';

const EARTH = 1.25, MOON = 0.5, ORBIT = 6.2, SWEEP = 30, SHADOW_LENGTH = 11;
const SHADOW = { umbra: 0.95, penumbra: 1.75 };
const SECONDS_PER_PASS = 14;
const DAY_AMBIENT = 0.7, EYEPIECE_AMBIENT = 0.12;
const orbitPoint = (degrees, out = new THREE.Vector3()) => out.set(Math.cos(THREE.MathUtils.degToRad(degrees)) * ORBIT, 0, Math.sin(THREE.MathUtils.degToRad(degrees)) * ORBIT);

/** المرحلة حسب بُعد مركز القمر عن محور ظل الأرض. */
export function eclipseStage(axisDistance) {
  if (axisDistance > SHADOW.penumbra + MOON) return 'clear';
  if (axisDistance > SHADOW.umbra + MOON) return 'penumbra';
  return axisDistance > SHADOW.umbra - MOON ? 'partial' : 'total';
}

function fadingAlpha() {
  const canvas = document.createElement('canvas');
  canvas.width = 1; canvas.height = 128;
  const ctx = canvas.getContext('2d'), g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#000'); g.addColorStop(0.4, '#fff'); g.addColorStop(1, '#fff');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1, 128);
  return new THREE.CanvasTexture(canvas);
}

function createShadowCone(radiusAtMoon, opacity, edgeColor, alphaMap) {
  const endRadius = EARTH + ((radiusAtMoon - EARTH) / ORBIT) * SHADOW_LENGTH;
  const group = new THREE.Group();
  const cone = new THREE.Mesh(
    new THREE.CylinderGeometry(endRadius, EARTH, SHADOW_LENGTH, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x010b0e, transparent: true, opacity, alphaMap, depthWrite: false }),
  );
  cone.rotation.z = -Math.PI / 2;
  cone.position.x = SHADOW_LENGTH / 2;
  group.add(cone);
  for (const side of [1, -1]) {
    const edge = lineThrough([new THREE.Vector3(0, 0, side * EARTH), new THREE.Vector3(SHADOW_LENGTH * 0.8, 0, side * THREE.MathUtils.lerp(EARTH, endRadius, 0.8))], edgeColor, { opacity: 0.9, dashed: true });
    edge.renderOrder = 2; // فوق المخروط الشفاف
    group.add(edge);
  }
  return group;
}

export function createEclipseScene(stage, { onChange }) {
  const scene = new THREE.Scene();
  const sun = createSun(2.5);
  const earth = createEarth(EARTH);
  const moon = createMoon(MOON, SHADOW);
  const handle = new THREE.Mesh(new THREE.SphereGeometry(MOON * 2.8, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  moon.add(handle);
  const sunlight = new THREE.DirectionalLight(0xfff2d8, 3.5);
  sunlight.position.set(-10, 0, 0);
  const ambient = new THREE.AmbientLight(0xa9cdd2, DAY_AMBIENT);
  const path = lineThrough(Array.from({ length: 49 }, (_, i) => orbitPoint(-SWEEP - 12 + (i / 48) * (SWEEP + 12) * 2)), 0xe6e8dc, { opacity: 0.55 });
  const rays = createRays({ fromX: -7, toX: 7, rows: [-4.4, -2.6, 2.6, 4.4] });
  const alpha = fadingAlpha();
  const extras = new THREE.Group().add(earth, path, rays, createShadowCone(SHADOW.penumbra, 0.3, 0xffc22e, alpha), createShadowCone(SHADOW.umbra, 0.7, 0xff6a48, alpha));
  scene.add(sun, extras, moon, sunlight, ambient, createStars(300));

  const eyepieceCamera = new THREE.PerspectiveCamera(11.4, 1, 0.1, 200);
  let progress = 0, playing = false, touched = false, hidesAnswer = false;
  const stageNow = () => eclipseStage(Math.abs(moon.position.z));

  function place() {
    orbitPoint(SWEEP - progress * SWEEP * 2, moon.position);
    faceOrigin(moon);
  }
  function setProgress(next) {
    progress = THREE.MathUtils.clamp(next, 0, 1);
    place();
    onChange({ progress, stage: stageNow() });
  }
  function setPlaying(next) { playing = next; setProgress(next && progress >= 1 ? 0 : progress); }

  const spot = new THREE.Vector3();
  return {
    scene,
    drag: {
      handle,
      start() { touched = true; if (playing) setPlaying(false); },
      move: (point) => setProgress((SWEEP - THREE.MathUtils.radToDeg(Math.atan2(point.z, Math.max(point.x, 0.01)))) / (SWEEP * 2)),
    },
    labels: [
      makeLabel('اسحبني', { className: 'hint', position: () => spot.copy(moon.position).setY(MOON), below: -44, isHidden: () => touched || playing }),
      makeLabel('الأرض', { position: () => spot.set(0, -EARTH * 0.78, EARTH * 0.66), below: 4 }),
      makeLabel('الظل', { position: () => spot.set(3.6, 0, 0), below: -12, isHidden: () => hidesAnswer }),
      makeLabel('شبه الظل', { position: () => spot.set(4.4, 0, -1.75), below: -26, isHidden: () => hidesAnswer }),
    ],
    frame() {
      sun.position.x = stage.isPortrait ? -7.6 : -9.6;
      return stage.isPortrait
        ? { target: new THREE.Vector3(0.2, 0, -2), halfWidth: 7.8, halfHeight: 6.8, elevation: 48 }
        : { target: new THREE.Vector3(0.2, 0, -0.9), halfWidth: 8.7, halfHeight: 5.4, elevation: 42 };
    },
    eyepiece: {
      title: 'كما نراه من الأرض',
      camera: eyepieceCamera,
      before() { extras.visible = false; ambient.intensity = EYEPIECE_AMBIENT; eyepieceCamera.lookAt(moon.position); },
      after() { extras.visible = true; ambient.intensity = DAY_AMBIENT; },
    },
    update(dt, camera) {
      earth.userData.update(dt); rays.userData.update(dt); sun.userData.update(dt, camera);
      if (!playing) return;
      setProgress(progress + dt / SECONDS_PER_PASS);
      if (progress >= 1) setPlaying(false);
    },
    leave() { playing = false; },
    isPlaying: () => playing,
    togglePlay() { setPlaying(!playing); },
    setProgress(next) { playing = false; setProgress(next); },
    getProgress: () => progress,
    getStage: stageNow,
    setQuizMode(on) { hidesAnswer = on; },
    refresh() { setProgress(progress); },
  };
}
