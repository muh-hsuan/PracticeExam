# 一鍵驗證：有原始 docx、PDF 時先重新產生題庫 JSON，再跑題庫解析測試與核心邏輯測試；任一步失敗即停。
# 不用 'Stop'：PowerShell 5.1 會把原生程式寫到 stderr 的正常輸出（如 unittest 進度）當成錯誤中斷；成敗一律看 exit code
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$env:PYTHONIOENCODING = 'utf-8'

function Invoke-Step([string]$name, [scriptblock]$cmd) {
    Write-Host "==> $name"
    & $cmd
    if ($LASTEXITCODE -ne 0) { Write-Host "失敗：$name" -ForegroundColor Red; exit $LASTEXITCODE }
}

$docx = Get-ChildItem -Path $root -Filter '*.docx' -File | Select-Object -First 1
if ($docx) {
    Invoke-Step '產生 CoreLab 題庫 JSON' { python tools/build_questions.py $docx.FullName }
} else {
    Write-Host '==> 找不到題庫 docx，略過產生步驟，直接驗證現有 data/questions.json'
}

# 讀 PDF 需要 PyMuPDF；沒裝時只驗證現有的 JSON，不讓整個驗證失敗
$pdf = Get-ChildItem -Path $root -Filter '*.pdf' -File | Select-Object -First 1
if ($pdf) {
    python -c "import importlib.util, sys; sys.exit(0 if importlib.util.find_spec('pymupdf') else 1)"
    if ($LASTEXITCODE -eq 0) {
        Invoke-Step '產生 AI素養認證題庫 JSON' { python tools/build_ai_questions.py $pdf.FullName }
    } else {
        Write-Host '==> 找到考試筆記 PDF 但沒有安裝 PyMuPDF（pip install pymupdf），略過產生步驟' -ForegroundColor Yellow
    }
} else {
    Write-Host '==> 找不到考試筆記 PDF，略過產生步驟，直接驗證現有 data/ai-literacy.json'
}
Invoke-Step '題庫解析測試' { python -m unittest discover -s tests }
Invoke-Step '核心邏輯測試' { node --test --experimental-test-coverage tests/quiz-core.test.mjs tests/exams.test.mjs }
Write-Host '全部通過' -ForegroundColor Green
