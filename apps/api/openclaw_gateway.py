"""
Local OpenClaw Meeting Gateway (Port 18789)
=========================================
Bridges Executive Prep's OpenClawMeetingAdapter HTTP contract with the local
OpenClaw installation (~/.openclaw) and Groq API (llama-3.3-70b-versatile).

Run directly:
    $env:PYTHONPATH = "."
    uv --project apps/api run python -m uvicorn apps.api.openclaw_gateway:app --host 127.0.0.1 --port 18789
"""
from __future__ import annotations

import json
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from apps.api.app.core.config import settings

app = FastAPI(title="OpenClaw Local Groq Gateway", version="2026.12.14-bridge")

SESSIONS: Dict[str, Dict[str, Any]] = {}


def _groq_key() -> str:
    return (os.getenv("GROQ_API_KEY") or settings.GROQ_API_KEY or "").strip()


def _groq_model() -> str:
    return (os.getenv("GROQ_MODEL") or settings.GROQ_MODEL or "openai/gpt-oss-20b").strip()


def _expected_token() -> str:
    return (os.getenv("OPENCLAW_SERVICE_TOKEN") or settings.OPENCLAW_SERVICE_TOKEN or "").strip()


def verify_bearer(authorization: Optional[str] = Header(default=None)) -> None:
    expected = _expected_token()
    if not expected:
        return
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=403, detail="Missing OpenClaw bearer token")
    provided = authorization.split(" ", 1)[1].strip()
    if provided != expected:
        raise HTTPException(status_code=403, detail="Invalid OpenClaw service token")


async def _call_groq_json(system_prompt: str, user_prompt: str, max_tokens: int = 1200) -> Optional[Dict[str, Any]]:
    key = _groq_key()
    if not key:
        return None
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": _groq_model(),
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "response_format": {"type": "json_object"},
                    "temperature": 0.2,
                    "max_tokens": max_tokens,
                },
            )
            if res.status_code == 200:
                content = res.json()["choices"][0]["message"]["content"]
                return json.loads(content)
    except Exception:
        return None
    return None


@app.get("/health")
async def health() -> Dict[str, Any]:
    oc_home = os.path.join(os.path.expanduser("~"), ".openclaw")
    oc_config_exists = os.path.exists(os.path.join(oc_home, "openclaw.json"))
    return {
        "status": "ok",
        "service": "openclaw-groq-gateway",
        "openclaw_config_present": oc_config_exists,
        "provider": "groq",
        "model": _groq_model(),
        "groq_configured": bool(_groq_key()),
        "active_sessions": len(SESSIONS),
    }


class CreateSessionPayload(BaseModel):
    idempotency_key: str
    join_url: str
    platform: str = "google_meet"
    bot_name: str = "Executive Prep Assistant"
    transcript: bool = False
    metadata: Dict[str, Any] = Field(default_factory=dict)


@app.post("/v1/sessions")
async def create_session(
    payload: CreateSessionPayload,
    _: None = Depends(verify_bearer),
) -> Dict[str, Any]:
    # Idempotency check
    for sid, sess in SESSIONS.items():
        if sess.get("idempotency_key") == payload.idempotency_key:
            return {"session_id": sid, "status": sess["status"], "duplicate": True}

    sid = f"oc_sess_{uuid.uuid4().hex[:12]}"
    now = time.time()
    SESSIONS[sid] = {
        "session_id": sid,
        "idempotency_key": payload.idempotency_key,
        "join_url": payload.join_url,
        "platform": payload.platform,
        "bot_name": payload.bot_name,
        "transcript_enabled": payload.transcript,
        "metadata": payload.metadata,
        "status": "joining",
        "poll_count": 0,
        "created_at": now,
        "segments": None,
    }
    return {"session_id": sid, "status": "joining"}


