import { Stage } from './stage.js';
import { surfaces } from './bodies.js';
import { loadSurface, loadAllSurfaces } from './textures.js';
import { PLANETS, GROUPS, PHASES, ECLIPSE_STAGES } from './content.js';
import { createCoverScene } from './scenes/cover.js';
import { createPlanetsScene } from './scenes/planets.js';
import { createPhasesScene, phaseAt } from './scenes/phases.js';
import { createShadowScene } from './scenes/shadow.js';
import { createEclipseScene } from './scenes/eclipse.js';
import { createQuiz } from './quiz.js';

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const nextFrame = () => new Promise((resolve) => { setTimeout(resolve, 30); });
const press = (buttons, isPressed) => buttons.forEach((button) => button.setAttribute('aria-pressed', String(isPressed(button))));

let stage = null, quiz = null, lastUmbra = null;
const scenes = {};

function goTo(station) {
  document.body.dataset.station = station;
  $$('[data-panel]').forEach((panel) => { panel.hidden = panel.dataset.panel !== station; });
  $$('.path button').forEach((button) => { if (button.dataset.go === station) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current'); });
  $('#panel').scrollTop = 0;
  quiz?.stop();
  lastUmbra = null;
  selectPlanet(null);
  if (station === 'quiz') { quiz?.start(); return; }
  if (scenes[station]) showScene(station);
}

function showScene(name) {
  stage.show(scenes[name]);
  scenes[name].refresh?.();
}

/* ---------- الكواكب ---------- */
let planetGroup = 'all';

function planetCard(planet) {
  const rows = Object.entries(planet.fields ?? { 'النوع': 'كوكب غازي، ليس له قشرة', 'الموقع': 'من الكواكب البعيدة عن الشمس' })
    .map(([key, value]) => `<tr><th scope="row">${key}</th><td>${value}</td></tr>`).join('');
  const extra = planet.extra ? `<p class="extra"><em>معلومة إضافية:</em> ${planet.extra}</p>` : '';
  return `<div class="planet-head"><h3>${planet.name}</h3><span>${planet.nickname ?? GROUPS[planet.group].title}</span></div><table class="facts">${rows}</table>${extra}`;
}
const groupCard = () => (planetGroup === 'all' ? ['inner', 'outer'] : [planetGroup])
  .map((id) => `<table class="facts"><tr><th scope="row">${GROUPS[id].title.replace('الكواكب ', '')}</th><td>${GROUPS[id].text}</td></tr></table>`).join('');

/** على الجوال البطاقة تحت الأزرار، فنرفعها لتظهر بعد الاختيار. */
function revealPlanetInfo() {
  const panel = $('#panel'), info = $('#planet-info'), top = info.getBoundingClientRect().top - panel.getBoundingClientRect().top;
  if (info.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom) panel.scrollBy({ top: top - 90, behavior: 'smooth' });
}

function selectPlanet(id) {
  const planet = PLANETS.find((item) => item.id === id);
  $('#planet-info').innerHTML = planet ? planetCard(planet) : groupCard();
  press($$('#planet-chips button'), (button) => button.dataset.planet === id);
  $('#planet-back').hidden = !planet;
  if (planet) revealPlanetInfo();
  if (stage?.view === scenes.planets) scenes.planets?.select(id);
}

function setPlanetGroup(group) {
  planetGroup = group;
  press($$('#planet-groups button'), (button) => button.dataset.group === group);
  $$('#planet-chips button').forEach((button) => button.classList.toggle('is-dim', group !== 'all' && button.dataset.group !== group));
  selectPlanet(null);
  scenes.planets?.setGroup(group);
}

function bindPlanets() {
  $('#planet-chips').innerHTML = PLANETS.map((p) => `<button type="button" data-planet="${p.id}" data-group="${p.group}" aria-pressed="false" style="--swatch:${p.swatch}">${p.name}</button>`).join('');
  $('#planet-chips').addEventListener('click', (event) => { const id = event.target.closest('button')?.dataset.planet; if (id) selectPlanet(id); });
  $('#planet-groups').addEventListener('click', (event) => { const group = event.target.closest('button')?.dataset.group; if (group) setPlanetGroup(group); });
  $('#planet-back').addEventListener('click', () => selectPlanet(null));
  selectPlanet(null);
}

/* ---------- الأطوار ---------- */
/** أيقونة الطور: نصف دائرة خارجية + قوس الحد الفاصل. */
function phaseIcon(angle) {
  const r = 15, waxing = angle <= 180, bulge = Math.cos((angle * Math.PI) / 180) * r;
  const outer = waxing ? 1 : 0, inner = (bulge > 0) === waxing ? 0 : 1;
  const lit = angle === 0 ? '' : `<path d="M17 2A${r} ${r} 0 0 ${outer} 17 32A${Math.abs(bulge).toFixed(2)} ${r} 0 0 ${inner} 17 2Z" fill="#f4eecb"/>`;
  return `<svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="15.6" fill="#17454d" stroke="#7b9a98" stroke-width="1"/>${lit}</svg>`;
}

/** shown = ما يظهر الآن، goal = المكان الذي طلبه المستخدم (الشريط يتبعه حتى لا يصارع الإصبع). */
function showPhase({ shown, goal }) {
  const phase = phaseAt(shown);
  if ($('#phase-name').textContent !== phase.name) {
    $('#phase-name').textContent = phase.name;
    $('#phase-day').textContent = phase.day;
    $('#phase-text').textContent = phase.text;
    press($$('#phase-strip button'), (button) => Number(button.dataset.angle) === phase.angle);
  }
  $('#phase-range').value = goal;
  $('#phase-range').setAttribute('aria-valuetext', phase.name);
  setPlayButton('#phase-play', scenes.phases?.isPlaying(), 'الشهر');
}

function setPlayButton(selector, isPlaying, what) {
  $(selector).classList.toggle('is-playing', Boolean(isPlaying));
  $(selector).setAttribute('aria-label', `${isPlaying ? 'إيقاف' : 'تشغيل'} ${what}`);
}

const showPhaseOnly = (angle) => showPhase({ shown: angle, goal: angle });

function bindPhases() {
  const fromCrescent = [...PHASES.slice(1), PHASES[0]];
  $('#phase-strip').innerHTML = fromCrescent.map((p) => `<button type="button" data-angle="${p.angle}" aria-pressed="false">${phaseIcon(p.angle)}${p.name}</button>`).join('');
  $('#phase-strip').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (scenes.phases) scenes.phases.glide(Number(button.dataset.angle)); else showPhaseOnly(Number(button.dataset.angle));
  });
  $('#phase-range').addEventListener('input', (event) => { if (scenes.phases) scenes.phases.setAngle(Number(event.target.value)); else showPhaseOnly(Number(event.target.value)); });
  $('#phase-play').addEventListener('click', () => scenes.phases?.togglePlay());
  showPhaseOnly(45);
}

