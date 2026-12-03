import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  shuffle, pickQuestions, buildItems, grade,
  emptyBook, recordAnswer, answerOutcome, streakMilestone, removeFromBook, pruneBook, wrongIds,
  loadBook, saveBook,
  scorePercent, celebrationLevel, normalizePassScore, sanitizeHistory, examProgress,
  emptyProgress, loadProgress, saveProgress, pruneProgress, recordProgress,
  dayKey, activeDays, greetingKind,
} from '../src/quiz-core.js';

// 日期規則要在 UTC 以外的時區才測得出誤用 toISOString 的錯，固定在台北時區
process.env.TZ = 'Asia/Taipei';

const BOOK_KEY = 'test.wrongBook';
const PROGRESS_KEY = 'test.progress';

const q = (id, group = 1, answer = 0) => ({ id, group, question: `Q${id}`, options: ['a', 'b', 'c', 'd'], answer });
const BANK = [q(1, 1), q(2, 1), q(3, 2), q(4, 2), q(5, 3)];

function seeded(seed = 1) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

test('shuffle 保留所有元素且不改動原陣列', () => {
  const src = [1, 2, 3, 4, 5, 6];
  const out = shuffle(src, seeded(7));
  assert.deepEqual([...out].sort(), src);
  assert.deepEqual(src, [1, 2, 3, 4, 5, 6]);
});

test('pickQuestions 只從指定組別抽題', () => {
  const picked = pickQuestions(BANK, { groups: [2], count: 10 }, seeded());
  assert.deepEqual(picked.map((x) => x.id).sort(), [3, 4]);
});

test('pickQuestions 題數超過範圍時取範圍內全部', () => {
  assert.equal(pickQuestions(BANK, { groups: [1, 2, 3], count: 99 }, seeded()).length, 5);
});

test('pickQuestions 題數小於範圍時只取指定數量且不重複', () => {
  const ids = pickQuestions(BANK, { groups: [1, 2, 3], count: 3 }, seeded()).map((x) => x.id);
  assert.equal(new Set(ids).size, 3);
});

test('pickQuestions 未指定組別時視為全部', () => {
  assert.equal(pickQuestions(BANK, { count: 99 }, seeded()).length, 5);
});

test('pickQuestions 可限定題目 id（錯題練習）', () => {
  const ids = pickQuestions(BANK, { ids: [2, 5], count: 99 }, seeded()).map((x) => x.id).sort();
  assert.deepEqual(ids, [2, 5]);
});

test('buildItems 打亂選項後正解仍指向原本的答案文字', () => {
  const bank = [{ id: 9, group: 1, question: 'Q', options: ['w', 'x', 'y', 'z'], answer: 2 }];
  for (let s = 1; s < 20; s++) {
    const [item] = buildItems(bank, { shuffleOptions: true }, seeded(s));
    assert.equal(item.options[item.answer], 'y');
  }
});

test('buildItems 不打亂選項時維持原順序', () => {
  const [item] = buildItems([q(1, 1, 3)], { shuffleOptions: false }, seeded());
  assert.deepEqual(item.options, ['a', 'b', 'c', 'd']);
  assert.equal(item.answer, 3);
});

test('buildItems 帶上題目的解析，沒有解析的題目不加這個欄位', () => {
  const [withNote, plain] = buildItems([{ ...q(1), explanation: '因為' }, q(2)], { shuffleOptions: true }, seeded());
  assert.equal(withNote.explanation, '因為');
  assert.equal('explanation' in plain, false);
});

test('grade 未作答視為答錯並計入各組統計', () => {
  const items = buildItems([q(1, 1, 0), q(2, 1, 1), q(3, 2, 2)], { shuffleOptions: false }, seeded());
  const r = grade(items, { 1: 0, 3: 1 });
  assert.equal(r.correct, 1);
  assert.equal(r.total, 3);
  assert.deepEqual(r.byGroup, { 1: { correct: 1, total: 2 }, 2: { correct: 0, total: 1 } });
  assert.deepEqual(r.results.map((x) => x.isCorrect), [true, false, false]);
  assert.equal(r.results[1].chosen, null);
});

