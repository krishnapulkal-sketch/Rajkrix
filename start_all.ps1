# One-click local stack launcher: OpenClaw Groq Gateway + FastAPI Backend + Vite Web
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot
$env:PYTHONPATH = "."

Write-Host "Starting OpenClaw Groq Gateway on http://127.0.0.1:18789 ..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot'; `$env:PYTHONPATH='.'; uv --project apps/api run python -m uvicorn apps.api.openclaw_gateway:app --host 127.0.0.1 --port 18789"

Write-Host "Starting FastAPI API on http://127.0.0.1:8000 ..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot'; `$env:PYTHONPATH='.'; uv --project apps/api run python -m uvicorn apps.api.app.main:app --reload --port 8000"

Write-Host "Starting Vite Web App on http://localhost:3000 ..."
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\apps\web'; npm run dev"

