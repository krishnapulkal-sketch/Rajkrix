from typing import Any, Dict, List, Optional
from uuid import UUID
import json
import os
import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from sqlalchemy import text
from apps.api.app.core.security import get_current_user_id
from apps.api.app.core.db import get_tenant_session
from apps.api.app.services.document_service import DocumentService
from apps.api.app.schemas.document import DocumentResponse
from apps.api.app.providers.groq_adapter import GroqAdapter

router = APIRouter(prefix="/documents", tags=["documents"])
groq_adapter = GroqAdapter()

@router.post("/upload", response_model=DocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    meeting_id: Optional[UUID] = Form(None),
    project_id: Optional[UUID] = Form(None),
    user_id: str = Depends(get_current_user_id)
):
    # Read file content
    content = await file.read()

    # 1. Validate magic bytes and format
    file_type = DocumentService.validate_file(content, file.filename or "unknown")

    # 2. Compute SHA-256
    checksum = DocumentService.compute_sha256(content)

    # 3. Extract text
    extraction = DocumentService.extract_text(content, file_type)

    doc_id = uuid.uuid4()
    storage_path = f"documents/{user_id}/{doc_id}_{file.filename}"
    extracted_text_storage_path = None
    inline_text = None

    if extraction.is_inline:
        inline_text = extraction.text
    else:
        # Text exceeds 64KB -> save to external storage path
        extracted_text_storage_path = f"documents/{user_id}/{doc_id}_extracted.txt"
        # In local filesystem mode or Supabase storage, ensure parent directory
        local_extracted_dir = os.path.join("storage", "extracted", user_id)
        os.makedirs(local_extracted_dir, exist_ok=True)
        local_file_path = os.path.join(local_extracted_dir, f"{doc_id}.txt")
        with open(local_file_path, "w", encoding="utf-8") as f:
            f.write(extraction.text)

    # Also persist raw file locally if in local storage mode
    local_raw_dir = os.path.join("storage", "raw", user_id)
    os.makedirs(local_raw_dir, exist_ok=True)
    with open(os.path.join(local_raw_dir, f"{doc_id}_{file.filename}"), "wb") as f:
        f.write(content)

    async with get_tenant_session(user_id) as session:
        # Validate meeting/project composite ownership if specified
        if meeting_id:
            m_check = await session.execute(
                text("SELECT id FROM public.meetings WHERE id = :m_id AND user_id = :u_id;"),
                {"m_id": str(meeting_id), "u_id": user_id}
            )
            if not m_check.scalar():
                raise HTTPException(status_code=400, detail="Meeting does not belong to user")

        if project_id:
            p_check = await session.execute(
                text("SELECT id FROM public.projects WHERE id = :p_id AND user_id = :u_id;"),
                {"p_id": str(project_id), "u_id": user_id}
            )
            if not p_check.scalar():
                raise HTTPException(status_code=400, detail="Project does not belong to user")

        ins_res = await session.execute(
            text("""
            INSERT INTO public.documents (
                id, user_id, meeting_id, project_id, filename, storage_path,
                file_type, file_size_bytes, sha256_checksum, processing_status,
                inline_extracted_text, extracted_text_storage_path
            )
            VALUES (
                :id, :user_id, :meeting_id, :project_id, :filename, :storage_path,
                :file_type, :file_size_bytes, :sha256_checksum, 'extracted',
                :inline_extracted_text, :extracted_text_storage_path
            )
            RETURNING *;
            """),
            {
                "id": str(doc_id),
                "user_id": user_id,
                "meeting_id": str(meeting_id) if meeting_id else None,
                "project_id": str(project_id) if project_id else None,
                "filename": file.filename or "uploaded_document",
                "storage_path": storage_path,
                "file_type": file_type,
                "file_size_bytes": len(content),
                "sha256_checksum": checksum,
                "inline_extracted_text": inline_text,
                "extracted_text_storage_path": extracted_text_storage_path
            }
        )
        return dict(ins_res.mappings().first())

@router.get("", response_model=List[DocumentResponse])
async def list_documents(
    meeting_id: Optional[UUID] = None,
    project_id: Optional[UUID] = None,
    user_id: str = Depends(get_current_user_id)
):
    async with get_tenant_session(user_id) as session:
        query = "SELECT * FROM public.documents WHERE user_id = :user_id"
        params = {"user_id": user_id}
        if meeting_id:
            query += " AND meeting_id = :meeting_id"
            params["meeting_id"] = str(meeting_id)
        if project_id:
            query += " AND project_id = :project_id"
            params["project_id"] = str(project_id)
        query += " ORDER BY created_at DESC;"

        res = await session.execute(text(query), params)
        return [dict(r) for r in res.mappings().all()]

