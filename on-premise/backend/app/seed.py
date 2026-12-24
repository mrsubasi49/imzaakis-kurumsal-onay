import secrets
from datetime import timedelta
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from sqlalchemy.orm import Session

from .auth import hash_password
from .config import ORIGINALS_DIR, PDFS_DIR, SIGNATURES_DIR
from .models import ApprovalStep, Department, Document, User, utcnow
from .pdf_engine import generate_demo_corporate_pdf, rebuild_document_pdf
from .workflow import activate_step, log_audit


def _create_demo_signature_png(name_text: str, filename: str, ink_color=(15, 38, 84, 240)) -> Path:
    """Renders a realistic calligraphic signature PNG for seeded demo documents."""
    out_path = SIGNATURES_DIR / filename
    img = Image.new("RGBA", (420, 120), (255, 255, 255, 0))
    draw = ImageDraw.Draw(img)

    font = None
    for candidate in (
        "/usr/share/fonts/truetype/freefont/FreeSerifItalic.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if Path(candidate).exists():
            try:
                font = ImageFont.truetype(candidate, 46)
                break
            except Exception:
                pass
    if font is None:
        font = ImageFont.load_default()

    draw.text((22, 22), name_text, fill=ink_color, font=font)
    # Subtle signature underline flourish
    draw.line([(20, 88), (340, 82)], fill=(ink_color[0], ink_color[1], ink_color[2], 170), width=2)
    draw.line([(45, 95), (260, 91)], fill=(ink_color[0], ink_color[1], ink_color[2], 110), width=1)
    img.save(out_path, format="PNG")
    return out_path


def seed_initial_data(db: Session) -> None:
    if db.query(Department).count() > 0:
        return

    dept_specs = [
        ("Planlama", "PLN", "Üretim ve kapasite planlama birimi"),
        ("Üretim", "URT", "İmalat ve montaj operasyonları"),
        ("Depo", "DPO", "Hammadde, sevkiyat ve stok yönetimi"),
        ("Bakım", "BKM", "Tesis ve makine bakım mühendisliği"),
        ("Kalite", "KLT", "Kalite güvence ve test laboratuvarı"),
        ("Satınalma", "STA", "Tedarik zinciri ve satınalma yönetimi"),
        ("Genel Müdürlük", "GMD", "Üst yönetim ve icra onay makamı"),
        ("Bilgi İşlem", "BIM", "Kurumsal BT ve sistem yönetimi"),
    ]
    depts: dict[str, Department] = {}
    for name, code, desc in dept_specs:
        d = Department(name=name, code=code, description=desc)
        db.add(d)
        depts[code] = d
    db.flush()

    default_pw = hash_password("Demo123!")
    user_specs = [
        ("Ahmet Demir", "admin@anadoluendustri.com.tr", "BT ve Sistem Yöneticisi", "ADMIN", "BIM"),
        ("Zeynep Karahan", "planlama@anadoluendustri.com.tr", "Üretim Planlama Şefi", "USER", "PLN"),
        ("Mehmet Yılmaz", "uretim@anadoluendustri.com.tr", "Üretim Müdürü", "USER", "URT"),
        ("Caner Öztürk", "depo@anadoluendustri.com.tr", "Depo ve Lojistik Sorumlusu", "USER", "DPO"),
        ("Emre Aksoy", "bakim@anadoluendustri.com.tr", "Kıdemli Bakım Mühendisi", "USER", "BKM"),
        ("Selin Arslan", "kalite@anadoluendustri.com.tr", "Kalite Güvence Müdürü", "USER", "KLT"),
        ("Burak Çelik", "satinalma@anadoluendustri.com.tr", "Satınalma Yöneticisi", "USER", "STA"),
        ("Hakan Yıldırım", "gm@anadoluendustri.com.tr", "Genel Müdür", "USER", "GMD"),
    ]
    users: dict[str, User] = {}
    for full_name, email, title, role, dept_code in user_specs:
        u = User(
            full_name=full_name,
            email=email,
            password_hash=default_pw,
            title=title,
            role=role,
            department_id=depts[dept_code].id,
        )
        db.add(u)
        users[dept_code] = u
    db.flush()

    # Give Admin and Kalite pre-saved profile signatures for immediate demo
    sig_admin = _create_demo_signature_png("A. Demir", f"user_{users['BIM'].id}_saved.png")
    users["BIM"].saved_signature_path = str(sig_admin)
    sig_kalite = _create_demo_signature_png("S. Arslan", f"user_{users['KLT'].id}_saved.png")
    users["KLT"].saved_signature_path = str(sig_kalite)
    sig_pln = _create_demo_signature_png("Z. Karahan", "seed_sig_pln.png")
    sig_urt = _create_demo_signature_png("M. Yılmaz", "seed_sig_urt.png")
    sig_dpo = _create_demo_signature_png("C. Öztürk", "seed_sig_dpo.png")
    sig_bkm = _create_demo_signature_png("E. Aksoy", "seed_sig_bkm.png")
    sig_gm = _create_demo_signature_png("H. Yıldırım", "seed_sig_gm.png", ink_color=(12, 24, 58, 245))

    now = utcnow()

    # ------------------------------------------------------------------
    # DOK-2026-0001: IN_PROGRESS (Planlama approved -> Kalite ACTIVE -> Müşteri -> GM)
    # ------------------------------------------------------------------
    p1_base = PDFS_DIR / "DOK-2026-0001_base.pdf"
    p1_orig = ORIGINALS_DIR / "DOK-2026-0001_CNC04_Revizyon.pdf"
    generate_demo_corporate_pdf(
        dest_path=p1_base,
        doc_code="DOK-2026-0001",
        title="CNC-04 Üretim Hattı Teknik Revizyon ve Kalite Onay Formu",
        department="Üretim Müdürlüğü",
        subtitle="Q1 2027 seri imalat geçişi öncesi tolerans ve fikstür revizyon talebi.",
        sections=[
            (
                "1. Revizyon Kapsamı ve Amaç",
                "CNC-04 işleme merkezinde alüminyum gövde parçasının (Kod: AL-4820) yüzey pürüzlülük "
                "toleransının Ra 1.6 mikrondan Ra 1.2 mikrona iyileştirilmesi için kesici takım "
                "parametreleri güncellenmiştir. Değişiklik seri üretime alınmadan önce Planlama, Kalite, "
                "Müşteri Teknik Yetkilisi ve Genel Müdürlük onayına sunulmuştur.",
            ),
            (
                "2. Deneme Üretimi Sonuçları",
                "25 adetlik pilot parti üretimi tamamlanmış, CMM ölçüm raporlarında %100 uygunluk elde "
                "edilmiştir. Çevrim süresinde birim parça başına 4,2 saniye iyileşme kaydedilmiştir.",
            ),
        ],
        table_headers=["Parametre", "Mevcut Değer", "Revize Değer", "Doğrulama Yöntemi"],
        table_rows=[
            ["Yüzey Pürüzlülüğü", "Ra 1.6 µm", "Ra 1.2 µm", "Profilometre Testi"],
            ["İlerleme Hızı", "420 mm/dk", "465 mm/dk", "CNC Log Kaydı"],
            ["Çevrim Süresi", "68,5 sn", "64,3 sn", "Zaman Etüdü"],
            ["Pilot Parti Uygunluk", "%96", "%100 (25/25)", "CMM Kalite Raporu"],
        ],
    )
    p1_orig.write_bytes(p1_base.read_bytes())

    doc1 = Document(
        doc_code="DOK-2026-0001",
        title="CNC-04 Üretim Hattı Teknik Revizyon ve Kalite Onay Formu",
        description="AL-4820 alüminyum gövde parçası için kesici takım ve tolerans revizyonu onay akışı.",
        original_filename="CNC04_Teknik_Revizyon_Formu.pdf",
        original_ext=".pdf",
        original_file_path=str(p1_orig),
        base_pdf_path=str(p1_base),
        current_pdf_path=str(p1_base),
        status="IN_PROGRESS",
        current_step_order=2,
        notify_all_on_complete=True,
        created_by_id=users["URT"].id,
        created_at=now - timedelta(hours=18),
        updated_at=now - timedelta(hours=4),
    )
    db.add(doc1)
    db.flush()

    d1_steps = [
        ApprovalStep(
            document_id=doc1.id,
            step_order=1,
            step_type="INTERNAL",
            department_id=depts["PLN"].id,
            department_name_snapshot="Planlama",
            approver_user_id=users["PLN"].id,
            approver_name=users["PLN"].full_name,
            approver_title=users["PLN"].title,
            approver_email=users["PLN"].email,
            status="APPROVED",
            signature_image_path=str(sig_pln),
            signature_method="DRAW",
            action_note="Kapasite ve vardiya planına uygundur.",
            verification_code="SIG-A19F4C02",
            signer_ip="10.20.4.18",
            activated_at=now - timedelta(hours=18),
            acted_at=now - timedelta(hours=12),
        ),
        ApprovalStep(
            document_id=doc1.id,
            step_order=2,
            step_type="INTERNAL",
            department_id=depts["KLT"].id,
            department_name_snapshot="Kalite",
            approver_user_id=users["KLT"].id,
            approver_name=users["KLT"].full_name,
            approver_title=users["KLT"].title,
            approver_email=users["KLT"].email,
            status="WAITING",
        ),
        ApprovalStep(
            document_id=doc1.id,
            step_order=3,
            step_type="EXTERNAL_CUSTOMER",
            department_id=None,
            department_name_snapshot="Müşteri · Yıldız Otomotiv A.Ş.",
            approver_user_id=None,
            approver_name="Murat Kaya",
            approver_title="Tedarikçi Kalite Lideri",
            approver_email="murat.kaya@yildizotomotiv.com.tr",
            status="WAITING",
        ),
        ApprovalStep(
            document_id=doc1.id,
            step_order=4,
            step_type="INTERNAL",
            department_id=depts["GMD"].id,
            department_name_snapshot="Genel Müdürlük",
            approver_user_id=users["GMD"].id,
            approver_name=users["GMD"].full_name,
            approver_title=users["GMD"].title,
            approver_email=users["GMD"].email,
            status="WAITING",
        ),
    ]
    db.add_all(d1_steps)
    db.flush()

    log_audit(
        db,
        document_id=doc1.id,
        actor_type="USER",
        actor_user_id=users["URT"].id,
        actor_name=users["URT"].full_name,
        actor_department="Üretim",
        action="DOCUMENT_UPLOADED",
        details="'CNC04_Teknik_Revizyon_Formu.pdf' yüklendi ve 4 adımlı sıralı onay akışı başlatıldı.",
        ip_address="10.20.4.11",
    )
    log_audit(
        db,
        document_id=doc1.id,
        actor_type="USER",
        actor_user_id=users["PLN"].id,
        actor_name=users["PLN"].full_name,
        actor_department="Planlama",
        action="STEP_APPROVED",
        details="Adım 1 onaylandı ve dijital imza basıldı (Doğrulama: SIG-A19F4C02). Not: Kapasite ve vardiya planına uygundur.",
        ip_address="10.20.4.18",
    )
    activate_step(db, doc1, d1_steps[1])
    p1_cur, _ = rebuild_document_pdf(doc1, d1_steps, is_final=False)
    doc1.current_pdf_path = str(p1_cur)

    # ------------------------------------------------------------------
    # DOK-2026-0002: IN_PROGRESS with ACTIVE EXTERNAL CUSTOMER MAGIC LINK!
    # ------------------------------------------------------------------
    p2_base = PDFS_DIR / "DOK-2026-0002_base.pdf"
    p2_orig = ORIGINALS_DIR / "DOK-2026-0002_Sevkiyat_Kabul_Protokolu.pdf"
    generate_demo_corporate_pdf(
        dest_path=p2_base,
        doc_code="DOK-2026-0002",
        title="Müşteri İlk Numune (PPAP) ve Sevkiyat Kabul Protokolü",
        department="Kalite Güvence",
        subtitle="Ege Makina Sanayi A.Ş. için hazırlanan PPAP Seviye-3 numune onay belgesi.",
        sections=[
            (
                "1. Numune Bilgileri",
                "Sipariş No PO-2026-8841 kapsamında üretilen 50 adet hidrolik manifold bloğu tüm "
                "boyutsal ve basınç dayanım testlerinden başarıyla geçmiştir. Müşteri onayı sonrasında "
                "1. parti sevkiyat Depo tarafından çıkış yapılacaktır.",
            ),
            (
                "2. Test ve Sertifikasyon Özeti",
                "320 Bar hidrostatik sızdırmazlık testi %100 uygulanmış, malzeme spektrum sertifikası "
                "(EN 10204 3.1) arşivlenmiştir.",
            ),
        ],
        table_headers=["Kontrol Kalemi", "Standart / Kriter", "Ölçülen Sonuç", "Durum"],
        table_rows=[
            ["Hidrostatik Basınç Testi", "320 Bar / 15 dk", "Sızdırma Yok", "UYGUN"],
            ["Malzeme Alaşımı", "EN AW-6082 T6", "Spektrum Doğrulandı", "UYGUN"],
            ["Kritik Delik Ekseni", "±0.02 mm", "+0.008 mm", "UYGUN"],
            ["Paketleme ve Barkod", "VDA 4902", "Etiket Doğrulandı", "UYGUN"],
        ],
    )
    p2_orig.write_bytes(p2_base.read_bytes())

    doc2 = Document(
        doc_code="DOK-2026-0002",
        title="Müşteri İlk Numune (PPAP) ve Sevkiyat Kabul Protokolü",
        description="Harici müşteri onay bağlantısı test edilebilecek canlı PPAP onay akışı.",
        original_filename="PPAP_Sevkiyat_Kabul_Protokolu.docx",
        original_ext=".docx",
        original_file_path=str(p2_orig),
        base_pdf_path=str(p2_base),
        current_pdf_path=str(p2_base),
        status="IN_PROGRESS",
        current_step_order=2,
        notify_all_on_complete=True,
        created_by_id=users["BIM"].id,
        created_at=now - timedelta(hours=8),
        updated_at=now - timedelta(hours=2),
    )
    db.add(doc2)
    db.flush()

    d2_steps = [
        ApprovalStep(
            document_id=doc2.id,
            step_order=1,
            step_type="INTERNAL",
            department_id=depts["URT"].id,
            department_name_snapshot="Üretim",
            approver_user_id=users["URT"].id,
            approver_name=users["URT"].full_name,
            approver_title=users["URT"].title,
            approver_email=users["URT"].email,
            status="APPROVED",
            signature_image_path=str(sig_urt),
            signature_method="DRAW",
            action_note="İlk parti numune paketlendi, müşteri kabulüne hazırdır.",
            verification_code="SIG-7B22E910",
            signer_ip="10.20.4.11",
            activated_at=now - timedelta(hours=8),
            acted_at=now - timedelta(hours=3),
        ),
        ApprovalStep(
            document_id=doc2.id,
            step_order=2,
            step_type="EXTERNAL_CUSTOMER",
            department_id=None,
            department_name_snapshot="Müşteri · Ege Makina Sanayi A.Ş.",
            approver_user_id=None,
            approver_name="Elif Şahin",
            approver_title="Satınalma ve Kalite Direktörü",
            approver_email="elif.sahin@egemakina.com.tr",
            status="WAITING",
        ),
        ApprovalStep(
            document_id=doc2.id,
            step_order=3,
            step_type="INTERNAL",
            department_id=depts["DPO"].id,
            department_name_snapshot="Depo",
            approver_user_id=users["DPO"].id,
            approver_name=users["DPO"].full_name,
            approver_title=users["DPO"].title,
            approver_email=users["DPO"].email,
            status="WAITING",
        ),
    ]
    db.add_all(d2_steps)
    db.flush()

    log_audit(
        db,
        document_id=doc2.id,
        actor_type="USER",
        actor_user_id=users["BIM"].id,
        actor_name=users["BIM"].full_name,
        actor_department="Bilgi İşlem",
        action="DOCUMENT_UPLOADED",
        details="'PPAP_Sevkiyat_Kabul_Protokolu.docx' yüklendi, PDF'e dönüştürüldü ve 3 adımlı onay akışı başlatıldı.",
        ip_address="10.20.1.5",
    )
    log_audit(
        db,
        document_id=doc2.id,
        actor_type="USER",
        actor_user_id=users["URT"].id,
        actor_name=users["URT"].full_name,
        actor_department="Üretim",
        action="STEP_APPROVED",
        details="Adım 1 onaylandı ve dijital imza basıldı (Doğrulama: SIG-7B22E910).",
        ip_address="10.20.4.11",
    )
    activate_step(db, doc2, d2_steps[1])
    p2_cur, _ = rebuild_document_pdf(doc2, d2_steps, is_final=False)
    doc2.current_pdf_path = str(p2_cur)

    # ------------------------------------------------------------------
    # DOK-2026-0003: COMPLETED & LOCKED WITH FULL STAMPED SIGNATURES
    # ------------------------------------------------------------------
    p3_base = PDFS_DIR / "DOK-2026-0003_base.pdf"
    p3_orig = ORIGINALS_DIR / "DOK-2026-0003_Depo_Sayim_Mutabakat.pdf"
    generate_demo_corporate_pdf(
        dest_path=p3_base,
        doc_code="DOK-2026-0003",
        title="2026 Yılı 4. Çeyrek Depo Sayım ve Stok Mutabakat Raporu",
        department="Depo ve Lojistik",
        subtitle="Merkez hammadde ve mamul depolarının fiili sayım ve ERP karşılaştırma tutanağı.",
        sections=[
            (
                "1. Sayım Özeti",
                "15-17 Aralık 2026 tarihleri arasında gerçekleştirilen yıllık dönemsel sayımda "
                "4.280 kalem malzeme barkod terminalleri ile taranmış ve ERP stok kayıtlarıyla "
                "karşılaştırılmıştır. Toplam doğruluk oranı %99,94 olarak tespit edilmiştir.",
            ),
        ],
        table_headers=["Depo Alanı", "Kalem Sayısı", "ERP Mutabakat Oranı", "Fark Tutarı"],
        table_rows=[
            ["A-Blok Hammadde", "1.640", "%99,96", "₺1.420"],
            ["B-Blok Yarı Mamul", "1.290", "%99,91", "₺2.150"],
            ["C-Blok Mamul Sevkiyat", "1.350", "%99,95", "₺880"],
        ],
    )
    p3_orig.write_bytes(p3_base.read_bytes())

    doc3 = Document(
        doc_code="DOK-2026-0003",
        title="2026 Yılı 4. Çeyrek Depo Sayım ve Stok Mutabakat Raporu",
        description="Tüm imzaları tamamlanarak SHA-256 ile kilitlenmiş örnek final doküman.",
        original_filename="Q4_Depo_Sayim_Mutabakat.xlsx",
        original_ext=".xlsx",
        original_file_path=str(p3_orig),
        base_pdf_path=str(p3_base),
        current_pdf_path=str(p3_base),
        status="COMPLETED",
        current_step_order=0,
        is_locked=True,
        notify_all_on_complete=True,
        created_by_id=users["DPO"].id,
        created_at=now - timedelta(days=4),
        updated_at=now - timedelta(days=2),
        completed_at=now - timedelta(days=2),
    )
    db.add(doc3)
    db.flush()

    d3_steps = [
        ApprovalStep(
            document_id=doc3.id,
            step_order=1,
            step_type="INTERNAL",
            department_id=depts["DPO"].id,
            department_name_snapshot="Depo",
            approver_user_id=users["DPO"].id,
            approver_name=users["DPO"].full_name,
            approver_title=users["DPO"].title,
            approver_email=users["DPO"].email,
            status="APPROVED",
            signature_image_path=str(sig_dpo),
            signature_method="DRAW",
            action_note="Fiili sayım tutanakları doğrulandı.",
            verification_code="SIG-91CE04AF",
            signer_ip="10.20.5.9",
            activated_at=now - timedelta(days=4),
            acted_at=now - timedelta(days=3, hours=18),
        ),
        ApprovalStep(
            document_id=doc3.id,
            step_order=2,
            step_type="INTERNAL",
            department_id=depts["PLN"].id,
            department_name_snapshot="Planlama",
            approver_user_id=users["PLN"].id,
            approver_name=users["PLN"].full_name,
            approver_title=users["PLN"].title,
            approver_email=users["PLN"].email,
            status="APPROVED",
            signature_image_path=str(sig_pln),
            signature_method="SAVED",
            action_note="ERP stok devir bakiyeleri onaylanmıştır.",
            verification_code="SIG-34DA881C",
            signer_ip="10.20.4.18",
            activated_at=now - timedelta(days=3, hours=18),
            acted_at=now - timedelta(days=3, hours=2),
        ),
        ApprovalStep(
            document_id=doc3.id,
            step_order=3,
            step_type="INTERNAL",
            department_id=depts["GMD"].id,
            department_name_snapshot="Genel Müdürlük",
            approver_user_id=users["GMD"].id,
            approver_name=users["GMD"].full_name,
            approver_title=users["GMD"].title,
            approver_email=users["GMD"].email,
            status="APPROVED",
            signature_image_path=str(sig_gm),
            signature_method="DRAW",
            action_note="Rapor uygundur, arşivlenebilir.",
            verification_code="SIG-F021B77E",
            signer_ip="10.20.1.2",
            activated_at=now - timedelta(days=3, hours=2),
            acted_at=now - timedelta(days=2),
        ),
    ]
    db.add_all(d3_steps)
    db.flush()

    p3_final, p3_sha = rebuild_document_pdf(doc3, d3_steps, is_final=True)
    doc3.current_pdf_path = str(p3_final)
    doc3.final_sha256 = p3_sha

    log_audit(
        db,
        document_id=doc3.id,
        actor_type="USER",
        actor_user_id=users["DPO"].id,
        actor_name=users["DPO"].full_name,
        actor_department="Depo",
        action="DOCUMENT_UPLOADED",
        details="'Q4_Depo_Sayim_Mutabakat.xlsx' yüklendi ve PDF'e dönüştürüldü.",
        ip_address="10.20.5.9",
    )
    log_audit(
        db,
        document_id=doc3.id,
        actor_type="SYSTEM",
        actor_name="İmzaAkış Mühürleme Servisi",
        action="DOCUMENT_LOCKED",
        details=f"Tüm 3 onay adımı tamamlandı. Final PDF kilitlendi. SHA-256: {p3_sha[:24]}...",
    )

    # ------------------------------------------------------------------
    # DOK-2026-0004: REJECTED WITH MANDATORY REASON
    # ------------------------------------------------------------------
    p4_base = PDFS_DIR / "DOK-2026-0004_base.pdf"
    p4_orig = ORIGINALS_DIR / "DOK-2026-0004_Yedek_Parca_Talep.pdf"
    generate_demo_corporate_pdf(
        dest_path=p4_base,
        doc_code="DOK-2026-0004",
        title="Kompresör İstasyonu Yedek Parça Satınalma Talep Formu",
        department="Bakım Mühendisliği",
        subtitle="2027 planlı bakım periyodu için kritik rulman ve filtre seti tedarik talebi.",
        sections=[
            (
                "1. Talep Gerekçesi",
                "Ana basınçlı hava kompresör istasyonunda 12.000 çalışma saatine ulaşan 2 adet ünite "
                "için önleyici bakım kiti temini planlanmaktadır.",
            ),
        ],
        table_headers=["Parça Kodu", "Açıklama", "Adet", "Tahmini Tutar"],
        table_rows=[
            ["BKM-RUL-220", "Yüksek Devir Rulman Seti", "4", "₺48.000"],
            ["BKM-FLT-105", "Yağ Ayırıcı Separatör Filtre", "6", "₺27.500"],
        ],
    )
    p4_orig.write_bytes(p4_base.read_bytes())

    doc4 = Document(
        doc_code="DOK-2026-0004",
        title="Kompresör İstasyonu Yedek Parça Satınalma Talep Formu",
        description="Satınalma aşamasında revizyon gerekçesiyle reddedilen örnek talep formu.",
        original_filename="Kompresor_Yedek_Parca_Talep.pdf",
        original_ext=".pdf",
        original_file_path=str(p4_orig),
        base_pdf_path=str(p4_base),
        current_pdf_path=str(p4_base),
        status="REJECTED",
        current_step_order=0,
        notify_all_on_complete=False,
        created_by_id=users["BKM"].id,
        created_at=now - timedelta(days=2),
        updated_at=now - timedelta(days=1),
    )
    db.add(doc4)
    db.flush()

    rej_reason = (
        "Birim fiyat teklifleri güncel kur üzerinden revize edilmeli ve tedarik prosedürü "
        "gereği en az iki alternatif tedarikçi teklifi eklenmelidir."
    )
    d4_steps = [
        ApprovalStep(
            document_id=doc4.id,
            step_order=1,
            step_type="INTERNAL",
            department_id=depts["BKM"].id,
            department_name_snapshot="Bakım",
            approver_user_id=users["BKM"].id,
            approver_name=users["BKM"].full_name,
            approver_title=users["BKM"].title,
            approver_email=users["BKM"].email,
            status="APPROVED",
            signature_image_path=str(sig_bkm),
            signature_method="DRAW",
            action_note="Teknik şartnameye uygundur.",
            verification_code="SIG-5E9011C4",
            signer_ip="10.20.6.14",
            activated_at=now - timedelta(days=2),
            acted_at=now - timedelta(days=1, hours=14),
        ),
        ApprovalStep(
            document_id=doc4.id,
            step_order=2,
            step_type="INTERNAL",
            department_id=depts["STA"].id,
            department_name_snapshot="Satınalma",
            approver_user_id=users["STA"].id,
            approver_name=users["STA"].full_name,
            approver_title=users["STA"].title,
            approver_email=users["STA"].email,
            status="REJECTED",
            action_note=rej_reason,
            signer_ip="10.20.7.21",
            activated_at=now - timedelta(days=1, hours=14),
            acted_at=now - timedelta(days=1),
        ),
        ApprovalStep(
            document_id=doc4.id,
            step_order=3,
            step_type="INTERNAL",
            department_id=depts["GMD"].id,
            department_name_snapshot="Genel Müdürlük",
            approver_user_id=users["GMD"].id,
            approver_name=users["GMD"].full_name,
            approver_title=users["GMD"].title,
            approver_email=users["GMD"].email,
            status="CANCELLED",
        ),
    ]
    db.add_all(d4_steps)
    db.flush()

    p4_cur, _ = rebuild_document_pdf(doc4, d4_steps, is_final=False)
    doc4.current_pdf_path = str(p4_cur)
    log_audit(
        db,
        document_id=doc4.id,
        actor_type="USER",
        actor_user_id=users["STA"].id,
        actor_name=users["STA"].full_name,
        actor_department="Satınalma",
        action="STEP_REJECTED",
        details=f"Adım 2 reddedildi. Gerekçe: {rej_reason}",
        ip_address="10.20.7.21",
    )

    db.commit()
