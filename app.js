import {
  pickQuestions, buildItems, grade,
  emptyBook, recordAnswer, answerOutcome, streakMilestone, removeFromBook, pruneBook, wrongIds,
  loadBook, saveBook, DEFAULT_CLEAR_STREAK,
  scorePercent, celebrationLevel, normalizePassScore, DEFAULT_PASS_SCORE, sanitizeHistory, examProgress,
  emptyProgress, loadProgress, saveProgress, pruneProgress, recordProgress,
  dayKey, activeDays, greetingKind, RECENT_DAYS,
} from './src/quiz-core.js';
import { celebrate, stopCelebration } from './src/celebrate.js';
import { EXAMS, EXAM_KEY, findExam, storageKeys, fileExam } from './src/exams.js';

const KEYS = 'ABCD';

const DEFAULT_SETTINGS = {
  examCount: 50,
  examMinutes: 60,
  passScore: DEFAULT_PASS_SCORE,
  examGroups: [],
  shuffleOptions: true,
  practiceGroups: [],
  practiceRandom: false,
};

const ICONS = {
  exam: '<svg viewBox="0 0 24 24"><path d="M9 4h6M9 4a2 2 0 0 0-2 2H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-1a2 2 0 0 0-2-2M9 12l2 2 4-4"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5M8 7h7"/></svg>',
  alert: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5l11 7-11 7z"/></svg>',
};

// 文案依 quiz-core 回傳的種類挑選；同一種情況有幾句時用固定的種子挑，重繪不會換句
const EXAM_CHEERS = {
  perfect: () => ['滿分！這個範圍已經難不倒你了', '滿分！每一題都答對，太厲害了'],
  firstPass: (p) => (p.isFirst ? ['第一次考就及格，好的開始！'] : ['第一次及格！前面的練習都算數', '終於及格了！之前花的時間都有回報']),
  best: (p) => [`新的最高分！比之前最好的 ${p.prevBest} 分多了 ${p.score - p.prevBest} 分`],
  up: (p) => [`比上次進步 ${p.delta} 分，越來越穩了`, `比上次多了 ${p.delta} 分，繼續保持`],
  steady: () => ['又及格了，實力很穩', '穩穩及格，保持這個節奏'],
  closeFail: (p, wrong) => [`${p.delta > 0 ? `比上次進步 ${p.delta} 分，` : ''}只差 ${p.gap} 分就及格，把這次錯的 ${wrong} 題練熟，下次很有機會`],
  upFail: (p) => [`還沒及格，但比上次多了 ${p.delta} 分，方向是對的`],
  fail: (p, wrong) => (p.isFirst
    ? [`第一次考，先知道自己在哪裡就好，從錯的 ${wrong} 題開始`]
    : [`這次先當作找出要補的地方，從錯的 ${wrong} 題開始就好`]),
};

const BOOK_NOTES = {
  added: () => ['已收進錯題本，之後可以再練', '記進錯題本了，下次再挑戰', '錯題本幫你記下來了'],
  again: () => ['這題比較難，多練幾次就會了', '這題再看一次，慢慢就記得了'],
  closer: (o) => [`再答對 ${esc(o.remain)} 次就移出錯題本`],
  cleared: () => [`這題從錯題本畢業了 ${emoji('🎓')}`],
  emptied: () => [`最後一題也學會了，錯題本清空 ${emoji('🎉')}`],
};

const STREAK_CHEERS = {
  5: `連續答對 5 題，手感來了 ${emoji('🔥')}`,
  10: '連續答對 10 題，很穩',
};

const GREETINGS = {
  todayLate: (s) => [`今天練了 ${s.todayCount} 題，辛苦了，夜深了早點休息`],
  today: (s) => [`今天已經練了 ${s.todayCount} 題，辛苦了`, `今天練了 ${s.todayCount} 題，一點一點在累積`],
  cleared: (s) => [`今天把錯題本清空了，已經學會 ${s.mastered} 題曾經答錯的題目 ${emoji('🎉')}`],
  late: () => ['夜深了，練幾題就早點休息吧'],
  welcome: () => ['歡迎！先從練習模式開始，一次一點點就好'],
  daily: () => ['一次一點點，慢慢累積就好', '今天也來練幾題吧', '每練一題，離及格就更近一點'],
};

// 封鎖 cookie 或部分無痕模式下，光是讀取 window.localStorage 就會丟 SecurityError
const store = getStorage();
const app = document.getElementById('app');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('backBtn');
const extraEl = document.getElementById('topbarExtra');

const banks = new Map();
let exam = findExam(readJson(EXAM_KEY, null));
let keys = storageKeys(exam);
let bank = { groups: [], questions: [] };
let byId = new Map();
let book = emptyBook();
let progress = emptyProgress(dayKey());
let settings = normalizeSettings({});
let session = null;
let wantedExam = null;
let timerId = null;
let navOpen = false;
let reviewFilter = 'wrong';

init();