test('答錯加入錯題本', () => {
  const book = recordAnswer(emptyBook(), 7, false, 1000);
  assert.deepEqual(wrongIds(book), [7]);
  assert.equal(book.items[7].wrongCount, 1);
});

test('不在錯題本的題目答對不會加入', () => {
  assert.deepEqual(wrongIds(recordAnswer(emptyBook(), 7, true)), []);
});

test('錯題連續答對未達門檻仍保留', () => {
  let book = recordAnswer(emptyBook(), 7, false);
  book = recordAnswer(book, 7, true, 0, 2);
  assert.deepEqual(wrongIds(book), [7]);
  assert.equal(book.items[7].streak, 1);
});

test('錯題連續答對達門檻時移出', () => {
  let book = recordAnswer(emptyBook(), 7, false);
  book = recordAnswer(book, 7, true, 0, 2);
  book = recordAnswer(book, 7, true, 0, 2);
  assert.deepEqual(wrongIds(book), []);
});

test('錯題答對後再答錯，連對次數歸零', () => {
  let book = recordAnswer(emptyBook(), 7, false);
  book = recordAnswer(book, 7, true, 0, 2);
  book = recordAnswer(book, 7, false);
  book = recordAnswer(book, 7, true, 0, 2);
  assert.deepEqual(wrongIds(book), [7]);
  assert.equal(book.items[7].wrongCount, 2);
});

test('依作答前後的錯題本判斷這題是收進、仍答錯、差一次、畢業或清空', () => {
  const once = recordAnswer(emptyBook(), 7, false);
  const twoInBook = recordAnswer(recordAnswer(once, 8, false), 7, true);
  const lastOne = recordAnswer(once, 7, true);
  const cases = [
    ['不在錯題本又答對', emptyBook(), true, { kind: 'none', remain: 0 }],
    ['第一次答錯', emptyBook(), false, { kind: 'added', remain: 2 }],
    ['錯題又答錯', once, false, { kind: 'again', remain: 2 }],
    ['錯題答對一次', once, true, { kind: 'closer', remain: 1 }],
    ['錯題再答對而移出', twoInBook, true, { kind: 'cleared', remain: 0 }],
    ['移出的是最後一題', lastOne, true, { kind: 'emptied', remain: 0 }],
  ];
  for (const [name, before, isCorrect, expected] of cases) {
    assert.deepEqual(answerOutcome(before, recordAnswer(before, 7, isCorrect), 7), expected, name);
  }
});

test('連續答對 5 題與之後每 10 題是里程碑', () => {
  assert.deepEqual([0, 4, 5, 6, 9, 10, 11, 19, 20, 30].filter(streakMilestone), [5, 10, 20, 30]);
});

test('recordAnswer 不改動傳入的錯題本', () => {
  const book = emptyBook();
  recordAnswer(book, 1, false);
  assert.deepEqual(book.items, {});
});

test('removeFromBook 手動移除單題', () => {
  const book = removeFromBook(recordAnswer(recordAnswer(emptyBook(), 1, false), 2, false), 1);
  assert.deepEqual(wrongIds(book), [2]);
});

test('pruneBook 移除題庫中已不存在的題目', () => {
  const book = recordAnswer(recordAnswer(emptyBook(), 1, false), 999, false);
  assert.deepEqual(wrongIds(pruneBook(book, new Set([1, 2]))), [1]);
});

test('wrongIds 依最近答錯時間由新到舊', () => {
  let book = recordAnswer(emptyBook(), 1, false, 100);
  book = recordAnswer(book, 2, false, 300);
  book = recordAnswer(book, 3, false, 200);
  assert.deepEqual(wrongIds(book), [2, 3, 1]);
});

test('loadBook 讀回 saveBook 存入的內容', () => {
  const storage = memoryStorage();
  saveBook(storage, BOOK_KEY, recordAnswer(emptyBook(), 5, false));
  assert.deepEqual(wrongIds(loadBook(storage, BOOK_KEY)), [5]);
});

