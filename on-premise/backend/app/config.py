import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", str(BASE_DIR / "storage")))
ORIGINALS_DIR = STORAGE_DIR / "originals"
PDFS_DIR = STORAGE_DIR / "pdfs"
SIGNATURES_DIR = STORAGE_DIR / "signatures"

for _dir in (STORAGE_DIR, ORIGINALS_DIR, PDFS_DIR, SIGNATURES_DIR):
    _dir.mkdir(parents=True, exist_ok=True)

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    f"sqlite:///{(BASE_DIR / 'kurumsal_imza.db').as_posix()}",
)

JWT_SECRET = os.getenv("JWT_SECRET", "imzaakis-onprem-dev-secret-change-in-production-2026")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", "12"))

GUEST_TOKEN_EXPIRE_HOURS = int(os.getenv("GUEST_TOKEN_EXPIRE_HOURS", "72"))
APP_BASE_URL = os.getenv("APP_BASE_URL", "http://localhost:5173").rstrip("/")
COMPANY_NAME = os.getenv("COMPANY_NAME", "Anadolu Endüstri A.Ş.")

# SMTP Ayarları (Boş bırakılırsa yerleşik E-posta Simülatörü / Outbox modu çalışır)
SMTP_ENABLED = os.getenv("SMTP_ENABLED", "false").lower() in ("1", "true", "yes")
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "noreply@anadoluendustri.com.tr")
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").lower() in ("1", "true", "yes")

MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "25"))
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".xlsx"}
