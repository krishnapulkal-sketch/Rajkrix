import json
import logging
from typing import Any, Dict, List, Optional
from uuid import UUID

import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from apps.api.app.core.db import get_tenant_session
from apps.api.app.core.security import get_current_user_id
from apps.api.app.providers.hindsight_adapter import HindsightAdapter
from apps.api.app.providers.openclaw_adapter import (
    AttendanceStatus,
    JoinRequest,
    OpenClawMeetingAdapter,
)
from apps.api.app.services.calendar_sync_service import CalendarSyncService
from apps.api.app.services.google_oauth_service import GoogleOAuthService
from apps.api.app.services.queue_service import QueueService
from apps.api.app.services.transcript_service import (
    TranscriptIngestRequest, TranscriptIngestionService
)
from sqlalchemy import text

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/integrations", tags=["integrations"])
google_service = GoogleOAuthService()
calendar_sync_service = CalendarSyncService()
transcript_service = TranscriptIngestionService()
openclaw_adapter = OpenClawMeetingAdapter()
hindsight_adapter = HindsightAdapter()


# ─────────────────────────────────────────────────────────────────────────────
# Google OAuth
# ─────────────────────────────────────────────────────────────────────────────

class GoogleCallbackPayload(BaseModel):
    code: str = Field(..., description="Authorization code returned by Google OAuth redirect")
    redirect_uri: str = Field(..., description="Redirect URI registered in Google Console")

class GoogleAuthUrlResponse(BaseModel):
    authorization_url: str
    scopes: list[str]

@router.get("/google/auth-url", response_model=GoogleAuthUrlResponse)
async def get_google_auth_url(
    redirect_uri: str = Query(..., description="Redirect URI for Google callback"),
    state: Optional[str] = Query(None, description="Optional CSRF state parameter"),
    user_id: str = Depends(get_current_user_id)
):
    """Generates the Google OAuth 2.0 consent URL for Calendar and Docs access."""
    url = google_service.get_authorization_url(redirect_uri=redirect_uri, state=state)
    return {"authorization_url": url, "scopes": google_service.DEFAULT_SCOPES}

@router.post("/google/callback")
async def handle_google_callback(
    payload: GoogleCallbackPayload,
    user_id: str = Depends(get_current_user_id)
):
    """Exchanges authorization code for Google access/refresh tokens."""
    return await google_service.handle_oauth_callback(
        user_id=user_id, code=payload.code, redirect_uri=payload.redirect_uri
    )

@router.get("/google/status")
async def get_google_status(user_id: str = Depends(get_current_user_id)):
    """Returns current Google Workspace integration status."""
    return await google_service.get_integration_status(user_id=user_id)

@router.post("/google/disconnect")
async def disconnect_google(user_id: str = Depends(get_current_user_id)):
    """Disconnects Google integration and revokes credentials."""
    success = await google_service.disconnect(user_id=user_id)
    return {"provider": "google", "status": "disconnected", "success": success}


# ─────────────────────────────────────────────────────────────────────────────
# Meeting Integrations Configuration
# ─────────────────────────────────────────────────────────────────────────────

class MeetingIntegrationConfig(BaseModel):
    attendance_mode: str = Field("disabled", description="disabled | manual | automatic")
    is_enabled: bool = False
    join_before_minutes: int = Field(2, ge=0, le=30)
    auto_leave_on_end: bool = True
    transcript_capture_enabled: bool = False
    allowed_meeting_types: List[str] = Field(default_factory=list)
    eligible_platforms: List[str] = Field(default_factory=list)
    attendance_rules: Dict[str, Any] = Field(default_factory=dict)


@router.get("/meeting/{integration_type}", summary="Get meeting integration config")
async def get_meeting_integration(
    integration_type: str,
    user_id: str = Depends(get_current_user_id)
):
    """Returns configuration for a specific meeting integration type."""
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("""
                SELECT id, integration_type, attendance_mode, is_enabled,
                       join_before_minutes, auto_leave_on_end, transcript_capture_enabled,
                       allowed_meeting_types, eligible_platforms, health_status,
                       last_sync_at, health_last_checked_at, health_error_message,
                       created_at, updated_at
                FROM public.meeting_integrations
                WHERE user_id = :u_id AND integration_type = :t;
            """),
            {"u_id": user_id, "t": integration_type}
        )
        row = res.mappings().first()
        if not row:
            return {"integration_type": integration_type, "is_enabled": False, "status": "not_configured"}
        return dict(row)


