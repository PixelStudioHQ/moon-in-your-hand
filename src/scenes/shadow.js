import * as THREE from 'three';
import { alignSilhouette, createGrip, createStars, lineThrough } from '../bodies.js';
import { makeLabel } from '../stage.js';
import { Smooth } from '../motion.js';

const LAMP_X = -6, LAMP_RADIUS = 0.3, BALL_RADIUS = 0.8, SCREEN_HALF = 3.6, FLOOR = -3.9;
const BALL_RANGE = [-2.5, 1.5], SCREEN_RANGE = [3, 6];

/** هندسة الظل من تشابه المثلثات: نصف قطر الظل وشبه الظل على مسافة معينة من المصباح. */
export function shadowRadii(ballX, atX) {
  const spread = (atX - ballX) / (ballX - LAMP_X);
  return {
    umbra: BALL_RADIUS + (BALL_RADIUS - LAMP_RADIUS) * spread,
    penumbra: BALL_RADIUS + (BALL_RADIUS + LAMP_RADIUS) * spread,
  };
}

function createLamp() {
  const lamp = new THREE.Group();
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(LAMP_RADIUS * 1.5, 32, 24), new THREE.MeshBasicMaterial({ color: 0xffd45e }));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(LAMP_RADIUS * 2.8, 32, 24), new THREE.MeshBasicMaterial({ color: 0xffc22e, transparent: true, opacity: 0.22, depthWrite: false }));
  const metal = new THREE.MeshStandardMaterial({ color: 0xff6a48, roughness: 0.5 });
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 24), metal);
  neck.position.y = -0.62;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, -FLOOR - 0.8, 16), metal);
  pole.position.y = (FLOOR - 0.8) / 2;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.22, 40), metal);
  base.position.y = FLOOR + 0.11;
  lamp.add(bulb, glow, neck, pole, base);
  lamp.position.x = LAMP_X;
  return lamp;
}

function createScreen() {
  const screen = new THREE.Group();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_HALF * 2, SCREEN_HALF * 2), new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { umbra: { value: 1 }, penumbra: { value: 2 }, strength: { value: 1 } },
    vertexShader: 'varying vec2 spot; void main(){ spot = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 spot; uniform float umbra, penumbra, strength;
      void main(){
        float d = length(spot);
        vec3 lit = mix(vec3(1.0, 0.95, 0.78), vec3(0.87, 0.84, 0.70), smoothstep(0.0, 4.6, d));
        vec3 halfLit = vec3(0.60, 0.58, 0.42), dark = vec3(0.006, 0.014, 0.017);
        float soft = 0.05;
        float inside = 1.0 - smoothstep(penumbra - soft, penumbra + soft, d);
        float gradient = smoothstep(umbra, penumbra, d);
        vec3 color = mix(lit, mix(halfLit * 0.72, halfLit * 1.2, gradient), inside * strength);
        color = mix(color, dark, (1.0 - smoothstep(umbra - soft, umbra + soft, d)) * strength);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  face.rotation.y = -Math.PI / 2;
  const wood = new THREE.MeshStandardMaterial({ color: 0xe6e8dc, roughness: 0.8 });
  const span = SCREEN_HALF * 2 + 0.36;
  const bar = (size, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(...size), wood); m.position.set(0.02, y, z); return m; };
  screen.add(face, bar([0.2, 0.18, span], SCREEN_HALF + 0.09, 0), bar([0.2, 0.18, span], -SCREEN_HALF - 0.09, 0), bar([0.2, span, 0.18], 0, SCREEN_HALF + 0.09), bar([0.2, span, 0.18], 0, -SCREEN_HALF - 0.09));
  screen.userData.uniforms = face.material.uniforms;
  return screen;
}

