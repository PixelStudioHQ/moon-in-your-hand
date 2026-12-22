// الأجسام المشتركة بين المشاهد: الشمس والأرض والقمر والنجوم.
import * as THREE from 'three';

/** أسطح الأجسام بعد تحميلها. main.js يعبّئها قبل بناء المشاهد. */
export const surfaces = {};

export function createSun(radius) {
  const group = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), new THREE.MeshBasicMaterial({ map: surfaces.sun }));
  const halo = new THREE.Group();
  [[1.22, 0.3], [1.5, 0.15], [1.9, 0.07]].forEach(([scale, opacity]) => {
    halo.add(new THREE.Mesh(
      new THREE.CircleGeometry(radius * scale, 64),
      new THREE.MeshBasicMaterial({ color: 0xffb52a, transparent: true, opacity, depthWrite: false }),
    ));
  });
  group.add(halo, ball);
  group.userData.update = (dt, camera) => { ball.rotation.y += dt * 0.08; halo.quaternion.copy(camera.quaternion); };
  return group;
}

export function createEarth(radius) {
  const tilt = new THREE.Group();
  tilt.rotation.z = -23.5 * Math.PI / 180;
  const globe = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), new THREE.MeshStandardMaterial({ map: surfaces.earth, roughness: 0.85 }));
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.018, 48, 32),
    new THREE.MeshStandardMaterial({ color: 0xffffff, alphaMap: surfaces.clouds, transparent: true, opacity: 0.85, depthWrite: false, roughness: 1 }),
  );
  globe.rotation.y = -0.6;
  tilt.add(globe, clouds);
  tilt.userData.update = (dt) => { globe.rotation.y += dt * 0.25; clouds.rotation.y += dt * 0.31; };
  return tilt;
}

/**
 * القمر. لو وصلت shadow = {umbra, penumbra} يحسب الـshader بُعد كل نقطة عن محور ظل الأرض (محور x)
 * ويعتّمها، فتظهر حافة الظل المنحنية الحقيقية على سطح القمر.
 */
export function createMoon(radius, shadow) {
  const material = new THREE.MeshStandardMaterial({ map: surfaces.moon, bumpMap: surfaces.moon_bump, bumpScale: 1.4, roughness: 1 });
  if (shadow) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.umbraRadius = { value: shadow.umbra };
      shader.uniforms.penumbraRadius = { value: shadow.penumbra };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vShadowPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShadowPos = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vShadowPos;\nuniform float umbraRadius;\nuniform float penumbraRadius;')
        .replace('#include <opaque_fragment>', `
          float axisDistance = length(vShadowPos.yz);
          float inUmbra = 1.0 - smoothstep(umbraRadius - 0.05, umbraRadius + 0.05, axisDistance);
          float inPenumbra = 1.0 - smoothstep(umbraRadius, penumbraRadius, axisDistance);
          vec3 copper = vec3(0.42, 0.115, 0.05) * (0.4 + 0.7 * axisDistance / umbraRadius);
          outgoingLight = mix(outgoingLight * (1.0 - 0.6 * inPenumbra), outgoingLight * copper, inUmbra);
          #include <opaque_fragment>`);
    };
  }
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), material);
}

/** القمر يواجه الأرض دائمًا بنفس الوجه. */
export function faceOrigin(moon) {
  moon.rotation.y = Math.atan2(moon.position.z, -moon.position.x);
}

export function createStars(count = 420, distance = 90) {
  const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  const point = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    point.randomDirection().multiplyScalar(distance).toArray(positions, i * 3);
    const brightness = 0.35 + Math.random() ** 3 * 0.65;
    colors.set([brightness, brightness * 0.97, brightness * 0.86], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const dot = document.createElement('canvas');
  dot.width = dot.height = 32;
  const ctx = dot.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(16, 16, 14, 0, 7); ctx.fill();
  return new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 2.6, sizeAttenuation: false, vertexColors: true, map: new THREE.CanvasTexture(dot), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}

export function lineThrough(points, color, { opacity = 1, dashed = false, loop = false } = {}) {
  const Material = dashed ? THREE.LineDashedMaterial : THREE.LineBasicMaterial;
  const material = new Material({ color, transparent: true, opacity, ...(dashed && { dashSize: 0.22, gapSize: 0.16 }) });
  const line = new (loop ? THREE.LineLoop : THREE.Line)(new THREE.BufferGeometry().setFromPoints(points), material);
  if (dashed) line.computeLineDistances();
  return line;
}

/** أسهم تتحرك من الشمس حتى يتضح اتجاه الضوء. */
export function createRays({ fromX, toX, rows, color = 0xffc22e }) {
  const group = new THREE.Group(), arrows = [];
  const shaft = new THREE.BoxGeometry(0.75, 0.035, 0.035).translate(-0.515, 0, 0);
  const head = new THREE.ConeGeometry(0.11, 0.28, 12).rotateZ(-Math.PI / 2);
  for (const z of rows) {
    for (let i = 0; i < 2; i++) {
      const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
      const arrow = new THREE.Group().add(new THREE.Mesh(shaft, material), new THREE.Mesh(head, material));
      arrow.position.z = z;
      arrows.push({ arrow, material, phase: i / 2 });
      group.add(arrow);
    }
  }
  let time = 0;
  group.userData.update = (dt) => {
    time += dt * 0.16;
    for (const { arrow, material, phase } of arrows) {
      const t = (time + phase) % 1;
      arrow.position.x = THREE.MathUtils.lerp(fromX, toX, t);
      material.opacity = Math.sin(t * Math.PI) ** 0.7 * 0.8;
    }
  };
  group.userData.update(0);
  return group;
}

/** حلقة نابضة حول الجسم القابل للسحب، تختفي بعد أول سحب. */
export function createGrip(radius) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 1.28, radius * 1.4, 64),
    new THREE.MeshBasicMaterial({ color: 0xffc22e, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
  );
  let time = 0;
  ring.userData.update = (dt, camera, isVisible) => {
    ring.visible = isVisible;
    time += dt;
    ring.quaternion.copy(camera.quaternion);
    ring.scale.setScalar(1 + 0.07 * Math.sin(time * 3.4));
    ring.material.opacity = 0.7 + 0.3 * Math.sin(time * 3.4);
  };
  return ring;
}

/** يدوّر حواف المخروط حول محور x حتى تنطبق على حدّه كما تراه الكاميرا. */
export function alignSilhouette(edges, camera) {
  edges.rotation.x = Math.atan2(camera.position.y, -camera.position.z);
}
