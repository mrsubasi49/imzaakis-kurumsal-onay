import smtplib
from email.message import EmailMessage
from html import escape
from pathlib import Path
from typing import Optional

from sqlalchemy.orm import Session

from .config import (
    COMPANY_NAME,
    SMTP_ENABLED,
    SMTP_FROM,
    SMTP_HOST,
    SMTP_PASSWORD,
    SMTP_PORT,
    SMTP_USE_TLS,
    SMTP_USER,
)
from .models import EmailNotification


def _render_html_shell(badge: str, badge_color: str, heading: str, body_html: str, cta_label: Optional[str] = None, cta_url: Optional[str] = None) -> str:
    cta_block = ""
    if cta_label and cta_url:
        cta_block = f"""
        <div style="margin:24px 0 8px;">
          <a href="{escape(cta_url)}" style="display:inline-block;background:#0F1E33;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:6px;">
            {escape(cta_label)}
          </a>
        </div>
        <p style="font-size:12px;color:#64748B;word-break:break-all;margin-top:10px;">
          Bağlantı: {escape(cta_url)}
        </p>
        """
    return f"""
    <div style="font-family:'Segoe UI',Arial,sans-serif;background:#F4F6F9;padding:24px;color:#0F172A;">
      <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
        <div style="background:#0F1E33;padding:18px 24px;color:#FFFFFF;">
          <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#94A3B8;">{escape(COMPANY_NAME)}</div>
          <div style="font-size:18px;font-weight:700;margin-top:2px;">İmzaAkış · Kurumsal Doküman Onay Sistemi</div>
        </div>
        <div style="padding:24px;">
          <span style="display:inline-block;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:700;background:{badge_color};color:#FFFFFF;letter-spacing:0.04em;">
            {escape(badge)}
          </span>
          <h2 style="margin:14px 0 12px;font-size:18px;color:#0F1E33;">{escape(heading)}</h2>
          <div style="font-size:14px;line-height:1.6;color:#334155;">
            {body_html}
          </div>
          {cta_block}
        </div>
        <div style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:14px 24px;font-size:12px;color:#64748B;">
          Bu e-posta {escape(COMPANY_NAME)} İmzaAkış doküman onay platformu tarafından otomatik gönderilmiştir.
        </div>
      </div>
    </div>
    """


def send_notification_email(
    db: Session,
    *,
    document_id: Optional[int],
    recipient_email: str,
    recipient_name: str,
    subject: str,
    badge: str,
    badge_color: str,
    heading: str,
    body_html: str,
    body_text: str,
    notification_type: str,
    cta_label: Optional[str] = None,
    cta_url: Optional[str] = None,
    attachment_path: Optional[str] = None,
) -> EmailNotification:
    full_html = _render_html_shell(badge, badge_color, heading, body_html, cta_label, cta_url)
    delivery_mode = "SIMULATED"
    error_msg = None

    if SMTP_ENABLED and SMTP_HOST:
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = SMTP_FROM
            msg["To"] = f"{recipient_name} <{recipient_email}>"
            msg.set_content(body_text)
            msg.add_alternative(full_html, subtype="html")

            if attachment_path and Path(attachment_path).exists():
                pdf_bytes = Path(attachment_path).read_bytes()
                msg.add_attachment(
                    pdf_bytes,
                    maintype="application",
                    subtype="pdf",
                    filename=Path(attachment_path).name,
                )

            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as server:
                if SMTP_USE_TLS:
                    server.starttls()
                if SMTP_USER:
                    server.login(SMTP_USER, SMTP_PASSWORD)
                server.send_message(msg)
            delivery_mode = "SMTP_SENT"
        except Exception as exc:
            delivery_mode = "SMTP_FAILED"
            error_msg = str(exc)

    notif = EmailNotification(
        document_id=document_id,
        recipient_email=recipient_email,
        recipient_name=recipient_name,
        subject=subject,
        body_html=full_html,
        body_text=body_text,
        action_url=cta_url,
        attachment_path=attachment_path,
        notification_type=notification_type,
        delivery_mode=delivery_mode,
        error_message=error_msg,
    )
    db.add(notif)
    db.flush()
    return notif