async function init() {
  try {
    await openExam(exam).catch((err) => {
      // 上次選的考試載入失敗時退回第一個考試；停在錯誤頁的話，畫面上沒有切換鈕可以離開
      if (exam === EXAMS[0]) throw err;
      toast(`${exam.name}題庫載入失敗，先改用 ${EXAMS[0].name}`);
      return openExam(EXAMS[0]);
    });
  } catch (err) {
    app.innerHTML = `<p class="empty">題庫載入失敗（${esc(err.message)}）。<br>若是直接開啟本機檔案，請改用網頁伺服器開啟。</p>`;
    return;
  }

  document.addEventListener('click', onClick);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', render);
  backBtn.addEventListener('click', () => go(''));
  render();
}

async function openExam(next) {
  applyExam(next, await loadBank(next));
}

async function switchExam(id) {
  const next = findExam(id);
  wantedExam = next;
  let data;
  try {
    data = await loadBank(next);
  } catch {
    if (wantedExam === next) toast('題庫載入失敗，請稍後再試');
    return;
  }
  // 第一次載入題庫要等網路，等待期間又點了別的考試時以最後一次點的為準
  if (wantedExam !== next || next === exam) return;
  applyExam(next, data);
  render();
}

/** 題庫、錯題本、進度、設定與未完成的作答整組依考試切換，各考試的紀錄存在各自的 key */
function applyExam(next, data) {
  exam = next;
  keys = storageKeys(exam);
  bank = data;
  byId = new Map(bank.questions.map((q) => [q.id, q]));
  const validIds = new Set(byId.keys());
  book = pruneBook(loadBook(store, keys.book), validIds);
  progress = pruneProgress(loadProgress(store, keys.progress, dayKey()), validIds);
  settings = normalizeSettings(readJson(keys.settings, {}));
  session = validSession(readJson(keys.session, null));
  if (session && !session.items.every((it) => byId.has(it.id))) clearSession();
  writeJson(EXAM_KEY, exam.id);
}

