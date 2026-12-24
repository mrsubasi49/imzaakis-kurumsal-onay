import secrets
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
from typing import Optional

from sqlalchemy.orm import Session

from .auth import generate_magic_token
from .config import APP_BASE_URL, GUEST_TOKEN_EXPIRE_HOURS
from .mailer import send_notification_email
from .models import ApprovalStep, AuditLog, Document, User, utcnow
from .pdf_engine import format_tr_dt, rebuild_document_pdf, save_signature_data_url


def log_audit(
    db: Session,
    *,
    document_id: int,
    actor_type: str,
    actor_name: str,
    action: str,
    details: str,
    actor_user_id: Optional[int] = None,
    actor_department: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> AuditLog:
    entry = AuditLog(
        document_id=document_id,
        actor_type=actor_type,
        actor_user_id=actor_user_id,
        actor_name=actor_name,
        actor_department=actor_department,
        action=action,
        details=details,
        ip_address=ip_address,
    )
    db.add(entry)
    db.flush()
    return entry


def activate_step(db: Session, document: Document, step: ApprovalStep) -> None:
    """Marks a sequential step ACTIVE, mints magic link if external, and dispatches notification."""
    now = utcnow()
    step.status = "ACTIVE"
    step.activated_at = now
    document.current_step_order = step.step_order
    document.updated_at = now

    if step.step_type == "EXTERNAL_CUSTOMER":
        raw_token, token_hash = generate_magic_token()
        step.magic_token_hash = token_hash
        step.token_expires_at = now + timedelta(hours=GUEST_TOKEN_EXPIRE_HOURS)
        action_url = f"{APP_BASE_URL}/imza/{raw_token}"
        exp_str = format_tr_dt(step.token_expires_at)

        send_notification_email(
            db,
            document_id=document.id,
            recipient_email=step.approver_email,
            recipient_name=step.approver_name,
            subject=f"[İmza Talebi] {document.doc_code} — {document.title}",
            badge="HARİCİ MÜŞTERİ ONAYI",
            badge_color="#1D4ED8",
            heading="Doküman İnceleme ve Dijital İmza Talebi",
            body_html=(
                f"<p>Sayın <b>{escape(step.approver_name)}</b> ({escape(step.department_name_snapshot)}),</p>"
                f"<p><b>{escape(document.title)}</b> ({escape(document.doc_code)}) başlıklı doküman "
                f"onayınız ve dijital imzanız için hazır durumdadır.</p>"
                f"<p>Sisteme kayıt olmanıza gerek kalmadan aşağıdaki tek kullanımlık güvenli bağlantı "
                f"üzerinden dokümanı inceleyip onaylayabilir veya ret gerekçenizle iade edebilirsiniz.</p>"
                f"<p style='font-size:13px;color:#475569;'><b>Geçerlilik Sonu:</b> {exp_str} (TRT)</p>"
            ),
            body_text=(
                f"Sayın {step.approver_name},\n\n"
                f"{document.doc_code} - {document.title} dokümanı onayınızı bekliyor.\n"
                f"Güvenli imza bağlantısı ({exp_str} tarihine kadar geçerlidir): {action_url}\n"
            ),
            notification_type="GUEST_MAGIC_LINK",
            cta_label="Dokümanı Görüntüle ve İmzala",
            cta_url=action_url,
        )
        log_audit(
            db,
            document_id=document.id,
            actor_type="SYSTEM",
            actor_name="İmzaAkış İş Akışı",
            action="EMAIL_SENT",
            details=(
                f"Harici müşteri ({step.approver_name} · {step.approver_email}) için "
                f"{GUEST_TOKEN_EXPIRE_HOURS} saat geçerli şifreli imza bağlantısı gönderildi."
            ),
        )
    else:
        action_url = f"{APP_BASE_URL}/dokuman/{document.id}"
        send_notification_email(
            db,
            document_id=document.id,
            recipient_email=step.approver_email,
            recipient_name=step.approver_name,
            subject=f"[Onay Sırası Sizde] {document.doc_code} — {document.title}",
            badge=f"ADIM {step.step_order} · {step.department_name_snapshot.upper()}",
            badge_color="#D97706",
            heading="Onayınızı Bekleyen Doküman Var",
            body_html=(
                f"<p>Sayın <b>{escape(step.approver_name)}</b>,</p>"
                f"<p><b>{escape(document.doc_code)}</b> kodlu <b>{escape(document.title)}</b> dokümanı "
                f"sıralı onay akışında <b>{escape(step.department_name_snapshot)}</b> aşamasına ulaştı.</p>"
                f"<p>Dokümanı önizlemek ve dijital imzanızla onaylamak için aşağıdaki bağlantıyı kullanabilirsiniz.</p>"
            ),
            body_text=(
                f"Sayın {step.approver_name},\n\n"
                f"{document.doc_code} - {document.title} dokümanı onayınızı bekliyor.\n"
                f"Onay ekranı: {action_url}\n"
            ),
            notification_type="APPROVAL_REQUEST",
            cta_label="Onay Ekranına Git",
            cta_url=action_url,
        )
        log_audit(
            db,
            document_id=document.id,
            actor_type="SYSTEM",
            actor_name="İmzaAkış İş Akışı",
            action="STEP_ACTIVATED",
            details=(
                f"Adım {step.step_order} ({step.department_name_snapshot} — {step.approver_name}) "
                f"aktif edildi ve e-posta bildirimi iletildi."
            ),
        )


def process_step_approval(
    db: Session,
    *,
    document: Document,
    step: ApprovalStep,
    signature_data_url: Optional[str],
    signature_method: str,
    use_saved_signature: bool,
    save_as_default: bool,
    note: Optional[str],
    actor_user: Optional[User],
    client_ip: str,
) -> Document:
    """Executes approval, stamps signature on PDF, advances to next step or locks final PDF."""
    if document.status != "IN_PROGRESS" or document.is_locked:
        raise ValueError("Bu doküman üzerinde artık işlem yapılamaz.")
    if step.status != "ACTIVE":
        raise ValueError("Bu onay adımı şu an aktif değil veya daha önce tamamlanmış.")

    # Resolve signature image path
    sig_path: Optional[Path] = None
    if use_saved_signature:
        if not actor_user or not actor_user.saved_signature_path or not Path(actor_user.saved_signature_path).exists():
            raise ValueError("Profilinizde kayıtlı bir imza görseli bulunamadı.")
        sig_path = Path(actor_user.saved_signature_path)
        signature_method = "SAVED"
    else:
        if not signature_data_url:
            raise ValueError("Onay işlemi için dijital imza zorunludur.")
        sig_path = save_signature_data_url(
            signature_data_url,
            f"doc_{document.id}_step_{step.id}_{secrets.token_hex(4)}",
        )
        if save_as_default and actor_user:
            user_sig_path = save_signature_data_url(signature_data_url, f"user_{actor_user.id}_saved")
            actor_user.saved_signature_path = str(user_sig_path)

    now = utcnow()
    step.status = "APPROVED"
    step.signature_image_path = str(sig_path)
    step.signature_method = signature_method
    step.action_note = (note or "").strip() or None
    step.verification_code = f"SIG-{secrets.token_hex(4).upper()}"
    step.signer_ip = client_ip
    step.acted_at = now
    # Invalidate guest token once used
    if step.step_type == "EXTERNAL_CUSTOMER":
        step.magic_token_hash = None

    document.updated_at = now

    actor_type = "GUEST" if step.step_type == "EXTERNAL_CUSTOMER" else "USER"
    log_audit(
        db,
        document_id=document.id,
        actor_type=actor_type,
        actor_user_id=actor_user.id if actor_user else None,
        actor_name=step.approver_name,
        actor_department=step.department_name_snapshot,
        action="STEP_APPROVED",
        details=(
            f"Adım {step.step_order} onaylandı ve dijital imza basıldı "
            f"(Yöntem: {signature_method}, Doğrulama: {step.verification_code})."
            + (f" Not: {step.action_note}" if step.action_note else "")
        ),
        ip_address=client_ip,
    )

    all_steps = sorted(document.steps, key=lambda s: s.step_order)
    next_step = next((s for s in all_steps if s.step_order > step.step_order and s.status == "WAITING"), None)

    if next_step:
        activate_step(db, document, next_step)
        pdf_path, _ = rebuild_document_pdf(document, all_steps, is_final=False)
        document.current_pdf_path = str(pdf_path)
    else:
        # Final step completed -> lock document & seal PDF
        document.status = "COMPLETED"
        document.is_locked = True
        document.current_step_order = 0
        document.completed_at = now
        pdf_path, sha256_hex = rebuild_document_pdf(document, all_steps, is_final=True)
        document.current_pdf_path = str(pdf_path)
        document.final_sha256 = sha256_hex

        log_audit(
            db,
            document_id=document.id,
            actor_type="SYSTEM",
            actor_name="İmzaAkış Mühürleme Servisi",
            action="DOCUMENT_LOCKED",
            details=f"Tüm onaylar tamamlandı. Final PDF kilitlendi. SHA-256: {sha256_hex[:24]}...",
            ip_address=client_ip,
        )

        # Notify initiator (and optionally all participants)
        recipients: dict[str, str] = {}
        if document.created_by:
            recipients[document.created_by.email] = document.created_by.full_name
        if document.notify_all_on_complete:
            for s in all_steps:
                recipients[s.approver_email] = s.approver_name

        doc_url = f"{APP_BASE_URL}/dokuman/{document.id}"
        for email_addr, name in recipients.items():
            send_notification_email(
                db,
                document_id=document.id,
                recipient_email=email_addr,
                recipient_name=name,
                subject=f"[Tamamlandı & İmzalandı] {document.doc_code} — {document.title}",
                badge="NİHAİ ONAY TAMAMLANDI",
                badge_color="#059669",
                heading="Doküman Tüm Taraflarca İmzalandı ve Kilitlendi",
                body_html=(
                    f"<p>Sayın <b>{escape(name)}</b>,</p>"
                    f"<p><b>{escape(document.doc_code)}</b> kodlu <b>{escape(document.title)}</b> dokümanının "
                    f"tüm onay adımları başarıyla tamamlanmıştır.</p>"
                    f"<p>Tüm dijital imzaların ve tarih damgalarının işlendiği kilitli final PDF dosyası "
                    f"arşivlenmiştir.</p>"
                    f"<p style='font-size:12px;color:#475569;font-family:monospace;'>SHA-256 Mührü: {sha256_hex}</p>"
                ),
                body_text=(
                    f"Sayın {name},\n\n"
                    f"{document.doc_code} - {document.title} dokümanı tüm onayları tamamlayarak kilitlenmiştir.\n"
                    f"SHA-256 Mührü: {sha256_hex}\n"
                    f"Detay: {doc_url}\n"
                ),
                notification_type="COMPLETED_FINAL_PDF",
                cta_label="Kilitli Final PDF'i Görüntüle",
                cta_url=doc_url,
                attachment_path=str(pdf_path),
            )

    db.commit()
    db.refresh(document)
    return document


def process_step_rejection(
    db: Session,
    *,
    document: Document,
    step: ApprovalStep,
    reason: str,
    actor_user: Optional[User],
    client_ip: str,
) -> Document:
    """Executes mandatory-reason rejection, cancels remaining steps, updates PDF, notifies initiator."""
    if document.status != "IN_PROGRESS" or document.is_locked:
        raise ValueError("Bu doküman üzerinde artık işlem yapılamaz.")
    if step.status != "ACTIVE":
        raise ValueError("Bu onay adımı şu an aktif değil.")
    clean_reason = reason.strip()
    if len(clean_reason) < 5:
        raise ValueError("Ret gerekçesi en az 5 karakter olmalıdır.")

    now = utcnow()
    step.status = "REJECTED"
    step.action_note = clean_reason
    step.signer_ip = client_ip
    step.acted_at = now
    if step.step_type == "EXTERNAL_CUSTOMER":
        step.magic_token_hash = None

    all_steps = sorted(document.steps, key=lambda s: s.step_order)
    for s in all_steps:
        if s.step_order > step.step_order and s.status == "WAITING":
            s.status = "CANCELLED"

    document.status = "REJECTED"
    document.current_step_order = 0
    document.updated_at = now

    actor_type = "GUEST" if step.step_type == "EXTERNAL_CUSTOMER" else "USER"
    log_audit(
        db,
        document_id=document.id,
        actor_type=actor_type,
        actor_user_id=actor_user.id if actor_user else None,
        actor_name=step.approver_name,
        actor_department=step.department_name_snapshot,
        action="STEP_REJECTED",
        details=f"Adım {step.step_order} reddedildi. Gerekçe: {clean_reason}",
        ip_address=client_ip,
    )

    pdf_path, _ = rebuild_document_pdf(document, all_steps, is_final=False)
    document.current_pdf_path = str(pdf_path)

    if document.created_by:
        doc_url = f"{APP_BASE_URL}/dokuman/{document.id}"
        send_notification_email(
            db,
            document_id=document.id,
            recipient_email=document.created_by.email,
            recipient_name=document.created_by.full_name,
            subject=f"[Reddedildi] {document.doc_code} — {document.title}",
            badge="ONAY REDDEDİLDİ",
            badge_color="#DC2626",
            heading="Başlattığınız Onay Süreci Reddedildi",
            body_html=(
                f"<p>Sayın <b>{escape(document.created_by.full_name)}</b>,</p>"
                f"<p><b>{escape(document.doc_code)}</b> kodlu <b>{escape(document.title)}</b> dokümanı, "
                f"<b>{escape(step.department_name_snapshot)}</b> aşamasında "
                f"<b>{escape(step.approver_name)}</b> tarafından reddedilmiştir.</p>"
                f"<div style='background:#FEF2F2;border-left:4px solid #DC2626;padding:12px 14px;margin:14px 0;border-radius:4px;'>"
                f"<div style='font-size:12px;font-weight:700;color:#991B1B;margin-bottom:4px;'>RET GEREKÇESİ</div>"
                f"<div style='font-size:14px;color:#7F1D1D;'>{escape(clean_reason)}</div>"
                f"</div>"
            ),
            body_text=(
                f"Sayın {document.created_by.full_name},\n\n"
                f"{document.doc_code} - {document.title} dokümanı {step.department_name_snapshot} / {step.approver_name} "
                f"tarafından reddedildi.\nRet Gerekçesi: {clean_reason}\n"
                f"Detay: {doc_url}\n"
            ),
            notification_type="REJECTED",
            cta_label="Süreci İncele",
            cta_url=doc_url,
        )

    db.commit()
    db.refresh(document)
    return document
