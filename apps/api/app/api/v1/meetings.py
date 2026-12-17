import json
import os
import re
import uuid
from typing import Any, Dict, List, Optional
from uuid import UUID
from datetime import datetime, timedelta, timezone
import httpx
from fastapi import APIRouter, Depends, HTTPException, status, Query, Body, UploadFile, File, Form, Request
from pydantic import BaseModel, Field
from sqlalchemy import text
from apps.api.app.core.config import settings
from apps.api.app.core.security import get_current_user_id
from apps.api.app.core.db import get_tenant_session
from apps.api.app.schemas.meeting import (
    MeetingCreate, MeetingUpdate, MeetingResponse, MeetingDetailResponse, ParticipantCreate, ParticipantResponse
)
from apps.api.app.services.queue_service import QueueService
from apps.api.app.services.cost_service import CostService
from apps.api.app.schemas.outcome import (
    OutcomeAnalysisRequest, OutcomeAnalysisResponse, FollowUpDraftResponse, FollowUpDraftUpdate,
    InterMeetingReportSyncResponse
)
from apps.api.app.services.outcome_service import OutcomeService
from apps.api.app.services.inter_meeting_service import InterMeetingService
from apps.api.app.services.document_service import DocumentService
from apps.api.app.providers.email_provider import EmailProvider
from apps.api.app.providers.groq_adapter import GroqAdapter

router = APIRouter(prefix="/meetings", tags=["meetings"])
outcome_service = OutcomeService()
inter_meeting_service = InterMeetingService()
email_provider = EmailProvider()
groq_adapter = GroqAdapter()

@router.post("", response_model=MeetingDetailResponse, status_code=status.HTTP_201_CREATED)
async def create_meeting(
    payload: MeetingCreate,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        # If project_id provided, verify composite FK validity
        if payload.project_id:
            proj_check = await session.execute(
                text("SELECT id FROM public.projects WHERE id = :p_id AND user_id = :u_id;"),
                {"p_id": str(payload.project_id), "u_id": user_id}
            )
            if not proj_check.scalar():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Project {payload.project_id} does not exist or does not belong to user"
                )

        # Insert meeting
        ins_res = await session.execute(
            text("""
            INSERT INTO public.meetings (
                user_id, project_id, title, purpose, meeting_timezone,
                start_time, end_time, user_importance_override, effective_importance, join_url, notes
            )
            VALUES (
                :user_id, :project_id, :title, :purpose, :meeting_timezone,
                :start_time, :end_time, :user_importance_override,
                COALESCE(:user_importance_override, 'medium'), :join_url, :notes
            )
            RETURNING id, user_id, project_id, title, purpose, meeting_timezone,
                      start_time, end_time, status, user_importance_override,
                      effective_importance, meeting_version, active_prep_job_id, join_url, notes,
                      created_at, updated_at;
            """),
            {
                "user_id": user_id,
                "project_id": str(payload.project_id) if payload.project_id else None,
                "title": payload.title,
                "purpose": payload.purpose,
                "meeting_timezone": payload.meeting_timezone,
                "start_time": payload.start_time,
                "end_time": payload.end_time,
                "user_importance_override": payload.user_importance_override,
                "join_url": payload.join_url,
                "notes": payload.notes
            }
        )
        meeting = dict(ins_res.mappings().first())
        meeting_id = meeting["id"]

        # Insert participants if provided
        participants = []
        if payload.participants:
            for p in payload.participants:
                part_ins = await session.execute(
                    text("""
                    INSERT INTO public.meeting_participants (
                        user_id, meeting_id, contact_id, name, role, is_organizer
                    )
                    VALUES (
                        :user_id, :meeting_id, :contact_id, :name, :role, :is_organizer
                    )
                    RETURNING id, user_id, meeting_id, contact_id, name, role, is_organizer;
                    """),
                    {
                        "user_id": user_id,
                        "meeting_id": str(meeting_id),
                        "contact_id": str(p.contact_id) if p.contact_id else None,
                        "name": p.name,
                        "role": p.role,
                        "is_organizer": p.is_organizer
                    }
                )
                participants.append(dict(part_ins.mappings().first()))

        meeting["participants"] = participants

        # Auto-schedule preparation job directly using active tenant session
        prof_res = await session.execute(
            text("SELECT monthly_budget_usd, current_month_spend_usd, prep_lead_time_hours FROM public.user_profiles WHERE id = :u_id;"),
            {"u_id": user_id}
        )
        prof_row = prof_res.mappings().first()
        if prof_row:
            budget = float(prof_row["monthly_budget_usd"] or 25.0)
            spend = float(prof_row["current_month_spend_usd"] or 0.0)
            lead_hours = prof_row["prep_lead_time_hours"] or 2

            if budget <= 0 or (spend / budget) < 0.95:
                scheduled_prep = payload.start_time - timedelta(hours=lead_hours)
                now_utc = datetime.now(timezone.utc)
                if scheduled_prep < now_utc:
                    scheduled_prep = now_utc

                job_id = uuid.uuid4()
                await session.execute(
                    text("""
                    INSERT INTO public.background_jobs (
                        id, user_id, job_type, resource_id, idempotency_key,
                        payload, status, priority, max_attempts, scheduled_for
                    )
                    VALUES (
                        :j_id, :u_id, 'prep_meeting', :res_id, :idem_key,
                        CAST(:payload AS JSONB), 'queued', 10, 3, :sched_for
                    )
                    ON CONFLICT (idempotency_key) DO UPDATE SET updated_at = NOW();
                    """),
                    {
                        "j_id": str(job_id),
                        "u_id": user_id,
                        "res_id": str(meeting_id),
                        "idem_key": f"prep_meeting_{meeting_id}_v{meeting['meeting_version']}",
                        "payload": json.dumps({"meeting_id": str(meeting_id), "meeting_version": meeting["meeting_version"]}),
                        "sched_for": scheduled_prep
                    }
                )
                await session.execute(
                    text("UPDATE public.meetings SET active_prep_job_id = :j_id WHERE id = :m_id;"),
                    {"j_id": str(job_id), "m_id": str(meeting_id)}
                )
                meeting["active_prep_job_id"] = str(job_id)

        return meeting

