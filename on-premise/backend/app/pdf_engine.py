import base64
import hashlib
import io
import shutil
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable, Optional
from xml.sax.saxutils import escape

from docx import Document as DocxDocument
from openpyxl import load_workbook
from PIL import Image
from pypdf import PdfReader, PdfWriter
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from .config import COMPANY_NAME, PDFS_DIR, SIGNATURES_DIR

# Turkey Time (UTC+3) display helper
TR_TZ = timezone(timedelta(hours=3))

FONT_REGULAR = "Helvetica"
FONT_BOLD = "Helvetica-Bold"
FONT_ITALIC = "Helvetica-Oblique"
FONT_MONO = "Courier-Bold"

_FONTS_REGISTERED = False


def _register_fonts() -> None:
    global FONT_REGULAR, FONT_BOLD, FONT_ITALIC, FONT_MONO, _FONTS_REGISTERED
    if _FONTS_REGISTERED:
        return

    candidates = [
        (
            "DejaVuSans",
            [
                "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                "/usr/share/fonts/TTF/DejaVuSans.ttf",
            ],
        ),
        (
            "DejaVuSans-Bold",
            [
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
            ],
        ),
        (
            "LiberationSans-Italic",
            [
                "/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf",
                "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf",
            ],
        ),
        (
            "DejaVuSansMono-Bold",
            [
                "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
                "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
            ],
        ),
    ]

    registered = {}
    for font_name, paths in candidates:
        for p in paths:
            if Path(p).exists():
                try:
                    pdfmetrics.registerFont(TTFont(font_name, p))
                    registered[font_name] = True
                    break
                except Exception:
                    pass

    if "DejaVuSans" in registered:
        FONT_REGULAR = "DejaVuSans"
    if "DejaVuSans-Bold" in registered:
        FONT_BOLD = "DejaVuSans-Bold"
    if "LiberationSans-Italic" in registered:
        FONT_ITALIC = "LiberationSans-Italic"
    else:
        FONT_ITALIC = FONT_REGULAR
    if "DejaVuSansMono-Bold" in registered:
        FONT_MONO = "DejaVuSansMono-Bold"
    else:
        FONT_MONO = FONT_BOLD

    _FONTS_REGISTERED = True


def format_tr_dt(dt: Optional[datetime]) -> str:
    if not dt:
        return "—"
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(TR_TZ).strftime("%d.%m.%Y %H:%M")


def compute_sha256(file_path: Path) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def save_signature_data_url(data_url: str, filename_prefix: str) -> Path:
    if "," in data_url:
        _, b64_part = data_url.split(",", 1)
    else:
        b64_part = data_url
    raw_bytes = base64.b64decode(b64_part)
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGBA")

    # Trim transparent excess margins slightly while keeping aspect ratio clean
    bbox = img.getbbox()
    if bbox:
        pad = 8
        left = max(0, bbox[0] - pad)
        upper = max(0, bbox[1] - pad)
        right = min(img.width, bbox[2] + pad)
        lower = min(img.height, bbox[3] + pad)
        img = img.crop((left, upper, right, lower))

    # Cap resolution cleanly for crisp PDF embedding
    max_w, max_h = 600, 220
    img.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)

    out_path = SIGNATURES_DIR / f"{filename_prefix}.png"
    img.save(out_path, format="PNG")
    return out_path


def _try_libreoffice_convert(source_path: Path, dest_pdf_path: Path) -> bool:
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        return False
    out_dir = dest_pdf_path.parent / f"_lo_tmp_{source_path.stem}"
    out_dir.mkdir(parents=True, exist_ok=True)
    try:
        proc = subprocess.run(
            [
                soffice,
                "--headless",
                "--nologo",
                "--nofirststartwizard",
                "--convert-to",
                "pdf",
                "--outdir",
                str(out_dir),
                str(source_path),
            ],
            capture_output=True,
            timeout=45,
            check=False,
        )
        converted = out_dir / f"{source_path.stem}.pdf"
        if proc.returncode == 0 and converted.exists():
            shutil.move(str(converted), str(dest_pdf_path))
            return True
    except Exception:
        return False
    finally:
        shutil.rmtree(out_dir, ignore_errors=True)
    return False


