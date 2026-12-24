from typing import List

from fastapi import APIRouter, Depends
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from ..auth import get_current_user
from ..database import get_db
from ..models import ApprovalStep, Document, EmailNotification, User
from ..schemas import EmailNotificationOut

router = APIRouter(prefix="/api/notifications", tags=["E-posta Bildirimleri & Simülatör"])


@router.get("", response_model=List[EmailNotificationOut])
def list_notifications(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(EmailNotification).options(joinedload(EmailNotification.document))

    if current_user.role != "ADMIN":
        my_doc_ids = {
            row[0]
            for row in db.query(Document.id)
            .filter(Document.created_by_id == current_user.id)
            .all()
        }
        step_doc_ids = {
            row[0]
            for row in db.query(ApprovalStep.document_id)
            .filter(ApprovalStep.approver_user_id == current_user.id)
            .all()
        }
        allowed_ids = my_doc_ids | step_doc_ids
        q = q.filter(
            or_(
                EmailNotification.recipient_email == current_user.email,
                EmailNotification.document_id.in_(allowed_ids or {-1}),
            )
        )

    rows = q.order_by(EmailNotification.created_at.desc()).limit(100).all()
    return [
        EmailNotificationOut(
            id=r.id,
            document_id=r.document_id,
            doc_code=r.document.doc_code if r.document else None,
            recipient_email=r.recipient_email,
            recipient_name=r.recipient_name,
            subject=r.subject,
            body_html=r.body_html,
            body_text=r.body_text,
            action_url=r.action_url,
            attachment_path=r.attachment_path,
            notification_type=r.notification_type,
            delivery_mode=r.delivery_mode,
            error_message=r.error_message,
            created_at=r.created_at,
        )
        for r in rows
    ]
