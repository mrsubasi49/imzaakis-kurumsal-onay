import json
import secrets
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from ..auth import get_client_ip, get_current_user
from ..config import (
    ALLOWED_EXTENSIONS,
    MAX_UPLOAD_MB,
    ORIGINALS_DIR,
    PDFS_DIR,
    is_allowed_corporate_email,
)
from ..database import get_db
from ..models import ApprovalStep, Department, Document, EmailNotification, User
from ..pdf_engine import convert_to_base_pdf, rebuild_document_pdf
from ..schemas import (
    ApprovalStepOut,
    ApproveRequest,
    AuditLogOut,
    DashboardStatsOut,
    DocumentDetailOut,
    DocumentSummaryOut,
    RejectRequest,
    StepCreateInput,
)
from ..workflow import (
    activate_step,
    log_audit,
    process_step_approval,
    process_step_rejection,
)

router = APIRouter(prefix="/api/documents", tags=["Doküman & Onay Akışları"])


def serialize_step(step: ApprovalStep) -> ApprovalStepOut:
    return ApprovalStepOut(
        id=step.id,
        step_order=step.step_order,
        step_type=step.step_type,
        department_id=step.department_id,
        department_name=step.department_name_snapshot,
        approver_user_id=step.approver_user_id,
        approver_name=step.approver_name,
        approver_title=step.approver_title,
        approver_email=step.approver_email,
        status=step.status,
        signature_method=step.signature_method,
        has_signature=bool(step.signature_image_path and Path(step.signature_image_path).exists()),
        action_note=step.action_note,
        verification_code=step.verification_code,
        signer_ip=step.signer_ip,
        token_expires_at=step.token_expires_at,
        activated_at=step.activated_at,
        acted_at=step.acted_at,
    )


def serialize_doc_summary(doc: Document, current_user: User) -> DocumentSummaryOut:
    ordered_steps = sorted(doc.steps, key=lambda s: s.step_order)
    active_step = next((s for s in ordered_steps if s.status == "ACTIVE"), None)
    can_act = bool(
        doc.status == "IN_PROGRESS"
        and active_step
        and active_step.step_type == "INTERNAL"
        and active_step.approver_user_id == current_user.id
    )
    creator_dept = (
        doc.created_by.department.name
        if doc.created_by and doc.created_by.department
        else "Genel"
    )
    return DocumentSummaryOut(
        id=doc.id,
        doc_code=doc.doc_code,
        title=doc.title,
        description=doc.description,
        original_filename=doc.original_filename,
        original_ext=doc.original_ext,
        status=doc.status,
        current_step_order=doc.current_step_order,
        is_locked=doc.is_locked,
        final_sha256=doc.final_sha256,
        created_by_id=doc.created_by_id,
        created_by_name=doc.created_by.full_name if doc.created_by else "Sistem",
        created_by_department=creator_dept,
        created_at=doc.created_at,
        updated_at=doc.updated_at,
        completed_at=doc.completed_at,
        steps=[serialize_step(s) for s in ordered_steps],
        can_current_user_act=can_act,
        active_step_id=active_step.id if active_step else None,
    )


def serialize_doc_detail(doc: Document, current_user: User) -> DocumentDetailOut:
    summary = serialize_doc_summary(doc, current_user)
    ordered_logs = sorted(doc.audit_logs, key=lambda a: a.created_at, reverse=True)
    return DocumentDetailOut(
        **summary.model_dump(),
        notify_all_on_complete=doc.notify_all_on_complete,
        audit_logs=[
            AuditLogOut(
                id=a.id,
                actor_type=a.actor_type,
                actor_name=a.actor_name,
                actor_department=a.actor_department,
                action=a.action,
                details=a.details,
                ip_address=a.ip_address,
                created_at=a.created_at,
            )
            for a in ordered_logs
        ],
    )


def _user_can_access_doc(doc: Document, user: User) -> bool:
    if user.role == "ADMIN":
        return True
    if doc.created_by_id == user.id:
        return True
    return any(s.approver_user_id == user.id for s in doc.steps)