def _docx_to_pdf_fallback(source_path: Path, dest_pdf_path: Path, doc_title: str) -> None:
    _register_fonts()
    docx_doc = DocxDocument(str(source_path))
    styles = getSampleStyleSheet()

    normal_style = ParagraphStyle(
        "DocxNormal",
        parent=styles["Normal"],
        fontName=FONT_REGULAR,
        fontSize=10,
        leading=15,
        textColor=colors.HexColor("#1E293B"),
        spaceAfter=6,
    )
    h1_style = ParagraphStyle(
        "DocxH1",
        parent=normal_style,
        fontName=FONT_BOLD,
        fontSize=15,
        leading=20,
        textColor=colors.HexColor("#0F1E33"),
        spaceBefore=10,
        spaceAfter=8,
    )
    h2_style = ParagraphStyle(
        "DocxH2",
        parent=normal_style,
        fontName=FONT_BOLD,
        fontSize=12,
        leading=17,
        textColor=colors.HexColor("#1E3A5F"),
        spaceBefore=8,
        spaceAfter=6,
    )
    cell_style = ParagraphStyle(
        "DocxCell",
        parent=normal_style,
        fontName=FONT_REGULAR,
        fontSize=8.5,
        leading=12,
        spaceAfter=0,
    )
    banner_style = ParagraphStyle(
        "DocxBanner",
        parent=normal_style,
        fontName=FONT_BOLD,
        fontSize=9,
        textColor=colors.HexColor("#475569"),
    )

    story = [
        Paragraph(
            f"{escape(COMPANY_NAME)}  ·  Word (.docx) Otomatik PDF Dönüşümü",
            banner_style,
        ),
        Paragraph(escape(doc_title), h1_style),
        Spacer(1, 4 * mm),
    ]

    # Walk body elements in document order (paragraphs + tables)
    from docx.oxml.table import CT_Tbl
    from docx.oxml.text.paragraph import CT_P
    from docx.table import Table as DocxTable
    from docx.text.paragraph import Paragraph as DocxParagraph

    has_content = False
    for child in docx_doc.element.body.iterchildren():
        if isinstance(child, CT_P):
            p = DocxParagraph(child, docx_doc)
            text = (p.text or "").strip()
            if not text:
                continue
            has_content = True
            style_name = (p.style.name or "").lower() if p.style else ""
            if "heading 1" in style_name or "title" in style_name:
                story.append(Paragraph(escape(text), h1_style))
            elif "heading" in style_name:
                story.append(Paragraph(escape(text), h2_style))
            else:
                story.append(Paragraph(escape(text).replace("\n", "<br/>"), normal_style))
        elif isinstance(child, CT_Tbl):
            t = DocxTable(child, docx_doc)
            rows_data = []
            for r_idx, row in enumerate(t.rows):
                row_cells = []
                for cell in row.cells:
                    cell_txt = escape((cell.text or "").strip()).replace("\n", "<br/>")
                    c_style = ParagraphStyle(
                        "DocxHdrCell" if r_idx == 0 else "DocxBodyCell",
                        parent=cell_style,
                        fontName=FONT_BOLD if r_idx == 0 else FONT_REGULAR,
                        textColor=colors.white if r_idx == 0 else colors.HexColor("#1E293B"),
                    )
                    row_cells.append(Paragraph(cell_txt or "—", c_style))
                if row_cells:
                    rows_data.append(row_cells)
            if rows_data:
                has_content = True
                col_count = max(len(r) for r in rows_data)
                avail_width = A4[0] - 36 * mm
                col_widths = [avail_width / col_count] * col_count
                tbl = Table(rows_data, colWidths=col_widths, repeatRows=1)
                tbl.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F1E33")),
                            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                            ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                            ("TOPPADDING", (0, 0), (-1, -1), 5),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                            ("LEFTPADDING", (0, 0), (-1, -1), 6),
                            ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ]
                    )
                )
                story.append(Spacer(1, 2 * mm))
                story.append(tbl)
                story.append(Spacer(1, 4 * mm))

    if not has_content:
        story.append(Paragraph("Yüklenen Word dokümanında metin içeriği bulunamadı.", normal_style))

    pdf = SimpleDocTemplate(
        str(dest_pdf_path),
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=18 * mm,
        title=doc_title,
    )
    pdf.build(story)


