// 刷題的純邏輯：不碰 DOM，亂數與 storage 由呼叫端注入。

export const BOOK_KEY = 'corelab.wrongBook';
export const BOOK_VERSION = 1;
export const DEFAULT_CLEAR_STREAK = 2;
export const DEFAULT_PASS_SCORE = 80;
const GREAT_SCORE = 90;
// 離及格的差距在這以內算「差一點」；以百分制計，50 題約 5 題
const CLOSE_GAP = 10;
// 練習時連續答對的里程碑：先在 STREAK_FIRST 題，之後每 STREAK_EVERY 題
const STREAK_FIRST = 5;
const STREAK_EVERY = 10;

export const PROGRESS_KEY = 'corelab.progress';
export const PROGRESS_VERSION = 1;
export const RECENT_DAYS = 7;
const KEEP_DAYS = 400;
// 深夜是 LATE_FROM 點起到隔天 LATE_UNTIL 點前
const LATE_FROM = 23;
const LATE_UNTIL = 5;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function pickQuestions(bank, { groups, ids, count } = {}, rand = Math.random) {
  const groupSet = groups && groups.length ? new Set(groups) : null;
  const idSet = ids ? new Set(ids) : null;
  const pool = bank.filter((q) => (!groupSet || groupSet.has(q.group)) && (!idSet || idSet.has(q.id)));
  const n = Math.max(0, Math.min(count ?? pool.length, pool.length));
  return shuffle(pool, rand).slice(0, n);
}

export function shuffle(arr, rand = Math.random) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function buildItems(questions, { shuffleOptions = true } = {}, rand = Math.random) {
  return questions.map((q) => {
    const order = q.options.map((_, i) => i);
    const shown = shuffleOptions ? shuffle(order, rand) : order;
    return {
      id: q.id,
      group: q.group,
      question: q.question,
      options: shown.map((i) => q.options[i]),
      answer: shown.indexOf(q.answer),
    };
  });
}

/** answers：{ [題目 id]: 選項索引 }；未作答視為答錯。 */
export function grade(items, answers) {
  const byGroup = {};
  const results = items.map((item) => {
    const chosen = answers[item.id] ?? null;
    const isCorrect = chosen === item.answer;
    const g = (byGroup[item.group] ??= { correct: 0, total: 0 });
    g.total += 1;
    if (isCorrect) g.correct += 1;
    return { item, chosen, isCorrect };
  });
  return { correct: results.filter((r) => r.isCorrect).length, total: items.length, byGroup, results };
}

export function scorePercent(correct, total) {
  return total ? Math.round((correct / total) * 100) : 0;
}

/** 及格才慶祝；90 分、100 分再往上加碼。及格分數設得比 90 高時，未及格的高分也不慶祝。 */
export function celebrationLevel(score, passScore) {
  if (score < passScore) return 'none';
  if (score >= 100) return 'perfect';
  if (score >= GREAT_SCORE) return 'great';
  return 'pass';
}

export function normalizePassScore(value) {
  return Number.isInteger(value) && value >= 0 && value <= 100 ? value : DEFAULT_PASS_SCORE;
}

/** 考試紀錄存在 localStorage，可能損毀或是沒存及格分數的舊格式；只留計分欄位合法的紀錄與已知欄位。 */
export function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(validRecord).map(({ correct, total, at, passScore, groups }) => ({
    correct,
    total,
    at,
    ...(normalizePassScore(passScore) === passScore && { passScore }),
    ...(Array.isArray(groups) && groups.every(Number.isInteger) && { groups }),
  }));
}

function validRecord(r) {
  return Number.isInteger(r?.correct) && Number.isInteger(r.total)
    && r.total > 0 && r.correct >= 0 && r.correct <= r.total
    && Number.isFinite(r.at);
}

/**
 * 交卷後跟自己比：只看比這次早、範圍相同的考試紀錄。
 * 及格依序判定滿分、第一次及格、新高、比上次進步、持平；沒及格依序判定差一點、比上次進步、其他。
 */
