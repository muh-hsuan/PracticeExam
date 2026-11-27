# CoreLab 題庫練習

純靜態網站（原生 ES module，無建置步驟），部署於 GitHub Pages。

## 結構

- `index.html`、`style.css`、`app.js`：單頁介面，hash 路由（`#/exam-setup`、`#/practice-setup`、`#/quiz`、`#/result`、`#/wrong`）
- `src/quiz-core.js`：抽題、洗牌、計分、錯題本規則等純邏輯，不碰 DOM；亂數與 storage 由呼叫端注入
- `src/celebrate.js`：考試交卷的慶祝效果（及格煙火、90 分彩花、滿分掌聲），只畫在不攔截點擊的 canvas 上
- `tools/build_questions.py`：docx → `data/questions.json`，只用 Python 標準庫
- `data/questions.json`：由腳本產生，不手改
- `tests/`：`test_build_questions.py`（unittest）、`quiz-core.test.mjs`（node:test）

## 驗證

一鍵入口：`./scripts/verify.ps1`（有 docx 時重產 JSON → Python 測試 → Node 測試含覆蓋率）。

## 約定

- 原始題庫 docx 不進版控（`.gitignore` 已排除）
- localStorage key 以 `corelab.` 開頭；錯題本結構改版時調升 `BOOK_VERSION`
- 題目 `id` 等於原題庫題號，錯題本以此對應；重轉題庫後找不到的 id 會被自動清除
- 介面以手機操作為主：主要按鈕放在底部固定動作列