def _xlsx_to_pdf_fallback(source_path: Path, dest_pdf_path: Path, doc_title: str) -> None:
    _register_fonts()
    wb = load_workbook(filename=str(source_path), data_only=True)
    styles = getSampleStyleSheet()

    h1_style = ParagraphStyle(
        "XlsxH1",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=14,
        leading=18,
        textColor=colors.HexColor("#0F1E33"),
        spaceAfter=6,
    )
    sheet_title_style = ParagraphStyle(
        "XlsxSheet",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=11,
        leading=15,
        textColor=colors.HexColor("#1E3A5F"),
        spaceBefore=8,
        spaceAfter=5,
    )
    banner_style = ParagraphStyle(
        "XlsxBanner",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=8.5,
        textColor=colors.HexColor("#475569"),
    )
    cell_hdr = ParagraphStyle(
        "XlsxCellHdr",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=8,
        leading=11,
        textColor=colors.white,
    )
    cell_body = ParagraphStyle(
        "XlsxCellBody",
        parent=styles["Normal"],
        fontName=FONT_REGULAR,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#1E293B"),
    )

    page_size = landscape(A4)
    avail_width = page_size[0] - 28 * mm

    story = [
        Paragraph(
            f"{escape(COMPANY_NAME)}  ·  Excel (.xlsx) Otomatik PDF Dönüşümü",
            banner_style,
        ),
        Paragraph(escape(doc_title), h1_style),
        Spacer(1, 3 * mm),
    ]

    any_sheet = False
    for sheet_name in wb.sheetnames:
        ws = wb[sheet_name]
        raw_rows = list(ws.iter_rows(values_only=True))
        # Filter out completely empty rows
        non_empty = [r for r in raw_rows if any(c is not None and str(c).strip() != "" for c in r)]
        if not non_empty:
            continue
        any_sheet = True
        story.append(Paragraph(f"Çalışma Sayfası: {escape(sheet_name)}", sheet_title_style))

        # Determine max active columns (cap at 12 for clean A4 landscape readability)
        max_col = 0
        for r in non_empty:
            for idx, val in enumerate(r):
                if val is not None and str(val).strip() != "":
                    max_col = max(max_col, idx + 1)
        max_col = max(1, min(max_col, 12))

        table_rows = []
        for r_idx, r in enumerate(non_empty[:200]):
            style_use = cell_hdr if r_idx == 0 else cell_body
            row_cells = []
            for c_idx in range(max_col):
                val = r[c_idx] if c_idx < len(r) else ""
                txt = "" if val is None else str(val)
                row_cells.append(Paragraph(escape(txt), style_use))
            table_rows.append(row_cells)

        col_widths = [avail_width / max_col] * max_col
        tbl = Table(table_rows, colWidths=col_widths, repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F1E33")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("GRID", (0, 0), (-1, -1), 0.45, colors.HexColor("#CBD5E1")),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("LEFTPADDING", (0, 0), (-1, -1), 5),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ]
            )
        )
        story.append(tbl)
        story.append(Spacer(1, 5 * mm))

    if not any_sheet:
        story.append(Paragraph("Yüklenen Excel çalışma kitabında veri bulunamadı.", cell_body))

    pdf = SimpleDocTemplate(
        str(dest_pdf_path),
        pagesize=page_size,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=doc_title,
    )
    pdf.build(story)


def convert_to_base_pdf(source_path: Path, dest_pdf_path: Path, doc_title: str) -> str:
    """Converts uploaded PDF/DOCX/XLSX into a standardized base PDF. Returns conversion method."""
    ext = source_path.suffix.lower()
    if ext == ".pdf":
        # Validate PDF integrity
        reader = PdfReader(str(source_path))
        if len(reader.pages) == 0:
            raise ValueError("Yüklenen PDF dosyası boş veya okunamıyor.")
        shutil.copy2(str(source_path), str(dest_pdf_path))
        return "NATIVE_PDF"

    if ext in (".docx", ".xlsx"):
        if _try_libreoffice_convert(source_path, dest_pdf_path):
            return "LIBREOFFICE_HEADLESS"
        if ext == ".docx":
            _docx_to_pdf_fallback(source_path, dest_pdf_path, doc_title)
            return "PYTHON_DOCX_REPORTLAB"
        _xlsx_to_pdf_fallback(source_path, dest_pdf_path, doc_title)
        return "PYTHON_OPENPYXL_REPORTLAB"

    raise ValueError(f"Desteklenmeyen dosya formatı: {ext}")