export function examProgress(history, current) {
  const earlier = history.filter((r) => r.at < current.at && sameScope(r.groups, current.groups));
  const score = scorePercent(current.correct, current.total);
  const last = earlier.reduce((a, r) => (!a || r.at > a.at ? r : a), null);
  const facts = {
    score,
    delta: last ? score - scorePercent(last.correct, last.total) : null,
    prevBest: earlier.length ? Math.max(...earlier.map((r) => scorePercent(r.correct, r.total))) : null,
    gap: Math.max(0, normalizePassScore(current.passScore) - score),
    isFirst: !earlier.length,
  };
  const everPassed = earlier.some((r) => scorePercent(r.correct, r.total) >= normalizePassScore(r.passScore));
  return { kind: progressKind(facts, everPassed), ...facts };
}

/** 範圍是組別清單，空陣列代表全部；舊紀錄沒存範圍時視為相同 */
function sameScope(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return true;
  const key = (groups) => [...groups].sort((x, y) => x - y).join();
  return key(a) === key(b);
}

function progressKind({ score, delta, prevBest, gap }, everPassed) {
  if (gap > CLOSE_GAP) return delta > 0 ? 'upFail' : 'fail';
  if (gap > 0) return 'closeFail';
  if (score >= 100) return 'perfect';
  if (!everPassed) return 'firstPass';
  if (score > prevBest) return 'best';
  return delta > 0 ? 'up' : 'steady';
}

export function emptyBook() {
  return { version: BOOK_VERSION, items: {} };
}

/** 答錯加入並重置連對；已在錯題本的題目連續答對達 clearStreak 次即移出。 */
export function recordAnswer(book, id, isCorrect, now = Date.now(), clearStreak = DEFAULT_CLEAR_STREAK) {
  const items = { ...book.items };
  const entry = items[id];
  if (!isCorrect) {
    items[id] = { wrongCount: (entry?.wrongCount ?? 0) + 1, streak: 0, lastWrongAt: now };
  } else if (entry) {
    const streak = entry.streak + 1;
    if (streak >= clearStreak) delete items[id];
    else items[id] = { ...entry, streak };
  }
  return { ...book, items };
}

/** 比對同一題作答前後的錯題本，得知這次作答讓錯題本怎麼變；手動移除與清空不經過這裡，不算學會。 */
export function answerOutcome(before, after, id, clearStreak = DEFAULT_CLEAR_STREAK) {
  const was = before.items[id];
  const now = after.items[id];
  if (!was && !now) return { kind: 'none', remain: 0 };
  if (!now) return { kind: Object.keys(after.items).length ? 'cleared' : 'emptied', remain: 0 };
  const remain = clearStreak - now.streak;
  if (!was) return { kind: 'added', remain };
  return { kind: now.streak > was.streak ? 'closer' : 'again', remain };
}

export function streakMilestone(run) {
  return run === STREAK_FIRST || (run > 0 && run % STREAK_EVERY === 0);
}

export function removeFromBook(book, id) {
  const items = { ...book.items };
  delete items[id];
  return { ...book, items };
}

export function pruneBook(book, validIds) {
  const items = Object.fromEntries(Object.entries(book.items).filter(([id]) => validIds.has(Number(id))));
  return { ...book, items };
}

export function wrongIds(book) {
  return Object.entries(book.items)
    .sort(([, a], [, b]) => b.lastWrongAt - a.lastWrongAt)
    .map(([id]) => Number(id));
}

/** 錯題本也會來自使用者匯入的檔案，逐筆驗證後只留已知的數字欄位，避免壞資料讓畫面崩潰或被當成 HTML 插入。 */
export function loadBook(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(BOOK_KEY));
    if (parsed?.version === BOOK_VERSION && parsed.items && typeof parsed.items === 'object') {
      return { version: BOOK_VERSION, items: sanitizeItems(parsed.items) };
    }
  } catch {
    // 無痕模式、儲存被封鎖或資料損毀：從空的錯題本開始
  }
  return emptyBook();
}

