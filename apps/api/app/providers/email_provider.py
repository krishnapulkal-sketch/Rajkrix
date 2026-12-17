import html
import os
from typing import Any, Dict, List, Optional
import httpx
from apps.api.app.core.config import settings


class EmailProvider:
    """Human-approved transactional email dispatcher supporting Resend and SendGrid."""

    def __init__(self) -> None:
        self.resend_key = (
            os.getenv("RESEND_API_KEY")
            or (
                settings.EMAIL_PROVIDER_API_KEY
                if (settings.EMAIL_PROVIDER_API_KEY or "").startswith("re_")
                else ""
            )
            or ""
        ).strip()
        self.sendgrid_key = (
            os.getenv("SENDGRID_API_KEY")
            or (
                settings.EMAIL_PROVIDER_API_KEY
                if (settings.EMAIL_PROVIDER_API_KEY or "").startswith("SG.")
                else ""
            )
            or ""
        ).strip()
        self.from_address = (settings.EMAIL_FROM_ADDRESS or "").strip()

    def configured_provider(self) -> Optional[str]:
        if self.resend_key:
            return "resend"
        if self.sendgrid_key:
            return "sendgrid"
        return None

    async def send_email(
        self,
        to_emails: List[str],
        subject: str,
        body_text: str,
        body_html: Optional[str] = None,
    ) -> Dict[str, Any]:
        recipients = [e.strip() for e in to_emails if e and "@" in e]
        if not recipients:
            return {
                "sent": False,
                "provider": self.configured_provider() or "none",
                "message_id": None,
                "error": "At least one valid recipient email address is required.",
            }

        rendered_html = body_html or (
            "<div style=\"font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; "
            "color: #0E111B; line-height: 1.6; max-width: 680px;\">"
            + "<br/>".join(html.escape(line) for line in body_text.splitlines())
            + "</div>"
        )

        # Try Resend first if configured
        if self.resend_key:
            free_domains = ("@gmail.com", "@yahoo.com", "@outlook.com", "@hotmail.com")
            if self.from_address and not any(self.from_address.lower().endswith(d) for d in free_domains):
                sender = self.from_address
            else:
                sender = "Executive Prep <onboarding@resend.dev>"
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    resp = await client.post(
                        "https://api.resend.com/emails",
                        headers={
                            "Authorization": f"Bearer {self.resend_key}",
                            "Content-Type": "application/json",
                        },
                        json={
                            "from": sender,
                            "to": recipients,
                            "subject": subject,
                            "text": body_text,
                            "html": rendered_html,
                        },
                    )
                if 200 <= resp.status_code < 300:
                    data = resp.json()
                    return {
                        "sent": True,
                        "provider": "resend",
                        "message_id": data.get("id"),
                        "from_address": sender,
                        "note": None,
                    }
                resend_err = resp.text[:300]
            except Exception as exc:
                resend_err = str(exc)
        else:
            resend_err = None

        # Fallback to SendGrid if configured
        if self.sendgrid_key:
            sender = self.from_address or "noreply@executiveprep.app"
            try:
                async with httpx.AsyncClient(timeout=15.0) as client:
                    resp = await client.post(
                        "https://api.sendgrid.com/v3/mail/send",
                        headers={
                            "Authorization": f"Bearer {self.sendgrid_key}",
                            "Content-Type": "application/json",
                        },
                        json={
                            "personalizations": [{"to": [{"email": r} for r in recipients]}],
                            "from": {"email": sender},
                            "subject": subject,
                            "content": [
                                {"type": "text/plain", "value": body_text},
                                {"type": "text/html", "value": rendered_html},
                            ],
                        },
                    )
                if 200 <= resp.status_code < 300:
                    return {
                        "sent": True,
                        "provider": "sendgrid",
                        "message_id": resp.headers.get("x-message-id"),
                        "from_address": sender,
                        "note": None,
                    }
                sg_err = resp.text[:300]
            except Exception as exc:
                sg_err = str(exc)
        else:
            sg_err = None

        combined_err = " | ".join(x for x in [resend_err, sg_err] if x)
        if not self.resend_key and not self.sendgrid_key:
            combined_err = "No email provider API key configured (RESEND_API_KEY or SENDGRID_API_KEY)."

        return {
            "sent": False,
            "provider": self.configured_provider() or "none",
            "message_id": None,
            "from_address": self.from_address or None,
            "error": combined_err,
        }

