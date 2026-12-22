import * as THREE from 'three';
import { PHASES } from '../content.js';
import { createEarth, createMoon, createRays, createStars, createSun, faceOrigin, lineThrough } from '../bodies.js';
import { makeLabel } from '../stage.js';

const ORBIT = 5, MOON = 0.72, EARTH = 1.25;
const DAY_AMBIENT = 0.85, EYEPIECE_AMBIENT = 0.1;
const SECONDS_PER_MONTH = 16;
const radians = THREE.MathUtils.degToRad;
const orbitPoint = (degrees, radius = ORBIT, out = new THREE.Vector3()) => out.set(-Math.cos(radians(degrees)) * radius, 0, Math.sin(radians(degrees)) * radius);

export const phaseAt = (degrees) => PHASES[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];

export function createPhasesScene(stage, { onChange }) {
  const scene = new THREE.Scene();
  const sun = createSun(2.3);
  const earth = createEarth(EARTH);
  const moon = createMoon(MOON);
  const handle = new THREE.Mesh(new THREE.SphereGeometry(MOON * 2.1, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
  moon.add(handle);
  const sunlight = new THREE.DirectionalLight(0xfff2d8, 3.5);
  sunlight.position.set(-10, 0, 0);
  const ambient = new THREE.AmbientLight(0xa9cdd2, DAY_AMBIENT);
  const orbit = lineThrough(Array.from({ length: 128 }, (_, i) => orbitPoint((i / 128) * 360)), 0xe6e8dc, { opacity: 0.5, loop: true });
  const rays = createRays({ fromX: -8, toX: 5, rows: [-6.4, -3.2, 3.2, 6.4] });
  const sightLine = lineThrough([orbitPoint(0, EARTH), orbitPoint(0, ORBIT - MOON)], 0xffc22e, { dashed: true });
  const ticks = PHASES.map(({ angle }) => {
    const tick = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), new THREE.MeshBasicMaterial({ color: 0xe6e8dc }));
    orbitPoint(angle, ORBIT, tick.position);
    return tick;
  });
  const extras = new THREE.Group().add(earth, orbit, rays, sightLine, ...ticks);
  scene.add(sun, extras, moon, sunlight, ambient, createStars(300));

  const eyepieceCamera = new THREE.PerspectiveCamera(19.5, 1, 0.1, 200);
  let angle = 45, playing = false, glideTo = null, touched = false, hidesAnswer = false;

  function place() {
    orbitPoint(angle, ORBIT, moon.position);
    faceOrigin(moon);
    sightLine.rotation.y = radians(angle);
    stage.setEyepieceCaption(hidesAnswer ? '؟' : phaseAt(angle).name);
  }
  function setAngle(next, { silent = false } = {}) {
    angle = ((next % 360) + 360) % 360;
    place();
    if (!silent) onChange(angle);
  }
  function setPlaying(next) { playing = next; onChange(angle); }

  const above = new THREE.Vector3();
  const beside = (degrees) => orbitPoint(degrees, ORBIT + (stage.isPortrait ? -1.3 : 1.25), above);
  return {
    scene,
    drag: {
      handle,
      start() { glideTo = null; touched = true; if (playing) setPlaying(false); },
      move: (point) => setAngle(THREE.MathUtils.radToDeg(Math.atan2(point.z, -point.x))),
    },
    labels: [
      makeLabel('اسحبني', { className: 'hint', position: () => above.copy(moon.position).setY(MOON), below: -44, isHidden: () => touched || playing }),
      makeLabel('الأرض', { position: () => above.set(0, -EARTH * 0.66, EARTH * 0.8), below: 4 }),
      makeLabel('ضوء الشمس', { position: () => above.set(-7.2, 0, 4.6) }),
      ...PHASES.filter((phase) => phase.angle % 90 === 0).map((phase) => makeLabel(phase.name, { position: () => beside(phase.angle), below: -12, isHidden: () => hidesAnswer })),
    ],
    frame() {
      sun.position.x = stage.isPortrait ? -8.8 : -11.4; // أقرب على الجوال حتى تبقى ظاهرة
      return stage.isPortrait
        ? { target: new THREE.Vector3(-1.7, 0, -1.7), halfWidth: 7.8, halfHeight: 7.4, elevation: 56 }
        : { target: new THREE.Vector3(-2, 0, -1), halfWidth: 9.4, halfHeight: 6.6, elevation: 50 };
    },
    eyepiece: {
      title: 'كما نراه من الأرض',
      camera: eyepieceCamera,
      before() { extras.visible = false; sun.visible = false; ambient.intensity = EYEPIECE_AMBIENT; eyepieceCamera.lookAt(moon.position); },
      after() { extras.visible = true; sun.visible = true; ambient.intensity = DAY_AMBIENT; },
    },
    update(dt, camera) {
      earth.userData.update(dt); rays.userData.update(dt); sun.userData.update(dt, camera);
      if (playing) setAngle(angle + (dt / SECONDS_PER_MONTH) * 360);
      if (glideTo !== null) {
        const gap = ((glideTo - angle + 540) % 360) - 180;
        if (Math.abs(gap) < 0.4 || dt === 0) { setAngle(glideTo); glideTo = null; } else setAngle(angle + gap * Math.min(1, dt * 5));
      }
    },
    leave() { playing = false; glideTo = null; },
    isPlaying: () => playing,
    togglePlay() { glideTo = null; setPlaying(!playing); },
    setAngle(next) { glideTo = null; playing = false; setAngle(next); },
    glide(next) { playing = false; glideTo = next; },
    getAngle: () => angle,
    setQuizMode(on) { hidesAnswer = on; place(); },
    refresh() { place(); onChange(angle); },
  };
}