test('loadBook 只讀指定 key 的錯題本，各考試的錯題本互不影響', () => {
  const storage = memoryStorage();
  saveBook(storage, BOOK_KEY, recordAnswer(emptyBook(), 5, false));
  assert.deepEqual(loadBook(storage, 'test.other'), emptyBook());
});

test('loadBook 遇到損毀資料回傳空錯題本', () => {
  assert.deepEqual(loadBook(memoryStorage({ [BOOK_KEY]: '{壞掉' }), BOOK_KEY), emptyBook());
});

test('loadBook 遇到版本不符的資料回傳空錯題本', () => {
  assert.deepEqual(loadBook(memoryStorage({ [BOOK_KEY]: '{"version":99,"items":{"1":{}}}' }), BOOK_KEY), emptyBook());
});

test('loadBook 丟棄欄位不是有限數字的錯題（匯入檔可能被竄改）', () => {
  const raw = JSON.stringify({
    version: 1,
    items: {
      1: { wrongCount: 1, streak: 0, lastWrongAt: 5 },
      2: null,
      3: { wrongCount: '<img src=x onerror=alert(1)>', streak: 0, lastWrongAt: 5 },
      4: { wrongCount: 1, streak: '1', lastWrongAt: 5 },
      x: { wrongCount: 1, streak: 0, lastWrongAt: 5 },
    },
  });
  assert.deepEqual(wrongIds(loadBook(memoryStorage({ [BOOK_KEY]: raw }), BOOK_KEY)), [1]);
});

test('loadBook 只保留錯題的已知欄位', () => {
  const raw = JSON.stringify({ version: 1, items: { 1: { wrongCount: 1, streak: 0, lastWrongAt: 5, html: '<b>' } } });
  assert.deepEqual(loadBook(memoryStorage({ [BOOK_KEY]: raw }), BOOK_KEY).items[1], { wrongCount: 1, streak: 0, lastWrongAt: 5 });
});

test('loadBook 在 storage 為 null 時回傳空錯題本', () => {
  assert.deepEqual(loadBook(null, BOOK_KEY), emptyBook());
});

test('loadBook 與 saveBook 在 storage 丟例外時不中斷', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(loadBook(broken, BOOK_KEY), emptyBook());
  assert.equal(saveBook(broken, BOOK_KEY, emptyBook()), false);
});

test('scorePercent 四捨五入為 0～100 的整數，沒有題目時為 0', () => {
  assert.equal(scorePercent(2, 3), 67);
  assert.equal(scorePercent(0, 0), 0);
});

test('celebrationLevel 依分數逐級提升，邊界值含等於', () => {
  const cases = [[79, 'none'], [80, 'pass'], [89, 'pass'], [90, 'great'], [99, 'great'], [100, 'perfect']];
  for (const [score, level] of cases) assert.equal(celebrationLevel(score, 80), level, `score ${score}`);
});

test('celebrationLevel 未及格時即使 90 分以上也不慶祝', () => {
  assert.equal(celebrationLevel(92, 95), 'none');
});

test('normalizePassScore 超出範圍或非數字時回到預設值', () => {
  assert.equal(normalizePassScore(60), 60);
  for (const bad of [-1, 101, 80.5, '80', undefined]) assert.equal(normalizePassScore(bad), 80, String(bad));
});

test('normalizePassScore 不合法時改用呼叫端給的預設值（各考試的及格分數不同）', () => {
  assert.equal(normalizePassScore(101, 70), 70);
  assert.equal(normalizePassScore(60, 70), 60);
});

test('考試紀錄不是陣列時視為沒有紀錄', () => {
  for (const raw of [null, {}, 'x', 42]) assert.deepEqual(sanitizeHistory(raw), [], String(raw));
});

test('考試紀錄丟掉計分不合法的紀錄，沒存及格分數或範圍的舊紀錄照留', () => {
  const raw = [
    { correct: 30, total: 50, at: 2 },
    { correct: 5, total: 0, at: 1 },
    { correct: 51, total: 50, at: 1 },
    { correct: '40', total: 50, at: 1 },
    { correct: 40, total: 50 },
    null,
  ];
  assert.deepEqual(sanitizeHistory(raw), [{ correct: 30, total: 50, at: 2 }]);
});