/* ---------- الظل ---------- */
function showShadow({ umbra, isOpaque, ball, screen }) {
  $('#ball-range').value = ball * 100;
  $('#screen-range').value = screen * 100;
  const change = lastUmbra === null ? null : umbra - lastUmbra;
  lastUmbra = isOpaque ? umbra : null;
  const isSettling = isOpaque && change !== null && Math.abs(change) < 1e-4; // نهاية الحركة: نبقي الجملة كما هي
  if (!isSettling) {
    const [title, text] = !isOpaque
      ? ['لا يوجد ظل', 'الكرة الشفافة تسمح بنفاذ الضوء خلالها، فلا يتكوّن لها ظل.']
      : change === null ? ['ظل وحوله شبه ظل', 'الكرة المعتمة لا تسمح بنفاذ الضوء، فيتكوّن لها ظل على الحائل.']
        : change > 0 ? ['الظل يكبر', 'كلما اقتربت الكرة من المصباح، أو ابتعد الحائل، اتسع الظل.']
          : ['الظل يصغر', 'كلما ابتعدت الكرة عن المصباح، أو اقترب الحائل، صغر الظل.'];
    if ($('#shadow-title').textContent !== title) { $('#shadow-title').textContent = title; $('#shadow-text').textContent = text; }
  }
  if (stage?.view === scenes.shadow) stage.setEyepieceCaption(isOpaque ? 'ظل + شبه ظل' : 'بلا ظل');
}

function bindShadow() {
  $('#ball-range').addEventListener('input', (event) => scenes.shadow?.setBall(event.target.value / 100));
  $('#screen-range').addEventListener('input', (event) => scenes.shadow?.setScreen(event.target.value / 100));
  $('#ball-kind').addEventListener('click', (event) => {
    const kind = event.target.closest('button')?.dataset.kind;
    if (!kind) return;
    press($$('#ball-kind button'), (button) => button.dataset.kind === kind);
    scenes.shadow?.setOpaque(kind === 'opaque');
  });
}

