from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..auth import get_current_user, hash_password, require_admin
from ..config import DOMAIN_ERROR_MESSAGE, is_allowed_corporate_email
from ..database import get_db
from ..models import Department, User
from ..schemas import (
    DepartmentCreate,
    DepartmentOut,
    DepartmentUpdate,
    UserCreate,
    UserOut,
    UserUpdate,
)
from .auth_router import serialize_user

router = APIRouter(tags=["Departman & Kullanıcı Yönetimi"])


@router.get("/api/departments", response_model=List[DepartmentOut])
def list_departments(
    include_inactive: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(Department)
    if not include_inactive or current_user.role != "ADMIN":
        q = q.filter(Department.is_active == True)
    return q.order_by(Department.name).all()


@router.post("/api/admin/departments", response_model=DepartmentOut, status_code=201)
def create_department(
    payload: DepartmentCreate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    exists = (
        db.query(Department)
        .filter((Department.name == payload.name.strip()) | (Department.code == payload.code.strip().upper()))
        .first()
    )
    if exists:
        raise HTTPException(status_code=409, detail="Bu isimde veya kodda departman zaten mevcut.")
    dept = Department(
        name=payload.name.strip(),
        code=payload.code.strip().upper(),
        description=(payload.description or "").strip() or None,
    )
    db.add(dept)
    db.commit()
    db.refresh(dept)
    return dept


@router.patch("/api/admin/departments/{dept_id}", response_model=DepartmentOut)
def update_department(
    dept_id: int,
    payload: DepartmentUpdate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    dept = db.query(Department).filter(Department.id == dept_id).first()
    if not dept:
        raise HTTPException(status_code=404, detail="Departman bulunamadı.")
    if payload.name is not None:
        dept.name = payload.name.strip()
    if payload.code is not None:
        dept.code = payload.code.strip().upper()
    if payload.description is not None:
        dept.description = payload.description.strip() or None
    if payload.is_active is not None:
        dept.is_active = payload.is_active
    db.commit()
    db.refresh(dept)
    return dept


@router.get("/api/users/directory", response_model=List[UserOut])
def list_user_directory(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Returns active company users for selecting approvers in workflows."""
    users = db.query(User).filter(User.is_active == True).order_by(User.full_name).all()
    return [serialize_user(u) for u in users]


@router.get("/api/admin/users", response_model=List[UserOut])
def list_all_users(
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    users = db.query(User).order_by(User.id).all()
    return [serialize_user(u) for u in users]


@router.post("/api/admin/users", response_model=UserOut, status_code=201)
def create_user(
    payload: UserCreate,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    email_norm = payload.email.strip().lower()
    if not is_allowed_corporate_email(email_norm):
        raise HTTPException(status_code=400, detail=DOMAIN_ERROR_MESSAGE)
    if db.query(User).filter(User.email == email_norm).first():
        raise HTTPException(status_code=409, detail="Bu e-posta adresi zaten kayıtlı.")
    if payload.role not in ("ADMIN", "USER"):
        raise HTTPException(status_code=400, detail="Geçersiz rol. ADMIN veya USER olmalıdır.")

    user = User(
        full_name=payload.full_name.strip(),
        email=email_norm,
        password_hash=hash_password(payload.password),
        title=payload.title.strip() or "Uzman",
        role=payload.role,
        department_id=payload.department_id,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return serialize_user(user)


@router.patch("/api/admin/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    payload: UserUpdate,
    admin_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.title is not None:
        user.title = payload.title.strip()
    if payload.role is not None:
        if payload.role not in ("ADMIN", "USER"):
            raise HTTPException(status_code=400, detail="Geçersiz rol.")
        if user.id == admin_user.id and payload.role != "ADMIN":
            raise HTTPException(status_code=400, detail="Kendi yöneticilik yetkinizi kaldıramazsınız.")
        user.role = payload.role
    if payload.department_id is not None:
        user.department_id = payload.department_id or None
    if payload.password:
        user.password_hash = hash_password(payload.password)
    if payload.is_active is not None:
        if user.id == admin_user.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="Kendi hesabınızı pasife alamazsınız.")
        user.is_active = payload.is_active

    db.commit()
    db.refresh(user)
    return serialize_user(user)
