// التحدي: أسئلة اختيار + مهام ينفذها الطالب داخل المشهد نفسه.
import { QUIZ } from './content.js';

const PRAISE = 'إجابة صحيحة';
const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** بدون scenes (متصفح لا يدعم 3D) تبقى أسئلة الاختيار فقط. */
export function createQuiz({ root, goTo, scenes = null, showScene = () => {} }) {
  const questions = scenes ? QUIZ : QUIZ.filter((item) => item.type === 'choice');
  let index = 0, results = [];

  const progressDots = () => element('div', { className: 'quiz-dots', ariaHidden: 'true' }, ...questions.map((_, i) => {
    const state = results[i] === undefined ? (i === index ? 'now' : '') : results[i] ? 'right' : 'wrong';
    return element('i', { className: state });
  }));

  function resolve(isRight, why) {
    results[index] = isRight;
    root.querySelector('.quiz-dots').replaceWith(progressDots());
    const next = element('button', { type: 'button', className: 'btn', textContent: index === questions.length - 1 ? 'اعرض نتيجتك' : 'السؤال التالي', onclick: () => { index++; render(); } });
    root.append(element('div', { className: 'feedback', role: 'status' }, element('b', { textContent: isRight ? PRAISE : 'ليست هذه' }), why), next);
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function renderChoices(item) {
    const buttons = item.options.map((text, i) => element('button', {
      type: 'button', textContent: text,
      onclick() {
        buttons.forEach((button) => { button.disabled = true; });
        buttons[item.answer].classList.add('right');
        if (i !== item.answer) buttons[i].classList.add('wrong');
        resolve(i === item.answer, item.why);
      },
    }));
    return element('div', { className: 'options' }, ...buttons);
  }

  /** مهمة في المشهد: السحب باليد أو بالشريط، ثم تأكيد. */
  function renderTask(item, { max, start, apply, check }) {
    const range = element('input', { type: 'range', min: 0, max, value: start, oninput: () => apply(Number(range.value)) });
    range.setAttribute('aria-label', 'موقع القمر');
    const confirm = element('button', {
      type: 'button', className: 'btn', textContent: 'تأكيد المكان',
      onclick() { const isRight = check(); confirm.remove(); range.disabled = true; resolve(isRight, item.why); },
    });
    apply(start);
    return element('div', { className: 'control' }, element('div', { className: 'control-row' }, range), confirm);
  }

  const { phases, eclipse } = scenes ?? {};
  const setHidden = (type) => { phases?.setQuizMode(type === 'phase'); eclipse?.setQuizMode(type === 'eclipse'); };
  const angleGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const bodies = {
    choice: renderChoices,
    phase: (item) => renderTask(item, { max: 360, start: 210, apply: phases.setAngle, check: () => angleGap(phases.getAngle(), item.angle) <= item.tolerance }),
    eclipse: (item) => renderTask(item, { max: 1000, start: 60, apply: (v) => eclipse.setProgress(v / 1000), check: () => eclipse.getStage() === 'total' }),
  };

  function renderResult() {
    const score = results.filter(Boolean).length;
    const weak = questions.find((_, i) => !results[i]);
    root.replaceChildren(
      progressDots(),
      element('h2', { textContent: score === questions.length ? 'العلامة الكاملة' : score >= questions.length / 2 ? 'نتيجة قوية، باقي القليل' : 'راجع المشاهد وجرّب مرة ثانية' }),
      element('p', { className: 'score' }, String(score), element('small', { textContent: ` من ${questions.length}` })),
    );
    if (weak) root.append(element('button', { type: 'button', className: 'btn', textContent: 'راجع أول سؤال أخطأت فيه', onclick: () => goTo(weak.review) }));
    root.append(element('button', { type: 'button', className: `btn ${weak ? 'quiet' : ''}`, textContent: 'أعد التحدي', onclick: start }));
  }

  function render() {
    if (index >= questions.length) { setHidden(null); renderResult(); return; }
    const item = questions[index];
    setHidden(item.type);
    if (item.showsAngle !== undefined) phases?.setAngle(item.showsAngle);
    root.replaceChildren(
      progressDots(),
      element('p', { className: 'quiz-step', textContent: `السؤال ${index + 1} من ${questions.length}` }),
      element('h2', { textContent: item.question }),
      bodies[item.type](item),
    );
    showScene(item.scene);
  }

  function start() { index = 0; results = []; render(); }
  return { start, stop: () => setHidden(null) };
}
