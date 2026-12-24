import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';
import { PDFDocument as PDFLibDoc } from 'pdf-lib';
import PDFKitDocument from 'pdfkit';
import * as XLSX from 'xlsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(__dirname, 'fonts');
const FONT_REG = path.join(FONTS_DIR, 'DejaVuSans.ttf');
const FONT_BOLD = path.join(FONTS_DIR, 'DejaVuSans-Bold.ttf');
const FONT_MONO = path.join(FONTS_DIR, 'DejaVuSansMono-Bold.ttf');

function registerFonts(doc) {
  if (fs.existsSync(FONT_REG)) doc.registerFont('TR', FONT_REG);
  if (fs.existsSync(FONT_BOLD)) doc.registerFont('TR-Bold', FONT_BOLD);
  if (fs.existsSync(FONT_MONO)) doc.registerFont('TR-Mono', FONT_MONO);
}

function fReg() {
  return fs.existsSync(FONT_REG) ? 'TR' : 'Helvetica';
}
function fBold() {
  return fs.existsSync(FONT_BOLD) ? 'TR-Bold' : 'Helvetica-Bold';
}
function fMono() {
  return fs.existsSync(FONT_MONO) ? 'TR-Mono' : 'Courier-Bold';
}

export function formatTRDate(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export function computeSha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function pdfKitToBuffer(options, drawFn) {
  return new Promise((resolve, reject) => {
    const doc = new PDFKitDocument({ ...options, autoFirstPage: true });
    registerFonts(doc);
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      drawFn(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function dataUrlToBuffer(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  try {
    return Buffer.from(b64, 'base64');
  } catch {
    return null;
  }
}

export async function convertFileToBasePdf(fileBuffer, ext, title, companyName) {
  const lowerExt = (ext || '').toLowerCase();
  if (lowerExt === '.pdf') {
    const parsed = await PDFLibDoc.load(fileBuffer, { ignoreEncryption: true });
    if (parsed.getPageCount() === 0) {
      throw new Error('Yüklenen PDF dosyası boş veya okunamıyor.');
    }
    return { pdfBuffer: fileBuffer, method: 'NATIVE_PDF' };
  }

  if (lowerExt === '.docx') {
    const { value: rawText } = await mammoth.extractRawText({ buffer: fileBuffer });
    const pdfBuffer = await pdfKitToBuffer({ size: 'A4', margin: 48 }, (doc) => {
      doc.font(fBold()).fontSize(9).fillColor('#64748b').text(`${companyName}  ·  Word (.docx) Otomatik PDF Dönüşümü`);
      doc.moveDown(0.4);
      doc.font(fBold()).fontSize(16).fillColor('#0f1e33').text(title);
      doc.moveDown(0.5);
      doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#cbd5e1').lineWidth(1).stroke();
      doc.moveDown(0.8);
      const text = (rawText || '').trim() || 'Word dokümanında metin içeriği bulunamadı.';
      doc.font(fReg()).fontSize(10).fillColor('#1e293b').text(text, { lineGap: 4 });
    });
    return { pdfBuffer, method: 'DOCX_AUTO_PDF' };
  }

  if (lowerExt === '.xlsx') {
    const wb = XLSX.read(fileBuffer, { type: 'buffer' });
    const pdfBuffer = await pdfKitToBuffer({ size: 'A4', layout: 'landscape', margin: 38 }, (doc) => {
      doc.font(fBold()).fontSize(9).fillColor('#64748b').text(`${companyName}  ·  Excel (.xlsx) Otomatik PDF Dönüşümü`);
      doc.moveDown(0.3);
      doc.font(fBold()).fontSize(15).fillColor('#0f1e33').text(title);
      doc.moveDown(0.6);

      let anyData = false;
      for (const sheetName of wb.SheetNames) {
        const ws = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
          .filter((r) => Array.isArray(r) && r.some((c) => String(c).trim() !== ''));
        if (!rows.length) continue;
        anyData = true;

        if (doc.y > 490) doc.addPage();
        doc.font(fBold()).fontSize(11).fillColor('#1e3a5f').text(`Çalışma Sayfası: ${sheetName}`);
        doc.moveDown(0.4);

        const maxCols = Math.max(1, Math.min(10, Math.max(...rows.map((r) => r.length))));
        const availW = doc.page.width - 76;
        const colW = availW / maxCols;

        rows.slice(0, 120).forEach((r, rIdx) => {
          const rowH = 22;
          if (doc.y + rowH > doc.page.height - 45) doc.addPage();
          const y0 = doc.y;
          const bg = rIdx === 0 ? '#0f1e33' : rIdx % 2 === 1 ? '#ffffff' : '#f8fafc';
          doc.rect(38, y0, availW, rowH).fill(bg);
          doc.rect(38, y0, availW, rowH).strokeColor('#cbd5e1').lineWidth(0.5).stroke();

          for (let c = 0; c < maxCols; c++) {
            const val = String(r[c] ?? '').slice(0, 34);
            doc
              .font(rIdx === 0 ? fBold() : fReg())
              .fontSize(8)
              .fillColor(rIdx === 0 ? '#ffffff' : '#1e293b')
              .text(val, 38 + c * colW + 4, y0 + 6, { width: colW - 8, height: 14, ellipsis: true });
          }
          doc.y = y0 + rowH;
        });
        doc.moveDown(0.8);
      }

      if (!anyData) {
        doc.font(fReg()).fontSize(10).fillColor('#475569').text('Excel çalışma kitabında veri bulunamadı.');
      }
    });
    return { pdfBuffer, method: 'XLSX_AUTO_PDF' };
  }

  throw new Error(`Desteklenmeyen dosya formatı: ${ext}`);
}

const STEP_STATUS_TR = {
  WAITING: 'Sıra Bekliyor',
  ACTIVE: 'Onay Bekleniyor',
  APPROVED: 'ONAYLANDI',
  REJECTED: 'REDDEDİLDİ',
  CANCELLED: 'İptal Edildi',
};

export async function buildApprovalSheetPdf(docData, companyName) {
  return pdfKitToBuffer({ size: 'A4', margin: 38 }, (doc) => {
    const M = 38;
    const W = doc.page.width - M * 2;
    let y = M;

    const statusBadge =
      docData.status === 'COMPLETED'
        ? 'TÜM ONAYLAR TAMAMLANDI · KİLİTLİ'
        : docData.status === 'REJECTED'
        ? 'REDDEDİLDİ'
        : 'ONAY SÜRECİNDE';
    const accent =
      docData.status === 'COMPLETED'
        ? '#059669'
        : docData.status === 'REJECTED'
        ? '#dc2626'
        : '#d97706';

    // Header Banner
    doc.rect(M, y, W, 62).fill('#0f1e33');
    doc.rect(M, y + 59, W, 3).fill(accent);
    doc.font(fBold()).fontSize(12.5).fillColor('#ffffff').text('RESMİ ONAY VE DİJİTAL İMZA TABLOSU', M + 14, y + 13, { width: W * 0.65 });
    doc.font(fReg()).fontSize(8.5).fillColor('#cbd5e1').text(`${companyName} · Elektronik Onay ve Denetim Kaydı`, M + 14, y + 32, { width: W * 0.65 });

    doc.font(fMono()).fontSize(10).fillColor('#ffffff').text(docData.docCode, M + W * 0.66, y + 13, { width: W * 0.34 - 14, align: 'right' });
    doc.font(fBold()).fontSize(7.5).fillColor('#e2e8f0').text(statusBadge, M + W * 0.66, y + 32, { width: W * 0.34 - 14, align: 'right' });
    y += 74;

    // Metadata box
    const metaH = 54;
    doc.rect(M, y, W, metaH).fill('#f8fafc');
    doc.rect(M, y, W, metaH).strokeColor('#cbd5e1').lineWidth(0.75).stroke();

    doc.font(fBold()).fontSize(7.5).fillColor('#64748b').text('DOKÜMAN BAŞLIĞI', M + 10, y + 8);
    doc.font(fBold()).fontSize(9).fillColor('#0f172a').text(docData.title || '—', M + 10, y + 20, { width: W * 0.56, height: 26, ellipsis: true });

    doc.font(fBold()).fontSize(7.5).fillColor('#64748b').text('BAŞLATAN / TARİH', M + W * 0.6, y + 8);
    doc.font(fReg()).fontSize(8.5).fillColor('#0f172a').text(`${docData.ownerName} (${docData.ownerDepartment || 'Genel'})`, M + W * 0.6, y + 20, { width: W * 0.38, ellipsis: true });
    doc.font(fReg()).fontSize(8).fillColor('#475569').text(`${docData.originalFilename} · ${formatTRDate(docData.createdAt)}`, M + W * 0.6, y + 34, { width: W * 0.38, ellipsis: true });
    y += metaH + 14;

    // Table columns
    const cols = [
      { label: 'Sıra', w: W * 0.06, align: 'center' },
      { label: 'Birim / Taraf', w: W * 0.20, align: 'left' },
      { label: 'Yetkili & Unvan', w: W * 0.24, align: 'left' },
      { label: 'Durum · Tarih-Saat · Not', w: W * 0.28, align: 'left' },
      { label: 'Dijital İmza', w: W * 0.22, align: 'center' },
    ];

    const drawHeader = () => {
      doc.rect(M, y, W, 24).fill('#1e3a5f');
      let cx = M;
      for (const col of cols) {
        doc.font(fBold()).fontSize(8).fillColor('#ffffff').text(col.label, cx + 5, y + 7, { width: col.w - 10, align: col.align });
        cx += col.w;
      }
      y += 24;
    };

    drawHeader();

    const ordered = [...(docData.steps || [])].sort((a, b) => a.stepOrder - b.stepOrder);
    for (let idx = 0; idx < ordered.length; idx++) {
      const s = ordered[idx];
      const rowH = s.actionNote ? 66 : 54;
      if (y + rowH > doc.page.height - 95) {
        doc.addPage();
        y = M;
        drawHeader();
      }

      doc.rect(M, y, W, rowH).fill(idx % 2 === 0 ? '#ffffff' : '#f8fafc');
      doc.rect(M, y, W, rowH).strokeColor('#cbd5e1').lineWidth(0.5).stroke();

      let cx = M;
      // Vertical dividers
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w;
        doc.moveTo(cx, y).lineTo(cx, y + rowH).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
      }

      // Col 0: Order
      let x = M;
      doc.font(fBold()).fontSize(9.5).fillColor('#0f1e33').text(String(s.stepOrder), x + 2, y + rowH / 2 - 5, { width: cols[0].w - 4, align: 'center' });
      x += cols[0].w;

      // Col 1: Department / Role
      doc.font(fBold()).fontSize(8.2).fillColor('#0f1e33').text(s.departmentName || '—', x + 6, y + 9, { width: cols[1].w - 12, height: 24, ellipsis: true });
      doc.font(fReg()).fontSize(7).fillColor('#64748b').text(s.stepType === 'EXTERNAL_CUSTOMER' ? 'Harici Müşteri' : 'İç Onay', x + 6, y + 34, { width: cols[1].w - 12 });
      x += cols[1].w;

      // Col 2: Approver
      doc.font(fBold()).fontSize(8.2).fillColor('#0f172a').text(s.approverName || '—', x + 6, y + 9, { width: cols[2].w - 12, ellipsis: true });
      doc.font(fReg()).fontSize(7.4).fillColor('#475569').text(s.approverTitle || '—', x + 6, y + 22, { width: cols[2].w - 12, ellipsis: true });
      doc.font(fReg()).fontSize(6.8).fillColor('#64748b').text(s.approverEmail || '', x + 6, y + 34, { width: cols[2].w - 12, ellipsis: true });
      x += cols[2].w;

      // Col 3: Status, timestamp, code, note
      const stColor =
        s.status === 'APPROVED' ? '#059669' : s.status === 'REJECTED' ? '#dc2626' : s.status === 'ACTIVE' ? '#b45309' : '#64748b';
      doc.font(fBold()).fontSize(8).fillColor(stColor).text(STEP_STATUS_TR[s.status] || s.status, x + 6, y + 8, { width: cols[3].w - 12 });
      if (s.actedAt) {
        doc.font(fReg()).fontSize(7.4).fillColor('#1e293b').text(`Tarih: ${formatTRDate(s.actedAt)}`, x + 6, y + 20, { width: cols[3].w - 12 });
      }
      if (s.verificationCode) {
        doc.font(fMono()).fontSize(6.8).fillColor('#1e3a5f').text(`Kod: ${s.verificationCode}`, x + 6, y + 31, { width: cols[3].w - 12 });
      }
      if (s.actionNote) {
        const prefix = s.status === 'REJECTED' ? 'Ret: ' : 'Not: ';
        doc.font(fReg()).fontSize(7).fillColor('#334155').text(`${prefix}${s.actionNote}`, x + 6, y + 43, { width: cols[3].w - 12, height: 19, ellipsis: true });
      }
      x += cols[3].w;

      // Col 4: Digital signature PNG
      const sigBuf = s.status === 'APPROVED' ? dataUrlToBuffer(s.signatureDataUrl) : null;
      if (sigBuf) {
        try {
          doc.image(sigBuf, x + 8, y + 7, { fit: [cols[4].w - 16, rowH - 14], align: 'center', valign: 'center' });
        } catch {
          doc.font(fBold()).fontSize(8).fillColor('#059669').text('[DİJİTAL İMZALI]', x + 4, y + rowH / 2 - 4, { width: cols[4].w - 8, align: 'center' });
        }
      } else if (s.status === 'REJECTED') {
        doc.font(fBold()).fontSize(8).fillColor('#dc2626').text('REDDEDİLDİ', x + 4, y + rowH / 2 - 4, { width: cols[4].w - 8, align: 'center' });
      } else if (s.status === 'ACTIVE') {
        doc.font(fReg()).fontSize(7.5).fillColor('#b45309').text('İmza Bekleniyor', x + 4, y + rowH / 2 - 4, { width: cols[4].w - 8, align: 'center' });
      } else {
        doc.font(fReg()).fontSize(8).fillColor('#94a3b8').text('—', x + 4, y + rowH / 2 - 4, { width: cols[4].w - 8, align: 'center' });
      }

      y += rowH;
    }

    y += 16;

    // Final Seal Box
    if (docData.isLocked) {
      if (y + 68 > doc.page.height - 40) {
        doc.addPage();
        y = M;
      }
      doc.rect(M, y, W, 62).fill('#ecfdf5');
      doc.rect(M, y, W, 62).strokeColor('#059669').lineWidth(1.2).stroke();
      doc.font(fBold()).fontSize(9.5).fillColor('#065f46').text('NİHAİ ONAY MÜHRÜ — KİLİTLİ DOKÜMAN', M + 12, y + 10);
      doc
        .font(fReg())
        .fontSize(7.8)
        .fillColor('#064e3b')
        .text(
          `Bu doküman tüm onay adımlarını ${formatTRDate(docData.completedAt || new Date().toISOString())} tarihinde tamamlayarak elektronik olarak mühürlenmiştir.`,
          M + 12,
          y + 26,
          { width: W - 24 }
        );
    } else {
      doc
        .font(fReg())
        .fontSize(7.5)
        .fillColor('#64748b')
        .text(
          `Bu onay tablosu İmzaAkış Kurumsal Onay Sistemi tarafından otomatik oluşturulmuştur. Son güncelleme: ${formatTRDate(new Date().toISOString())} (TRT).`,
          M,
          y,
          { width: W }
        );
    }
  });
}

export async function mergeBaseAndApprovalPdf(basePdfBuffer, docData, companyName) {
  const sheetBuf = await buildApprovalSheetPdf(docData, companyName);
  const merged = await PDFLibDoc.create();

  const baseDoc = await PDFLibDoc.load(basePdfBuffer, { ignoreEncryption: true });
  const basePages = await merged.copyPages(baseDoc, baseDoc.getPageIndices());
  basePages.forEach((p) => merged.addPage(p));

  const sheetDoc = await PDFLibDoc.load(sheetBuf);
  const sheetPages = await merged.copyPages(sheetDoc, sheetDoc.getPageIndices());
  sheetPages.forEach((p) => merged.addPage(p));

  merged.setTitle(`${docData.docCode} - ${docData.title}`);
  merged.setAuthor(docData.ownerName || companyName);
  merged.setSubject('Kurumsal Doküman Onay ve Dijital İmza Kaydı');
  merged.setProducer('İmzaAkış Kurumsal Onay Motoru');

  const outBytes = await merged.save();
  const pdfBuffer = Buffer.from(outBytes);
  return { pdfBuffer, sha256: computeSha256(pdfBuffer) };
}

export async function generateSampleCorporatePdf({ companyName, docCode, title, department, subtitle, sections, table }) {
  return pdfKitToBuffer({ size: 'A4', margin: 46 }, (doc) => {
    doc.font(fBold()).fontSize(9).fillColor('#1e3a5f').text(`${companyName}  ·  ${department}  ·  Belge No: ${docCode}`);
    doc.moveDown(0.4);
    doc.font(fBold()).fontSize(15).fillColor('#0f1e33').text(title);
    doc.moveDown(0.3);
    doc.font(fReg()).fontSize(9.5).fillColor('#475569').text(subtitle);
    doc.moveDown(0.8);
    doc.moveTo(46, doc.y).lineTo(549, doc.y).strokeColor('#cbd5e1').lineWidth(1).stroke();
    doc.moveDown(0.8);

    for (const sec of sections || []) {
      doc.font(fBold()).fontSize(11).fillColor('#1e3a5f').text(sec.h);
      doc.moveDown(0.25);
      doc.font(fReg()).fontSize(9.5).fillColor('#1e293b').text(sec.p, { lineGap: 3.5 });
      doc.moveDown(0.7);
    }

    if (table && table.headers && table.rows) {
      const M = 46;
      const availW = doc.page.width - M * 2;
      const colW = availW / table.headers.length;
      let y = doc.y + 4;

      doc.rect(M, y, availW, 24).fill('#0f1e33');
      table.headers.forEach((h, i) => {
        doc.font(fBold()).fontSize(8.5).fillColor('#ffffff').text(h, M + i * colW + 6, y + 7, { width: colW - 12 });
      });
      y += 24;

      table.rows.forEach((row, rIdx) => {
        doc.rect(M, y, availW, 22).fill(rIdx % 2 === 0 ? '#ffffff' : '#f8fafc');
        doc.rect(M, y, availW, 22).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
        row.forEach((cell, i) => {
          doc.font(fReg()).fontSize(8.5).fillColor('#1e293b').text(cell, M + i * colW + 6, y + 6, { width: colW - 12 });
        });
        y += 22;
      });
    }
  });
}
