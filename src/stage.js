// المسرح: الرسم، الكاميرا، السحب واللمس، الأسماء فوق المشهد، والمنظار.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { easeInOut, prefersReducedMotion } from './motion.js';

const FLY_SECONDS = 1.15;
const TAP_SLOP = 8;
const EDGE_MARGIN = 18;
const LABEL_SETTLE_FRAMES = 8;
const SLOW_FRAME = 0.023, FRAMES_PER_CHECK = 50;
const UP = THREE.Object3D.DEFAULT_UP;

function viewDirection(elevation, azimuth = 0) {
  const up = THREE.MathUtils.degToRad(elevation), side = THREE.MathUtils.degToRad(azimuth);
  return new THREE.Vector3(Math.sin(side) * Math.cos(up), Math.sin(up), Math.cos(side) * Math.cos(up));
}

export class Stage {
  constructor({ container, canvas, labelLayer, eyepiece, overlays, onCameraMoved }) {
    Object.assign(this, { container, canvas, labelLayer, eyepiece, overlays, onCameraMoved });
    this.eyepieceContext = eyepiece.canvas.getContext('2d');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.pixelRatio = Math.min(devicePixelRatio, 2);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 400);
    this.probe = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.pace = { frames: 0, seconds: 0 };

    // يُسجَّل قبل OrbitControls حتى نقدر نمنعه من تدوير الكاميرا وقت سحب جسم.
    canvas.addEventListener('pointerdown', (event) => this.#onPointerDown(event));
    canvas.addEventListener('pointermove', (event) => this.#onPointerMove(event));
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (event) => this.#onPointerUp(event));

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enablePan: false, enableDamping: true, dampingFactor: 0.09, rotateSpeed: 0.65, zoomSpeed: 0.7, minPolarAngle: 0.12 });
    this.controls.addEventListener('start', () => { this.#interruptFlight(); this.#setMoved(true); });

    new ResizeObserver(() => this.#resize()).observe(container);
    this.#resize();
    document.fonts?.ready.then(() => this.#measureLabels());
    this.clock = new THREE.Timer();
    this.renderer.setAnimationLoop((time) => this.#tick(time));
  }

  /** يجهّز المشاهد مسبقًا (الـshaders والخامات) حتى لا يتعلّق الانتقال الأول. */
  async prepare(views, textures) {
    textures.forEach((texture) => this.renderer.initTexture(texture));
    await Promise.all(views.map((view) => this.renderer.compileAsync(view.scene, this.camera)));
    for (const view of views) {
      this.#renderInto(1, () => this.renderer.render(view.scene, this.probe));
      await new Promise((resolve) => { requestAnimationFrame(resolve); });
    }
  }

  show(view) {
    this.#resize(); // اللوحة قد تكون ظهرت للتو، فنقيس قبل حساب الكاميرا
    const isNew = this.view !== view;
    if (isNew) {
      this.view?.leave?.();
      this.view = view;
      this.labelLayer.replaceChildren(...(view.labels ?? []).map((label) => label.el));
      this.eyepiece.root.hidden = !view.eyepiece;
      if (view.eyepiece) {
        this.eyepiece.title.textContent = view.eyepiece.title;
        this.eyepiece.root.dataset.side = view.eyepiece.side;
        this.#sizeEyepiece();
      }
      this.#measureLabels();
      this.controls.enabled = !view.lockCamera;
      this.controls.maxPolarAngle = view.maxPolar ?? 1.5;
    }
    const home = this.#home();
    if (isNew) {
      this.camera.position.copy(home.position).sub(home.target).multiplyScalar(1.16).applyAxisAngle(UP, 0.22).add(home.target);
      this.controls.target.copy(home.target);
      if (!prefersReducedMotion) for (const el of [this.canvas, this.labelLayer]) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' });
    }
    this.flyTo(() => home);
  }

  /** goal دالة لأن الهدف قد يكون كوكبًا متحركًا. */
  flyTo(goal, follow = null) {
    this.route = { goal, follow };
    this.follow = follow;
    this.flight = {
      goal, elapsed: prefersReducedMotion ? FLY_SECONDS : 0,
      target: this.controls.target.clone(), offset: this.camera.position.clone().sub(this.controls.target),
    };
    this.#setMoved(false);
  }

  #setMoved(hasMoved) { this.hasMoved = hasMoved; this.onCameraMoved(hasMoved); }

  flyHome() { const home = this.#home(); this.flyTo(() => home); }
  recenter() { if (this.route?.follow) this.flyTo(this.route.goal, this.route.follow); else this.flyHome(); }
  setEyepieceCaption(text) { if (this.eyepiece.caption.textContent !== text) this.eyepiece.caption.textContent = text; }
  get isPortrait() { return this.camera.aspect < 1.15 || this.isCompact; }
  /** جوال صغير: مساحة المشهد عريضة وقصيرة، فنخفض الكاميرا حتى يكبر المشهد. */
  get isCompact() { return this.size.width < 480 && this.camera.aspect >= 1.05; }

  /* ---------- تأطير المشهد ---------- */

  #home() {
    const { points, target, halfWidth, halfHeight, elevation, azimuth } = this.view.frame();
    const direction = viewDirection(elevation, azimuth);
    if (points) return this.#fitPoints(points, direction);
    const slope = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance = Math.max(halfHeight / slope, halfWidth / (slope * this.camera.aspect));
    return { target, position: direction.multiplyScalar(distance).add(target) };
  }

  /** المساحة الفاضية: الشاشة ناقص الشريط السفلي، ثم إما تحت المنظار أو بجانبه أو كاملة إذا لا يغطي شيئًا. */
  #fitPoints(points, direction) {
    const { width, height } = this.size, stage = this.container.getBoundingClientRect();
    const covered = Math.max(0, ...this.overlays.map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.top > stage.top + height / 2 && box.top < stage.bottom && box.left < stage.right && box.right > stage.left).map((box) => stage.bottom - box.top));
    this.safeBottom = height - covered;
    const area = { left: EDGE_MARGIN, top: EDGE_MARGIN, right: width - EDGE_MARGIN, bottom: height - covered - EDGE_MARGIN / 2 };
    if (this.eyepiece.root.hidden) return this.#solve(points, direction, area);

    const lens = this.eyepiece.root.getBoundingClientRect();
    const box = { left: lens.left - stage.left - 10, right: lens.right - stage.left + 10, top: 0, bottom: lens.bottom - stage.top + 8 };
    const beside = box.left > width / 2 ? { ...area, right: box.left } : { ...area, left: box.right };
    const isClear = ({ pixels }) => pixels.every(([x, y]) => x < box.left || x > box.right || y > box.bottom);
    return [area, { ...area, top: box.bottom }, beside]
      .map((space) => this.#solve(points, direction, space))
      .filter((fit, i) => i > 0 || isClear(fit))
      .reduce((best, fit) => (fit.distance < best.distance ? fit : best));
  }

  /** يقرّب الكاميرا ويزيحها حتى تملأ النقاط المساحة المطلوبة تمامًا. */
  #solve(points, direction, area) {
    const { probe } = this, { width, height } = this.size;
    probe.aspect = this.camera.aspect;
    probe.updateProjectionMatrix();
    const slope = Math.tan(THREE.MathUtils.degToRad(probe.fov / 2));
    const target = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3());
    const right = new THREE.Vector3(), up = new THREE.Vector3(), spot = new THREE.Vector3();
    let distance = 90, pixels = [];
    for (let i = 0; i < 16; i++) {
      probe.position.copy(direction).multiplyScalar(distance).add(target);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      pixels = points.map((point) => { spot.copy(point).project(probe); return [(spot.x * 0.5 + 0.5) * width, (0.5 - spot.y * 0.5) * height]; });
      const xs = pixels.map(([x]) => x), ys = pixels.map(([, y]) => y);
      const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
      const unitsPerPixel = (2 * distance * slope) / height;
      right.setFromMatrixColumn(probe.matrixWorld, 0);
      up.setFromMatrixColumn(probe.matrixWorld, 1);
      target.addScaledVector(right, ((box.left + box.right - area.left - area.right) / 2) * unitsPerPixel);
      target.addScaledVector(up, -((box.top + box.bottom - area.top - area.bottom) / 2) * unitsPerPixel);
      distance *= Math.max((box.right - box.left) / (area.right - area.left), (box.bottom - box.top) / (area.bottom - area.top));
    }
    return { target, distance, pixels, position: direction.clone().multiplyScalar(distance).add(target) };
  }

  #resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height || (this.size?.width === width && this.size.height === height)) return;
    const isSlight = this.size && Math.abs((width / height) / (this.size.width / this.size.height) - 1) < 0.15;
    this.size = { width, height };
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (!this.view) return;
    this.#sizeEyepiece();
    this.#measureLabels();
    // تغيّر بسيط (مثل شريط المتصفح) لا يلغي زاوية اختارها المستخدم.
    if (!this.follow && !(this.hasMoved && isSlight)) this.flyHome();
  }