function sanitizeItems(items) {
  const out = {};
  for (const [id, e] of Object.entries(items)) {
    if (!/^\d+$/.test(id) || !e) continue;
    const { wrongCount, streak, lastWrongAt } = e;
    if ([wrongCount, streak, lastWrongAt].every(Number.isFinite)) out[id] = { wrongCount, streak, lastWrongAt };
  }
  return out;
}

export function saveBook(storage, book) {
  try {
    storage.setItem(BOOK_KEY, JSON.stringify(book));
    return true;
  } catch {
    return false;
  }
}

export function emptyProgress(day) {
  return { version: PROGRESS_VERSION, since: day, answered: 0, seen: [], mastered: [], days: {}, clearedOn: null };
}

export function loadProgress(storage, today) {
  try {
    const parsed = JSON.parse(storage.getItem(PROGRESS_KEY));
    if (parsed?.version === PROGRESS_VERSION) return sanitizeProgress(parsed, today);
  } catch {
    // 無痕模式、儲存被封鎖或資料損毀：從今天開始重新累計
  }
  return emptyProgress(today);
}

function sanitizeProgress(p, today) {
  return {
    version: PROGRESS_VERSION,
    since: DAY_KEY.test(p.since) ? p.since : today,
    answered: Number.isInteger(p.answered) && p.answered >= 0 ? p.answered : 0,
    seen: idList(p.seen),
    mastered: idList(p.mastered),
    days: Object.fromEntries(Object.entries(p.days ?? {}).filter(([k, n]) => DAY_KEY.test(k) && Number.isInteger(n) && n > 0)),
    clearedOn: DAY_KEY.test(p.clearedOn) ? p.clearedOn : null,
  };
}

function idList(list) {
  return Array.isArray(list) ? [...new Set(list.filter(Number.isInteger))] : [];
}

export function saveProgress(storage, progress) {
  try {
    storage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function pruneProgress(progress, validIds) {
  const keep = (ids) => ids.filter((id) => validIds.has(id));
  return { ...progress, seen: keep(progress.seen), mastered: keep(progress.mastered) };
}

/**
 * ids 是這次作答的題目，重複作答照實累計；mastered 是這次從錯題本畢業的題目；emptied 表示錯題本因此清空。
 * 做過與已學會以題號去重，已學會不會扣回。
 */
export function recordProgress(progress, { ids, mastered = [], day, emptied = false }) {
  const days = { ...progress.days };
  if (ids.length) days[day] = (days[day] ?? 0) + ids.length;
  return {
    ...progress,
    answered: progress.answered + ids.length,
    seen: union(progress.seen, ids),
    mastered: union(progress.mastered, mastered),
    days: latestDays(days),
    clearedOn: emptied ? day : progress.clearedOn,
  };
}

function union(a, b) {
  return [...new Set([...a, ...b])];
}

function latestDays(days) {
  const keep = Object.keys(days).sort().slice(-KEEP_DAYS);
  return Object.fromEntries(keep.map((k) => [k, days[k]]));
}

/** 日期鍵用裝置當地日期：toISOString 是 UTC，台灣早上 8 點前會算成前一天 */
export function dayKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 含今天在內、最近 span 天裡有作答的天數；不算連續天數，中斷一天也不會歸零 */
export function activeDays(days, today, span = RECENT_DAYS) {
  const end = dayNumber(today);
  return Object.keys(days).filter((k) => {
    const ago = end - dayNumber(k);
    return ago >= 0 && ago < span;
  }).length;
}

function dayNumber(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

/**
 * 首頁問候：今天把錯題本清空 > 今天有作答 > 深夜 > 第一次使用 > 平常。
 * 清空只在當天說，之後錯題本一直是空的也不每天重複同一句。
 */
export function greetingKind({ todayCount, wrongCount, clearedToday, answered, examCount, hour }) {
  if (clearedToday && wrongCount === 0) return 'cleared';
  const late = hour >= LATE_FROM || hour < LATE_UNTIL;
  if (todayCount > 0) return late ? 'todayLate' : 'today';
  if (late) return 'late';
  if (answered === 0 && examCount === 0 && wrongCount === 0) return 'welcome';
  return 'daily';
}