test('考試紀錄只保留已知欄位，不合法的及格分數與範圍會拿掉', () => {
  const raw = [
    { correct: 40, total: 50, passScore: 70, at: 3, groups: [2, 1], note: '<b>' },
    { correct: 30, total: 50, passScore: 'x', at: 1, groups: ['x'] },
  ];
  assert.deepEqual(sanitizeHistory(raw), [
    { correct: 40, total: 50, passScore: 70, at: 3, groups: [2, 1] },
    { correct: 30, total: 50, at: 1 },
  ]);
});

/** 一筆滿分 100 的考試紀錄，分數就是答對題數 */
const rec = (score, at, extra = {}) => ({ correct: score, total: 100, at, ...extra });

test('及格時依序判定滿分、第一次及格、新高、比上次進步、持平', () => {
  const before = [rec(70, 2), rec(86, 1)];
  const cases = [
    ['第一次考就滿分', [], rec(100, 9), 'perfect'],
    ['之前都沒及格', [rec(70, 1)], rec(85, 9), 'firstPass'],
    ['超過之前最佳', before, rec(90, 9), 'best'],
    ['追平之前最佳不算新高', before, rec(86, 9), 'up'],
    ['比上次低但仍及格', [rec(90, 2), rec(95, 1)], rec(85, 9), 'steady'],
  ];
  for (const [name, history, current, kind] of cases) assert.equal(examProgress(history, current).kind, kind, name);
});

test('沒及格時差 10 分以內算差一點，否則看有沒有比上次進步', () => {
  const cases = [
    ['差 10 分', [rec(60, 1)], rec(70, 9), 'closeFail'],
    ['差 10 分但比上次退步', [rec(75, 1)], rec(70, 9), 'closeFail'],
    ['差 11 分但比上次進步', [rec(60, 1)], rec(69, 9), 'upFail'],
    ['差 11 分且沒進步', [rec(69, 1)], rec(69, 9), 'fail'],
  ];
  for (const [name, history, current, kind] of cases) assert.equal(examProgress(history, current).kind, kind, name);
});

test('之前有沒有及格過依每筆紀錄自己的及格分數判斷，沒存及格分數的舊紀錄以 80 計', () => {
  assert.equal(examProgress([rec(70, 1, { passScore: 60 })], rec(85, 9)).kind, 'best');
  assert.equal(examProgress([rec(75, 1)], rec(85, 9)).kind, 'firstPass');
});

test('只跟比這次早、範圍相同的紀錄比較，沒存範圍的舊紀錄視為同範圍', () => {
  const current = rec(85, 9, { groups: [1, 3] });
  const history = [rec(100, 10, { groups: [1, 3] }), current, rec(99, 5, { groups: [2] }), rec(80, 4, { groups: [3, 1] }), rec(60, 3)];
  assert.deepEqual(examProgress(history, current), { kind: 'best', score: 85, delta: 5, prevBest: 80, gap: 0, isFirst: false });
  assert.equal(examProgress([rec(99, 5, { groups: [2] })], current).isFirst, true);
});

test('日期鍵用裝置當地日期，午夜過後就算新的一天', () => {
  assert.equal(new Date(2026, 0, 1).getTimezoneOffset(), -480, '時區沒有生效，測不出誤用 UTC 的寫法');
  assert.equal(dayKey(new Date(2026, 11, 1, 0, 5)), '2026-12-01');
});

test('近 7 天練習天數含今天往回算 7 天，跨年也正確，不算未來的日期', () => {
  const days = { '2027-01-03': 2, '2026-12-28': 1, '2026-12-27': 5, '2027-01-05': 1 };
  assert.equal(activeDays(days, '2027-01-03'), 2);
});

test('累計作答照實累加，做過與已學會以題號去重', () => {
  let p = emptyProgress('2026-12-01');
  p = recordProgress(p, { ids: [1, 2], mastered: [2], day: '2026-12-01' });
  p = recordProgress(p, { ids: [2, 3], mastered: [2], day: '2026-12-02' });
  const { answered, seen, mastered, days } = p;
  assert.deepEqual({ answered, seen, mastered, days }, {
    answered: 4, seen: [1, 2, 3], mastered: [2], days: { '2026-12-01': 2, '2026-12-02': 2 },
  });
});