@router.put("/meeting/{integration_type}", summary="Configure meeting integration")
async def configure_meeting_integration(
    integration_type: str,
    config: MeetingIntegrationConfig,
    user_id: str = Depends(get_current_user_id)
):
    """Creates or updates meeting integration configuration for a user."""
    valid_types = {"google_meet", "microsoft_teams", "zoom", "openclaw"}
    if integration_type not in valid_types:
        raise HTTPException(status_code=422, detail=f"Unsupported integration type. Valid: {valid_types}")
    valid_modes = {"disabled", "manual", "automatic"}
    if config.attendance_mode not in valid_modes:
        raise HTTPException(status_code=422, detail=f"Invalid attendance_mode. Valid: {valid_modes}")

    if integration_type == "openclaw" and config.is_enabled:
        avail = await openclaw_adapter.is_available()
        health_val = "healthy" if avail else "degraded"
    else:
        health_val = "healthy" if config.is_enabled else "unknown"

    async with get_tenant_session(user_id) as session:
        await session.execute(
            text("""
                INSERT INTO public.meeting_integrations (
                    user_id, integration_type, attendance_mode, is_enabled,
                    join_before_minutes, auto_leave_on_end, transcript_capture_enabled,
                    allowed_meeting_types, eligible_platforms, attendance_rules,
                    health_status, health_last_checked_at
                ) VALUES (
                    :u_id, :t, :mode, :enabled,
                    :before, :leave, :transcript,
                    :mtypes, :platforms, CAST(:rules AS JSONB),
                    :health, NOW()
                )
                ON CONFLICT (user_id, integration_type) DO UPDATE
                SET attendance_mode = EXCLUDED.attendance_mode,
                    is_enabled = EXCLUDED.is_enabled,
                    join_before_minutes = EXCLUDED.join_before_minutes,
                    auto_leave_on_end = EXCLUDED.auto_leave_on_end,
                    transcript_capture_enabled = EXCLUDED.transcript_capture_enabled,
                    allowed_meeting_types = EXCLUDED.allowed_meeting_types,
                    eligible_platforms = EXCLUDED.eligible_platforms,
                    attendance_rules = EXCLUDED.attendance_rules,
                    health_status = EXCLUDED.health_status,
                    health_last_checked_at = NOW(),
                    updated_at = NOW()
                RETURNING id;
            """),
            {
                "u_id": user_id, "t": integration_type, "mode": config.attendance_mode,
                "enabled": config.is_enabled, "before": config.join_before_minutes,
                "leave": config.auto_leave_on_end, "transcript": config.transcript_capture_enabled,
                "mtypes": config.allowed_meeting_types, "platforms": config.eligible_platforms,
                "rules": json.dumps(config.attendance_rules), "health": health_val,
            }
        )
    return {"status": "configured", "integration_type": integration_type, "health_status": health_val, **config.model_dump()}


@router.delete("/meeting/{integration_type}", summary="Remove meeting integration config")
async def remove_meeting_integration(
    integration_type: str,
    user_id: str = Depends(get_current_user_id)
):
    """Removes meeting integration configuration and revokes any stored credentials."""
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("""
                DELETE FROM public.meeting_integrations
                WHERE user_id = :u_id AND integration_type = :t RETURNING id;
            """),
            {"u_id": user_id, "t": integration_type}
        )
        deleted = res.scalar()
    return {"status": "removed" if deleted else "not_found", "integration_type": integration_type}