async function loadBank(target) {
  if (!banks.has(target.id)) {
    const res = await fetch(target.data, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    banks.set(target.id, await res.json());
  }
  return banks.get(target.id);
}

// ---------- 路由 ----------

function go(route) {
  const target = `#/${route}`;
  if (location.hash === target) render();
  else location.hash = target;
}

function render() {
  stopTimer();
  navOpen = false;
  extraEl.textContent = '';
  extraEl.className = 'topbar-extra';
  const route = location.hash.replace(/^#\/?/, '');
  if (route !== 'result') stopCelebration();
  const views = {
    'exam-setup': renderExamSetup,
    'practice-setup': renderPracticeSetup,
    quiz: renderQuiz,
    result: renderResult,
    wrong: renderWrongBook,
  };
  (views[route] ?? renderHome)();
  backBtn.hidden = !(route in views);
  app.focus({ preventScroll: true });
}

function setTitle(text) {
  titleEl.textContent = text;
  document.title = text === siteTitle() ? text : `${text}｜${siteTitle()}`;
}

function siteTitle() {
  return `${exam.name} 題庫練習`;
}

// ---------- 首頁 ----------

function renderHome() {
  setTitle(siteTitle());
  const wrongCount = wrongIds(book).length;
  const history = readHistory();
  const resume = session
    ? menuItem('resume', 'resume', '繼續作答', `${modeName(session.mode)}・已答 ${answeredCount(session)}／${session.items.length} 題`, ICONS.play)
    : '';
  app.innerHTML = `
    ${examSwitch()}
    ${homeGreeting(wrongCount, history.length)}
    <div class="menu">
      ${resume}
      ${menuItem('exam-setup', '', '考試模式', '隨機抽題、計時，交卷後看成績與解析', ICONS.exam)}
      ${menuItem('practice-setup', '', '練習模式', '依組別作答，每題立即顯示對錯', ICONS.book)}
      ${menuItem('wrong', 'bad', '錯題本', wrongCount ? `連續答對 ${DEFAULT_CLEAR_STREAK} 次自動移出` : '目前沒有錯題', ICONS.alert, wrongCount)}
    </div>
    <h2>學習概況</h2>
    ${homeStats(wrongCount, history)}
    <p class="footer-note">${exam.note ? `${esc(exam.note)}<br>` : ''}作答紀錄只存在這台裝置的瀏覽器</p>`;
}

function examSwitch() {
  return `<div class="segmented exam-switch" role="group" aria-label="考試">
    ${EXAMS.map((e) => `<button type="button" data-action="switch-exam" data-exam="${e.id}" aria-pressed="${e === exam}">${esc(e.name)}</button>`).join('')}
  </div>`;
}

function homeGreeting(wrongCount, examCount) {
  const now = new Date();
  const today = dayKey(now);
  const todayCount = progress.days[today] ?? 0;
  const mastered = progress.mastered.length;
  const kind = greetingKind({ todayCount, wrongCount, clearedToday: progress.clearedOn === today, answered: progress.answered, examCount, hour: now.getHours() });
  return `<p class="greeting">${pick(GREETINGS[kind]({ todayCount, mastered }), Number(today.replaceAll('-', '')))}</p>`;
}

function homeStats(wrongCount, history) {
  const last = history[0];
  const cells = [
    [`${progress.seen.length}<small>/${bank.questions.length}</small>`, '做過'],
    [wrongCount, '錯題'],
    [last ? scorePercent(last.correct, last.total) : '—', last ? `上次考試・${passed(last) ? '及格' : '未及格'}（${history.length} 次）` : '尚未考試'],
    [progress.mastered.length, '已學會'],
    [`${activeDays(progress.days, dayKey())}<small>/${RECENT_DAYS}</small>`, `近 ${RECENT_DAYS} 天有練習`],
    [progress.answered.toLocaleString(), '累計作答'],
  ];
  return `<div class="card stats">${cells.map(([value, label]) => `<div><b>${value}</b><span>${label}</span></div>`).join('')}</div>
    <p class="stats-note">累計數字自 ${progress.since.replaceAll('-', '/')} 起記錄</p>`;
}

function menuItem(route, cls, title, sub, icon, badge) {
  const action = route === 'resume' ? 'data-action="resume"' : `data-action="go" data-route="${route}"`;
  return `<button class="menu-item ${cls}" type="button" ${action}>
    <span class="menu-icon">${icon}</span>
    <span class="menu-text"><strong>${title}</strong><span>${esc(sub)}</span></span>
    ${badge ? `<span class="badge">${badge}</span>` : ''}
  </button>`;
}

// ---------- 設定 ----------

function renderExamSetup() {
  setTitle('考試設定');
  const pool = poolSize(settings.examGroups);
  const count = Math.min(settings.examCount, pool);
  app.innerHTML = `
    <div class="card">
      ${groupField('examGroups', settings.examGroups)}
      <div class="field">
        <div class="field-label">題數 <small>範圍內共 ${pool} 題</small></div>
        ${stepper('examCount', count, 1, pool, 10)}
        <div class="chips" style="margin-top:10px">
          ${[20, 50, 100].filter((n) => n < pool).map((n) => `<button class="chip" type="button" data-action="set" data-key="examCount" data-value="${n}" aria-pressed="${count === n}">${n} 題</button>`).join('')}
          <button class="chip" type="button" data-action="set" data-key="examCount" data-value="${pool}" aria-pressed="${count === pool}">全部</button>
        </div>
      </div>
      <div class="field">
        <div class="field-label">作答時間 <small>0 表示不計時</small></div>
        ${stepper('examMinutes', settings.examMinutes, 0, 300, 10)}
        <p class="hint">單位：分鐘，時間到自動交卷</p>
      </div>
      <div class="field">
        <div class="field-label">及格分數 <small>滿分 100</small></div>
        ${stepper('passScore', settings.passScore, 0, 100, 5)}
        <p class="hint">及格放煙火、90 分以上加彩花、滿分再加掌聲</p>
      </div>
      <div class="field">${shuffleSwitch()}</div>
    </div>
    <div class="actionbar"><button class="btn primary" type="button" data-action="start-exam" ${pool ? '' : 'disabled'}>開始考試</button></div>`;
}

function renderPracticeSetup() {
  setTitle('練習設定');
  const pool = poolSize(settings.practiceGroups);
  app.innerHTML = `
    <div class="card">
      ${groupField('practiceGroups', settings.practiceGroups)}
      <div class="field">
        <label class="switch-row"><span>題目隨機排列<br><small class="hint">關閉時依組別與題號順序</small></span>
          <input type="checkbox" data-setting="practiceRandom" ${settings.practiceRandom ? 'checked' : ''}></label>
      </div>
      <div class="field">${shuffleSwitch()}</div>
    </div>
    <div class="actionbar"><button class="btn primary" type="button" data-action="start-practice" ${pool ? '' : 'disabled'}>開始練習（${pool} 題）</button></div>`;
}

function groupField(key, selected) {
  const all = selected.length === 0;
  const counts = groupCounts();
  return `<div class="field">
    <div class="field-label">範圍</div>
    <div class="chips">
      <button class="chip" type="button" data-action="groups-all" data-key="${key}" aria-pressed="${all}">全部</button>
      ${bank.groups.map((g) => `<button class="chip" type="button" data-action="toggle-group" data-key="${key}" data-group="${g.id}" aria-pressed="${!all && selected.includes(g.id)}">${esc(g.name)}<small>${counts[g.id] ?? 0}</small></button>`).join('')}
    </div>
  </div>`;
}

function stepper(key, value, min, max, step) {
  return `<div class="stepper">
    <button type="button" data-action="step" data-key="${key}" data-delta="${-step}" data-min="${min}" data-max="${max}" aria-label="減少">−</button>
    <input type="number" inputmode="numeric" data-setting="${key}" value="${value}" min="${min}" max="${max}">
    <button type="button" data-action="step" data-key="${key}" data-delta="${step}" data-min="${min}" data-max="${max}" aria-label="增加">＋</button>
  </div>`;
}

function shuffleSwitch() {
  return `<label class="switch-row"><span>選項順序隨機</span>
    <input type="checkbox" data-setting="shuffleOptions" ${settings.shuffleOptions ? 'checked' : ''}></label>`;
}

function poolSize(groups) {
  if (!groups.length) return bank.questions.length;
  const counts = groupCounts();
  return groups.reduce((sum, g) => sum + (counts[g] ?? 0), 0);
}

function groupCounts() {
  const counts = {};
  for (const q of bank.questions) counts[q.group] = (counts[q.group] ?? 0) + 1;
  return counts;
}

// ---------- 開始作答 ----------

function startExam() {
  const picked = pickQuestions(bank.questions, { groups: settings.examGroups, count: settings.examCount });
  const minutes = settings.examMinutes;
  startSession('exam', picked, minutes > 0 ? Date.now() + minutes * 60000 : null, [...settings.examGroups]);
}

function startPractice() {
  const pool = pickQuestions(bank.questions, { groups: settings.practiceGroups });
  const ordered = settings.practiceRandom ? pool : [...pool].sort((a, b) => a.group - b.group || a.id - b.id);
  startSession('practice', ordered, null);
}

function startWrongPractice(ids) {
  const picked = pickQuestions(bank.questions, { ids });
  if (!picked.length) return toast('沒有可練習的錯題');
  startSession('wrong', picked, null);
}

function startSession(mode, questions, endsAt, groups = null) {
  if (session && !confirm('目前有未完成的作答，要放棄並重新開始嗎？')) return;
  session = {
    mode,
    items: buildItems(questions, { shuffleOptions: settings.shuffleOptions }),
    index: 0,
    answers: {},
    flagged: [],
    endsAt,
    startedAt: Date.now(),
    groups,
  };
  saveSession();
  go('quiz');
}

// ---------- 作答 ----------

function renderQuiz() {
  if (!session) return go('');
  setTitle(modeName(session.mode));
  const { items, index, answers } = session;
  const item = items[index];
  const chosen = answers[item.id];
  const instant = session.mode !== 'exam';
  const revealed = instant && chosen !== undefined;
  const isLast = index === items.length - 1;
  const group = bank.groups.find((g) => g.id === item.group);
  const flagged = session.flagged.includes(item.id);

  const options = item.options.map((text, i) => {
    let cls = '';
    if (revealed && i === item.answer) cls = 'correct';
    else if (revealed && i === chosen) cls = 'wrong';
    return `<button class="option ${cls}" type="button" role="radio" aria-checked="${chosen === i}" data-action="choose" data-index="${i}" ${revealed ? 'disabled' : ''}>
      <span class="key">${KEYS[i]}</span><span>${esc(text)}</span></button>`;
  }).join('');

  const feedback = revealed
    ? `<div class="feedback ${chosen === item.answer ? 'ok' : 'bad'}" role="status">${chosen === item.answer ? '答對了' : `答錯了，正確答案是 ${KEYS[item.answer]}`}${feedbackNote(item.id)}</div>`
    : '';

  const nextLabel = isLast ? (instant ? '完成' : '交卷') : '下一題';
  const nextAction = isLast ? 'finish' : 'next';
  app.innerHTML = `
    <div class="progress" aria-hidden="true"><i style="width:${(answeredCount(session) / items.length) * 100}%"></i></div>
    <div class="q-meta">
      <span>第 <b>${index + 1}</b> / ${items.length} 題 <span class="tag">${esc(group?.name ?? '')}</span></span>
      ${instant ? '' : `<button class="flag-btn" type="button" data-action="flag" aria-pressed="${flagged}">${flagged ? '已標記' : '標記'}</button>`}
    </div>
    <p class="q-text">${esc(item.question)}</p>
    <div class="options" role="radiogroup" aria-label="選項">${options}</div>
    ${feedback}
    ${revealed ? explanation(item) : ''}
    ${navOpen ? navSheet() : ''}
    <div class="actionbar">
      <button class="btn" type="button" data-action="prev" ${index === 0 ? 'disabled' : ''}>上一題</button>
      <button class="btn" type="button" data-action="nav" aria-label="題號列表">${answeredCount(session)}/${items.length}</button>
      <button class="btn ${isLast || revealed ? 'primary' : ''}" type="button" data-action="${nextAction}">${nextLabel}</button>
    </div>`;
  if (session.endsAt) startTimer();
}

function feedbackNote(id) {
  const outcome = session.outcomes?.[id];
  const text = outcome ? noteText(outcome, id) : '';
  return text ? `<small class="feedback-note">${text}</small>` : '';
}

/** 畢業與清空比連對里程碑重要，同時發生時只說畢業 */
function noteText(outcome, id) {
  if (!isGraduated(outcome) && streakMilestone(outcome.run)) return STREAK_CHEERS[outcome.run] ?? `連續答對 ${esc(outcome.run)} 題，太強了`;
  return Object.hasOwn(BOOK_NOTES, outcome.kind) ? pick(BOOK_NOTES[outcome.kind](outcome), id) : '';
}

function navSheet() {
  const { items, index, answers, mode } = session;
  const instant = mode !== 'exam';
  const cells = items.map((it, i) => {
    const a = answers[it.id];
    let cls = '';
    if (instant && a !== undefined) cls = a === it.answer ? 'is-correct' : 'is-wrong';
    else if (session.flagged.includes(it.id)) cls = 'flagged';
    else if (a !== undefined) cls = 'answered';
    return `<button type="button" class="${cls} ${i === index ? 'current' : ''}" data-action="jump" data-index="${i}">${i + 1}</button>`;
  }).join('');
  const legend = instant
    ? '<span><i class="is-correct"></i>答對</span><span><i class="is-wrong"></i>答錯</span>'
    : '<span><i class="answered"></i>已作答</span><span><i class="flagged"></i>已標記</span><span><i></i>未作答</span>';
  return `<div class="sheet-backdrop" data-action="nav"></div>
    <div class="sheet" role="dialog" aria-label="題號列表">
      <div class="sheet-head"><strong>題號列表</strong><button class="link-btn" type="button" data-action="finish">${instant ? '結束練習' : '交卷'}</button></div>
      <div class="legend">${legend}</div>
      <div class="grid-nav">${cells}</div>
    </div>`;
}

function choose(i) {
  const item = session.items[session.index];
  const instant = session.mode !== 'exam';
  if (instant && session.answers[item.id] !== undefined) return;
  session.answers[item.id] = i;
  if (instant) recordInstant(item.id, i === item.answer);
  saveSession();
  renderQuiz();
}

function recordInstant(id, isCorrect) {
  const before = book;
  book = recordAnswer(book, id, isCorrect);
  saveBook(store, keys.book, book);
  const outcome = answerOutcome(before, book, id);
  session.run = isCorrect ? (session.run ?? 0) + 1 : 0;
  // 存進作答進度，回到這題或重新整理時小字不變
  session.outcomes = { ...session.outcomes, [id]: { ...outcome, run: session.run } };
  trackProgress([id], isGraduated(outcome) ? [id] : [], new Date(), outcome.kind === 'emptied');
}

function move(delta) {
  const next = session.index + delta;
  if (next < 0 || next >= session.items.length) return;
  session.index = next;
  saveSession();
  renderQuiz();
  window.scrollTo(0, 0);
}

function finish(force = false) {
  if (!session) return;
  const unanswered = session.items.length - answeredCount(session);
  if (!force) {
    const msg = session.mode === 'exam'
      ? (unanswered ? `還有 ${unanswered} 題未作答，未作答以答錯計，確定交卷？` : '確定交卷？')
      : (unanswered ? `還有 ${unanswered} 題未作答，確定結束練習？` : null);
    if (msg && !confirm(msg)) return;
  }
  stopTimer();
  const finished = { ...session, finishedAt: Date.now() };
  let level = 'none';
  if (session.mode === 'exam') {
    level = recordExam(finished);
  } else {
    // 練習只統計有作答的題目
    finished.items = finished.items.filter((it) => finished.answers[it.id] !== undefined);
  }
  writeJson(keys.result, finished);
  clearSession();
  reviewFilter = 'wrong';
  go('result');
  // 在交卷的點擊事件內直接播放（iOS 音效需要），也因此重新整理或切換篩選都不會重播
  celebrate(level);
}

function recordExam(finished) {
  // 及格分數跟著這次成績存下來，之後改設定不會改變舊成績的判定
  finished.passScore = settings.passScore;
  const result = grade(finished.items, finished.answers);
  finished.outcomes = {};
  const mastered = [];
  for (const r of result.results) {
    const before = book;
    book = recordAnswer(book, r.item.id, r.isCorrect);
    const outcome = answerOutcome(before, book, r.item.id);
    if (outcome.kind !== 'none') finished.outcomes[r.item.id] = outcome;
    if (isGraduated(outcome)) mastered.push(r.item.id);
  }
  saveBook(store, keys.book, book);
  const answered = result.results.filter((r) => r.chosen !== null).map((r) => r.item.id);
  trackProgress(answered, mastered, new Date(finished.finishedAt), mastered.length > 0 && !wrongIds(book).length);
  const record = { correct: result.correct, total: result.total, passScore: finished.passScore, at: finished.finishedAt, groups: finished.groups };
  writeJson(keys.history, [record, ...readHistory()].slice(0, 50));
  return celebrationLevel(scorePercent(result.correct, result.total), finished.passScore);
}

function trackProgress(ids, mastered, when, emptied = false) {
  progress = recordProgress(progress, { ids, mastered, day: dayKey(when), emptied });
  saveProgress(store, keys.progress, progress);
}

function startTimer() {
  stopTimer(); // 每次重繪作答畫面都會呼叫，先清掉舊的計時器
  const tick = () => {
    const left = Math.max(0, Math.round((session.endsAt - Date.now()) / 1000));
    extraEl.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    extraEl.className = `topbar-extra${left <= 60 ? ' urgent' : ''}`;
    if (left > 0) return true;
    stopTimer();
    alert('時間到了，先幫你交卷');
    finish(true);
    return false;
  };
  if (tick()) timerId = setInterval(tick, 1000);
}

function stopTimer() {
  clearInterval(timerId);
  timerId = null;
}

// ---------- 成績 ----------

function renderResult() {
  const finished = readJson(keys.result, null);
  if (!finished || !finished.items?.length) {
    setTitle('結果');
    app.innerHTML = '<p class="empty">沒有作答結果</p><div class="actionbar"><button class="btn primary" type="button" data-action="go" data-route="">回首頁</button></div>';
    return;
  }
  setTitle(finished.mode === 'exam' ? '考試成績' : '練習結果');
  const result = grade(finished.items, finished.answers);
  const pct = scorePercent(result.correct, result.total);
  const verdict = finished.mode === 'exam'
    ? (passed({ correct: result.correct, total: result.total, passScore: finished.passScore }) ? `<span class="verdict ok">及格（${normalizePassScore(finished.passScore)} 分）</span>` : `<span class="verdict fail">未及格（及格 ${normalizePassScore(finished.passScore)} 分）</span>`)
    : '';
  const wrongList = result.results.filter((r) => !r.isCorrect).map((r) => r.item.id);
  const minutes = Math.max(1, Math.round((finished.finishedAt - finished.startedAt) / 60000));
  const groupRows = Object.entries(result.byGroup)
    .sort(([a], [b]) => a - b)
    .map(([gid, s]) => {
      const name = bank.groups.find((g) => g.id === Number(gid))?.name ?? gid;
      return `<div class="bar-row"><span>${esc(name)}</span><span class="bar"><i style="width:${(s.correct / s.total) * 100}%"></i></span><span>${s.correct}/${s.total}</span></div>`;
    }).join('');

  const filters = { wrong: '答錯', all: '全部' };
  const shown = result.results.filter((r) => reviewFilter === 'all' || !r.isCorrect);
  app.innerHTML = `
    <div class="card score">
      <div class="big">${pct}<small> 分</small></div>
      <p>答對 ${result.correct} / ${result.total} 題・用時約 ${minutes} 分鐘</p>
      ${verdict}
      ${finished.mode === 'exam' ? examCheer(finished, result) : ''}
      ${bookNote(finished.outcomes)}
    </div>
    ${Object.keys(result.byGroup).length > 1 ? `<h2>各組答對率</h2><div class="card bar-list">${groupRows}</div>` : ''}
    <div class="segmented" role="group" aria-label="檢討篩選">
      ${Object.entries(filters).map(([k, v]) => `<button type="button" data-action="filter" data-value="${k}" aria-pressed="${reviewFilter === k}">${v}（${k === 'all' ? result.total : wrongList.length}）</button>`).join('')}
    </div>
    ${shown.length ? shown.map((r) => reviewCard(r.item, r.chosen)).join('') : '<p class="empty">全部答對，太棒了！</p>'}
    <div class="actionbar">
      <button class="btn" type="button" data-action="go" data-route="">回首頁</button>
      <button class="btn primary" type="button" data-action="retry-wrong" data-ids="${wrongList.join(',')}" ${wrongList.length ? '' : 'disabled'}>重練本次錯題</button>
    </div>`;
}

function examCheer(finished, result) {
  const current = { correct: result.correct, total: result.total, passScore: finished.passScore, at: finished.finishedAt, groups: finished.groups };
  const trend = examProgress(readHistory(), current);
  const lines = EXAM_CHEERS[trend.kind](trend, result.total - result.correct);
  return `<p class="cheer">${pick(lines, finished.finishedAt)}</p>`;
}

function bookNote(outcomes) {
  const kinds = Object.values(outcomes ?? {}).map((o) => o?.kind);
  const count = (...wanted) => kinds.filter((k) => wanted.includes(k)).length;
  const graduated = count('cleared', 'emptied');
  const correctInBook = graduated + count('closer');
  const wrong = count('added', 'again');
  const lines = [];
  // 清空之後同一場若又答錯，題目會再收進錯題本，所以整場都沒答錯才算清空
  if (count('emptied') && !wrong) lines.push(`錯題本清空了，裡面的題目都學會了 ${emoji('🎉')}`);
  else if (graduated) lines.push(`錯題本裡的題目這次答對 ${correctInBook} 題，其中 ${graduated} 題畢業了 ${emoji('🎓')}`);
  else if (correctInBook) lines.push(`錯題本裡的題目這次答對 ${correctInBook} 題，繼續答對就能移出`);
  if (wrong) lines.push(`答錯的 ${wrong} 題已收進錯題本，隨時可以重練`);
  return lines.length ? `<p class="book-note">${lines.join('<br>')}</p>` : '';
}

function reviewCard(item, chosen, { showStatus = true, extra = '' } = {}) {
  const opts = item.options.map((text, i) => {
    let cls = '';
    if (i === item.answer) cls = 'correct';
    else if (i === chosen) cls = 'wrong';
    return `<div class="option ${cls}"><span class="key">${KEYS[i]}</span><span>${esc(text)}</span></div>`;
  }).join('');
  const status = showStatus && (chosen === undefined || chosen === null) ? '<span class="tag">未作答</span>' : '';
  return `<div class="card review-item"><p class="q-text">${esc(item.question)} ${status}</p><div class="options">${opts}</div>${explanation(item)}${extra}</div>`;
}

function explanation(item) {
  return item.explanation ? `<p class="explain"><b>解析</b>${esc(item.explanation)}</p>` : '';
}

// ---------- 錯題本 ----------

function renderWrongBook() {
  setTitle('錯題本');
  const ids = wrongIds(book);
  if (!ids.length) {
    const mastered = progress.mastered.length;
    app.innerHTML = `<p class="empty">目前沒有錯題 🎉<br>${mastered ? `你已經學會 ${mastered} 題曾經答錯的題目` : '考試或練習答錯的題目會自動收進這裡'}</p>
      ${importExport(false)}
      <div class="actionbar"><button class="btn primary" type="button" data-action="go" data-route="exam-setup">去考試</button></div>`;
    return;
  }
  const cards = ids.map((id) => {
    const q = byId.get(id);
    const entry = book.items[id];
    const remain = DEFAULT_CLEAR_STREAK - entry.streak;
    const foot = `<div class="review-foot"><span>答錯 ${entry.wrongCount} 次・再連續答對 ${remain} 次移出</span>
      <button class="link-btn" type="button" data-action="remove-wrong" data-id="${id}">移除</button></div>`;
    return reviewCard(q, undefined, { showStatus: false, extra: foot });
  }).join('');
  app.innerHTML = `
    <p class="hint" style="margin:0 4px 12px">共 ${ids.length} 題。不論考試或練習，連續答對 ${DEFAULT_CLEAR_STREAK} 次就會自動移出，答錯則重新計算。</p>
    ${cards}
    ${importExport(true)}
    <div class="actionbar"><button class="btn primary" type="button" data-action="practice-wrong">練習全部錯題（${ids.length}）</button></div>`;
}

function importExport(hasItems) {
  return `<h2>備份</h2>
    <div class="card">
      <p class="hint" style="margin:0 0 10px">錯題只存在這個瀏覽器；換裝置前可以先匯出，再到新裝置匯入。</p>
      <div class="btn-row">
        ${hasItems ? '<button class="btn" type="button" data-action="export">匯出錯題</button>' : ''}
        <label class="btn">匯入錯題<input type="file" accept="application/json,.json" data-action="import" hidden></label>
        ${hasItems ? '<button class="btn danger" type="button" data-action="clear-wrong">清空錯題本</button>' : ''}
      </div>
    </div>`;
}

function exportBook() {
  const blob = new Blob([JSON.stringify({ ...book, exam: exam.id }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${exam.name}-錯題-${dayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importBook(file) {
  try {
    const parsed = JSON.parse(await file.text());
    const owner = fileExam(parsed);
    if (owner !== exam) return toast(owner ? `這是「${owner.name}」的錯題檔，請先切換到該考試再匯入` : '檔案格式不正確');
    const incoming = pruneBook(loadBook({ getItem: () => JSON.stringify(parsed) }, keys.book), new Set(byId.keys()));
    const count = Object.keys(incoming.items).length;
    if (!count) return toast('檔案中沒有可匯入的錯題');
    book = { ...book, items: { ...book.items, ...incoming.items } };
    saveBook(store, keys.book, book);
    toast(`已匯入 ${count} 題`);
    render();
  } catch {
    toast('檔案格式不正確');
  }
}

// ---------- 事件 ----------

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || el.tagName === 'INPUT') return;
  const { action, key } = el.dataset;
  switch (action) {
    case 'go': return go(el.dataset.route);
    case 'resume': return go('quiz');
    case 'switch-exam': return switchExam(el.dataset.exam);
    case 'groups-all': return updateSetting(key, []);
    case 'toggle-group': return toggleGroup(key, Number(el.dataset.group));
    case 'set': return updateSetting(key, Number(el.dataset.value));
    case 'step': {
      const { min, max, delta } = el.dataset;
      const shown = Number(el.parentElement.querySelector('input').value); // 畫面值可能已被題數上限截斷
      return updateSetting(key, clamp(shown + Number(delta), Number(min), Number(max)));
    }
    case 'start-exam': return startExam();
    case 'start-practice': return startPractice();
    case 'choose': return choose(Number(el.dataset.index));
    case 'prev': return move(-1);
    case 'next': return move(1);
    case 'jump': navOpen = false; session.index = Number(el.dataset.index); saveSession(); renderQuiz(); return window.scrollTo(0, 0);
    case 'nav': navOpen = !navOpen; return renderQuiz();
    case 'flag': return toggleFlag();
    case 'finish': return finish();
    case 'filter': reviewFilter = el.dataset.value; return renderResult();
    case 'retry-wrong': return startWrongPractice(el.dataset.ids.split(',').map(Number));
    case 'practice-wrong': return startWrongPractice(wrongIds(book));
    case 'remove-wrong':
      book = removeFromBook(book, Number(el.dataset.id));
      saveBook(store, keys.book, book);
      return renderWrongBook();
    case 'clear-wrong':
      if (!confirm('確定清空所有錯題？')) return;
      book = emptyBook();
      saveBook(store, keys.book, book);
      return renderWrongBook();
    case 'export': return exportBook();
    default: return undefined;
  }
}

function onChange(e) {
  const el = e.target;
  if (el.dataset.action === 'import' && el.files?.[0]) {
    const file = el.files[0];
    el.value = ''; // 讓同一個檔案可以再選一次
    return importBook(file);
  }
  const key = el.dataset.setting;
  if (!key) return;
  if (el.type === 'checkbox') return updateSetting(key, el.checked);
  const value = clamp(Math.round(Number(el.value) || 0), Number(el.min), Number(el.max));
  return updateSetting(key, value);
}

function onKey(e) {
  if (!location.hash.startsWith('#/quiz') || !session || e.target.tagName === 'INPUT') return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (navOpen) {
    if (e.key === 'Escape') { navOpen = false; renderQuiz(); }
    return;
  }
  const k = e.key.toUpperCase();
  const idx = k.length === 1 ? Math.max('1234'.indexOf(k), KEYS.indexOf(k)) : -1;
  if (idx >= 0) return choose(idx);
  if (e.key === 'ArrowRight' || e.key === 'Enter') {
    if (e.target.closest?.('button') && e.key === 'Enter') return undefined;
    return session.index === session.items.length - 1 ? finish() : move(1);
  }
  if (e.key === 'ArrowLeft') return move(-1);
  return undefined;
}

function toggleGroup(key, gid) {
  const current = settings[key];
  const next = current.includes(gid) ? current.filter((g) => g !== gid) : [...current, gid];
  updateSetting(key, next.length === bank.groups.length ? [] : next);
}

function toggleFlag() {
  const id = session.items[session.index].id;
  session.flagged = session.flagged.includes(id) ? session.flagged.filter((x) => x !== id) : [...session.flagged, id];
  saveSession();
  renderQuiz();
}

function updateSetting(key, value) {
  settings = { ...settings, [key]: value };
  writeJson(keys.settings, settings);
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}

// ---------- 工具 ----------

function answeredCount(s) {
  return s.items.filter((it) => s.answers[it.id] !== undefined).length;
}

function modeName(mode) {
  return { exam: '考試', practice: '練習', wrong: '錯題練習' }[mode] ?? '作答';
}

function normalizeSettings(saved) {
  const defaults = { ...DEFAULT_SETTINGS, ...exam.defaults };
  const out = { ...defaults };
  for (const [key, def] of Object.entries(defaults)) {
    const v = saved?.[key];
    if (Array.isArray(def) ? Array.isArray(v) && v.every(Number.isInteger) : typeof v === typeof def && (typeof v !== 'number' || Number.isFinite(v))) out[key] = v;
  }
  out.passScore = normalizePassScore(out.passScore, defaults.passScore);
  return out;
}

/** 成績或歷史紀錄沒存及格分數時（舊資料）以預設值判定 */
function passed(record) {
  return scorePercent(record.correct ?? 0, record.total ?? 0) >= normalizePassScore(record.passScore);
}

function readHistory() {
  return sanitizeHistory(readJson(keys.history, []));
}

function pick(lines, seed) {
  return lines[Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) % lines.length : 0];
}

function emoji(char) {
  return `<span aria-hidden="true">${char}</span>`;
}

function isGraduated(outcome) {
  return outcome.kind === 'cleared' || outcome.kind === 'emptied';
}

function validSession(s) {
  const ok = s && Array.isArray(s.items) && s.items.length > 0
    && s.answers && typeof s.answers === 'object'
    && Array.isArray(s.flagged)
    && Number.isInteger(s.index) && s.index >= 0 && s.index < s.items.length;
  return ok ? s : null;
}

function saveSession() {
  writeJson(keys.session, session);
}

function clearSession() {
  session = null;
  try { store?.removeItem(keys.session); } catch { /* 儲存被封鎖時忽略 */ }
}

function getStorage() {
  try {
    const s = window.localStorage;
    s.getItem(EXAM_KEY);
    return s;
  } catch {
    return null;
  }
}

function readJson(key, fallback) {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try { store?.setItem(key, JSON.stringify(value)); } catch { /* 儲存被封鎖時只保留記憶體狀態 */ }
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let toastTimer;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2200);
}
