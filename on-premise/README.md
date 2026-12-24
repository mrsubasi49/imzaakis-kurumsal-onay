# İmzaAkış · Kurumsal Doküman Onay ve Dijital İmza Platformu

Şirket içi kullanıma (on-premise) uygun, Word (`.docx`), Excel (`.xlsx`) ve PDF dokümanları için **sıralı departman ve harici müşteri onay akışı**, **otomatik PDF dönüşümü**, **görsel dijital imza basımı**, **SHA-256 mühürleme**, **otomatik e-posta bildirimleri (SMTP + Simülatör)** ve **tam denetim izi (Audit Log)** sunan modern web uygulamasıdır.

## Teknoloji Yığını

- **Frontend:** React 19 + Vite + React Router + Vanilla CSS Kurumsal Tasarım Sistemi
- **Backend:** Python 3.12 + FastAPI + SQLAlchemy 2 + PyJWT (PBKDF2-SHA256 parola hash)
- **PDF & Office Motoru:** LibreOffice Headless (kuruluysa) + yerleşik `python-docx` / `openpyxl` / `ReportLab` / `pypdf` dönüştürme ve imza basma motoru (Türkçe DejaVuSans font destekli)
- **Veritabanı:** Lokalde sıfır kurulum **SQLite**, şirket sunucusunda tek satır `DATABASE_URL` ile **PostgreSQL**
- **E-posta:** Kurumsal **SMTP** (PDF ekli) + yerleşik **E-posta Simülatörü (Outbox)**

## Hızlı Lokal Kurulum

### 1. Backend Kurulumu
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 2. Frontend Kurulumu
```bash
cd frontend
npm install
npm run dev
```

Tarayıcıdan `http://localhost:5173` adresine gidin.

> İlk başlatmada veritabanı otomatik oluşturulur; 8 departman, 8 demo kullanıcı (`Demo123!`) ve 4 örnek doküman akışı (onay bekleyen, harici müşteri magic link'i aktif olan, kilitli tamamlanan ve reddedilen) hazır yüklenir.

## Şirket İçi Sunucu (On-Premise Docker) Kurulumu

```bash
cp .env.example .env
# .env veya docker-compose.yml içindeki JWT_SECRET, APP_BASE_URL ve SMTP ayarlarını düzenleyin
docker compose up -d --build
```

Docker imajı React üretim derlemesini, FastAPI sunucusunu, Türkçe TTF fontları ve tam sadakatli `.docx`/`.xlsx` → PDF dönüşümü için LibreOffice Headless'ı tek serviste birleştirir ve `http://<sunucu-ip>:8000` üzerinden yayınlar.

## Demo Hesapları (Şifre: `Demo123!`)

| Rol / Departman | Ad Soyad | E-posta |
|---|---|---|
| **Admin (Bilgi İşlem)** | Ahmet Demir | `admin@anadoluendustri.com.tr` |
| **Planlama** | Zeynep Karahan | `planlama@anadoluendustri.com.tr` |
| **Üretim** | Mehmet Yılmaz | `uretim@anadoluendustri.com.tr` |
| **Depo** | Caner Öztürk | `depo@anadoluendustri.com.tr` |
| **Bakım** | Emre Aksoy | `bakim@anadoluendustri.com.tr` |
| **Kalite** | Selin Arslan | `kalite@anadoluendustri.com.tr` |
| **Satınalma** | Burak Çelik | `satinalma@anadoluendustri.com.tr` |
| **Genel Müdürlük** | Hakan Yıldırım | `gm@anadoluendustri.com.tr` |