# ─────────────────────────────────────────────────────────────────────────────
# Calendar Synchronization
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/calendar/sync", summary="Trigger calendar synchronization")
async def trigger_calendar_sync(
    force_full: bool = Query(False, description="Force full resync discarding sync token"),
    user_id: str = Depends(get_current_user_id)
):
    """Enqueues a calendar sync job. Results are reflected asynchronously."""
    await QueueService.enqueue(
        user_id=user_id,
        job_type="calendar_sync",
        resource_id=user_id,
        payload={"force_full_sync": force_full},
        idempotency_key=f"calendar_sync_{user_id}",
    )
    return {"status": "queued", "job_type": "calendar_sync", "force_full_sync": force_full}


@router.get("/calendar/sync-state", summary="Get calendar sync state")
async def get_calendar_sync_state(user_id: str = Depends(get_current_user_id)):
    """Returns the current sync state for calendar integrations."""
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("""
                SELECT integration_type, resource_type, sync_anchor,
                       last_full_sync_at, last_incremental_sync_at,
                       consecutive_errors, last_error
                FROM public.integration_sync_state WHERE user_id = :u_id;
            """),
            {"u_id": user_id}
        )
        rows = [dict(r) for r in res.mappings().all()]
    return {"sync_states": rows}


# ─────────────────────────────────────────────────────────────────────────────
# Meeting Attendance Sessions
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/attendance/{meeting_id}", summary="Get attendance session for a meeting")
async def get_attendance_session(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    """Returns the current or most recent attendance session for a meeting."""
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("""
                SELECT id, status, provider, provider_session_id,
                       scheduled_at, joined_at, completed_at,
                       transcript_requested, transcript_delivered,
                       failure_reason, retry_count, created_at, updated_at
                FROM public.meeting_attendance_sessions
                WHERE user_id = :u_id AND meeting_id = :m_id
                ORDER BY created_at DESC LIMIT 1;
            """),
            {"u_id": user_id, "m_id": str(meeting_id)}
        )
        row = res.mappings().first()
        if not row:
            return {"meeting_id": str(meeting_id), "status": "no_session"}
        return dict(row)


class ManualAttendanceRequest(BaseModel):
    transcript_capture: bool = False
    consent_verified: bool = False


