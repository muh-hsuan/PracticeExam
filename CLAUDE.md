# CoreLab 題庫練習

純靜態網站（原生 ES module，無建置步驟），部署於 GitHub Pages。

## 結構

- `index.html`、`style.css`、`app.js`：單頁介面，hash 路由（`#/exam-setup`、`#/practice-setup`、`#/quiz`、`#/result`、`#/wrong`）
- `src/quiz-core.js`：抽題、洗牌、計分、錯題本、交卷進步判定、累計進度與首頁問候等純邏輯，不碰 DOM；亂數、時間與 storage 由呼叫端注入。判斷規則只回傳種類代碼，文案表放在 `app.js`
- `src/celebrate.js`：考試交卷的慶祝效果（及格煙火、90 分彩花、滿分掌聲），只畫在不攔截點擊的 canvas 上
- `tools/build_questions.py`：docx → `data/questions.json`，只用 Python 標準庫
- `data/questions.json`：由腳本產生，不手改
- `tests/`：`test_build_questions.py`（unittest）、`quiz-core.test.mjs`（node:test，固定台北時區以驗證日期規則）

## 驗證

一鍵入口：`./scripts/verify.ps1`（有 docx 時重產 JSON → Python 測試 → Node 測試含覆蓋率）。

## 約定

- 原始題庫 docx 不進版控（`.gitignore` 已排除）
- localStorage key 以 `corelab.` 開頭；錯題本結構改版時調升 `BOOK_VERSION`，累計進度（`corelab.progress`）改版時調升 `PROGRESS_VERSION`。兩者分開存，版本不符時只會清掉自己那份
- 題目 `id` 等於原題庫題號，錯題本與累計進度以此對應；重轉題庫後找不到的 id 會被自動清除
- 日期一律用裝置當地日期（`dayKey`），不用 `toISOString`
- 介面以手機操作為主：主要按鈕放在底部固定動作列
- 鼓勵文案只在狀態改變時出現並帶具體數字，不用罪惡感催促；練習模式不放動畫與音效
