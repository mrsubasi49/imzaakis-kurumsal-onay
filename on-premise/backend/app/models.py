from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), unique=True, nullable=False)
    code = Column(String(20), unique=True, nullable=False)
    description = Column(String(255), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    users = relationship("User", back_populates="department")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(150), nullable=False)
    email = Column(String(180), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    title = Column(String(150), nullable=False, default="Uzman")
    role = Column(String(20), nullable=False, default="USER")  # ADMIN | USER
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True)
    saved_signature_path = Column(String(500), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    department = relationship("Department", back_populates="users")
    initiated_documents = relationship("Document", back_populates="created_by")


class Document(Base):
    __tablename__ = "documents"

    id = Column(Integer, primary_key=True, index=True)
    doc_code = Column(String(40), unique=True, index=True, nullable=False)
    title = Column(String(240), nullable=False)
    description = Column(Text, nullable=True)
    original_filename = Column(String(260), nullable=False)
    original_ext = Column(String(16), nullable=False)
    original_file_path = Column(String(500), nullable=False)
    base_pdf_path = Column(String(500), nullable=False)
    current_pdf_path = Column(String(500), nullable=False)
    status = Column(String(24), nullable=False, default="IN_PROGRESS", index=True)
    # IN_PROGRESS | COMPLETED | REJECTED
    current_step_order = Column(Integer, nullable=False, default=1)
    notify_all_on_complete = Column(Boolean, default=True, nullable=False)
    is_locked = Column(Boolean, default=False, nullable=False)
    final_sha256 = Column(String(64), nullable=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    created_by = relationship("User", back_populates="initiated_documents")
    steps = relationship(
        "ApprovalStep",
        back_populates="document",
        cascade="all, delete-orphan",
        order_by="ApprovalStep.step_order",
    )
    audit_logs = relationship(
        "AuditLog",
        back_populates="document",
        cascade="all, delete-orphan",
        order_by="AuditLog.created_at",
    )
    notifications = relationship(
        "EmailNotification",
        back_populates="document",
        cascade="all, delete-orphan",
        order_by="EmailNotification.created_at.desc()",
    )


class ApprovalStep(Base):
    __tablename__ = "approval_steps"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    step_order = Column(Integer, nullable=False)
    step_type = Column(String(24), nullable=False, default="INTERNAL")  # INTERNAL | EXTERNAL_CUSTOMER
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=True)
    department_name_snapshot = Column(String(150), nullable=False)
    approver_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approver_name = Column(String(150), nullable=False)
    approver_title = Column(String(150), nullable=False, default="")
    approver_email = Column(String(180), nullable=False)
    status = Column(String(24), nullable=False, default="WAITING", index=True)
    # WAITING | ACTIVE | APPROVED | REJECTED | CANCELLED
    magic_token_hash = Column(String(64), nullable=True, index=True)
    token_expires_at = Column(DateTime(timezone=True), nullable=True)
    signature_image_path = Column(String(500), nullable=True)
    signature_method = Column(String(20), nullable=True)  # DRAW | TYPE | UPLOAD | SAVED
    action_note = Column(Text, nullable=True)
    verification_code = Column(String(32), nullable=True)
    signer_ip = Column(String(64), nullable=True)
    activated_at = Column(DateTime(timezone=True), nullable=True)
    acted_at = Column(DateTime(timezone=True), nullable=True)

    document = relationship("Document", back_populates="steps")
    department = relationship("Department")
    approver_user = relationship("User")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_type = Column(String(20), nullable=False, default="USER")  # USER | GUEST | SYSTEM
    actor_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    actor_name = Column(String(150), nullable=False)
    actor_department = Column(String(150), nullable=True)
    action = Column(String(48), nullable=False)
    details = Column(Text, nullable=False)
    ip_address = Column(String(64), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    document = relationship("Document", back_populates="audit_logs")


class EmailNotification(Base):
    __tablename__ = "email_notifications"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=True, index=True)
    recipient_email = Column(String(180), nullable=False)
    recipient_name = Column(String(150), nullable=False)
    subject = Column(String(300), nullable=False)
    body_html = Column(Text, nullable=False)
    body_text = Column(Text, nullable=False)
    action_url = Column(String(500), nullable=True)
    attachment_path = Column(String(500), nullable=True)
    notification_type = Column(String(40), nullable=False)
    delivery_mode = Column(String(24), nullable=False, default="SIMULATED")
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    document = relationship("Document", back_populates="notifications")
