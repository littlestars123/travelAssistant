# Travel Assistant — one-click start (Windows)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".venv")) {
  python -m venv .venv
}
$py = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
& $py -m pip install -r requirements.txt -q

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
}

$env:PYTHONPATH = $PSScriptRoot
& $py -m uvicorn app.main:app --host 127.0.0.1 --port 8080
