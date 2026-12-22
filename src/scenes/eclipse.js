import * as THREE from 'three';
import { alignSilhouette, createEarth, createGrip, createMoon, createRays, createStars, createSun, faceOrigin, lineThrough } from '../bodies.js';
import { makeLabel } from '../stage.js';
import { Smooth } from '../motion.js';

const EARTH = 1.25, MOON = 0.5, ORBIT = 6.2, SUN = 2.5, SWEEP = 30, SHADOW_LENGTH = 11;
const SHADOW = { umbra: 0.95, penumbra: 1.75 };
const SECONDS_PER_PASS = 14;
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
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
  g.addColorStop(0, '#000'); g.addColorStop(0.4, '#fff'); g.addColorStop(0.86, '#fff'); g.addColorStop(1, '#000'); // يبدأ بنعومة عند الأرض بدل خط حاد عليها
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1, 128);
  return new THREE.CanvasTexture(canvas);
}

const coneRadius = (radiusAtMoon, x) => EARTH + ((radiusAtMoon - EARTH) / ORBIT) * x;

/** startScale يفصل المخروط قليلًا عن سطح الأرض حتى لا يتداخل السطحان وتظهر حافة مسننة. */
function createShadowCone(radiusAtMoon, startScale, opacity, alphaMap) {
  const cone = new THREE.Mesh(
    new THREE.CylinderGeometry(coneRadius(radiusAtMoon, SHADOW_LENGTH), EARTH * startScale, SHADOW_LENGTH, 96, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x010b0e, transparent: true, opacity, alphaMap, depthWrite: false }),
  );
  cone.rotation.z = -Math.PI / 2;
  cone.position.x = SHADOW_LENGTH / 2;
  return cone;
}

function createShadowEdges(radiusAtMoon, color) {
  const end = SHADOW_LENGTH * 0.8;
  return [1, -1].map((side) => {
    const edge = lineThrough([new THREE.Vector3(0.1, side * EARTH, 0), new THREE.Vector3(end, side * coneRadius(radiusAtMoon, end), 0)], color, { opacity: 0.9, dashed: true });
    edge.renderOrder = 2; // فوق المخروط الشفاف
    return edge;
  });
}

