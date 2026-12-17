# Meeting Prep Agent API

FastAPI backend and background worker for Meeting Prep Agent.

## Running Locally

From the repository root:

```powershell
uv --project apps/api sync
$env:PYTHONPATH = "."
uv --project apps/api run python -m uvicorn apps.api.app.main:app --reload --port 8000
```

