from datetime import datetime, timezone
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import text
from apps.api.app.core.security import get_current_user_id
from apps.api.app.core.db import get_tenant_session
from apps.api.app.services.briefing_service import BriefingService
from apps.api.app.services.outcome_service import OutcomeService
from apps.api.app.schemas.briefing import (
    BriefingResponse, BriefingGenerationRequest, BriefingFollowUpRequest, BriefingFollowUpResponse
)
from apps.api.app.providers.groq_adapter import GroqAdapter
from apps.api.app.providers.email_provider import EmailProvider

router = APIRouter(prefix="/briefings", tags=["briefings"])
briefing_service = BriefingService()
outcome_service = OutcomeService()
groq_adapter = GroqAdapter()
email_provider = EmailProvider()


@router.post("/generate", response_model=BriefingResponse, status_code=status.HTTP_200_OK)
async def generate_briefing(
    payload: BriefingGenerationRequest,
    user_id: str = Depends(get_current_user_id)
):
    result = await briefing_service.generate_and_promote_briefing(
        user_id=user_id,
        meeting_id=payload.meeting_id,
        force_refresh=payload.force_refresh
    )
    return result


@router.get("/meeting/{meeting_id}/latest", response_model=BriefingResponse)
async def get_latest_briefing(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        # Fetch latest briefing
        b_res = await session.execute(
            text("""
            SELECT id, user_id, meeting_id, version, is_latest,
                   summary AS executive_summary,
                   assumptions_and_gaps AS attendee_profiles,
                   strategic_questions AS strategic_priorities,
                   talking_points,
                   conflicts_detected,
                   degraded_reason,
                   created_at
            FROM public.briefings
            WHERE meeting_id = :m_id AND user_id = :u_id AND is_latest = TRUE;
            """),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        briefing = b_res.mappings().first()
        if not briefing:
            raise HTTPException(status_code=404, detail="No briefing generated for this meeting")

        briefing_dict = dict(briefing)

        # Fetch evidence items
        ev_res = await session.execute(
            text("""
            SELECT id, user_id, briefing_id, epistemic_class AS source_type, claim_text,
                   excerpt AS quote_or_content, source_id AS source_document_id,
                   (verified_at IS NOT NULL) AS verified,
                   NULL AS created_at
            FROM public.evidence_items
            WHERE briefing_id = :b_id AND user_id = :u_id;
            """),
            {"b_id": str(briefing["id"]), "u_id": user_id}
        )
        briefing_dict["evidence_items"] = [dict(r) for r in ev_res.mappings().all()]
        return briefing_dict


@router.get("/meeting/{meeting_id}/history", response_model=List[BriefingResponse])
async def get_briefing_history(
    meeting_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        b_res = await session.execute(
            text("""
            SELECT id, user_id, meeting_id, version, is_latest,
                   summary AS executive_summary,
                   assumptions_and_gaps AS attendee_profiles,
                   strategic_questions AS strategic_priorities,
                   talking_points,
                   conflicts_detected,
                   degraded_reason,
                   created_at
            FROM public.briefings
            WHERE meeting_id = :m_id AND user_id = :u_id
            ORDER BY version DESC;
            """),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        results = []
        for row in b_res.mappings().all():
            b_dict = dict(row)
            b_dict["evidence_items"] = []
            results.append(b_dict)
        return results


@router.post("/meeting/{meeting_id}/conversation", response_model=BriefingFollowUpResponse)
async def briefing_follow_up_conversation(
    meeting_id: UUID,
    payload: BriefingFollowUpRequest,
    user_id: str = Depends(get_current_user_id)
):
    """
    Follow-up conversation with the Agent about the given meeting briefing.
    Allows user to drill down, brainstorm talking points, or anticipate counter-arguments.
    """
    async with get_tenant_session(user_id) as session:
        # 1. Fetch meeting title and details
        m_res = await session.execute(
            text("SELECT id, title, purpose, notes FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        meeting = m_res.mappings().first()
        if not meeting:
            raise HTTPException(status_code=404, detail="Meeting not found")

        # 2. Fetch latest briefing
        b_res = await session.execute(
            text("""
            SELECT id,
                   summary AS executive_summary,
                   assumptions_and_gaps AS attendee_profiles,
                   strategic_questions AS strategic_priorities,
                   talking_points, conflicts_detected
            FROM public.briefings
            WHERE meeting_id = :m_id AND user_id = :u_id AND is_latest = TRUE;
            """),
            {"m_id": str(meeting_id), "u_id": user_id}
        )
        briefing = b_res.mappings().first()
        briefing_ctx = dict(briefing) if briefing else {
            "executive_summary": meeting["purpose"] or meeting["title"],
            "attendee_profiles": [],
            "strategic_priorities": [],
            "talking_points": [],
            "conflicts_detected": [],
        }

    # 3. Call GroqAdapter chat follow-up
    result = groq_adapter.chat_follow_up(
        meeting_title=meeting["title"],
        briefing_context=briefing_ctx,
        question=payload.question,
        history=payload.history
    )

    return BriefingFollowUpResponse(
        meeting_id=str(meeting_id),
        question=payload.question,
        answer=result.get("answer", ""),
        suggested_talking_points=result.get("suggested_talking_points", []),
        action_items=result.get("action_items", [])
    )


class MorningDigestSendRequest(BaseModel):
    recipient_email: Optional[str] = None
    meeting_id: Optional[UUID] = None
    include_unverified: bool = False
    approved_by_user: bool = True


@router.post("/digest/send")
async def send_morning_digest_email(
    payload: MorningDigestSendRequest,
    user_id: str = Depends(get_current_user_id)
):
    """
    Compose and dispatch a human-initiated Morning Briefing + Overdue Reminders digest email
    via Resend / SendGrid.
    """
    if not payload.approved_by_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit user confirmation is required to dispatch digest email."
        )

    async with get_tenant_session(user_id) as session:
        user_res = await session.execute(
            text("SELECT email, full_name FROM public.user_profiles WHERE id = :u_id LIMIT 1;"),
            {"u_id": user_id}
        )
        user_row = user_res.mappings().first()

        upcoming_res = await session.execute(
            text("""
            SELECT id, title, start_time, effective_importance AS importance, status
            FROM public.meetings
            WHERE user_id = :u_id AND status IN ('upcoming', 'in_progress')
            ORDER BY start_time ASC
            LIMIT 6;
            """),
            {"u_id": user_id}
        )
        upcoming_meetings = [dict(r) for r in upcoming_res.mappings().all()]

        target_briefing = None
        if payload.meeting_id:
            b_res = await session.execute(
                text("""
                SELECT m.title AS meeting_title, b.summary, b.strategic_questions, b.talking_points
                FROM public.briefings b
                JOIN public.meetings m ON m.id = b.meeting_id
                WHERE b.meeting_id = :m_id AND b.user_id = :u_id AND b.is_latest = TRUE
                LIMIT 1;
                """),
                {"m_id": str(payload.meeting_id), "u_id": user_id}
            )
            b_row = b_res.mappings().first()
            if b_row:
                target_briefing = dict(b_row)

    target_email = (payload.recipient_email or (user_row["email"] if user_row else None) or "").strip()
    if not target_email or "@" not in target_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No valid destination email address found for digest."
        )

    all_commitments = await outcome_service.list_commitments(user_id=user_id)
    today_iso = datetime.now(timezone.utc).date().isoformat()
    active_items = [c for c in all_commitments if c.get("status") in ("pending", "in_progress")]
    overdue_items = [
        c for c in active_items
        if c.get("due_date") and str(c["due_date"])[:10] < today_iso
    ]

    full_name = (user_row["full_name"] if user_row and user_row.get("full_name") else "Executive").strip()
    lines = [
        f"Good morning, {full_name}",
        f"Executive Prep Digest • {datetime.now(timezone.utc).strftime('%B %d, %Y')}",
        "",
        f"UPCOMING MEETINGS ({len(upcoming_meetings)}):",
    ]
    if upcoming_meetings:
        for m in upcoming_meetings:
            st = m["start_time"].strftime("%b %d %H:%M UTC") if hasattr(m["start_time"], "strftime") else str(m["start_time"])
            imp = str(m.get("importance") or "medium").upper()
            lines.append(f"  - [{imp}] {m['title']} ({st})")
    else:
        lines.append("  - No upcoming meetings scheduled.")

    lines.append("")
    lines.append(f"OVERDUE REMINDERS ({len(overdue_items)}):")
    if overdue_items:
        for item in overdue_items[:8]:
            lines.append(f"  - [{item.get('owner_name', 'Owner')}] {item.get('description', '')} (Due {item.get('due_date')})")
    else:
        lines.append("  - Zero overdue items — ledger is clear.")

    lines.append("")
    lines.append(f"ACTIVE REMINDERS ({len(active_items)}):")
    for item in active_items[:8]:
        due_txt = f" — due {item.get('due_date')}" if item.get("due_date") else ""
        lines.append(f"  - [{item.get('owner_name', 'Owner')}] {item.get('description', '')}{due_txt}")

    if target_briefing:
        lines.append("")
        lines.append(f"FEATURED BRIEFING — {target_briefing.get('meeting_title', 'Meeting')}:")
        lines.append(str(target_briefing.get("summary") or ""))

    subject = f"Morning Executive Briefing — {len(upcoming_meetings)} Meetings, {len(overdue_items)} Overdue"
    body_text = "\n".join(lines)

    result = await email_provider.send_email(
        to_emails=[target_email],
        subject=subject,
        body_text=body_text,
    )
    if not result.get("sent"):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=result.get("error") or "Email dispatch failed."
        )

    return {
        "status": "sent",
        "provider": result.get("provider"),
        "message_id": result.get("message_id"),
        "recipient": target_email,
        "subject": subject,
        "upcoming_count": len(upcoming_meetings),
        "overdue_count": len(overdue_items),
        "sent_at": datetime.now(timezone.utc).isoformat(),
    }