export function createShadowScene(stage, { onChange }) {
  const scene = new THREE.Scene();
  const lamp = createLamp(), screen = createScreen();
  const opaque = new THREE.MeshStandardMaterial({ color: 0x3f97d6, roughness: 0.55 });
  const clear = new THREE.MeshStandardMaterial({ color: 0xc4f0ff, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 48, 32), opaque);
  const thread = lineThrough([new THREE.Vector3(0, BALL_RADIUS, 0), new THREE.Vector3(0, 9, 0)], 0xe6e8dc, { opacity: 0.5 });
  ball.add(thread);
  const table = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 0.35, 96), new THREE.MeshStandardMaterial({ color: 0x0f646c, roughness: 0.9 }));
  table.position.set(0, FLOOR - 0.18, 0); table.scale.z = 0.62;
  const bulbLight = new THREE.PointLight(0xffe0a0, 34, 0, 1.4);
  bulbLight.position.x = LAMP_X;
  const beams = new THREE.Group(), edges = new THREE.Group();
  const grip = createGrip(BALL_RADIUS);
  const invisible = new THREE.MeshBasicMaterial({ visible: false });
  const ballHandle = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS * 1.6, 12, 8), invisible);
  const screenHandle = new THREE.Mesh(new THREE.BoxGeometry(0.6, SCREEN_HALF * 2, SCREEN_HALF * 2), invisible);
  scene.add(lamp, screen, ball, table, beams, edges, grip, ballHandle, screenHandle, bulbLight, new THREE.AmbientLight(0xbfe0e2, 1.3), createStars(200));

  const ballAt = new Smooth(0.35), screenAt = new Smooth(0.8);
  let ballX = 0, screenX = 5, isOpaque = true, touched = false, grabOffset = 0;
  const beamMaterial = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const materials = { umbra: beamMaterial(0x021014, 0.62), penumbra: beamMaterial(0x021014, 0.24), light: beamMaterial(0xffd45e, 0.1) };

  function cone(fromX, fromRadius, toX, toRadius, material) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(toRadius, fromRadius, toX - fromX, 64, 1, true), material);
    mesh.rotation.z = -Math.PI / 2;
    mesh.position.x = (fromX + toX) / 2;
    return mesh;
  }

  function clearEdges() {
    for (const line of edges.children) { line.geometry.dispose(); line.material.dispose(); }
    edges.clear();
  }

  function rebuild() {
    ballX = THREE.MathUtils.lerp(...BALL_RANGE, ballAt.value);
    screenX = THREE.MathUtils.lerp(...SCREEN_RANGE, screenAt.value);
    for (const body of [ball, ballHandle, grip]) body.position.x = ballX;
    screen.position.x = screenHandle.position.x = screenX;
    ball.material = isOpaque ? opaque : clear;
    const wall = screenX - 0.03, { umbra, penumbra } = shadowRadii(ballX, wall), { uniforms } = screen.userData;
    uniforms.umbra.value = umbra; uniforms.penumbra.value = penumbra; uniforms.strength.value = isOpaque ? 1 : 0;
    for (const beam of beams.children) beam.geometry.dispose();
    beams.clear();
    clearEdges();
    beams.add(cone(LAMP_X, LAMP_RADIUS, ballX, BALL_RADIUS, materials.light));
    if (isOpaque) {
      beams.add(cone(ballX, BALL_RADIUS, wall, penumbra, materials.penumbra), cone(ballX, BALL_RADIUS, wall, umbra, materials.umbra));
      for (const side of [1, -1]) {
        edges.add(lineThrough([new THREE.Vector3(LAMP_X, side * LAMP_RADIUS, 0), new THREE.Vector3(wall, side * umbra, 0)], 0xff6a48, { opacity: 0.95 }));
        edges.add(lineThrough([new THREE.Vector3(LAMP_X, -side * LAMP_RADIUS, 0), new THREE.Vector3(wall, side * penumbra, 0)], 0xffc22e, { opacity: 0.6 }));
      }
    }
    onChange({ umbra, penumbra, isOpaque, ball: ballAt.goal, screen: screenAt.goal });
  }

  /** مستوى يمر بمحور الضوء ويواجه الكاميرا، فتتبع الكرة الإصبع من أي زاوية. */
  const facing = new THREE.Plane();
  const axisPlane = (camera) => { facing.normal.set(0, camera.position.y, camera.position.z).normalize(); facing.constant = 0; return facing; };
  const slider = (smooth, range, mesh) => ({
    mesh,
    plane: axisPlane,
    start(point) { touched = true; grabOffset = THREE.MathUtils.lerp(...range, smooth.value) - point.x; },
    move(point) { smooth.goal = THREE.MathUtils.clamp(THREE.MathUtils.inverseLerp(...range, point.x + grabOffset), 0, 1); },
  });

  const eyepieceCamera = new THREE.OrthographicCamera(-SCREEN_HALF, SCREEN_HALF, SCREEN_HALF, -SCREEN_HALF, 0.05, 2);
  const spot = new THREE.Vector3();
  const noShadow = () => !isOpaque;
  return {
    scene,
    maxPolar: 1.5,
    handles: [slider(ballAt, BALL_RANGE, ballHandle), slider(screenAt, SCREEN_RANGE, screenHandle)],
    labels: [
      makeLabel('اسحبني', { className: 'hint', position: () => spot.set(ballX, BALL_RADIUS * 1.4, 0), below: -34, isHidden: () => touched }),
      makeLabel('المصباح', { position: () => spot.set(LAMP_X, 0.9, 0), below: -26 }),
      makeLabel('الظل', { position: () => spot.set(screenX - 0.1, 0, 0), below: -12, isHidden: noShadow }),
      makeLabel('شبه الظل', { className: 'on-light', position: () => spot.set(screenX - 0.1, -shadowRadii(ballX, screenX).penumbra, 0), below: 0, isHidden: noShadow }),
      makeLabel('الكرة', { position: () => spot.set(ballX, -BALL_RADIUS, 0), below: 6 }),
      makeLabel('الحائل', { position: () => spot.set(screenX, SCREEN_HALF + 0.2, 0), below: -32 }),
    ],
    frame: () => ({
      points: [
        [LAMP_X - 1, FLOOR, 1], [LAMP_X, 1.6, 0], [LAMP_X - 1.7, 1, 0],
        ...[1, -1].flatMap((z) => [[SCREEN_RANGE[1], SCREEN_HALF + 0.9, z * SCREEN_HALF], [SCREEN_RANGE[1], -SCREEN_HALF - 0.3, z * SCREEN_HALF]]),
      ].map((point) => new THREE.Vector3(...point)),
      elevation: 14, azimuth: -34,
    }),
    eyepiece: {
      title: 'الحائل من الأمام',
      side: 'left',
      camera: eyepieceCamera,
      before() {
        ball.visible = beams.visible = edges.visible = grip.visible = false;
        eyepieceCamera.position.set(screenX - 1, 0, 0);
        eyepieceCamera.lookAt(screenX, 0, 0);
      },
      after() { ball.visible = beams.visible = edges.visible = true; grip.visible = !touched; },
    },
    update(dt, camera) {
      grip.userData.update(dt, camera, !touched);
      alignSilhouette(edges, camera);
      const isMoving = [ballAt.step(dt), screenAt.step(dt)].some(Boolean);
      if (isMoving) rebuild();
    },
    setBall(t) { touched = true; ballAt.goal = t; },
    setScreen(t) { screenAt.goal = t; },
    setOpaque(next) { isOpaque = next; rebuild(); },
    refresh: rebuild,
  };
}