STATUS_LABELS_TR = {
    "WAITING": "Sıra Bekliyor",
    "ACTIVE": "Onay Bekleniyor",
    "APPROVED": "ONAYLANDI",
    "REJECTED": "REDDEDİLDİ",
    "CANCELLED": "İptal Edildi",
}

DOC_STATUS_LABELS_TR = {
    "IN_PROGRESS": "ONAY SÜRECİNDE",
    "COMPLETED": "TÜM ONAYLAR TAMAMLANDI · KİLİTLİ",
    "REJECTED": "REDDEDİLDİ",
}


def build_approval_sheet_pdf(document, steps: Iterable, output_path: Path, is_final: bool = False) -> None:
    """Generates the official Corporate Approval & Digital Signature Table PDF page."""
    _register_fonts()
    styles = getSampleStyleSheet()
    page_w, _ = A4
    avail_w = page_w - 30 * mm

    title_style = ParagraphStyle(
        "SheetTitle",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=13,
        leading=17,
        textColor=colors.white,
    )
    sub_style = ParagraphStyle(
        "SheetSub",
        parent=styles["Normal"],
        fontName=FONT_REGULAR,
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#CBD5E1"),
    )
    meta_label = ParagraphStyle(
        "MetaLabel",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#475569"),
    )
    meta_val = ParagraphStyle(
        "MetaVal",
        parent=styles["Normal"],
        fontName=FONT_REGULAR,
        fontSize=8.5,
        leading=12,
        textColor=colors.HexColor("#0F172A"),
    )
    th_style = ParagraphStyle(
        "TH",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=8.2,
        leading=11,
        textColor=colors.white,
    )
    td_style = ParagraphStyle(
        "TD",
        parent=styles["Normal"],
        fontName=FONT_REGULAR,
        fontSize=8,
        leading=11,
        textColor=colors.HexColor("#1E293B"),
    )
    td_bold = ParagraphStyle(
        "TDBold",
        parent=td_style,
        fontName=FONT_BOLD,
        textColor=colors.HexColor("#0F1E33"),
    )
    td_muted = ParagraphStyle(
        "TDMuted",
        parent=td_style,
        fontSize=7.2,
        leading=10,
        textColor=colors.HexColor("#64748B"),
    )
    td_mono = ParagraphStyle(
        "TDMono",
        parent=td_style,
        fontName=FONT_MONO,
        fontSize=7.2,
        leading=10,
        textColor=colors.HexColor("#1E3A5F"),
    )

    story = []

    # Header Banner
    status_badge_text = DOC_STATUS_LABELS_TR.get(document.status, document.status)
    status_badge_color = (
        "#059669"
        if document.status == "COMPLETED"
        else "#DC2626"
        if document.status == "REJECTED"
        else "#D97706"
    )
    header_tbl = Table(
        [
            [
                Paragraph(
                    f"RESMİ ONAY VE DİJİTAL İMZA TABLOSU<br/>"
                    f"<font size='8.5' color='#CBD5E1'>{escape(COMPANY_NAME)} · Elektronik Onay ve Denetim Kaydı</font>",
                    title_style,
                ),
                Paragraph(
                    f"<font color='#FFFFFF'><b>{escape(document.doc_code)}</b></font><br/>"
                    f"<font size='7.5' color='#E2E8F0'>{escape(status_badge_text)}</font>",
                    ParagraphStyle(
                        "HdrRight",
                        parent=sub_style,
                        alignment=TA_RIGHT,
                        fontName=FONT_BOLD,
                        fontSize=9.5,
                    ),
                ),
            ]
        ],
        colWidths=[avail_w * 0.68, avail_w * 0.32],
    )
    header_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#0F1E33")),
                ("LINEBELOW", (0, 0), (-1, -1), 3, colors.HexColor(status_badge_color)),
                ("TOPPADDING", (0, 0), (-1, -1), 11),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 11),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    story.append(header_tbl)
    story.append(Spacer(1, 5 * mm))

    # Document Metadata Card
    creator_name = document.created_by.full_name if document.created_by else "Sistem"
    creator_dept = (
        document.created_by.department.name
        if document.created_by and document.created_by.department
        else "Genel"
    )
    meta_rows = [
        [
            Paragraph("DOKÜMAN BAŞLIĞI", meta_label),
            Paragraph(escape(document.title), ParagraphStyle("MVB", parent=meta_val, fontName=FONT_BOLD)),
            Paragraph("BAŞLATAN", meta_label),
            Paragraph(f"{escape(creator_name)}<br/><font size='7.5' color='#64748B'>{escape(creator_dept)}</font>", meta_val),
        ],
        [
            Paragraph("ORİJİNAL DOSYA", meta_label),
            Paragraph(escape(document.original_filename), meta_val),
            Paragraph("OLUŞTURULMA", meta_label),
            Paragraph(format_tr_dt(document.created_at), meta_val),
        ],
    ]
    if document.description:
        meta_rows.append(
            [
                Paragraph("AÇIKLAMA", meta_label),
                Paragraph(escape(document.description[:320]), meta_val),
                Paragraph("SON GÜNCELLEME", meta_label),
                Paragraph(format_tr_dt(document.updated_at), meta_val),
            ]
        )

    meta_tbl = Table(
        meta_rows,
        colWidths=[avail_w * 0.17, avail_w * 0.43, avail_w * 0.16, avail_w * 0.24],
    )
    meta_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#F8FAFC")),
                ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#CBD5E1")),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E2E8F0")),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ]
        )
    )
    story.append(meta_tbl)
    story.append(Spacer(1, 6 * mm))

    # Approval Steps Table
    table_data = [
        [
            Paragraph("Sıra", ParagraphStyle("THC", parent=th_style, alignment=TA_CENTER)),
            Paragraph("Birim / Taraf", th_style),
            Paragraph("Yetkili Kişi & Unvan", th_style),
            Paragraph("Durum · Tarih-Saat · Not", th_style),
            Paragraph("Dijital İmza", ParagraphStyle("THS", parent=th_style, alignment=TA_CENTER)),
        ]
    ]

    for step in steps:
        role_tag = "Harici Müşteri" if step.step_type == "EXTERNAL_CUSTOMER" else "İç Onay"
        dept_cell = Paragraph(
            f"<b>{escape(step.department_name_snapshot)}</b><br/>"
            f"<font size='7' color='#64748B'>{role_tag}</font>",
            td_style,
        )
        person_cell = Paragraph(
            f"<b>{escape(step.approver_name)}</b><br/>"
            f"<font size='7.3' color='#475569'>{escape(step.approver_title or '—')}</font><br/>"
            f"<font size='6.8' color='#64748B'>{escape(step.approver_email)}</font>",
            td_style,
        )

        st_label = STATUS_LABELS_TR.get(step.status, step.status)
        st_color = (
            "#059669"
            if step.status == "APPROVED"
            else "#DC2626"
            if step.status == "REJECTED"
            else "#D97706"
            if step.status == "ACTIVE"
            else "#64748B"
        )
        status_lines = [f"<font color='{st_color}'><b>{escape(st_label)}</b></font>"]
        if step.acted_at:
            status_lines.append(f"Tarih: <b>{format_tr_dt(step.acted_at)}</b>")
        if step.verification_code:
            status_lines.append(f"<font size='6.8' color='#1E3A5F'>Doğrulama: {escape(step.verification_code)}</font>")
        if step.action_note:
            note_prefix = "Ret Gerekçesi: " if step.status == "REJECTED" else "Not: "
            status_lines.append(
                f"<font size='7.2' color='#334155'><i>{note_prefix}{escape(step.action_note[:220])}</i></font>"
            )
        status_cell = Paragraph("<br/>".join(status_lines), td_style)

        # Signature cell
        sig_cell = Paragraph("—", ParagraphStyle("SigEmpty", parent=td_muted, alignment=TA_CENTER))
        if step.status == "APPROVED" and step.signature_image_path and Path(step.signature_image_path).exists():
            try:
                with Image.open(step.signature_image_path) as im:
                    iw, ih = im.size
                max_w = 34 * mm
                max_h = 15 * mm
                scale = min(max_w / max(iw, 1), max_h / max(ih, 1))
                sig_img = RLImage(step.signature_image_path, width=iw * scale, height=ih * scale)
                sig_img.hAlign = "CENTER"
                sig_cell = sig_img
            except Exception:
                sig_cell = Paragraph(
                    "<font color='#059669'><b>[DİJİTAL İMZALI]</b></font>",
                    ParagraphStyle("SigFallback", parent=td_style, alignment=TA_CENTER),
                )
        elif step.status == "REJECTED":
            sig_cell = Paragraph(
                "<font color='#DC2626'><b>REDDEDİLDİ</b></font>",
                ParagraphStyle("SigRej", parent=td_style, alignment=TA_CENTER),
            )
        elif step.status == "ACTIVE":
            sig_cell = Paragraph(
                "<font color='#D97706'>İmza Bekleniyor</font>",
                ParagraphStyle("SigAct", parent=td_muted, alignment=TA_CENTER),
            )
        elif step.status == "WAITING":
            sig_cell = Paragraph(
                "Sırada",
                ParagraphStyle("SigWait", parent=td_muted, alignment=TA_CENTER),
            )

        table_data.append(
            [
                Paragraph(str(step.step_order), ParagraphStyle("OrderC", parent=td_bold, alignment=TA_CENTER)),
                dept_cell,
                person_cell,
                status_cell,
                sig_cell,
            ]
        )

    col_widths = [
        avail_w * 0.06,
        avail_w * 0.19,
        avail_w * 0.24,
        avail_w * 0.28,
        avail_w * 0.23,
    ]
    sig_tbl = Table(table_data, colWidths=col_widths, repeatRows=1)
    sig_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E3A5F")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                ("BOX", (0, 0), (-1, -1), 0.8, colors.HexColor("#94A3B8")),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ]
        )
    )
    story.append(sig_tbl)
    story.append(Spacer(1, 7 * mm))

    # Final Seal or Integrity Footer
    if is_final or document.is_locked:
        seal_time = format_tr_dt(document.completed_at or datetime.now(timezone.utc))
        seal_box = Table(
            [
                [
                    Paragraph(
                        f"<font color='#065F46'><b>NİHAİ ONAY MÜHRÜ — KİLİTLİ DOKÜMAN</b></font><br/>"
                        f"<font size='7.8' color='#064E3B'>Bu doküman tüm onay adımlarını başarıyla tamamlamış, "
                        f"<b>{seal_time}</b> tarihinde elektronik olarak mühürlenerek salt okunur hale getirilmiştir. "
                        f"Onay ve denetim kayıtları {escape(COMPANY_NAME)} İmzaAkış sunucusunda saklanmaktadır.</font>",
                        td_style,
                    )
                ]
            ],
            colWidths=[avail_w],
        )
        seal_box.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#ECFDF5")),
                    ("BOX", (0, 0), (-1, -1), 1.2, colors.HexColor("#059669")),
                    ("TOPPADDING", (0, 0), (-1, -1), 9),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ]
            )
        )
        story.append(seal_box)
    else:
        story.append(
            Paragraph(
                f"Bu onay sayfası İmzaAkış Kurumsal Onay Sistemi tarafından otomatik olarak üretilmiştir. "
                f"Son güncelleme: {format_tr_dt(datetime.now(timezone.utc))} (TRT).",
                td_muted,
            )
        )

    pdf = SimpleDocTemplate(
        str(output_path),
        pagesize=A4,
        leftMargin=15 * mm,
        rightMargin=15 * mm,
        topMargin=15 * mm,
        bottomMargin=15 * mm,
        title=f"{document.doc_code} - Onay ve İmza Tablosu",
    )
    pdf.build(story)


