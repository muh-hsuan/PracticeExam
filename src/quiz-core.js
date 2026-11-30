// 刷題的純邏輯：不碰 DOM，亂數與 storage 由呼叫端注入。

export const BOOK_KEY = 'corelab.wrongBook';
export const BOOK_VERSION = 1;
export const DEFAULT_CLEAR_STREAK = 2;
export const DEFAULT_PASS_SCORE = 80;
const GREAT_SCORE = 90;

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
  return raw.filter(validRecord).map(({ correct, total, at, passScore }) => ({
    correct,
    total,
    at,
    ...(normalizePassScore(passScore) === passScore && { passScore }),
  }));
}

function validRecord(r) {
  return Number.isInteger(r?.correct) && Number.isInteger(r.total)
    && r.total > 0 && r.correct >= 0 && r.correct <= r.total
    && Number.isFinite(r.at);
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
