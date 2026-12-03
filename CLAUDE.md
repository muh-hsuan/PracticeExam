# CoreLab 題庫練習

純靜態網站（原生 ES module，無建置步驟），部署於 GitHub Pages。支援兩個考試：CoreLab（421 題）與 AI素養認證，首頁切換。

## 結構

- `index.html`、`style.css`、`app.js`：單頁介面，hash 路由（`#/exam-setup`、`#/practice-setup`、`#/quiz`、`#/result`、`#/wrong`）；路由不分考試，目前的考試存在 `corelab.exam`
- `src/exams.js`：考試清單（名稱、題庫路徑、預設及格分數）與各考試的 localStorage key、錯題匯出檔所屬考試的判斷
- `src/quiz-core.js`：抽題、洗牌、計分、錯題本、交卷進步判定、累計進度與首頁問候等純邏輯，不碰 DOM；亂數、時間、storage 與 key 由呼叫端注入。判斷規則只回傳種類代碼，文案表放在 `app.js`
- `src/celebrate.js`：考試交卷的慶祝效果（及格煙火、90 分彩花、滿分掌聲），只畫在不攔截點擊的 canvas 上
- `tools/build_questions.py`：CoreLab docx → `data/questions.json`，只用 Python 標準庫
- `tools/build_ai_questions.py`：AI素養認證考試筆記 PDF → `data/ai-literacy.json`，讀 PDF 需要 PyMuPDF（只有 `extract_rows` 用到，測試不需要）；PDF 裡只取四選一的模擬題，再合併 `tools/ai_python_supplement.json`
- `tools/ai_python_supplement.json`：人工撰寫的 Python 補充題（題號 1001 起），每題附 `code`，測試會實際執行來核對答案；這份是來源檔，可以手改
- `data/questions.json`、`data/ai-literacy.json`：由腳本產生，不手改
- `tests/`：`test_build_questions.py`、`test_build_ai_questions.py`、`test_ai_python_supplement.py`（unittest）；`quiz-core.test.mjs`（node:test，固定台北時區以驗證日期規則）、`exams.test.mjs`

## 驗證

一鍵入口：`./scripts/verify.ps1`（有 docx、PDF 時重產 JSON → Python 測試 → Node 測試含覆蓋率）。有 PDF 但沒裝 PyMuPDF 時會略過產生步驟。

## 約定

- 原始題庫 docx 與考試筆記 PDF 不進版控（`.gitignore` 已排除）
- localStorage key 以 `corelab.` 開頭，由 `storageKeys(exam)` 產生：CoreLab 沿用改版前的 key（`corelab.wrongBook` 等），其他考試加自己的前綴（AI素養認證是 `corelab.ai.`）。兩個考試的題號會重疊，錯題本、進度、設定、作答進度、成績與考試紀錄一律分開存
- 錯題本結構改版時調升 `BOOK_VERSION`，累計進度改版時調升 `PROGRESS_VERSION`。兩者分開存，版本不符時只會清掉自己那份
- 錯題匯出檔帶 `exam` 欄位，匯入時考試不符就拒絕；沒有這個欄位的舊檔視為 CoreLab 的
- 題目 `id` 等於原題庫題號，錯題本與累計進度以此對應；重轉題庫後找不到的 id 會被自動清除
- 題目可帶 `explanation`，有的話練習作答後與逐題檢討會顯示解析
- 日期一律用裝置當地日期（`dayKey`），不用 `toISOString`
- 介面以手機操作為主：主要按鈕放在底部固定動作列
- 鼓勵文案只在狀態改變時出現並帶具體數字，不用罪惡感催促；練習模式不放動畫與音效