@router.post("/attendance/{meeting_id}/request", summary="Manually request bot attendance")
async def request_manual_attendance(
    meeting_id: UUID,
    payload: ManualAttendanceRequest,
    user_id: str = Depends(get_current_user_id)
):
    """
    Manually requests the agent bot to join a specific meeting.
    Consent must be verified if transcript capture is requested.
    """
    if payload.transcript_capture and not payload.consent_verified:
        raise HTTPException(
            status_code=422,
            detail="Transcript capture requires explicit participant consent verification"
        )
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("SELECT id, join_url, meeting_version FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        meeting = res.mappings().first()
        if not meeting:
            raise HTTPException(status_code=404, detail="Meeting not found")
        if not meeting["join_url"]:
            raise HTTPException(status_code=422, detail="Meeting has no accessible join URL")

        ins = await session.execute(
            text("""
                INSERT INTO public.meeting_attendance_sessions (
                    user_id, meeting_id, meeting_version, status,
                    provider, transcript_requested, consent_verified
                ) VALUES (:u_id, :m_id, :m_ver, 'eligible', 'openclaw', :transcript, :consent)
                ON CONFLICT DO NOTHING RETURNING id;
            """),
            {
                "u_id": user_id, "m_id": str(meeting_id),
                "m_ver": meeting["meeting_version"],
                "transcript": payload.transcript_capture, "consent": payload.consent_verified,
            }
        )
        session_id = ins.scalar()
    final_status = "eligible"
    provider_session_id = None
    failure_reason = None
    if session_id:
        ev = await openclaw_adapter.request_join(
            JoinRequest(
                session_id=str(session_id),
                meeting_id=str(meeting_id),
                user_id=user_id,
                join_url=meeting["join_url"],
                platform=openclaw_adapter._detect_platform(meeting["join_url"]),
                bot_display_name="Executive Prep OpenClaw Agent",
                transcript_requested=payload.transcript_capture,
                consent_verified=payload.consent_verified,
                meeting_version=int(meeting["meeting_version"] or 1),
            )
        )
        final_status = ev.status.value
        provider_session_id = ev.provider_session_id
        failure_reason = ev.sanitized_reason
        async with get_tenant_session(user_id) as session:
            await session.execute(
                text("""
                    UPDATE public.meeting_attendance_sessions
                    SET status = :st, provider_session_id = :psid,
                        failure_reason = :reason, failure_code = :code,
                        join_requested_at = NOW(), updated_at = NOW()
                    WHERE id = CAST(:sid AS UUID) AND user_id = CAST(:u_id AS UUID);
                """),
                {
                    "st": final_status,
                    "psid": provider_session_id,
                    "reason": failure_reason,
                    "code": ev.error_code,
                    "sid": str(session_id),
                    "u_id": user_id,
                }
            )
        await QueueService.enqueue(
            user_id=user_id,
            job_type="attendance_join",
            resource_id=str(meeting_id),
            payload={"attendance_session_id": str(session_id)},
            idempotency_key=f"attendance_join_{session_id}",
        )
    return {
        "status": final_status, "meeting_id": str(meeting_id),
        "session_id": str(session_id) if session_id else None,
        "provider_session_id": provider_session_id,
        "transcript_requested": payload.transcript_capture,
        "mode": "live" if openclaw_adapter.enabled else "contained_mock",
    }


@router.post("/attendance/{meeting_id}/sync", summary="Poll OpenClaw attendance status and ingest transcript if ready")
async def sync_attendance_session(
    meeting_id: UUID,
    complete_now: bool = Query(False, description="Signal trial gateway session completion and pull transcript"),
    user_id: str = Depends(get_current_user_id),
):
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("""
                SELECT s.id, s.status, s.provider_session_id, s.meeting_version,
                       s.transcript_requested, s.transcript_delivered, s.consent_verified
                FROM public.meeting_attendance_sessions s
                WHERE s.user_id = :u_id AND s.meeting_id = :m_id
                ORDER BY s.created_at DESC LIMIT 1;
            """),
            {"u_id": user_id, "m_id": str(meeting_id)}
        )
        sess_row = res.mappings().first()

    if not sess_row or not sess_row.get("provider_session_id"):
        raise HTTPException(status_code=404, detail="No active OpenClaw attendance session found for this meeting")

    psid = sess_row["provider_session_id"]
    if complete_now and openclaw_adapter.enabled and not str(psid).startswith("mock_"):
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                await client.post(
                    f"{openclaw_adapter.base_url}/v1/sessions/{psid}/complete",
                    headers=openclaw_adapter._headers(),
                )
        except Exception:
            pass

    ev = await openclaw_adapter.get_session_status(psid)
    new_status = ev.status.value
    if new_status == "joined":
        joined_clause = "COALESCE(joined_at, NOW())"
    else:
        joined_clause = "joined_at"

    ingested_transcript = None
    if (new_status == AttendanceStatus.COMPLETED.value or complete_now) and sess_row["transcript_requested"]:
        delivery = await openclaw_adapter.retrieve_transcript(psid)
        if delivery and delivery.content:
            req = TranscriptIngestRequest(
                user_id=user_id,
                meeting_id=str(meeting_id),
                meeting_version=int(sess_row["meeting_version"] or 1),
                attendance_session_id=str(sess_row["id"]),
                source_type="openclaw_live",
                source_platform=delivery.platform.value,
                normalized_text=delivery.content,
                completeness=delivery.completeness,
                consent_verified=bool(sess_row["consent_verified"]),
                participants=delivery.participants,
                retention_policy="standard",
            )
            ing_res = await transcript_service.ingest(req)
            if ing_res.success:
                ingested_transcript = {
                    "transcript_source_id": ing_res.transcript_source_id,
                    "duplicate": ing_res.duplicate,
                    "content": delivery.content,
                    "segment_count": delivery.segment_count,
                }
                new_status = AttendanceStatus.COMPLETED.value

    async with get_tenant_session(user_id) as session:
        await session.execute(
            text(f"""
                UPDATE public.meeting_attendance_sessions
                SET status = :st,
                    joined_at = {joined_clause},
                    completed_at = CASE WHEN :st = 'completed' THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
                    transcript_delivered = CASE WHEN :has_tx THEN TRUE ELSE transcript_delivered END,
                    updated_at = NOW()
                WHERE id = CAST(:sid AS UUID) AND user_id = CAST(:u_id AS UUID);
            """),
            {
                "st": new_status,
                "has_tx": bool(ingested_transcript),
                "sid": str(sess_row["id"]),
                "u_id": user_id,
            }
        )

    return {
        "session_id": str(sess_row["id"]),
        "provider_session_id": psid,
        "status": new_status,
        "transcript_delivered": bool(ingested_transcript or sess_row["transcript_delivered"]),
        "ingested_transcript": ingested_transcript,
    }


