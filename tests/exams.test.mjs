import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXAMS, EXAM_KEY, findExam, storageKeys, fileExam } from '../src/exams.js';

test('CoreLab 沿用改版前的 key，既有的錯題與紀錄才讀得到', () => {
  assert.deepEqual(storageKeys(findExam('corelab')), {
    book: 'corelab.wrongBook',
    progress: 'corelab.progress',
    session: 'corelab.session',
    result: 'corelab.lastResult',
    settings: 'corelab.settings',
    history: 'corelab.history',
  });
});

test('各考試的 key 互不重疊且都以 corelab. 開頭', () => {
  const keys = [EXAM_KEY, ...EXAMS.flatMap((exam) => Object.values(storageKeys(exam)))];
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.every((k) => k.startsWith('corelab.')));
});

test('findExam 遇到不認得或損毀的考試代碼時用第一個考試', () => {
  assert.equal(findExam('xyz'), EXAMS[0]);
  assert.equal(findExam(null), EXAMS[0]);
});

test('fileExam 依匯出檔的 exam 欄位找所屬考試，沒有這個欄位的舊檔算 CoreLab', () => {
  assert.equal(fileExam({ version: 1, exam: 'ai', items: {} }).id, 'ai');
  assert.equal(fileExam({ version: 1, items: {} }).id, 'corelab');
});

test('fileExam 遇到不認得的考試代碼回傳 null', () => {
  assert.equal(fileExam({ version: 1, exam: 'xyz', items: {} }), null);
  assert.equal(fileExam({ version: 1, exam: 5, items: {} }), null);
});
