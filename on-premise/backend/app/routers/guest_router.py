from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session, joinedload

from ..auth import get_client_ip, hash_token
from ..database import get_db
from ..models import ApprovalStep, Document, User
from ..schemas import ApproveRequest, GuestDocumentOut, RejectRequest
from ..workflow import log_audit, process_step_approval, process_step_rejection
from .documents_router import serialize_step

router = APIRouter(prefix="/api/guest", tags=["Harici Müşteri (Misafir) Onayı"])


def _resolve_guest_step(raw_token: str, db: Session) -> tuple[Document, ApprovalStep]:
    token_hash = hash_token(raw_token)
    step = (
        db.query(ApprovalStep)
        .options(
            joinedload(ApprovalStep.document)
            .joinedload(Document.created_by)
            .joinedload(User.department),
            joinedload(ApprovalStep.document).joinedload(Document.steps),
        )
        .filter(
            ApprovalStep.magic_token_hash == token_hash,
            ApprovalStep.step_type == "EXTERNAL_CUSTOMER",
        )
        .first()
    )
    if not step or not step.document:
        raise HTTPException(
            status_code=404,
            detail="Bu imza bağlantısı geçersiz, daha önce kullanılmış veya iptal edilmiştir.",
        )

    now = datetime.now(timezone.utc)
    if step.token_expires_at:
        exp = step.token_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if now > exp:
            raise HTTPException(
                status_code=410,
                detail="Bu imza bağlantısının geçerlilik süresi dolmuştur. Lütfen yeni bağlantı talep edin.",
            )

    if step.status != "ACTIVE" or step.document.status != "IN_PROGRESS":
        raise HTTPException(
            status_code=409,
            detail="Bu onay adımı artık aktif değildir.",
        )

    return step.document, step


@router.get("/{raw_token}", response_model=GuestDocumentOut)
def get_guest_document(raw_token: str, request: Request, db: Session = Depends(get_db)):
    doc, step = _resolve_guest_step(raw_token, db)
    log_audit(
        db,
        document_id=doc.id,
        actor_type="GUEST",
        actor_name=step.approver_name,
        actor_department=step.department_name_snapshot,
        action="DOCUMENT_VIEWED",
        details="Harici müşteri güvenli bağlantı üzerinden dokümanı görüntüledi.",
        ip_address=get_client_ip(request),
    )
    db.commit()

    ordered_steps = sorted(doc.steps, key=lambda s: s.step_order)
    creator_dept = (
        doc.created_by.department.name
        if doc.created_by and doc.created_by.department
        else "Genel"
    )
    return GuestDocumentOut(
        doc_code=doc.doc_code,
        title=doc.title,
        description=doc.description,
        original_filename=doc.original_filename,
        status=doc.status,
        created_by_name=doc.created_by.full_name if doc.created_by else "Sistem",
        created_by_department=creator_dept,
        created_at=doc.created_at,
        step=serialize_step(step),
        steps=[serialize_step(s) for s in ordered_steps],
        token_expires_at=step.token_expires_at,
    )


@router.get("/{raw_token}/pdf")
def stream_guest_pdf(raw_token: str, download: bool = False, db: Session = Depends(get_db)):
    doc, _ = _resolve_guest_step(raw_token, db)
    pdf_path = Path(doc.current_pdf_path)
    if not pdf_path.exists():
        raise HTTPException(status_code=404, detail="PDF dosyası bulunamadı.")
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'{disposition}; filename="{doc.doc_code}_ONIZLEME.pdf"',
            "Cache-Control": "no-store",
        },
    )


@router.post("/{raw_token}/approve")
def guest_approve(
    raw_token: str,
    payload: ApproveRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    doc, step = _resolve_guest_step(raw_token, db)
    try:
        updated_doc = process_step_approval(
            db,
            document=doc,
            step=step,
            signature_data_url=payload.signature_data_url,
            signature_method=payload.signature_method,
            use_saved_signature=False,
            save_as_default=False,
            note=payload.note,
            actor_user=None,
            client_ip=get_client_ip(request),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "message": "Dijital imzanız başarıyla dokümana işlendi. Teşekkür ederiz.",
        "doc_code": updated_doc.doc_code,
        "document_status": updated_doc.status,
        "verification_code": step.verification_code,
    }


@router.post("/{raw_token}/reject")
def guest_reject(
    raw_token: str,
    payload: RejectRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    doc, step = _resolve_guest_step(raw_token, db)
    try:
        updated_doc = process_step_rejection(
            db,
            document=doc,
            step=step,
            reason=payload.reason,
            actor_user=None,
            client_ip=get_client_ip(request),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "message": "Ret kararınız ve gerekçeniz kaydedilerek doküman sahibine iletildi.",
        "doc_code": updated_doc.doc_code,
        "document_status": updated_doc.status,
    }