def _base_doc_query(db: Session):
    return db.query(Document).options(
        joinedload(Document.created_by).joinedload(User.department),
        joinedload(Document.steps),
    )


@router.get("/stats", response_model=DashboardStatsOut)
def get_dashboard_stats(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    docs = _base_doc_query(db).all()
    accessible = [d for d in docs if _user_can_access_doc(d, current_user)]

    pending_my = sum(
        1
        for d in accessible
        if d.status == "IN_PROGRESS"
        and any(s.status == "ACTIVE" and s.approver_user_id == current_user.id for s in d.steps)
    )
    initiated = sum(1 for d in accessible if d.created_by_id == current_user.id)
    completed = sum(1 for d in accessible if d.status == "COMPLETED")
    rejected = sum(1 for d in accessible if d.status == "REJECTED")

    accessible_ids = {d.id for d in accessible}
    if current_user.role == "ADMIN":
        email_cnt = db.query(EmailNotification).count()
    else:
        email_cnt = (
            db.query(EmailNotification)
            .filter(
                or_(
                    EmailNotification.recipient_email == current_user.email,
                    EmailNotification.document_id.in_(accessible_ids or {-1}),
                )
            )
            .count()
        )

    return DashboardStatsOut(
        pending_my_approval=pending_my,
        initiated_by_me=initiated,
        completed=completed,
        rejected=rejected,
        total_all=len(accessible),
        simulated_emails_count=email_cnt,
    )


@router.get("", response_model=List[DocumentSummaryOut])
def list_documents(
    tab: str = "pending",
    q: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    docs = _base_doc_query(db).order_by(Document.updated_at.desc()).all()
    accessible = [d for d in docs if _user_can_access_doc(d, current_user)]

    if tab == "pending":
        filtered = [
            d
            for d in accessible
            if d.status == "IN_PROGRESS"
            and any(s.status == "ACTIVE" and s.approver_user_id == current_user.id for s in d.steps)
        ]
    elif tab == "initiated":
        filtered = [d for d in accessible if d.created_by_id == current_user.id]
    elif tab == "completed":
        filtered = [d for d in accessible if d.status == "COMPLETED"]
    elif tab == "rejected":
        filtered = [d for d in accessible if d.status == "REJECTED"]
    else:
        filtered = accessible

    if q and q.strip():
        needle = q.strip().lower()
        filtered = [
            d
            for d in filtered
            if needle in d.title.lower()
            or needle in d.doc_code.lower()
            or needle in d.original_filename.lower()
            or any(
                needle in s.department_name_snapshot.lower() or needle in s.approver_name.lower()
                for s in d.steps
            )
        ]

    return [serialize_doc_summary(d, current_user) for d in filtered]


def _next_doc_code(db: Session) -> str:
    year = datetime.now(timezone.utc).year
    prefix = f"DOK-{year}-"
    existing_count = db.query(Document).filter(Document.doc_code.like(f"{prefix}%")).count()
    seq = existing_count + 1
    while db.query(Document).filter(Document.doc_code == f"{prefix}{seq:04d}").first():
        seq += 1
    return f"{prefix}{seq:04d}"


@router.post("", response_model=DocumentDetailOut, status_code=201)
async def create_document(
    request: Request,
    title: str = Form(...),
    description: Optional[str] = Form(None),
    notify_all_on_complete: bool = Form(True),
    steps_json: str = Form(...),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Lütfen bir dosya seçin.")

    ext = Path(file.filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Yalnızca .pdf, .docx ve .xlsx dosyaları yüklenebilir.",
        )

    raw_bytes = await file.read()
    if len(raw_bytes) == 0:
        raise HTTPException(status_code=400, detail="Yüklenen dosya boş.")
    if len(raw_bytes) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail=f"Dosya boyutu en fazla {MAX_UPLOAD_MB} MB olabilir.",
        )

    try:
        raw_steps = json.loads(steps_json)
        parsed_steps = [StepCreateInput(**item) for item in raw_steps]
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Onay akışı formatı geçersiz: {exc}")

    if len(parsed_steps) == 0:
        raise HTTPException(status_code=400, detail="En az bir onay adımı seçilmelidir.")

    # Resolve & validate steps before creating files
    resolved_step_objs: list[ApprovalStep] = []
    for idx, st in enumerate(parsed_steps, start=1):
        if st.step_type == "EXTERNAL_CUSTOMER":
            if not st.customer_name or not st.customer_email:
                raise HTTPException(
                    status_code=400,
                    detail=f"{idx}. adım (Harici Müşteri) için ad-soyad ve e-posta zorunludur.",
                )
            company_label = (st.customer_company or "Harici Müşteri").strip()
            resolved_step_objs.append(
                ApprovalStep(
                    step_order=idx,
                    step_type="EXTERNAL_CUSTOMER",
                    department_id=None,
                    department_name_snapshot=f"Müşteri · {company_label}",
                    approver_user_id=None,
                    approver_name=st.customer_name.strip(),
                    approver_title=(st.customer_title or "Müşteri Yetkilisi").strip(),
                    approver_email=st.customer_email.strip().lower(),
                    status="WAITING",
                )
            )
        else:
            if not st.approver_user_id:
                raise HTTPException(
                    status_code=400,
                    detail=f"{idx}. adım için onaylayacak yetkili seçilmelidir.",
                )
            approver = db.query(User).filter(User.id == st.approver_user_id, User.is_active == True).first()
            if not approver:
                raise HTTPException(status_code=404, detail=f"{idx}. adımdaki kullanıcı bulunamadı.")
            if not is_allowed_corporate_email(approver.email):
                raise HTTPException(
                    status_code=400,
                    detail=f"{idx}. adım (Şirket İçi Onay) için yalnızca @rmagroup.com, @ford.com veya @ford.com.tr kurumsal e-posta adresi kullanılabilir.",
                )
            dept = None
            if st.department_id:
                dept = db.query(Department).filter(Department.id == st.department_id).first()
            elif approver.department:
                dept = approver.department
            dept_name = dept.name if dept else "Genel"
            resolved_step_objs.append(
                ApprovalStep(
                    step_order=idx,
                    step_type="INTERNAL",
                    department_id=dept.id if dept else None,
                    department_name_snapshot=dept_name,
                    approver_user_id=approver.id,
                    approver_name=approver.full_name,
                    approver_title=approver.title,
                    approver_email=approver.email,
                    status="WAITING",
                )
            )

    doc_code = _next_doc_code(db)
    safe_stem = f"{doc_code}_{secrets.token_hex(4)}"
    orig_path = ORIGINALS_DIR / f"{safe_stem}{ext}"
    orig_path.write_bytes(raw_bytes)

    base_pdf_path = PDFS_DIR / f"{safe_stem}_base.pdf"
    try:
        conv_method = convert_to_base_pdf(orig_path, base_pdf_path, title.strip())
    except Exception as exc:
        orig_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Dosya PDF formatına dönüştürülemedi: {exc}")

    doc = Document(
        doc_code=doc_code,
        title=title.strip(),
        description=(description or "").strip() or None,
        original_filename=file.filename,
        original_ext=ext,
        original_file_path=str(orig_path),
        base_pdf_path=str(base_pdf_path),
        current_pdf_path=str(base_pdf_path),
        status="IN_PROGRESS",
        current_step_order=1,
        notify_all_on_complete=notify_all_on_complete,
        created_by_id=current_user.id,
    )
    db.add(doc)
    db.flush()

    for step_obj in resolved_step_objs:
        step_obj.document_id = doc.id
        db.add(step_obj)
    db.flush()

    client_ip = get_client_ip(request)
    creator_dept = current_user.department.name if current_user.department else "Genel"
    log_audit(
        db,
        document_id=doc.id,
        actor_type="USER",
        actor_user_id=current_user.id,
        actor_name=current_user.full_name,
        actor_department=creator_dept,
        action="DOCUMENT_UPLOADED",
        details=(
            f"'{file.filename}' yüklendi ve {len(resolved_step_objs)} adımlı sıralı onay akışı başlatıldı."
        ),
        ip_address=client_ip,
    )
    if ext != ".pdf":
        log_audit(
            db,
            document_id=doc.id,
            actor_type="SYSTEM",
            actor_name="PDF Dönüştürme Motoru",
            action="PDF_CONVERTED",
            details=f"{ext.upper()} dosyası otomatik olarak standart PDF formatına dönüştürüldü ({conv_method}).",
        )

    # Activate step 1 & build initial PDF with official Approval & Signature Table
    db.refresh(doc)
    ordered_steps = sorted(doc.steps, key=lambda s: s.step_order)
    activate_step(db, doc, ordered_steps[0])
    current_pdf, _ = rebuild_document_pdf(doc, ordered_steps, is_final=False)
    doc.current_pdf_path = str(current_pdf)

    db.commit()

    doc = (
        _base_doc_query(db)
        .options(joinedload(Document.audit_logs))
        .filter(Document.id == doc.id)
        .first()
    )
    return serialize_doc_detail(doc, current_user)


@router.get("/{doc_id}", response_model=DocumentDetailOut)
def get_document_detail(
    doc_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = (
        _base_doc_query(db)
        .options(joinedload(Document.audit_logs))
        .filter(Document.id == doc_id)
        .first()
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Doküman bulunamadı.")
    if not _user_can_access_doc(doc, current_user):
        raise HTTPException(status_code=403, detail="Bu dokümanı görüntüleme yetkiniz yok.")
    return serialize_doc_detail(doc, current_user)


@router.get("/{doc_id}/pdf")
def stream_document_pdf(
    doc_id: int,
    download: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = _base_doc_query(db).filter(Document.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Doküman bulunamadı.")
    if not _user_can_access_doc(doc, current_user):
        raise HTTPException(status_code=403, detail="Yetkisiz erişim.")

    pdf_path = Path(doc.current_pdf_path)
    if not pdf_path.exists():
        raise HTTPException(status_code=404, detail="PDF dosyası diskte bulunamadı.")

    suffix = "IMZALI_KILITLI" if doc.is_locked else "ONAY_SURECINDE"
    filename = f"{doc.doc_code}_{suffix}.pdf"
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path=str(pdf_path),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'{disposition}; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.post("/{doc_id}/approve", response_model=DocumentDetailOut)
def approve_document_step(
    doc_id: int,
    payload: ApproveRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = (
        _base_doc_query(db)
        .options(joinedload(Document.audit_logs))
        .filter(Document.id == doc_id)
        .first()
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Doküman bulunamadı.")

    active_step = next((s for s in doc.steps if s.status == "ACTIVE"), None)
    if not active_step or active_step.step_type != "INTERNAL" or active_step.approver_user_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Bu dokümanda onay sırası şu an sizde değil.",
        )

    try:
        process_step_approval(
            db,
            document=doc,
            step=active_step,
            signature_data_url=payload.signature_data_url,
            signature_method=payload.signature_method,
            use_saved_signature=payload.use_saved_signature,
            save_as_default=payload.save_as_default,
            note=payload.note,
            actor_user=current_user,
            client_ip=get_client_ip(request),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    doc = (
        _base_doc_query(db)
        .options(joinedload(Document.audit_logs))
        .filter(Document.id == doc_id)
        .first()
    )
    return serialize_doc_detail(doc, current_user)


@router.post("/{doc_id}/reject", response_model=DocumentDetailOut)
def reject_document_step(
    doc_id: int,
    payload: RejectRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = (
        _base_doc_query(db)
        .options(joinedload(Document.audit_logs))
        .filter(Document.id == doc_id)
        .first()
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Doküman bulunamadı.")

    active_step = next((s for s in doc.steps if s.status == "ACTIVE"), None)
    if not active_step or active_step.step_type != "INTERNAL" or active_step.approver_user_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="Bu dokümanda işlem sırası şu an sizde değil.",
        )

    try:
        process_step_rejection(
            db,
            document=doc,
            step=active_step,
            reason=payload.reason,
            actor_user=current_user,
            client_ip=get_client_ip(request),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    doc = (
        _base_doc_query(db)
        .options(joinedload(Document.audit_logs))
        .filter(Document.id == doc_id)
        .first()
    )
    return serialize_doc_detail(doc, current_user)
