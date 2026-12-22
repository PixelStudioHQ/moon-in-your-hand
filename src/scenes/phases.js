import * as THREE from 'three';
import { PHASES } from '../content.js';
import { createEarth, createGrip, createMoon, createRays, createStars, createSun, faceOrigin, lineThrough } from '../bodies.js';
import { makeLabel } from '../stage.js';
import { Smooth } from '../motion.js';

const ORBIT = 5, MOON = 0.75, EARTH = 1.25, SUN = 2.3;
const DAY_AMBIENT = 0.85, EYEPIECE_AMBIENT = 0.1;
const SECONDS_PER_MONTH = 16;
const DRAG_SPEED = 20, GLIDE_SPEED = 5;
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const radians = THREE.MathUtils.degToRad;
const orbitPoint = (degrees, radius = ORBIT, out = new THREE.Vector3()) => out.set(-Math.cos(radians(degrees)) * radius, 0, Math.sin(radians(degrees)) * radius);
const shortestTurn = (from, to) => ((to - from + 540) % 360 + 360) % 360 - 180;
/** 360 تبقى 360 حتى لا يقفز الشريط من آخره إلى أوله. */
const withinMonth = (degrees) => (degrees >= 0 && degrees <= 360 ? degrees : ((degrees % 360) + 360) % 360);

export const phaseAt = (degrees) => PHASES[Math.round(withinMonth(degrees) / 45) % 8];

export function createPhasesScene(stage, { onChange }) {
  const scene = new THREE.Scene();
  const sun = createSun(SUN);
  const earth = createEarth(EARTH);
  const moon = createMoon(MOON);
  const grip = createGrip(MOON);
  const handle = new THREE.Mesh(new THREE.SphereGeometry(MOON * 2, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  const sunlight = new THREE.DirectionalLight(0xfff2d8, 3.5);
  sunlight.position.set(-10, 0, 0);
  const ambient = new THREE.AmbientLight(0xa9cdd2, DAY_AMBIENT);
  const orbit = lineThrough(Array.from({ length: 128 }, (_, i) => orbitPoint((i / 128) * 360)), 0xe6e8dc, { opacity: 0.5, loop: true });
  const rays = createRays({ fromX: -6.2, toX: -1.8, rows: [-2.8, -1.4, 1.4, 2.8] });
  const sightLine = lineThrough([orbitPoint(0, EARTH), orbitPoint(0, ORBIT - MOON)], 0xffc22e, { dashed: true });
  const ticks = PHASES.map(({ angle }) => {
    const tick = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), new THREE.MeshBasicMaterial({ color: 0xe6e8dc }));
    orbitPoint(angle, ORBIT, tick.position);
    return tick;
  });
  const extras = new THREE.Group().add(sun, earth, orbit, rays, sightLine, grip, ...ticks);
  scene.add(extras, moon, handle, sunlight, ambient, createStars(300));

  const eyepieceCamera = new THREE.PerspectiveCamera(20, 1, 0.1, 200);
  const angle = new Smooth(45, DRAG_SPEED);
  let playing = false, touched = false, hidesAnswer = false, grabOffset = 0;

  function place() {
    orbitPoint(angle.value, ORBIT, moon.position);
    handle.position.copy(moon.position);
    grip.position.copy(moon.position);
    faceOrigin(moon);
    sightLine.rotation.y = radians(angle.value);
    stage.setEyepieceCaption(hidesAnswer ? '؟' : phaseAt(angle.value).name);
  }
  const report = () => { place(); onChange({ shown: withinMonth(angle.value), goal: withinMonth(angle.goal) }); };
  function turnTo(degrees, speed) { angle.speed = speed; angle.goal = angle.value + shortestTurn(angle.value, degrees); }
  function setPlaying(next) { playing = next; angle.goal = angle.value; report(); }
  const pointerAngle = (point) => THREE.MathUtils.radToDeg(Math.atan2(point.z, -point.x));

  const spot = new THREE.Vector3();
  const beside = (degrees) => orbitPoint(degrees, ORBIT + (stage.isPortrait ? -1.35 : 1.35), spot);
  return {
    scene,
    maxPolar: 1.2,
    handles: [{
      mesh: handle,
      plane: () => GROUND,
      start(point) { touched = true; if (playing) setPlaying(false); grabOffset = shortestTurn(pointerAngle(point), angle.value); },
      move(point) { turnTo(pointerAngle(point) + grabOffset, DRAG_SPEED); },
    }],
    labels: [
      makeLabel('اسحبني', { className: 'hint', position: () => spot.copy(moon.position).setY(MOON * 1.4), below: -34, isHidden: () => touched || playing }),
      makeLabel('الشمس', { className: 'on-sun', position: () => spot.set(sun.position.x + SUN * 0.25, 0, 0), below: -14 }),
      makeLabel('الأرض', { position: () => spot.set(0, -EARTH * 0.66, EARTH * 0.8), below: 4 }),
      ...PHASES.filter((phase) => phase.angle % 90 === 0).map((phase) => makeLabel(phase.name, { position: () => beside(phase.angle), below: -13, isHidden: () => hidesAnswer })),
    ],
    frame() {
      sun.position.x = stage.isPortrait ? -8.6 : -10.4; // أقرب على الجوال حتى تبقى ظاهرة
      const reach = ORBIT + (stage.isPortrait ? MOON : 2.1);
      return {
        points: [...Array.from({ length: 16 }, (_, i) => orbitPoint(i * 22.5, i % 4 ? ORBIT + MOON : reach)), new THREE.Vector3(sun.position.x + (stage.isPortrait ? 0.5 : -1), 0, 0)],
        elevation: stage.isCompact ? 38 : stage.isPortrait ? 54 : 50,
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
      if (playing) angle.jump(withinMonth(angle.value + (dt / SECONDS_PER_MONTH) * 360));
      if (angle.step(dt) || playing) {
        const wrapped = withinMonth(angle.value);
        angle.goal += wrapped - angle.value; angle.value = wrapped;
        report();
      }
    },
    leave() { playing = false; },
    isPlaying: () => playing,
    togglePlay() { setPlaying(!playing); },
    /** من الشريط: يتبع القيمة مباشرة بدون أقصر طريق. */
    setAngle(degrees) { playing = false; touched = true; angle.speed = DRAG_SPEED; angle.goal = degrees; report(); },
    glide(degrees) { playing = false; turnTo(degrees, GLIDE_SPEED); report(); },
    getAngle: () => withinMonth(angle.goal),
    setQuizMode(on) { hidesAnswer = on; place(); },
    refresh: report,
  };
}
