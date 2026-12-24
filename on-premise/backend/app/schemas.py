from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, Field


class DepartmentBase(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    code: str = Field(..., min_length=2, max_length=20)
    description: Optional[str] = None


class DepartmentCreate(DepartmentBase):
    pass


class DepartmentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    code: Optional[str] = Field(None, min_length=2, max_length=20)
    description: Optional[str] = None
    is_active: Optional[bool] = None


class DepartmentOut(BaseModel):
    id: int
    name: str
    code: str
    description: Optional[str] = None
    is_active: bool

    model_config = {"from_attributes": True}


class UserOut(BaseModel):
    id: int
    full_name: str
    email: str
    title: str
    role: str
    department_id: Optional[int] = None
    department_name: Optional[str] = None
    has_saved_signature: bool = False
    is_active: bool


class UserCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: str = Field(..., min_length=5, max_length=180)
    password: str = Field(..., min_length=6, max_length=100)
    title: str = Field("Uzman", max_length=150)
    role: str = Field("USER")  # ADMIN | USER
    department_id: Optional[int] = None


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=150)
    title: Optional[str] = Field(None, max_length=150)
    role: Optional[str] = None
    department_id: Optional[int] = None
    password: Optional[str] = Field(None, min_length=6, max_length=100)
    is_active: Optional[bool] = None


class LoginRequest(BaseModel):
    email: str
    password: str


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class SavedSignatureRequest(BaseModel):
    signature_data_url: str


class StepCreateInput(BaseModel):
    step_type: str = Field("INTERNAL")  # INTERNAL | EXTERNAL_CUSTOMER
    department_id: Optional[int] = None
    approver_user_id: Optional[int] = None
    # For EXTERNAL_CUSTOMER:
    customer_name: Optional[str] = None
    customer_company: Optional[str] = None
    customer_title: Optional[str] = None
    customer_email: Optional[str] = None


class ApprovalStepOut(BaseModel):
    id: int
    step_order: int
    step_type: str
    department_id: Optional[int] = None
    department_name: str
    approver_user_id: Optional[int] = None
    approver_name: str
    approver_title: str
    approver_email: str
    status: str
    signature_method: Optional[str] = None
    has_signature: bool = False
    action_note: Optional[str] = None
    verification_code: Optional[str] = None
    signer_ip: Optional[str] = None
    token_expires_at: Optional[datetime] = None
    activated_at: Optional[datetime] = None
    acted_at: Optional[datetime] = None


class AuditLogOut(BaseModel):
    id: int
    actor_type: str
    actor_name: str
    actor_department: Optional[str] = None
    action: str
    details: str
    ip_address: Optional[str] = None
    created_at: datetime


class DocumentSummaryOut(BaseModel):
    id: int
    doc_code: str
    title: str
    description: Optional[str] = None
    original_filename: str
    original_ext: str
    status: str
    current_step_order: int
    is_locked: bool
    final_sha256: Optional[str] = None
    created_by_id: int
    created_by_name: str
    created_by_department: str
    created_at: datetime
    updated_at: datetime
    completed_at: Optional[datetime] = None
    steps: List[ApprovalStepOut]
    can_current_user_act: bool = False
    active_step_id: Optional[int] = None


class DocumentDetailOut(DocumentSummaryOut):
    notify_all_on_complete: bool
    audit_logs: List[AuditLogOut]


class ApproveRequest(BaseModel):
    signature_data_url: Optional[str] = None
    signature_method: str = Field("DRAW")  # DRAW | TYPE | UPLOAD | SAVED
    use_saved_signature: bool = False
    save_as_default: bool = False
    note: Optional[str] = Field(None, max_length=1000)


class RejectRequest(BaseModel):
    reason: str = Field(..., min_length=5, max_length=1500)


class GuestDocumentOut(BaseModel):
    doc_code: str
    title: str
    description: Optional[str] = None
    original_filename: str
    status: str
    created_by_name: str
    created_by_department: str
    created_at: datetime
    step: ApprovalStepOut
    steps: List[ApprovalStepOut]
    token_expires_at: Optional[datetime] = None


class EmailNotificationOut(BaseModel):
    id: int
    document_id: Optional[int] = None
    doc_code: Optional[str] = None
    recipient_email: str
    recipient_name: str
    subject: str
    body_html: str
    body_text: str
    action_url: Optional[str] = None
    attachment_path: Optional[str] = None
    notification_type: str
    delivery_mode: str
    error_message: Optional[str] = None
    created_at: datetime


class DashboardStatsOut(BaseModel):
    pending_my_approval: int
    initiated_by_me: int
    completed: int
    rejected: int
    total_all: int
    simulated_emails_count: int
