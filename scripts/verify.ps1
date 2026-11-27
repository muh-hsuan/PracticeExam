# 一鍵驗證：有原始 docx 時先重新產生題庫 JSON，再跑題庫解析測試與核心邏輯測試；任一步失敗即停。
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
    Invoke-Step '產生題庫 JSON' { python tools/build_questions.py $docx.FullName }
} else {
    Write-Host '==> 找不到題庫 docx，略過產生步驟，直接驗證現有 data/questions.json'
}
Invoke-Step '題庫解析測試' { python -m unittest discover -s tests }
Invoke-Step '核心邏輯測試' { node --test --experimental-test-coverage tests/quiz-core.test.mjs }
Write-Host '全部通過' -ForegroundColor Green
