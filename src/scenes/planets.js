import * as THREE from 'three';
import { PLANETS } from '../content.js';
import { createEarth, createSun, createStars, lineThrough, surfaces } from '../bodies.js';
import { makeLabel } from '../stage.js';

const ECCENTRICITY = 0.25;
const orbitRadius = (a, angle) => (a * (1 - ECCENTRICITY ** 2)) / (1 + ECCENTRICITY * Math.cos(angle));
const orbitPoint = (a, angle, out = new THREE.Vector3()) => {
  const r = orbitRadius(a, angle);
  return out.set(r * Math.cos(angle), 0, -r * Math.sin(angle));
};

function createPlanetMesh({ id, size }) {
  if (id === 'earth') return createEarth(size);
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(size, 48, 32),
    new THREE.MeshStandardMaterial({ map: surfaces[id], bumpMap: surfaces[`${id}_bump`] ?? null, bumpScale: 1.5, roughness: 1 }),
  );
  if (id === 'saturn' || id === 'uranus') mesh.rotation.z = id === 'saturn' ? 0.45 : 1.6;
  if (id === 'saturn') {
    const ring = new THREE.RingGeometry(size * 1.3, size * 2.25, 96);
    const { position, uv } = ring.attributes;
    for (let i = 0; i < position.count; i++) uv.setXY(i, (Math.hypot(position.getX(i), position.getY(i)) / size - 1.3) / 0.95, 0.5);
    const rings = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ map: surfaces.saturnRing, side: THREE.DoubleSide, transparent: true, depthWrite: false }));
    rings.rotation.x = -Math.PI / 2;
    mesh.add(rings);
  }
  return mesh;
}

export function createPlanetsScene(stage, { onSelect }) {
  const scene = new THREE.Scene();
  const sun = createSun(2.2);
  scene.add(sun, createStars(), new THREE.PointLight(0xfff1d6, 3.5, 0, 0), new THREE.AmbientLight(0xb5d2d4, 1.3));

  const planets = PLANETS.map((data) => {
    const mesh = createPlanetMesh(data);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(Math.max(1.1, data.size * 1.4), 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    const orbitLine = lineThrough(Array.from({ length: 180 }, (_, i) => orbitPoint(data.orbit, (i / 180) * Math.PI * 2)), 0xe6e8dc, { opacity: 0.32, loop: true });
    const anchor = new THREE.Group();
    anchor.add(mesh, hit);
    scene.add(anchor, orbitLine);
    const planet = { ...data, mesh, hit, orbitLine, anchor, angle: data.start };
    hit.userData.planet = planet;
    return planet;
  });

  let group = 'all', selected = null;
  const isMuted = (planet) => group !== 'all' && planet.group !== group;
  const pickable = () => planets.filter((planet) => planet.anchor.visible).map((planet) => planet.hit);
  const labelSpot = new THREE.Vector3();
  const labels = planets.map((planet) => makeLabel(planet.name, {
    onClick: () => onSelect(planet.id),
    position: () => labelSpot.copy(planet.anchor.position).setY(-planet.size),
    below: 3,
    isHidden: () => Boolean(selected) || isMuted(planet),
  }));

  /** الكاميرا تقف في جهة الشمس قليلًا حتى يظهر الجانب المضيء من الكوكب. */
  const closeUp = (planet) => () => {
    const target = planet.anchor.position.clone();
    const reach = planet.size * (planet.id === 'saturn' ? 9 : 5.4) * (stage.isPortrait ? 1.25 : 1);
    const towardSun = target.clone().negate().normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, 0.95).setY(planet.id === 'saturn' ? 0.75 : 0.32).normalize();
    return { target, position: target.clone().addScaledVector(towardSun, reach) };
  };

  /** عند التقريب يبقى الكوكب المختار وحده، حتى لا تزاحمه كواكب عابرة. */
  function applyFocus() {
    for (const planet of planets) {
      const isShown = selected ? planet === selected : !isMuted(planet);
      planet.anchor.visible = isShown;
      planet.orbitLine.visible = !selected;
      planet.orbitLine.material.opacity = isMuted(planet) ? 0.09 : group === 'all' ? 0.32 : 0.65;
    }
  }

  return {
    scene, labels,
    frame() {
      const target = new THREE.Vector3(group === 'inner' ? -1.4 : -4, 0, 0);
      const elevation = stage.isPortrait ? 62 : 38;
      if (group === 'inner') return { target, halfWidth: 12.4, halfHeight: stage.isPortrait ? 11.5 : 8.6, elevation };
      return { target, halfWidth: 27, halfHeight: stage.isPortrait ? 23 : 16.5, elevation };
    },
    update(dt, camera) {
      const pace = selected ? 0.05 : 0.32;
      for (const planet of planets) {
        const r = orbitRadius(planet.orbit, planet.angle);
        planet.angle += dt * pace * planet.speed * (planet.orbit / r) ** 2;
        orbitPoint(planet.orbit, planet.angle, planet.anchor.position);
        if (planet.id === 'earth') planet.mesh.userData.update(dt); else planet.mesh.rotateY(dt * 0.3);
      }
      sun.userData.update(dt, camera);
    },
    tap(raycaster) {
      const [hit] = raycaster.intersectObjects(pickable(), false);
      if (hit) onSelect(hit.object.userData.planet.id);
    },
    hover(raycaster) {
      stage.canvas.style.cursor = raycaster.intersectObjects(pickable(), false).length ? 'pointer' : '';
    },
    leave() { stage.canvas.style.cursor = ''; selected = null; applyFocus(); },
    setGroup(next) { group = next; selected = null; applyFocus(); stage.flyHome(); },
    select(id) {
      selected = planets.find((planet) => planet.id === id) ?? null;
      applyFocus();
      if (selected) { const planet = selected; stage.flyTo(closeUp(planet), () => planet.anchor.position); } else stage.flyHome();
    },
  };
}