  #sizeEyepiece() {
    const { canvas } = this.eyepiece;
    if (!canvas.clientWidth) return;
    const side = Math.round(Math.min(canvas.clientWidth, this.size.width, this.size.height) * this.pixelRatio);
    if (canvas.width !== side) canvas.width = canvas.height = side;
  }

  /** قياس الأسماء مرة واحدة بدل كل إطار (القياس المتكرر يسبب تقطيعًا). */
  #measureLabels() {
    for (const label of this.view?.labels ?? []) label.size = { width: label.el.offsetWidth, height: label.el.offsetHeight };
  }

  /* ---------- اللمس والمؤشر ---------- */

  #aim(event) {
    const box = this.canvas.getBoundingClientRect();
    this.pointerPixel = { x: event.clientX - box.left, y: event.clientY - box.top };
    this.pointer.set((this.pointerPixel.x / box.width) * 2 - 1, 1 - (this.pointerPixel.y / box.height) * 2);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.raycaster;
  }

  #handleUnder(event) {
    const handles = this.view?.handles;
    if (!handles) return null;
    const [hit] = this.#aim(event).intersectObjects(handles.map((handle) => handle.mesh), false);
    return hit ? handles.find((handle) => handle.mesh === hit.object) : null;
  }

  /** أقرب اسم كوكب للمؤشر: المساحة تشمل الكوكب واسمه معًا. */
  #labelUnder(event) {
    this.#aim(event);
    const { x, y } = this.pointerPixel;
    return (this.view?.labels ?? []).find(({ onClick, isHiddenNow, box }) => onClick && !isHiddenNow && box && x > box.left - 8 && x < box.right + 8 && y > box.top - 24 && y < box.bottom + 8);
  }

  #dragPoint(event) { return this.#aim(event).ray.intersectPlane(this.dragging.handle.plane(this.camera), new THREE.Vector3()); }

  #onPointerDown(event) {
    this.pressed = { x: event.clientX, y: event.clientY };
    const handle = event.isPrimary ? this.#handleUnder(event) : null;
    if (!handle) return;
    event.stopImmediatePropagation();
    this.canvas.setPointerCapture(event.pointerId);
    this.dragging = { id: event.pointerId, handle };
    this.canvas.classList.add('is-dragging');
    const point = this.#dragPoint(event);
    if (point) handle.start(point);
  }

  #onPointerMove(event) {
    if (this.dragging) {
      if (event.pointerId !== this.dragging.id) return;
      const point = this.#dragPoint(event);
      if (point) this.dragging.handle.move(point);
    } else if (event.pointerType === 'mouse' && !event.buttons) {
      this.canvas.classList.toggle('is-over', Boolean(this.#handleUnder(event) || this.#labelUnder(event) || this.view?.pick?.(this.#aim(event))));
    }
  }

  #onPointerUp(event) {
    if (this.dragging) {
      if (event.pointerId === this.dragging.id) { this.dragging = null; this.canvas.classList.remove('is-dragging'); }
      return;
    }
    const isTap = event.type === 'pointerup' && this.pressed && Math.hypot(event.clientX - this.pressed.x, event.clientY - this.pressed.y) < TAP_SLOP;
    if (!isTap) return;
    const picked = this.view?.pick?.(this.#aim(event));
    if (picked) picked(); else this.#labelUnder(event)?.onClick();
  }

  /* ---------- الحركة والرسم ---------- */

  #tick(time) {
    this.clock.update(time);
    const elapsed = this.clock.getDelta(), dt = Math.min(elapsed, 0.1);
    if (!this.view || !this.size) return;
    this.#adaptQuality(elapsed);
    const anchor = this.follow?.().clone();
    this.view.update(prefersReducedMotion && !this.view.isPlaying?.() ? 0 : dt, this.camera);
    this.#moveCamera(dt, anchor);
    if (this.view.eyepiece) this.#renderEyepiece();
    this.renderer.render(this.view.scene, this.camera);
    this.#placeLabels();
  }

  /** لو الجهاز ضعيف نخفّض دقة الرسم تدريجيًا بدل ما تتقطع الحركة. */
  #adaptQuality(elapsed) {
    if (elapsed > 0.2 || this.pixelRatio <= 1) return;
    this.pace.frames++; this.pace.seconds += elapsed;
    if (this.pace.frames < FRAMES_PER_CHECK) return;
    const isSlow = this.pace.seconds / this.pace.frames > SLOW_FRAME;
    this.pace = { frames: 0, seconds: 0 };
    if (!isSlow) return;
    this.pixelRatio = Math.max(1, this.pixelRatio - 0.25);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.#sizeEyepiece();
  }

  #setZoomLimits(ideal) {
    const now = this.camera.position.distanceTo(this.controls.target);
    this.controls.minDistance = Math.min(ideal * 0.5, now);
    this.controls.maxDistance = Math.max(ideal * 1.5, now);
  }

  /** لمسة المستخدم أهم من حركة الكاميرا الآلية، فتتوقف فورًا. */
  #interruptFlight() {
    if (!this.flight) return;
    const goal = this.flight.goal();
    this.flight = null;
    this.#setZoomLimits(goal.position.distanceTo(goal.target));
  }

  #moveCamera(dt, anchor) {
    if (this.flight) { this.#fly(dt); return; }
    if (anchor) {
      const step = this.follow().clone().sub(anchor);
      this.camera.position.add(step);
      this.controls.target.add(step);
    }
    if (this.controls.enabled) this.controls.update();
  }

  /** مسار مقوّس: يدور حول الهدف ويبتعد قليلًا في المنتصف، فلا تخترق الكاميرا الشمس. */
  #fly(dt) {
    const { flight } = this;
    flight.elapsed += dt;
    const t = Math.min(1, flight.elapsed / FLY_SECONDS), eased = easeInOut(t), goal = flight.goal();
    const goalOffset = goal.position.clone().sub(goal.target);
    const fromLength = flight.offset.length(), toLength = goalOffset.length();
    const turn = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(flight.offset.clone().normalize(), goalOffset.clone().normalize()), eased);
    const lift = Math.sin(eased * Math.PI) * flight.target.distanceTo(goal.target) * 0.3;
    const length = fromLength * (toLength / fromLength) ** eased + lift;
    this.controls.target.lerpVectors(flight.target, goal.target, eased);
    this.camera.position.copy(flight.offset).normalize().applyQuaternion(turn).multiplyScalar(length).add(this.controls.target);
    this.camera.lookAt(this.controls.target);
    if (t < 1) return;
    this.flight = null;
    this.#setZoomLimits(toLength);
  }

  /** يرسم داخل مربع صغير في زاوية اللوحة. */
  #renderInto(side, draw) {
    const { renderer } = this;
    renderer.setScissorTest(true);
    renderer.setViewport(0, 0, side, side);
    renderer.setScissor(0, 0, side, side);
    draw();
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.width, this.size.height);
  }

  /** المنظار: يُرسم في الزاوية، يُنسخ لدائرته، ثم يُرسم المشهد الأساسي فوقه. */
  #renderEyepiece() {
    const { eyepiece, scene } = this.view, { renderer } = this, out = this.eyepiece.canvas;
    eyepiece.before();
    renderer.setClearColor(0x031519, 1);
    this.#renderInto(out.width / this.pixelRatio, () => renderer.render(scene, eyepiece.camera));
    this.eyepieceContext.drawImage(this.canvas, 0, this.canvas.height - out.height, out.width, out.height, 0, 0, out.width, out.height);
    renderer.setClearColor(0x000000, 0);
    eyepiece.after();
  }

  #placeLabels() {
    const placed = [], screen = new THREE.Vector3();
    for (const label of this.view.labels ?? []) {
      const { width, height } = label.size;
      screen.copy(label.position()).project(this.camera);
      const x = (screen.x * 0.5 + 0.5) * this.size.width - width / 2;
      const y = (0.5 - screen.y * 0.5) * this.size.height + (label.below ?? 0);
      const box = { left: x, right: x + width, top: y, bottom: y + height };
      const isOutside = screen.z > 1 || box.left < 0 || box.right > this.size.width || box.top < 0 || box.bottom > (this.safeBottom ?? this.size.height);
      const collides = placed.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
      const isUnwanted = label.isHidden?.() === true;
      const shouldHide = isOutside || collides || isUnwanted;
      // ننتظر عدة إطارات قبل التبديل حتى لا يرمش الاسم عند الحدود.
      label.pending = shouldHide === label.isHiddenNow ? 0 : (label.pending ?? LABEL_SETTLE_FRAMES) + 1;
      if (label.pending > LABEL_SETTLE_FRAMES || (isUnwanted && !label.isHiddenNow)) {
        label.isHiddenNow = shouldHide;
        label.pending = 0;
        label.el.classList.toggle('is-hidden', shouldHide);
        label.el.inert = shouldHide;
      }
      label.box = box;
      if (!shouldHide) placed.push(box);
      label.el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    }
  }
}

export function makeLabel(text, { className = '', onClick, ...options }) {
  const el = document.createElement(onClick ? 'button' : 'span');
  el.className = `label is-hidden ${className}`;
  el.textContent = text;
  if (onClick) { el.type = 'button'; el.addEventListener('click', onClick); }
  return { el, onClick, ...options };
}