@router.delete("/attendance/{meeting_id}/cancel", summary="Cancel pending attendance session")
async def cancel_attendance_session(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    """Cancels a pending or eligible attendance session for a meeting."""
    async with get_tenant_session(user_id) as session:
        await session.execute(
            text("""
                UPDATE public.meeting_attendance_sessions
                SET status = 'cancelled', completed_at = NOW(), updated_at = NOW()
                WHERE user_id = :u_id AND meeting_id = :m_id
                  AND status NOT IN ('completed', 'failed', 'cancelled');
            """),
            {"u_id": user_id, "m_id": str(meeting_id)}
        )
    return {"status": "cancelled", "meeting_id": str(meeting_id)}


# ─────────────────────────────────────────────────────────────────────────────
# Transcript Management
# ─────────────────────────────────────────────────────────────────────────────

class ManualTranscriptUpload(BaseModel):
    meeting_id: UUID
    transcript_text: str = Field(..., min_length=10, description="Full transcript text")
    source_platform: Optional[str] = Field(None, description="Platform: google_meet, zoom, teams")
    completeness: str = Field("unknown", description="partial | complete | unknown")
    consent_verified: bool = False
    retention_policy: str = "standard"


@router.post("/transcripts/upload", summary="Upload a meeting transcript manually")
async def upload_transcript(
    payload: ManualTranscriptUpload,
    user_id: str = Depends(get_current_user_id)
):
    """
    Ingest a manually uploaded transcript for a meeting.
    Duplicate content is detected and rejected gracefully.
    Analysis job is automatically queued on successful ingestion.
    """
    if not payload.consent_verified:
        raise HTTPException(
            status_code=422,
            detail="Transcript upload requires explicit participant consent verification"
        )

    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("SELECT id, meeting_version FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
            {"m_id": str(payload.meeting_id), "u_id": user_id}
        )
        meeting = res.mappings().first()
        if not meeting:
            raise HTTPException(status_code=404, detail="Meeting not found")

    req = TranscriptIngestRequest(
        user_id=user_id,
        meeting_id=str(payload.meeting_id),
        meeting_version=meeting["meeting_version"],
        source_type="manual_upload",
        source_platform=payload.source_platform,
        normalized_text=payload.transcript_text,
        completeness=payload.completeness,
        consent_verified=payload.consent_verified,
        retention_policy=payload.retention_policy,
    )
    result = await transcript_service.ingest(req)
    if not result.success:
        raise HTTPException(status_code=422, detail=result.error or "Ingestion failed")

    if not result.duplicate and result.transcript_source_id:
        await QueueService.enqueue(
            user_id=user_id,
            job_type="transcript_analysis",
            resource_id=str(payload.meeting_id),
            payload={"transcript_source_id": result.transcript_source_id},
            idempotency_key=f"analysis_{result.transcript_source_id}",
        )
    return {
        "transcript_source_id": result.transcript_source_id,
        "duplicate": result.duplicate,
        "segments_ingested": result.segments_ingested,
        "analysis_job_queued": not result.duplicate,
    }


@router.get("/transcripts/{meeting_id}", summary="List transcripts for a meeting")
async def list_meeting_transcripts(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    """Returns all transcript sources available for a meeting."""
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("""
                SELECT id, source_type, source_platform, completeness,
                       processing_status, consent_verified, retrieved_at,
                       meeting_started_at, meeting_ended_at, participants
                FROM public.transcript_sources
                WHERE user_id = :u_id AND meeting_id = :m_id
                ORDER BY retrieved_at DESC;
            """),
            {"u_id": user_id, "m_id": str(meeting_id)}
        )
        rows = [dict(r) for r in res.mappings().all()]
    return {"meeting_id": str(meeting_id), "transcripts": rows}


# ─────────────────────────────────────────────────────────────────────────────
# Integration Health Overview
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/health", summary="Integration health overview")
async def get_integration_health(user_id: str = Depends(get_current_user_id)):
    """Returns health status of all configured meeting and calendar integrations."""
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("""
                SELECT integration_type, is_enabled, attendance_mode,
                       health_status, health_last_checked_at, health_error_message,
                       last_sync_at, transcript_capture_enabled
                FROM public.meeting_integrations WHERE user_id = :u_id;
            """),
            {"u_id": user_id}
        )
        integrations = [dict(r) for r in res.mappings().all()]
    return {
        "integrations": integrations,
        "total": len(integrations),
        "healthy_count": sum(1 for i in integrations if i["health_status"] == "healthy"),
    }


