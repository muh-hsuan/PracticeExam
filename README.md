# CoreLab 題庫練習

CoreLab 421 題題庫的線上練習網站，純靜態網頁，部署在 GitHub Pages，手機優先設計。

## 功能

- **考試模式**：選範圍（全部或指定組別）、題數與作答時間，隨機抽題、可打亂選項；可標記題目、用題號列表跳題，時間到自動交卷。交卷後顯示分數、各組答對率與逐題檢討。
- **練習模式**：依組別作答，每題選完立即顯示對錯。
- **錯題本**：考試與練習答錯的題目自動收錄；錯題練習時連續答對 2 次自動移出，答錯則重新計算。可手動移除、清空、匯出與匯入。
- 作答中途離開或重新整理，可從首頁「繼續作答」接著做。

作答紀錄只存在使用者自己的瀏覽器（localStorage），不會上傳。

## 本機預覽

`fetch` 無法讀取 `file://`，須用網頁伺服器開啟：

```bash
python -m http.server 8000
# 瀏覽 http://localhost:8000
```

## 更新題庫

原始 docx 不進版控。取得新版題庫後放在 repo 根目錄，執行：

```powershell
./scripts/verify.ps1
```

腳本會重新產生 `data/questions.json` 並執行全部測試。產生結果中若有 `answerMismatch` 欄位，代表原題庫答案的文字與選項不一致，需人工確認。

## 部署

GitHub repo → Settings → Pages → Source 選 `Deploy from a branch`，分支 `main`、資料夾 `/ (root)`。
