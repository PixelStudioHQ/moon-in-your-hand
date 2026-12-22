import * as THREE from 'three';
import { createMoon, createStars } from '../bodies.js';

/** غلاف: قمر كبير أمام العنوان، والضوء يدور حوله ويتبع حركة المؤشر. */
export function createCoverScene(stage) {
  const scene = new THREE.Scene();
  const moon = createMoon(2);
  moon.rotation.y = -Math.PI / 2;
  const light = new THREE.DirectionalLight(0xfff4dc, 3.6);
  scene.add(moon, light, createStars(260), new THREE.AmbientLight(0x4f9aa0, 0.45));

  let time = 0, lean = 0, leanGoal = 0;
  stage.container.addEventListener('pointermove', (event) => { leanGoal = (event.clientX / innerWidth - 0.5) * 2.6; });

  return {
    scene,
    lockCamera: true, // السحب هنا يحرّك الضوء وليس الكاميرا
    frame: () => (stage.isPortrait
      ? { target: new THREE.Vector3(0, 0.2, 0), halfWidth: 2.7, halfHeight: 6.1, elevation: 0 }
      : { target: new THREE.Vector3(1.45 * stage.camera.aspect, 0, 0), halfWidth: 3, halfHeight: 2.75, elevation: 0 }),
    update(dt) {
      time += dt;
      lean += (leanGoal - lean) * Math.min(1, dt * 3);
      const angle = 0.9 + Math.sin(time * 0.35) * 0.9 + lean;
      light.position.set(Math.sin(angle) * 10, 2.5, Math.cos(angle) * 10);
      moon.rotation.y = -Math.PI / 2 + Math.sin(time * 0.2) * 0.12;
    },
  };
}