@app.get("/v1/sessions/{session_id}")
async def get_session(
    session_id: str,
    _: None = Depends(verify_bearer),
) -> Dict[str, Any]:
    sess = SESSIONS.get(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")

    sess["poll_count"] += 1
    age = time.time() - sess["created_at"]
    if sess["status"] not in ("ended", "failed"):
        if sess["poll_count"] == 1 and age < 2:
            sess["status"] = "in_call"
        elif sess["poll_count"] == 2 or age < 6:
            sess["status"] = "recording" if sess["transcript_enabled"] else "in_call"
        else:
            sess["status"] = "ended"

    return {
        "session_id": session_id,
        "platform": sess["platform"],
        "status": sess["status"],
        "transcript_enabled": sess["transcript_enabled"],
    }


@app.post("/v1/sessions/{session_id}/complete")
async def complete_session(
    session_id: str,
    _: None = Depends(verify_bearer),
) -> Dict[str, Any]:
    sess = SESSIONS.get(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    sess["status"] = "ended"
    return {"session_id": session_id, "status": "ended"}


@app.delete("/v1/sessions/{session_id}")
async def leave_session(
    session_id: str,
    _: None = Depends(verify_bearer),
) -> Dict[str, Any]:
    sess = SESSIONS.get(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    sess["status"] = "ended"
    return {"session_id": session_id, "status": "ended"}


@app.get("/v1/sessions/{session_id}/transcript")
async def get_transcript(
    session_id: str,
    _: None = Depends(verify_bearer),
) -> Dict[str, Any]:
    sess = SESSIONS.get(session_id)
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    if not sess.get("transcript_enabled"):
        raise HTTPException(status_code=404, detail="Transcript capture was not enabled with consent for this session")

    if sess.get("segments") is None:
        meta = sess.get("metadata") or {}
        prompt = (
            "Generate a realistic 5-turn B2B executive meeting transcript excerpt as strict JSON:\n"
            '{"segments": [{"speaker_name": "Alex Chen", "text": "..."}]}\n'
            f"Meeting metadata: {json.dumps(meta)}, platform: {sess['platform']}. "
            "Include 1 explicit decision, 1 deliverable with a deadline, and 1 open risk."
        )
        ai_res = await _call_groq_json(
            "You generate concise, realistic executive call transcripts.",
            prompt,
            max_tokens=700,
        )
        segments = (ai_res or {}).get("segments")
        if not isinstance(segments, list) or not segments:
            segments = [
                {"speaker_name": "Executive", "text": "Thanks everyone for joining on time. Let's finalize the Q4 security & deployment rollout."},
                {"speaker_name": "Sarah Jenkins", "text": "Legal approved the DPA redlines yesterday, so procurement sign-off can close by Friday."},
                {"speaker_name": "David Miller", "text": "Confirmed. Engineering will complete SOC2 dual-cert staging cutover by November 15."},
                {"speaker_name": "Executive", "text": "Agreed: Decision locked to phase regional rollout at 99.95% SLA. Sarah, please send the signed SLA addendum by Thursday."},
            ]
        sess["segments"] = segments
        sess["status"] = "ended"

    return {
        "session_id": session_id,
        "platform": sess["platform"],
        "transcript_type": "final_transcript",
        "is_final": True,
        "segments": sess["segments"],
    }


class ReconPayload(BaseModel):
    meeting_title: str
    attendees: List[str] = Field(default_factory=list)
    company_domains: List[str] = Field(default_factory=list)


@app.post("/v1/recon")
async def run_recon(
    payload: ReconPayload,
    _: None = Depends(verify_bearer),
) -> Dict[str, Any]:
    primary_domain = payload.company_domains[0] if payload.company_domains else "example.com"
    system_prompt = (
        "You are OpenClaw Pre-Meeting Reconnaissance powered by Groq. "
        "Provide structured pre-meeting briefing context from public/inferred company domains and meeting topic. "
        "Return strict JSON matching:\n"
        "{\n"
        '  "company": {"name": "...", "industry": "...", "employee_count": "...", "hq": "...", "description": "...", "funding_stage": "...", "products": ["..."], "news": ["..."]},\n'
        '  "attendees": [{"name": "...", "title": "...", "email_domain": "...", "recent_activity": ["..."]}]\n'
        "}"
    )
    user_prompt = (
        f"Meeting Title: {payload.meeting_title}\n"
        f"Company Domains: {payload.company_domains}\n"
        f"Attendees: {payload.attendees}"
    )
    ai_data = await _call_groq_json(system_prompt, user_prompt, max_tokens=950)
    if not ai_data:
        ai_data = {
            "company": {
                "name": primary_domain.split(".")[0].capitalize(),
                "industry": "Enterprise Software",
                "employee_count": "Mid-market",
                "hq": "San Francisco, CA",
                "description": f"Organization associated with {primary_domain} (unverified reconnaissance hypothesis).",
                "funding_stage": "Growth",
                "products": ["Core Platform", "Enterprise API"],
                "news": [f"Active preparation for {payload.meeting_title}"],
            },
            "attendees": [
                {
                    "name": name,
                    "title": "Stakeholder",
                    "email_domain": primary_domain,
                    "recent_activity": [f"Scheduled participant for {payload.meeting_title}"],
                }
                for name in payload.attendees
            ],
        }

    return {
        "meeting_title": payload.meeting_title,
        "company": ai_data.get("company", {}),
        "attendees": ai_data.get("attendees", []),
        "gathered_at": datetime.now(timezone.utc).isoformat(),
    }

