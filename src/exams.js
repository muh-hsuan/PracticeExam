// 網站支援的考試與各自的儲存位置；不碰 DOM。
// CoreLab 是原本唯一的考試，沿用原本的 key 與沒有 exam 欄位的匯出檔，使用者既有的紀錄不必搬移。

export const EXAMS = [
  {
    id: 'corelab',
    name: 'CoreLab',
    data: 'data/questions.json',
    prefix: 'corelab.',
    defaults: { passScore: 80 },
  },
  {
    id: 'ai',
    name: 'AI素養認證',
    data: 'data/ai-literacy.json',
    prefix: 'corelab.ai.',
    defaults: { passScore: 70 },
    note: '題目取自考試筆記中的模擬題與 Python 補充題，不是官方題庫',
  },
];

export const EXAM_KEY = 'corelab.exam';

export function findExam(id) {
  return EXAMS.find((exam) => exam.id === id) ?? EXAMS[0];
}

/** 每個考試的題號各自從頭編起，錯題本與進度若共用 key，載入另一份題庫時會把對方的題目當成不存在而清掉 */
export function storageKeys(exam) {
  const p = exam.prefix;
  return {
    book: `${p}wrongBook`,
    progress: `${p}progress`,
    session: `${p}session`,
    result: `${p}lastResult`,
    settings: `${p}settings`,
    history: `${p}history`,
  };
}

/** 錯題匯出檔所屬的考試；兩份題庫的題號有重疊，匯入別的考試的檔案會把題目混在一起 */
export function fileExam(parsed) {
  const id = parsed?.exam ?? EXAMS[0].id;
  return EXAMS.find((exam) => exam.id === id) ?? null;
}