/* ---------- الخسوف ---------- */
function showEclipse({ goal, stage: current }) {
  const { title, text } = ECLIPSE_STAGES[current];
  if ($('#eclipse-title').textContent !== title) { $('#eclipse-title').textContent = title; $('#eclipse-text').textContent = text; }
  $('#eclipse-range').value = Math.round(goal * 1000);
  $('#eclipse-range').setAttribute('aria-valuetext', title);
  setPlayButton('#eclipse-play', scenes.eclipse?.isPlaying(), 'الخسوف');
  if (stage?.view === scenes.eclipse) stage.setEyepieceCaption(title);
}

function bindEclipse() {
  $('#eclipse-range').addEventListener('input', (event) => scenes.eclipse?.setProgress(event.target.value / 1000));
  $('#eclipse-play').addEventListener('click', () => scenes.eclipse?.togglePlay());
}

/* ---------- التشغيل ---------- */
function createStage() {
  return new Stage({
    container: $('#stage'), canvas: $('#gl'), labelLayer: $('#labels'),
    eyepiece: { root: $('#eyepiece'), canvas: $('#eyepiece-canvas'), title: $('#eyepiece-title'), caption: $('#eyepiece-caption') },
    overlays: [$('.path'), $('#panel')],
    onCameraMoved: (hasMoved) => { $('#recenter').hidden = !hasMoved; },
  });
}

/** يحسب المتصفح شكل النصوص العربية مرة واحدة الآن بدل أول دخول لكل محطة. */
function warmPanels() {
  const panel = $('#panel'), eyepiece = $('#eyepiece'), wasHidden = eyepiece.hidden, hidden = $$('[data-panel]').filter((article) => article.hidden);
  Object.assign(panel.style, { display: 'block', visibility: 'hidden' });
  eyepiece.style.visibility = 'hidden'; eyepiece.hidden = false;
  for (const article of hidden) { article.hidden = false; void article.offsetHeight; article.hidden = true; }
  Object.assign(panel.style, { display: '', visibility: '' });
  eyepiece.style.visibility = ''; eyepiece.hidden = wasHidden;
}

async function boot() {
  bindPlanets(); bindPhases(); bindShadow(); bindEclipse();
  $$('[data-go]').forEach((button) => button.addEventListener('click', () => goTo(button.dataset.go)));
  const start = $('#start');
  await nextFrame();
  try {
    stage = createStage();
  } catch (error) {
    console.error('WebGL unavailable', error);
    $('#loading').classList.add('is-done');
    $('#no-webgl').hidden = false;
    quiz = createQuiz({ root: $('#quiz'), goTo });
    start.addEventListener('click', () => goTo('planets'));
    return;
  }
  [surfaces.moon, surfaces.moon_bump] = await Promise.all([loadSurface('moon'), loadSurface('moon_bump')]);
  scenes.cover = createCoverScene(stage);
  stage.show(scenes.cover);
  $('#loading').classList.add('is-done');

  // باقي المشاهد تُجهّز والغلاف معروض، فلا ينتظر الطالب.
  let wantsToStart = false, isReady = false;
  start.addEventListener('click', () => { if (isReady) goTo('planets'); else { wantsToStart = true; start.textContent = 'لحظة…'; } });
  Object.assign(surfaces, await loadAllSurfaces());
  scenes.phases = createPhasesScene(stage, { onChange: showPhase });
  await nextFrame();
  scenes.eclipse = createEclipseScene(stage, { onChange: showEclipse });
  scenes.shadow = createShadowScene(stage, { onChange: showShadow });
  scenes.planets = createPlanetsScene(stage, { onSelect: selectPlanet });
  quiz = createQuiz({ root: $('#quiz'), scenes, goTo, showScene(name) { if (name === 'planets') setPlanetGroup('all'); showScene(name); } });
  $('#recenter').addEventListener('click', () => stage.recenter());
  await stage.prepare([scenes.planets, scenes.phases, scenes.shadow, scenes.eclipse], Object.values(surfaces));
  warmPanels();
  isReady = true;
  if (wantsToStart) goTo('planets');
}

boot();