@router.get("/{document_id}", response_model=DocumentResponse)
async def get_document(document_id: UUID, user_id: str = Depends(get_current_user_id)):
    async with get_tenant_session(user_id) as session:
        res = await session.execute(
            text("SELECT * FROM public.documents WHERE id = :d_id AND user_id = :u_id;"),
            {"d_id": str(document_id), "u_id": user_id}
        )
        doc = res.mappings().first()
        if not doc:
            raise HTTPException(status_code=404, detail="Document not found")
        return dict(doc)

@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(document_id: UUID, user_id: str = Depends(get_current_user_id)):
    async with get_tenant_session(user_id) as session:
        del_res = await session.execute(
            text("DELETE FROM public.documents WHERE id = :d_id AND user_id = :u_id RETURNING id, filename;"),
            {"d_id": str(document_id), "u_id": user_id}
        )
        deleted = del_res.mappings().first()
        if not deleted:
            raise HTTPException(status_code=404, detail="Document not found")

    raw_path = os.path.join("storage", "raw", user_id, f"{document_id}_{deleted['filename']}")
    extracted_path = os.path.join("storage", "extracted", user_id, f"{document_id}.txt")
    for p in (raw_path, extracted_path):
        if os.path.exists(p):
            try:
                os.remove(p)
            except OSError:
                pass