def rebuild_document_pdf(document, steps: Iterable, is_final: bool = False) -> tuple[Path, str]:
    """Merges base PDF + freshly rendered Approval & Signature Sheet and returns (path, sha256)."""
    sheet_path = PDFS_DIR / f"doc_{document.id}_approval_sheet.pdf"
    build_approval_sheet_pdf(document, steps, sheet_path, is_final=is_final)

    suffix = "final_locked" if is_final else "current"
    out_path = PDFS_DIR / f"doc_{document.id}_{suffix}.pdf"

    writer = PdfWriter()
    base_reader = PdfReader(str(document.base_pdf_path))
    for page in base_reader.pages:
        writer.add_page(page)

    sheet_reader = PdfReader(str(sheet_path))
    for page in sheet_reader.pages:
        writer.add_page(page)

    writer.add_metadata(
        {
            "/Title": f"{document.doc_code} - {document.title}",
            "/Author": document.created_by.full_name if document.created_by else COMPANY_NAME,
            "/Subject": "Kurumsal Doküman Onay ve Dijital İmza Kaydı",
            "/Producer": "İmzaAkış Kurumsal Onay Motoru",
            "/Keywords": f"{document.doc_code}, {document.status}, {'LOCKED' if is_final else 'DRAFT'}",
        }
    )

    with open(out_path, "wb") as f:
        writer.write(f)

    sha256_hex = compute_sha256(out_path)
    return out_path, sha256_hex