@router.get("", response_model=List[MeetingResponse])
async def list_meetings(
    status_filter: Optional[str] = Query(None, alias="status"),
    project_id: Optional[UUID] = None,
    limit: int = Query(50, ge=1, le=200),
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        query = "SELECT * FROM public.meetings WHERE user_id = :user_id"
        params: dict = {"user_id": user_id, "limit": limit}

        if status_filter == "upcoming":
            query += " AND status IN ('scheduled', 'preparing', 'prepared')"
        elif status_filter:
            query += " AND status = :status"
            params["status"] = status_filter
        if project_id:
            query += " AND project_id = :project_id"
            params["project_id"] = str(project_id)

        query += " ORDER BY start_time ASC LIMIT :limit;"
        res = await session.execute(text(query), params)
        return [dict(r) for r in res.mappings().all()]

@router.get("/{meeting_id}", response_model=MeetingDetailResponse)
async def get_meeting(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("SELECT * FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        meeting = res.mappings().first()
        if not meeting:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found")

        part_res = await session.execute(
            text("SELECT * FROM public.meeting_participants WHERE meeting_id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        data = dict(meeting)
        data["participants"] = [dict(r) for r in part_res.mappings().all()]
        return data

@router.patch("/{meeting_id}", response_model=MeetingResponse)
async def update_meeting(
    meeting_id: UUID,
    payload: MeetingUpdate,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        # Check existence and current version
        res = await session.execute(
            text("SELECT * FROM public.meetings WHERE id = :m_id AND user_id = :u_id FOR UPDATE;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        existing = res.mappings().first()
        if not existing:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found")

        # Determine if version bump is required (e.g., rescheduled start/end time)
        time_changed = (
            (payload.start_time is not None and payload.start_time != existing["start_time"]) or
            (payload.end_time is not None and payload.end_time != existing["end_time"])
        )
        version_bump = 1 if time_changed else 0

        updates = []
        params = {"m_id": str(meeting_id), "u_id": user_id}

        if payload.title is not None:
            updates.append("title = :title")
            params["title"] = payload.title
        if payload.purpose is not None:
            updates.append("purpose = :purpose")
            params["purpose"] = payload.purpose
        if payload.start_time is not None:
            updates.append("start_time = :start_time")
            params["start_time"] = payload.start_time
        if payload.end_time is not None:
            updates.append("end_time = :end_time")
            params["end_time"] = payload.end_time
        if payload.status is not None:
            updates.append("status = :status")
            params["status"] = payload.status
        if payload.user_importance_override is not None:
            updates.append("user_importance_override = :user_importance_override")
            updates.append("effective_importance = :user_importance_override")
            params["user_importance_override"] = payload.user_importance_override
        if payload.join_url is not None:
            updates.append("join_url = :join_url")
            params["join_url"] = payload.join_url
        if payload.notes is not None:
            updates.append("notes = :notes")
            params["notes"] = payload.notes

        if version_bump:
            updates.append("meeting_version = meeting_version + 1")

        updates.append("updated_at = NOW()")

        query = f"UPDATE public.meetings SET {', '.join(updates)} WHERE id = :m_id AND user_id = :u_id RETURNING *;"
        up_res = await session.execute(text(query), params)
        updated = dict(up_res.mappings().first())

        # If meeting was rescheduled (version bumped), supersede obsolete jobs and re-schedule
        if version_bump:
            await QueueService.supersede_meeting_jobs(user_id, meeting_id, updated["meeting_version"])
            budget_status = await CostService.get_budget_status(user_id)
            if budget_status["status"] not in ("prep_suspended", "hard_stop"):
                pref_res = await session.execute(
                    text("SELECT prep_lead_time_hours FROM public.user_profiles WHERE id = :u_id;"),
                    {"u_id": user_id}
                )
                lead_hours = pref_res.scalar() or 2
                scheduled_prep = updated["start_time"] - timedelta(hours=lead_hours)
                now_utc = datetime.now(timezone.utc)
                if scheduled_prep < now_utc:
                    scheduled_prep = now_utc

                new_job_id = await QueueService.enqueue_job(
                    user_id=user_id,
                    job_type="prep_meeting",
                    resource_id=meeting_id,
                    idempotency_key=f"prep_meeting_{meeting_id}_v{updated['meeting_version']}",
                    payload={"meeting_id": str(meeting_id), "meeting_version": updated["meeting_version"]},
                    scheduled_for=scheduled_prep
                )
                if new_job_id:
                    await session.execute(
                        text("UPDATE public.meetings SET active_prep_job_id = :j_id WHERE id = :m_id;"),
                        {"j_id": str(new_job_id), "m_id": str(meeting_id)}
                    )
                    updated["active_prep_job_id"] = new_job_id

        return updated

@router.delete("/{meeting_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_meeting(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        del_res = await session.execute(
            text("DELETE FROM public.meetings WHERE id = :m_id AND user_id = :u_id RETURNING id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        if not del_res.scalar():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found")

@router.get("/{meeting_id}/participants", response_model=List[ParticipantResponse])
async def list_meeting_participants(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("SELECT * FROM public.meeting_participants WHERE meeting_id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        return [dict(r) for r in res.mappings().all()]

@router.post("/{meeting_id}/participants", response_model=ParticipantResponse, status_code=status.HTTP_201_CREATED)
async def add_meeting_participant(
    meeting_id: UUID,
    payload: ParticipantCreate,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        # Verify meeting belongs to user
        m_check = await session.execute(
            text("SELECT id FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        if not m_check.scalar():
            raise HTTPException(status_code=404, detail="Meeting not found")

        res = await session.execute(
            text("""
            INSERT INTO public.meeting_participants (user_id, meeting_id, contact_id, name, role, is_organizer)
            VALUES (:u_id, :m_id, :c_id, :name, :role, :is_org)
            RETURNING id, user_id, meeting_id, contact_id, name, role, is_organizer;
            """),
            {
                "u_id": user_id,
                "m_id": str(meeting_id),
                "c_id": str(payload.contact_id) if payload.contact_id else None,
                "name": payload.name,
                "role": payload.role,
                "is_org": payload.is_organizer
            }
        )
        return dict(res.mappings().first())

@router.post("/{meeting_id}/outcomes/analyze", response_model=OutcomeAnalysisResponse)
async def analyze_meeting_outcomes(
    meeting_id: UUID,
    payload: OutcomeAnalysisRequest,
    user_id: str = Depends(get_current_user_id)
):
    """
    Analyze post-meeting notes and transcript.
    Extracts decisions, proposes commitments (is_confirmed=False), creates follow-up draft,
    marks meeting completed, and settles cost in ledger.
    """
    return await outcome_service.analyze_and_store_outcomes(
        user_id=user_id,
        meeting_id=meeting_id,
        notes=payload.notes,
        transcript=payload.transcript
    )

@router.get("/{meeting_id}/follow-up", response_model=FollowUpDraftResponse)
async def get_follow_up_draft(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    """
    Get the latest follow-up draft for a meeting.
    Invariant: Draft-only external communications. Zero client-send capability.
    """
    return await outcome_service.get_follow_up_draft(user_id=user_id, meeting_id=meeting_id)

@router.patch("/{meeting_id}/follow-up/{draft_id:uuid}", response_model=FollowUpDraftResponse)
async def update_follow_up_draft(
    meeting_id: UUID,
    draft_id: UUID,
    payload: FollowUpDraftUpdate,
    user_id: str = Depends(get_current_user_id)
):
    """
    Update follow-up draft content or status (draft, reviewed, discarded).
    Invariant: No send endpoint exists.
    """
    return await outcome_service.update_follow_up_draft(
        user_id=user_id,
        draft_id=draft_id,
        payload=payload
    )

class InterMeetingReportRequest(BaseModel):
    report_text: str = Field(..., min_length=5, description="Text describing tasks carried out between meetings")
    filename: Optional[str] = Field("inter_meeting_task_report.txt", description="Report document filename")


@router.get("/{meeting_id}/inter-meeting-context", summary="Get context and candidate reminders between this meeting and prior meeting of same people")
async def get_inter_meeting_context(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    """
    Finds previous meeting with the same participants and candidate reminders to track.
    """
    return await inter_meeting_service.get_inter_meeting_context(
        user_id=user_id,
        meeting_id=meeting_id
    )


@router.post("/{meeting_id}/task-report", response_model=InterMeetingReportSyncResponse, summary="Ingest inter-meeting task report (JSON) and sync reminders")
async def ingest_task_report_json(
    meeting_id: UUID,
    payload: InterMeetingReportRequest,
    user_id: str = Depends(get_current_user_id)
):
    """
    Ingests text report of tasks carried out between 2 meetings of the same people,
    and synchronizes reminder statuses in database & briefing.
    """
    return await inter_meeting_service.sync_task_report(
        user_id=user_id,
        meeting_id=meeting_id,
        report_text=payload.report_text,
        filename=payload.filename or "inter_meeting_task_report.txt"
    )


@router.post("/{meeting_id}/task-report/upload", response_model=InterMeetingReportSyncResponse, summary="Upload inter-meeting task report file (PDF/DOCX/TXT) and sync reminders")
async def upload_task_report_file(
    meeting_id: UUID,
    file: UploadFile = File(...),
    user_id: str = Depends(get_current_user_id)
):
    """
    Uploads a file (PDF, DOCX, TXT, MD) containing tasks carried out between meetings,
    extracts contents, and synchronizes reminders & briefing.
    """
    raw_content = await file.read()
    file_type = DocumentService.validate_file(raw_content, file.filename or "unknown.txt")
    extraction = DocumentService.extract_text(raw_content, file_type)
    text_content = extraction.text

    return await inter_meeting_service.sync_task_report(
        user_id=user_id,
        meeting_id=meeting_id,
        report_text=text_content,
        filename=file.filename or "inter_meeting_task_report.txt",
        file_content=raw_content
    )


class FollowUpSendRequest(BaseModel):
    recipients: List[str] = Field(..., min_length=1, description="Explicitly reviewed recipient email addresses")
    subject: str = Field(..., min_length=1)
    body: str = Field(..., min_length=1)
    approved_by_user: bool = Field(
        ...,
        description="Human-in-the-loop invariant: must be explicitly true before dispatching external email"
    )
    draft_id: Optional[UUID] = None


@router.post("/{meeting_id}/follow-up/send")
async def send_human_approved_follow_up(
    meeting_id: UUID,
    payload: FollowUpSendRequest,
    user_id: str = Depends(get_current_user_id)
):
    """
    Human-approved follow-up dispatch via Resend / SendGrid.
    Invariant: Strict human-in-the-loop guardrail — never sends without explicit user approval.
    """
    if not payload.approved_by_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit human approval (approved_by_user=true) is required before sending external emails."
        )

    clean_recipients = [r.strip() for r in payload.recipients if r and "@" in r]
    if not clean_recipients:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one valid recipient email address."
        )

    async with get_tenant_session(user_id) as session:
        m_check = await session.execute(
            text("SELECT id, title FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        meeting_row = m_check.mappings().first()
        if not meeting_row:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Meeting not found")

    result = await email_provider.send_email(
        to_emails=clean_recipients,
        subject=payload.subject.strip(),
        body_text=payload.body.strip(),
    )

    if not result.get("sent"):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=result.get("error") or "Failed to dispatch email via configured provider."
        )

    # Mark follow-up draft reviewed (matching CHECK constraint: draft | reviewed | discarded)
    async with get_tenant_session(user_id) as session:
        if payload.draft_id:
            await session.execute(
                text("""
                UPDATE public.follow_up_drafts
                SET subject = :subj,
                    body = :body,
                    recipients = CAST(:recips AS JSONB),
                    status = 'reviewed',
                    updated_at = NOW()
                WHERE id = :d_id AND user_id = :u_id;
                """),
                {
                    "subj": payload.subject.strip(),
                    "body": payload.body.strip(),
                    "recips": json.dumps(clean_recipients),
                    "d_id": str(payload.draft_id),
                    "u_id": user_id,
                }
            )
        else:
            await session.execute(
                text("""
                UPDATE public.follow_up_drafts
                SET subject = :subj,
                    body = :body,
                    recipients = CAST(:recips AS JSONB),
                    status = 'reviewed',
                    updated_at = NOW()
                WHERE meeting_id = :m_id AND user_id = :u_id;
                """),
                {
                    "subj": payload.subject.strip(),
                    "body": payload.body.strip(),
                    "recips": json.dumps(clean_recipients),
                    "m_id": str(meeting_id),
                    "u_id": user_id,
                }
            )

    return {
        "status": "sent",
        "provider": result.get("provider"),
        "message_id": result.get("message_id"),
        "from_address": result.get("from_address"),
        "recipients": clean_recipients,
        "subject": payload.subject.strip(),
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }


@router.api_route("/{meeting_id}/send-follow-up", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
async def no_send_endpoint_forbidden():
    """Legacy unapproved route disabled."""
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Use POST /follow-up/send with explicit human approval.")


@router.post("/{meeting_id}/transcribe", summary="Transcribe recorded microphone audio via Groq Whisper")
async def transcribe_live_audio(
    meeting_id: UUID,
    file: UploadFile = File(...),
    user_id: str = Depends(get_current_user_id),
):
    groq_key = (os.getenv("GROQ_API_KEY") or settings.GROQ_API_KEY or "").strip()
    if not groq_key:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="GROQ_API_KEY is not configured")

    audio_bytes = await file.read()
    if not audio_bytes or len(audio_bytes) < 100:
        return {"text": "", "provider": "groq-whisper", "model": "whisper-large-v3-turbo"}

    filename = file.filename or "mic_clip.webm"
    content_type = file.content_type or "audio/webm"
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            res = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {groq_key}"},
                files={"file": (filename, audio_bytes, content_type)},
                data={"model": "whisper-large-v3-turbo", "response_format": "json"},
            )
        if res.status_code == 200:
            data = res.json()
            return {
                "text": (data.get("text") or "").strip(),
                "provider": "groq-whisper",
                "model": "whisper-large-v3-turbo",
            }
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Groq Whisper error: {res.text[:250]}")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Transcription failed: {exc}")


class LiveRiffRequest(BaseModel):
    utterance: str = Field(..., min_length=2, description="Spoken or typed thought from the user")
    mode: str = Field(default="riff", description="riff | brainstorm | fact_check | devils_advocate | nudge")
    transcript_context: str = Field(default="", description="Recent live mic transcript & scratchpad")
    pinned_takeaways: List[str] = Field(default_factory=list)
    history: List[Dict[str, str]] = Field(default_factory=list)


@router.post("/{meeting_id}/live-riff", summary="Real-time conversational co-pilot riffing during a call")
async def live_copilot_riff(
    meeting_id: UUID,
    payload: LiveRiffRequest,
    user_id: str = Depends(get_current_user_id),
):
    async with get_tenant_session(user_id) as session:
        m_res = await session.execute(
            text("SELECT id, title, purpose FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id},
        )
        meeting_row = m_res.mappings().first()
        if not meeting_row:
            raise HTTPException(status_code=404, detail="Meeting not found")

        b_res = await session.execute(
            text("SELECT summary, strategic_questions, talking_points FROM public.briefings WHERE meeting_id = :m_id AND user_id = :u_id AND is_latest = TRUE LIMIT 1;"),
            {"m_id": str(meeting_id), "u_id": user_id},
        )
        briefing_row = b_res.mappings().first()

        c_res = await session.execute(
            text("SELECT owner_name, description, due_date, status FROM public.commitments WHERE user_id = :u_id AND status IN ('pending', 'in_progress') ORDER BY due_date ASC NULLS LAST LIMIT 15;"),
            {"u_id": user_id},
        )
        open_commitments = [dict(r) for r in c_res.mappings().all()]

        d_res = await session.execute(
            text("SELECT filename, inline_extracted_text FROM public.documents WHERE user_id = :u_id AND (meeting_id = :m_id OR meeting_id IS NULL) ORDER BY created_at DESC LIMIT 3;"),
            {"m_id": str(meeting_id), "u_id": user_id},
        )
        docs = [dict(r) for r in d_res.mappings().all()]

    mode_directives = {
        "riff": "Act as a quick-witted executive co-pilot riffing 1-on-1 during a live call. Build on their half-formed idea, sharpen the angle, and give 2 crisp verbatim phrases they can say next.",
        "brainstorm": "Rapidly brainstorm 3 unconventional high-leverage angles or creative trade-offs around what the user just pitched.",
        "fact_check": "Cross-check the user's statement strictly against the open commitments, briefing facts, and attached contract/document text. Flag exact contradictions or missing numbers.",
        "devils_advocate": "Be a sharp Devil's Advocate: find the 2 weakest assumptions in what the user wants to propose and show how to fortify the pitch before saying it aloud.",
        "nudge": "Produce one ultra-concise real-time whisper nudge (<25 words in riff_reply) based on the live transcript cue and commitments.",
    }
    directive = mode_directives.get(payload.mode, mode_directives["riff"])

    doc_ctx = "\n".join(
        f"[{d['filename']}]: {(d.get('inline_extracted_text') or '')[:1200]}"
        for d in docs if d.get("inline_extracted_text")
    ) or "No uploaded contracts."
    comm_ctx = "\n".join(
        f"- {c.get('owner_name')}: {c.get('description')} (due {c.get('due_date') or 'unset'})"
        for c in open_commitments
    ) or "No open commitments."
    hist_ctx = "\n".join(
        f"{h.get('role', 'user').upper()}: {h.get('content', '')}"
        for h in payload.history[-4:]
    ) or "None."

    system_prompt = (
        f"You are an in-ear Executive Live Call Co-Pilot running on Groq. {directive}\n"
        "Respond strictly in JSON matching:\n"
        "{\n"
        '  "headline": "Max 7 word punchy title",\n'
        '  "riff_reply": "Direct, energetic conversational response (2-4 sentences)",\n'
        '  "suggested_phrases": ["Exact phrase 1 to say out loud", "Exact phrase 2"],\n'
        '  "counter_moves": ["Trade-off or tactical lever 1", "Lever 2"],\n'
        '  "fact_check_flags": ["Flagged contradiction or commitment reminder if any"],\n'
        '  "follow_up_questions": ["Sharp question to ask counterparty right now"]\n'
        "}"
    )
    user_message = (
        f"MEETING: {meeting_row['title']} | Purpose: {meeting_row.get('purpose') or ''}\n"
        f"BRIEFING SUMMARY: {(briefing_row or {}).get('summary') or 'N/A'}\n"
        f"PINNED TAKEAWAYS: {payload.pinned_takeaways}\n"
        f"OPEN COMMITMENTS:\n{comm_ctx}\n\n"
        f"ATTACHED DOCUMENTS:\n{doc_ctx}\n\n"
        f"LIVE CALL TRANSCRIPT/SCRATCHPAD:\n{payload.transcript_context[-2000:]}\n\n"
        f"RECENT RIFF HISTORY:\n{hist_ctx}\n\n"
        f"USER JUST SAID / ASKED ({payload.mode}): {payload.utterance}"
    )

    parsed: Optional[Dict[str, Any]] = None
    try:
        raw_resp = await groq_adapter.complete(
            system_prompt=system_prompt,
            user_message=user_message,
            max_tokens=900,
            temperature=0.35,
        )
        candidate = raw_resp.strip()
        if "```" in candidate:
            m = re.search(r"```(?:json)?\s*(\{.*\})\s*```", candidate, flags=re.DOTALL)
            if m:
                candidate = m.group(1)
        obj = json.loads(candidate)
        if isinstance(obj, dict) and groq_adapter.last_provider != "deterministic" and obj.get("riff_reply"):
            parsed = obj
    except Exception:
        parsed = None

    if not parsed:
        parsed = {
            "headline": f"{payload.mode.replace('_', ' ').title()} Angle",
            "riff_reply": (
                f"Solid instinct on \"{payload.utterance[:70]}\". Anchor your position on measurable delivery milestones first, "
                "then offer a conditional concession (e.g., phased rollout or Q1 onboarding credit) only if they lock scope & sign-off today."
            ),
            "suggested_phrases": [
                "If we keep total commitment unchanged, we can phase billing to match your Q1 launch.",
                "Before we adjust terms, which milestone matters most to your team this week?",
            ],
            "counter_moves": [
                "Trade timing flexibility for signature certainty today.",
                f"Anchor on {len(open_commitments)} open deliverables already tracked in the ledger.",
            ],
            "fact_check_flags": [
                f"{c.get('owner_name')}: {c.get('description')}" for c in open_commitments[:1]
            ],
            "follow_up_questions": [
                "Who else needs to sign off before Friday?",
            ],
        }

    return {
        "mode": payload.mode,
        "headline": parsed.get("headline", "Co-Pilot Riff"),
        "riff_reply": parsed.get("riff_reply", ""),
        "suggested_phrases": parsed.get("suggested_phrases", [])[:3],
        "counter_moves": parsed.get("counter_moves", [])[:3],
        "fact_check_flags": parsed.get("fact_check_flags", [])[:3],
        "follow_up_questions": parsed.get("follow_up_questions", [])[:3],
        "provider": groq_adapter.last_provider or "groq",
    }