export function createEclipseScene(stage, { onChange }) {
  const scene = new THREE.Scene();
  const sun = createSun(SUN);
  const earth = createEarth(EARTH);
  const moon = createMoon(MOON, SHADOW);
  const grip = createGrip(MOON);
  const handle = new THREE.Mesh(new THREE.SphereGeometry(MOON * 2.6, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  const sunlight = new THREE.DirectionalLight(0xfff2d8, 3.5);
  sunlight.position.set(-10, 0, 0);
  const ambient = new THREE.AmbientLight(0xa9cdd2, DAY_AMBIENT);
  const path = lineThrough(Array.from({ length: 49 }, (_, i) => orbitPoint(-SWEEP - 12 + (i / 48) * (SWEEP + 12) * 2)), 0xe6e8dc, { opacity: 0.55 });
  const rays = createRays({ fromX: -5.6, toX: -1.8, rows: [-1.9, 0, 1.9] });
  const alpha = fadingAlpha();
  const edges = new THREE.Group().add(...createShadowEdges(SHADOW.penumbra, 0xffc22e), ...createShadowEdges(SHADOW.umbra, 0xff6a48));
  const extras = new THREE.Group().add(sun, earth, path, rays, grip, createShadowCone(SHADOW.penumbra, 1.006, 0.3, alpha), createShadowCone(SHADOW.umbra, 0.985, 0.7, alpha), edges);
  scene.add(extras, moon, handle, sunlight, ambient, createStars(300));

  const eyepieceCamera = new THREE.PerspectiveCamera(11.4, 1, 0.1, 200);
  const progress = new Smooth(0, 20);
  let playing = false, touched = false, hidesAnswer = false, grabOffset = 0;
  const degreesAt = (t) => SWEEP - t * SWEEP * 2;
  const stageAt = (t) => eclipseStage(Math.abs(orbitPoint(degreesAt(t)).z));

  function report() {
    orbitPoint(degreesAt(progress.value), moon.position);
    handle.position.copy(moon.position);
    grip.position.copy(moon.position);
    faceOrigin(moon);
    onChange({ goal: progress.goal, stage: stageAt(progress.value) });
  }
  function setPlaying(next) {
    playing = next;
    progress.jump(next && progress.value >= 1 ? 0 : progress.value);
    report();
  }
  const pointerProgress = (point) => (SWEEP - THREE.MathUtils.radToDeg(Math.atan2(point.z, Math.max(point.x, 0.01)))) / (SWEEP * 2);

  const spot = new THREE.Vector3();
  /** نقطة على الحد العلوي الظاهر من شبه الظل. */
  const penumbraTop = (x) => { const r = coneRadius(SHADOW.penumbra, x), turn = edges.rotation.x, up = Math.cos(turn) >= 0 ? 1 : -1; return spot.set(x, Math.cos(turn) * r * up, Math.sin(turn) * r * up); };
  return {
    scene,
    maxPolar: 1.2,
    handles: [{
      mesh: handle,
      plane: () => GROUND,
      start(point) { touched = true; if (playing) setPlaying(false); grabOffset = progress.value - pointerProgress(point); },
      move(point) { progress.goal = THREE.MathUtils.clamp(pointerProgress(point) + grabOffset, 0, 1); },
    }],
    labels: [
      makeLabel('اسحبني', { className: 'hint', position: () => spot.copy(moon.position).setY(MOON * 1.4), below: -34, isHidden: () => touched || playing }),
      makeLabel('الشمس', { className: 'on-sun', position: () => spot.set(sun.position.x + SUN * 0.5, 0, 0), below: -14 }),
      makeLabel('الأرض', { position: () => spot.set(0, -EARTH * 0.78, EARTH * 0.66), below: 4 }),
      makeLabel('الظل', { position: () => spot.set(3.4, 0, 0), below: -13, isHidden: () => hidesAnswer }),
      makeLabel('شبه الظل', { position: () => penumbraTop(3.4), below: -30, isHidden: () => hidesAnswer }),
    ],
    frame() {
      sun.position.x = stage.isPortrait ? -7.4 : -9;
      return {
        points: [
          new THREE.Vector3(sun.position.x + (stage.isPortrait ? 0.5 : -0.8), 0, 0),
          ...[1, -1].flatMap((side) => [orbitPoint(side * (SWEEP + 6)), orbitPoint(side * SWEEP).setX(ORBIT + 1), new THREE.Vector3(0, 0, side * EARTH * 1.6), new THREE.Vector3(ORBIT + 1.4, 0, side)]),
        ],
        elevation: stage.isCompact ? 36 : stage.isPortrait ? 46 : 42,
      };
    },
    eyepiece: {
      title: 'كما نراه من الأرض',
      side: 'right',
      camera: eyepieceCamera,
      before() { extras.visible = false; ambient.intensity = EYEPIECE_AMBIENT; eyepieceCamera.lookAt(moon.position); },
      after() { extras.visible = true; ambient.intensity = DAY_AMBIENT; },
    },
    update(dt, camera) {
      earth.userData.update(dt); rays.userData.update(dt); sun.userData.update(dt, camera);
      grip.userData.update(dt, camera, !touched && !playing);
      alignSilhouette(edges, camera);
      if (playing) {
        progress.jump(Math.min(1, progress.value + dt / SECONDS_PER_PASS));
        if (progress.value >= 1) setPlaying(false); else report();
      } else if (progress.step(dt)) report();
    },
    leave() { playing = false; },
    isPlaying: () => playing,
    togglePlay() { setPlaying(!playing); },
    setProgress(next) { playing = false; touched = true; progress.goal = next; report(); },
    getStage: () => stageAt(progress.goal),
    setQuizMode(on) { hidesAnswer = on; },
    refresh: report,
  };
}
