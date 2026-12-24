from pathlib import Path
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..auth import create_access_token, get_current_user, verify_password
from ..config import DOMAIN_ERROR_MESSAGE, is_allowed_corporate_email
from ..database import get_db
from ..models import User
from ..pdf_engine import save_signature_data_url
from ..schemas import LoginRequest, LoginResponse, SavedSignatureRequest, UserOut

router = APIRouter(prefix="/api/auth", tags=["Kimlik Doğrulama"])


def serialize_user(user: User) -> UserOut:
    has_sig = bool(user.saved_signature_path and Path(user.saved_signature_path).exists())
    return UserOut(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        title=user.title,
        role=user.role,
        department_id=user.department_id,
        department_name=user.department.name if user.department else None,
        has_saved_signature=has_sig,
        is_active=user.is_active,
    )


@router.post("/login", response_model=LoginResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email_norm = payload.email.strip().lower()
    if not is_allowed_corporate_email(email_norm):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=DOMAIN_ERROR_MESSAGE,
        )
    user = (
        db.query(User)
        .filter(User.email == email_norm, User.is_active == True)
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-posta adresi veya şifre hatalı.",
        )
    token = create_access_token(user)
    return LoginResponse(access_token=token, user=serialize_user(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return serialize_user(current_user)


@router.get("/demo-accounts", response_model=List[UserOut])
def list_demo_accounts(db: Session = Depends(get_db)):
    """Lists active demo accounts to facilitate quick MVP multi-department testing."""
    users = db.query(User).filter(User.is_active == True).order_by(User.id).all()
    return [serialize_user(u) for u in users]


@router.get("/signature")
def get_saved_signature(current_user: User = Depends(get_current_user)):
    if not current_user.saved_signature_path or not Path(current_user.saved_signature_path).exists():
        raise HTTPException(status_code=404, detail="Kayıtlı imza bulunamadı.")
    return FileResponse(current_user.saved_signature_path, media_type="image/png")


@router.put("/signature", response_model=UserOut)
def update_saved_signature(
    payload: SavedSignatureRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        path = save_signature_data_url(payload.signature_data_url, f"user_{current_user.id}_saved")
    except Exception:
        raise HTTPException(status_code=400, detail="Geçersiz imza görseli formatı.")
    current_user.saved_signature_path = str(path)
    db.commit()
    db.refresh(current_user)
    return serialize_user(current_user)


@router.delete("/signature", response_model=UserOut)
def delete_saved_signature(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.saved_signature_path:
        p = Path(current_user.saved_signature_path)
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass
    current_user.saved_signature_path = None
    db.commit()
    db.refresh(current_user)
    return serialize_user(current_user)