def generate_demo_corporate_pdf(
    dest_path: Path,
    doc_code: str,
    title: str,
    department: str,
    subtitle: str,
    sections: list[tuple[str, str]],
    table_headers: list[str],
    table_rows: list[list[str]],
) -> None:
    """Generates clean, realistic corporate PDFs for seeded demo workflows."""
    _register_fonts()
    styles = getSampleStyleSheet()
    avail_w = A4[0] - 34 * mm

    h_title = ParagraphStyle(
        "DemoTitle",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=15,
        leading=20,
        textColor=colors.HexColor("#0F1E33"),
        spaceAfter=4,
    )
    h_sub = ParagraphStyle(
        "DemoSub",
        parent=styles["Normal"],
        fontName=FONT_REGULAR,
        fontSize=9.5,
        leading=14,
        textColor=colors.HexColor("#475569"),
        spaceAfter=10,
    )
    h_sec = ParagraphStyle(
        "DemoSec",
        parent=styles["Normal"],
        fontName=FONT_BOLD,
        fontSize=11,
        leading=15,
        textColor=colors.HexColor("#1E3A5F"),
        spaceBefore=8,
        spaceAfter=4,
    )
    body = ParagraphStyle(
        "DemoBody",
        parent=styles["Normal"],
        fontName=FONT_REGULAR,
        fontSize=9.5,
        leading=14.5,
        textColor=colors.HexColor("#1E293B"),
        spaceAfter=6,
    )
    th = ParagraphStyle(
        "DemoTH",
        parent=body,
        fontName=FONT_BOLD,
        fontSize=8.5,
        textColor=colors.white,
    )
    td = ParagraphStyle(
        "DemoTD",
        parent=body,
        fontSize=8.5,
        leading=12,
        spaceAfter=0,
    )

    story = [
        Paragraph(
            f"<font color='#1E3A5F'><b>{escape(COMPANY_NAME)}</b></font>  ·  "
            f"<font color='#64748B'>{escape(department)}  ·  Belge No: {escape(doc_code)}</font>",
            ParagraphStyle("TopMeta", parent=body, fontSize=8.5, spaceAfter=8),
        ),
        Paragraph(escape(title), h_title),
        Paragraph(escape(subtitle), h_sub),
    ]

    for sec_title, sec_body in sections:
        story.append(Paragraph(escape(sec_title), h_sec))
        story.append(Paragraph(escape(sec_body), body))

    if table_headers and table_rows:
        story.append(Spacer(1, 3 * mm))
        rows = [[Paragraph(escape(h), th) for h in table_headers]]
        for r in table_rows:
            rows.append([Paragraph(escape(c), td) for c in r])
        col_w = [avail_w / len(table_headers)] * len(table_headers)
        tbl = Table(rows, colWidths=col_w, repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F1E33")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#CBD5E1")),
                    ("TOPPADDING", (0, 0), (-1, -1), 6),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                    ("LEFTPADDING", (0, 0), (-1, -1), 7),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                ]
            )
        )
        story.append(tbl)

    pdf = SimpleDocTemplate(
        str(dest_path),
        pagesize=A4,
        leftMargin=17 * mm,
        rightMargin=17 * mm,
        topMargin=17 * mm,
        bottomMargin=17 * mm,
        title=title,
    )
    pdf.build(story)