test('錯題本因學會而清空時記下當天，之後的作答不會改掉', () => {
  let p = recordProgress(emptyProgress('2026-12-01'), { ids: [1], mastered: [1], day: '2026-12-01', emptied: true });
  p = recordProgress(p, { ids: [2], day: '2026-12-02' });
  assert.equal(p.clearedOn, '2026-12-01');
});

test('每日作答紀錄只留最近 400 天', () => {
  const days = {};
  for (let i = 0; i < 400; i++) days[dayKey(new Date(2025, 0, 1 + i))] = 1;
  const p = recordProgress({ ...emptyProgress('2025-01-01'), days }, { ids: [1], day: '2026-12-01' });
  assert.equal(Object.keys(p.days).length, 400);
  assert.equal(p.days['2025-01-01'], undefined);
  assert.equal(p.days['2026-12-01'], 1);
});

test('累計進度讀回存入的內容', () => {
  const storage = memoryStorage();
  const p = recordProgress(emptyProgress('2026-12-01'), { ids: [3], mastered: [3], day: '2026-12-01', emptied: true });
  saveProgress(storage, PROGRESS_KEY, p);
  assert.deepEqual(loadProgress(storage, PROGRESS_KEY, '2026-12-02'), p);
});

test('累計進度損毀、版本不符或儲存被封鎖時從空的開始', () => {
  const today = '2026-12-01';
  const broken = { getItem() { throw new Error('denied'); } };
  const cases = [null, broken, memoryStorage({ [PROGRESS_KEY]: '{壞掉' }), memoryStorage({ [PROGRESS_KEY]: '{"version":99,"answered":5,"seen":[1]}' })];
  for (const storage of cases) assert.deepEqual(loadProgress(storage, PROGRESS_KEY, today), emptyProgress(today));
});

test('累計進度只留合法的欄位與題號', () => {
  const raw = JSON.stringify({
    version: 1, since: 20261130, answered: 5, seen: [1, 1, 'x', 2], mastered: [2, null],
    days: { '2026-11-30': 5, bad: 1, '2026-12-01': -1 }, clearedOn: 'x', html: '<b>',
  });
  assert.deepEqual(loadProgress(memoryStorage({ [PROGRESS_KEY]: raw }), PROGRESS_KEY, '2026-12-01'), {
    version: 1, since: '2026-12-01', answered: 5, seen: [1, 2], mastered: [2], days: { '2026-11-30': 5 }, clearedOn: null,
  });
});

test('題庫重轉後清掉進度裡已不存在的題號', () => {
  const p = { ...emptyProgress('2026-12-01'), seen: [1, 999], mastered: [999] };
  const { seen, mastered } = pruneProgress(p, new Set([1, 2]));
  assert.deepEqual({ seen, mastered }, { seen: [1], mastered: [] });
});

test('首頁問候依序看今天是否清空錯題本、今天有沒有作答、是否深夜、是否第一次使用', () => {
  const base = { todayCount: 0, wrongCount: 3, clearedToday: false, answered: 50, examCount: 1, hour: 14 };
  const cases = [
    [{ todayCount: 5 }, 'today'],
    [{ todayCount: 5, hour: 23 }, 'todayLate'],
    [{ todayCount: 5, hour: 4 }, 'todayLate'],
    [{ todayCount: 5, hour: 5 }, 'today'],
    [{ clearedToday: true, wrongCount: 0, todayCount: 5, hour: 23 }, 'cleared'],
    [{ clearedToday: true, wrongCount: 1, todayCount: 5 }, 'today'],
    [{ hour: 0 }, 'late'],
    [{ hour: 22 }, 'daily'],
    [{ wrongCount: 0, answered: 0, examCount: 0 }, 'welcome'],
    [{ wrongCount: 0, answered: 0, examCount: 0, hour: 23 }, 'late'],
    [{}, 'daily'],
  ];
  for (const [over, kind] of cases) assert.equal(greetingKind({ ...base, ...over }), kind, JSON.stringify(over));
});
