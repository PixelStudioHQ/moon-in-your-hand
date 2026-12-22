// المسرح: الرسم، الكاميرا، السحب واللمس، الأسماء فوق المشهد، والمنظار.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const FLY_SECONDS = 1.2;
const TAP_SLOP = 8;
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
export const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Stage {
  constructor({ container, canvas, labelLayer, eyepiece }) {
    Object.assign(this, { container, canvas, labelLayer, eyepiece });
    this.eyepieceContext = eyepiece.canvas.getContext('2d');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.pixelRatio = Math.min(devicePixelRatio, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 400);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.view = null;
    this.flight = null;
    this.follow = null;

    // يُسجَّل قبل OrbitControls حتى نقدر نمنعه من تدوير الكاميرا وقت سحب القمر.
    canvas.addEventListener('pointerdown', (event) => this.#onPointerDown(event));
    canvas.addEventListener('pointermove', (event) => this.#onPointerMove(event));
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (event) => this.#onPointerUp(event));

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enablePan: false, enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.6, minPolarAngle: 0.15, maxPolarAngle: 1.62 });

    new ResizeObserver(() => this.#resize()).observe(container);
    this.#resize();
    this.clock = new THREE.Timer();
    this.renderer.setAnimationLoop((time) => this.#tick(time));
  }

  show(view) {
    if (this.view !== view) {
      this.view?.leave?.();
      this.labelLayer.replaceChildren(...(view.labels ?? []).map((label) => label.el));
      this.view = view;
      this.eyepiece.root.hidden = !view.eyepiece;
      if (view.eyepiece) this.eyepiece.title.textContent = view.eyepiece.title;
    }
    this.follow = null;
    const goal = this.#frameGoal(view.frame());
    this.camera.position.copy(goal.position).sub(goal.target).multiplyScalar(1.35).applyAxisAngle(THREE.Object3D.DEFAULT_UP, 0.35).add(goal.target);
    this.controls.target.copy(goal.target);
    this.flyTo(() => this.#frameGoal(view.frame()));
  }

  /** goal دالة لأن الهدف قد يكون كوكبًا متحركًا. */
  flyTo(goal, follow = null) {
    this.flight = { goal, elapsed: prefersReducedMotion ? FLY_SECONDS : 0, from: { position: this.camera.position.clone(), target: this.controls.target.clone() } };
    this.follow = follow;
  }

  flyHome() { this.flyTo(() => this.#frameGoal(this.view.frame())); }

  setEyepieceCaption(text) { if (this.eyepiece.caption.textContent !== text) this.eyepiece.caption.textContent = text; }

  /** يحسب بُعد الكاميرا بحيث يظهر المشهد كاملًا في أي مقاس شاشة. */
  #frameGoal({ target, halfWidth, halfHeight, elevation, azimuth = 0 }) {
    const slope = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = Math.max(halfHeight / slope, halfWidth / (slope * this.camera.aspect));
    const up = THREE.MathUtils.degToRad(elevation), side = THREE.MathUtils.degToRad(azimuth);
    const position = new THREE.Vector3(Math.sin(side) * Math.cos(up), Math.sin(up), Math.cos(side) * Math.cos(up)).multiplyScalar(distance).add(target);
    return { position, target };
  }

  #resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    this.size = { width, height };
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.view && !this.follow) this.flyHome();
  }

  get isPortrait() { return this.camera.aspect < 1.15; }

  #aim(event) {
    const box = this.canvas.getBoundingClientRect();
    this.pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster;
  }

  #hitsHandle(event) {
    const handle = this.view?.drag?.handle;
    return Boolean(handle && this.#aim(event).intersectObject(handle, false).length);
  }

  #onPointerDown(event) {
    this.pressed = { x: event.clientX, y: event.clientY };
    if (!this.#hitsHandle(event)) return;
    event.stopImmediatePropagation();
    this.canvas.setPointerCapture(event.pointerId);
    this.dragging = event.pointerId;
    this.canvas.classList.add('is-dragging');
    this.view.drag.start?.();
  }

  #onPointerMove(event) {
    if (this.dragging === event.pointerId) {
      const point = this.#aim(event).ray.intersectPlane(new THREE.Plane(THREE.Object3D.DEFAULT_UP, 0), new THREE.Vector3());
      if (point) this.view.drag.move(point);
    } else if (event.pointerType === 'mouse' && !event.buttons) {
      this.view?.hover?.(this.#aim(event));
    }
  }

  #onPointerUp(event) {
    if (this.dragging === event.pointerId) {
      this.dragging = null;
      this.canvas.classList.remove('is-dragging');
      return;
    }
    const isTap = event.type === 'pointerup' && this.pressed && Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) < TAP_SLOP;
    if (isTap) this.view?.tap?.(this.#aim(event));
  }

  #tick(time) {
    this.clock.update(time);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (!this.view || !this.size) return;
    const anchor = this.follow?.().clone();
    this.view.update(prefersReducedMotion && !this.view.isPlaying?.() ? 0 : dt, this.camera);
    this.#moveCamera(dt, anchor);
    if (this.view.eyepiece) this.#renderEyepiece();
    this.renderer.render(this.view.scene, this.camera);
    this.#placeLabels();
  }

  #moveCamera(dt, anchor) {
    if (this.flight) {
      const { flight } = this;
      flight.elapsed += dt;
      const t = Math.min(1, flight.elapsed / FLY_SECONDS), goal = flight.goal();
      this.camera.position.lerpVectors(flight.from.position, goal.position, easeInOut(t));
      this.controls.target.lerpVectors(flight.from.target, goal.target, easeInOut(t));
      this.camera.lookAt(this.controls.target);
      if (t === 1) this.flight = null;
      return;
    }
    if (anchor) {
      const step = this.follow().clone().sub(anchor);
      this.camera.position.add(step);
      this.controls.target.add(step);
    }
    this.controls.update();
  }

  /** يرسم المنظار في زاوية اللوحة، ينسخه لدائرة المنظار، ثم يُرسم المشهد الأساسي فوقه. */
  #renderEyepiece() {
    const { eyepiece, scene } = this.view, { renderer } = this;
    const side = Math.min(this.eyepiece.canvas.width / this.pixelRatio, this.size.width, this.size.height);
    eyepiece.before();
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, side, side);
    renderer.setScissor(0, 0, side, side);
    renderer.setClearColor(0x031519, 1);
    renderer.render(scene, eyepiece.camera);
    const pixels = Math.floor(side * this.pixelRatio), out = this.eyepiece.canvas;
    this.eyepieceContext.drawImage(this.canvas, 0, this.canvas.height - pixels, pixels, pixels, 0, 0, out.width, out.height);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.width, this.size.height);
    renderer.setClearColor(0x000000, 0);
    eyepiece.after();
  }

  #placeLabels() {
    const placed = [];
    const screen = new THREE.Vector3();
    for (const label of this.view.labels ?? []) {
      screen.copy(label.position()).project(this.camera);
      const width = label.el.offsetWidth, height = label.el.offsetHeight;
      const x = (screen.x * 0.5 + 0.5) * this.size.width - width / 2;
      const y = (0.5 - screen.y * 0.5) * this.size.height + (label.below ?? 0);
      const box = { left: x, right: x + width, top: y, bottom: y + height };
      const outside = screen.z > 1 || box.left < 0 || box.right > this.size.width || box.top < 0 || box.bottom > this.size.height;
      const collides = placed.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
      const hidden = outside || collides || label.isHidden?.() === true;
      label.el.classList.toggle('is-hidden', hidden);
      label.el.inert = hidden;
      if (!hidden) placed.push(box);
      label.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    }
  }
}

export function makeLabel(text, options = {}) {
  const el = document.createElement(options.onClick ? 'button' : 'span');
  el.className = `label ${options.className ?? ''}`;
  el.textContent = text;
  if (options.onClick) { el.type = 'button'; el.addEventListener('click', options.onClick); }
  return { el, position: options.position, below: options.below, isHidden: options.isHidden };
}