# ─────────────────────────────────────────────────────────────────────────────
# OpenClaw Reconnaissance, Diagnostics & Hindsight Memory Recall
# ─────────────────────────────────────────────────────────────────────────────

class ReconRequest(BaseModel):
    meeting_title: str = Field(..., min_length=1)
    attendee_names: List[str] = Field(default_factory=list)
    company_domains: List[str] = Field(default_factory=list)


class MemoryRecallRequest(BaseModel):
    query: str = Field(..., min_length=1)
    tags: Optional[List[str]] = None


@router.post("/openclaw/diagnostics", summary="Check OpenClaw gateway availability and configuration")
async def check_openclaw_diagnostics(user_id: str = Depends(get_current_user_id)):
    available = await openclaw_adapter.is_available()
    health_val = "healthy" if (openclaw_adapter.enabled and available) else ("degraded" if openclaw_adapter.enabled else "unknown")
    async with get_tenant_session(user_id) as session:
        await session.execute(
            text("""
                INSERT INTO public.meeting_integrations (
                    user_id, integration_type, attendance_mode, is_enabled,
                    transcript_capture_enabled, health_status, health_last_checked_at
                ) VALUES (
                    :u_id, 'openclaw', 'manual', :enabled,
                    TRUE, :health, NOW()
                )
                ON CONFLICT (user_id, integration_type) DO UPDATE
                SET health_status = EXCLUDED.health_status,
                    is_enabled = EXCLUDED.is_enabled,
                    health_last_checked_at = NOW(),
                    updated_at = NOW();
            """),
            {"u_id": user_id, "enabled": openclaw_adapter.enabled, "health": health_val}
        )
    return {
        "enabled": openclaw_adapter.enabled,
        "available": available,
        "mode": "live" if (openclaw_adapter.enabled and available) else "contained_mock",
        "consent_gate_enforced": True,
        "gateway_url": openclaw_adapter.base_url,
    }


@router.post("/recon", summary="Run OpenClaw reconnaissance for meeting attendees and companies")
async def run_openclaw_recon(
    payload: ReconRequest,
    user_id: str = Depends(get_current_user_id)
):
    return await openclaw_adapter.extract_meeting_recon(
        meeting_title=payload.meeting_title,
        attendee_names=payload.attendee_names,
        company_domains=payload.company_domains,
    )


@router.post("/memory/recall", summary="Query Hindsight contextual memory for the authenticated tenant")
async def recall_tenant_memory(
    payload: MemoryRecallRequest,
    user_id: str = Depends(get_current_user_id)
):
    if not hindsight_adapter.enabled:
        return {"enabled": False, "memories": []}
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("SELECT hindsight_bank_id FROM public.user_profiles WHERE id = CAST(:u_id AS UUID);"),
            {"u_id": user_id}
        )
        bank_id = res.scalar()
    if not bank_id:
        return {"enabled": True, "memories": [], "note": "No Hindsight bank provisioned for user"}
    memories = await hindsight_adapter.recall_memories(
        bank_id=bank_id,
        query=payload.query,
        tags=payload.tags,
    )
    return {"enabled": True, "memories": memories}