def _deterministic_document_analysis(doc_text: str, commitments: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Fallback analyzer when offline or when LLM output cannot be parsed."""
    lines = [ln.strip() for ln in doc_text.splitlines() if ln.strip()]
    summary = " ".join(lines[:3])[:450] or "Document uploaded and indexed."

    # Extract numbers/figures/currencies/percentages
    num_matches = re.findall(r"(?:\$|USD|EUR|£)?\b\d[\d,\.]*(?:\s*(?:%|M|K|B|million|billion|days?|weeks?|months?|years?))?\b", doc_text, flags=re.IGNORECASE)
    key_numbers: List[Dict[str, str]] = []
    seen_nums = set()
    for match in num_matches:
        clean = match.strip()
        if len(clean) >= 2 and clean not in seen_nums and any(c in clean for c in "$%MKmk0123456789"):
            # Find surrounding sentence
            snippet = next((ln for ln in lines if clean in ln), clean)
            key_numbers.append({"value": clean, "context": snippet[:180]})
            seen_nums.add(clean)
        if len(key_numbers) >= 6:
            break

    # Extract deadline-like sentences
    deadline_keywords = ("deadline", "due", "by ", "before ", "q1", "q2", "q3", "q4", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec", "2025", "2026", "2027")
    deadlines: List[Dict[str, str]] = []
    for ln in lines:
        low = ln.lower()
        if any(k in low for k in deadline_keywords):
            deadlines.append({"date_or_milestone": ln[:90], "quote": ln[:220]})
        if len(deadlines) >= 5:
            break

    direct_citations = [
        {
            "claim_text": ln[:140],
            "quote": ln[:240],
            "epistemic_class": "direct_fact",
        }
        for ln in lines[:4]
    ]

    contradictions: List[Dict[str, str]] = []
    doc_lower = doc_text.lower()
    for c in commitments:
        desc = str(c.get("description") or "")
        tokens = [w for w in re.findall(r"[a-zA-Z]{4,}", desc.lower()) if w not in ("with", "that", "this", "from", "will", "have", "about")]
        overlap = sum(1 for t in tokens if t in doc_lower)
        if overlap >= 2 and ("delay" in doc_lower or "cancel" in doc_lower or "change" in doc_lower or "postpone" in doc_lower or "instead" in doc_lower):
            contradictions.append({
                "claim": "Document references an active commitment with potential scope or schedule shift.",
                "existing_promise": f"{c.get('owner_name', 'Owner')}: {desc}",
                "severity": "medium",
            })
        if len(contradictions) >= 3:
            break

    return {
        "summary": summary,
        "key_numbers": key_numbers,
        "deadlines": deadlines,
        "contradictions": contradictions,
        "direct_citations": direct_citations,
    }


@router.post("/{document_id}/analyze")
async def analyze_document(
    document_id: UUID,
    user_id: str = Depends(get_current_user_id)
):
    """
    Analyze an uploaded Agenda, Proposal, or Contract PDF/DOCX/TXT:
    extracts key numbers, deadlines, potential contradictions against past commitments,
    and clickable direct_fact evidence citations.
    """
    async with get_tenant_session(user_id) as session:
        doc_res = await session.execute(
            text("""
            SELECT id, filename, file_type, meeting_id, inline_extracted_text, extracted_text_storage_path
            FROM public.documents
            WHERE id = :d_id AND user_id = :u_id;
            """),
            {"d_id": str(document_id), "u_id": user_id}
        )
        doc = doc_res.mappings().first()
        if not doc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

        comm_res = await session.execute(
            text("""
            SELECT owner_name, description, due_date, status
            FROM public.commitments
            WHERE user_id = :u_id AND status IN ('pending', 'in_progress')
            ORDER BY due_date ASC NULLS LAST
            LIMIT 25;
            """),
            {"u_id": user_id}
        )
        open_commitments = [dict(r) for r in comm_res.mappings().all()]

    doc_text = doc.get("inline_extracted_text") or ""
    if not doc_text:
        extracted_path = os.path.join("storage", "extracted", user_id, f"{document_id}.txt")
        if os.path.exists(extracted_path):
            with open(extracted_path, "r", encoding="utf-8", errors="ignore") as fh:
                doc_text = fh.read()

    if not doc_text.strip():
        return {
            "document_id": str(document_id),
            "filename": doc["filename"],
            "summary": "Document contained no extractable text.",
            "key_numbers": [],
            "deadlines": [],
            "contradictions": [],
            "direct_citations": [],
        }

    commitments_context = "\n".join(
        f"- [{c.get('owner_name')}] {c.get('description')} (due: {c.get('due_date') or 'unset'}, status: {c.get('status')})"
        for c in open_commitments
    ) or "None."

    system_prompt = (
        "You are an Epistemic Executive Document & Contract Analyst. "
        "Analyze the uploaded document against existing commitments. "
        "Every direct_citations item MUST quote verbatim from the document and be labeled epistemic_class='direct_fact'. "
        "Return strict JSON with keys:\n"
        "{\n"
        '  "summary": "2-sentence executive summary",\n'
        '  "key_numbers": [{"value": "$500K / 15%", "context": "short explanation"}],\n'
        '  "deadlines": [{"date_or_milestone": "Oct 30 / Q4", "quote": "verbatim sentence"}],\n'
        '  "contradictions": [{"claim": "what doc states", "existing_promise": "prior commitment", "severity": "high|medium|low"}],\n'
        '  "direct_citations": [{"claim_text": "extracted claim", "quote": "exact verbatim quote", "epistemic_class": "direct_fact"}]\n'
        "}"
    )
    user_msg = (
        f"FILENAME: {doc['filename']}\n\n"
        f"EXISTING ACTIVE COMMITMENTS:\n{commitments_context}\n\n"
        f"DOCUMENT TEXT (truncated to 12000 chars):\n{doc_text[:12000]}"
    )

    parsed: Optional[Dict[str, Any]] = None
    try:
        raw_resp = await groq_adapter.complete(
            system_prompt=system_prompt,
            user_message=user_msg,
            max_tokens=1600,
            temperature=0.1,
        )
        candidate = raw_resp.strip()
        if "```" in candidate:
            match = re.search(r"```(?:json)?\s*(\{.*\})\s*```", candidate, flags=re.DOTALL)
            if match:
                candidate = match.group(1)
        data = json.loads(candidate)
        if (
            isinstance(data, dict)
            and groq_adapter.last_provider != "deterministic"
            and isinstance(data.get("key_numbers"), list)
            and isinstance(data.get("direct_citations"), list)
        ):
            parsed = data
    except Exception:
        parsed = None

    if not parsed:
        parsed = _deterministic_document_analysis(doc_text, open_commitments)

    return {
        "document_id": str(document_id),
        "filename": doc["filename"],
        "file_type": doc["file_type"],
        "summary": parsed.get("summary", ""),
        "key_numbers": parsed.get("key_numbers", []),
        "deadlines": parsed.get("deadlines", []),
        "contradictions": parsed.get("contradictions", []),
        "direct_citations": [
            {**item, "epistemic_class": "direct_fact"}
            for item in parsed.get("direct_citations", [])
            if isinstance(item, dict)
        ],
        "extracted_char_count": len(doc_text),
    }
