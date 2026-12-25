import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';
import { PDFDocument as PDFLibDoc } from 'pdf-lib';
import PDFKitDocument from 'pdfkit';
import { renderExcelToPdf } from './excelToPdf.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(__dirname, 'fonts');

function firstExistingFont(names) {
  for (const n of names) {
    const p = path.join(FONTS_DIR, n);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const FONT_REG = firstExistingFont(['LiberationSans-Regular.ttf', 'DejaVuSans.ttf']);
const FONT_BOLD = firstExistingFont(['LiberationSans-Bold.ttf', 'DejaVuSans-Bold.ttf']);
const FONT_ITALIC = firstExistingFont(['LiberationSans-Italic.ttf', 'DejaVuSans.ttf']);
const FONT_MONO = firstExistingFont(['DejaVuSansMono-Bold.ttf']);

function registerFonts(doc) {
  if (FONT_REG) doc.registerFont('TR', FONT_REG);
  if (FONT_BOLD) doc.registerFont('TR-Bold', FONT_BOLD);
  if (FONT_ITALIC) doc.registerFont('TR-Italic', FONT_ITALIC);
  if (FONT_MONO) doc.registerFont('TR-Mono', FONT_MONO);
}

function fReg() {
  return FONT_REG ? 'TR' : 'Helvetica';
}
function fBold() {
  return FONT_BOLD ? 'TR-Bold' : 'Helvetica-Bold';
}
function fItalic() {
  return FONT_ITALIC ? 'TR-Italic' : 'Helvetica-Oblique';
}
function fMono() {
  return FONT_MONO ? 'TR-Mono' : 'Courier-Bold';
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

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '');
}

function stripTags(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ).trim();
}

function parseDocxHtmlBlocks(html) {
  const blocks = [];
  const tokenRe = /<(h[1-4]|p|li|table)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const inner = m[2];
    if (tag === 'table') {
      const rows = [];
      const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
      let rm;
      while ((rm = rowRe.exec(inner)) !== null) {
        const cells = [];
        const cellRe = /<(t[hd])\b[^>]*>([\s\S]*?)<\/\1>/gi;
        let cm;
        while ((cm = cellRe.exec(rm[1])) !== null) {
          cells.push({
            isHeader: cm[1].toLowerCase() === 'th',
            text: stripTags(cm[2]),
          });
        }
        if (cells.length) rows.push(cells);
      }
      if (rows.length) blocks.push({ type: 'table', rows });
    } else {
      const text = stripTags(inner);
      if (!text) continue;
      const isBold = /<(strong|b)\b/i.test(inner) && !text.includes('\n');
      blocks.push({ type: tag, text, isBold });
    }
  }
  return blocks;
}

async function renderDocxToPdf(fileBuffer, title, companyName) {
  let html = '';
  let rawText = '';
  try {
    const res = await mammoth.convertToHtml({ buffer: fileBuffer });
    html = res.value || '';
  } catch {
    html = '';
  }
  const blocks = html ? parseDocxHtmlBlocks(html) : [];
  if (!blocks.length) {
    const raw = await mammoth.extractRawText({ buffer: fileBuffer });
    rawText = (raw.value || '').replace(/\r\n/g, '\n').replace(/\r/g, '').trim();
  }

  return pdfKitToBuffer({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } }, (doc) => {
    const M = 42;
    const W = doc.page.width - M * 2;
    const maxY = doc.page.height - 42;
    let y = M;

    const ensureSpace = (needed) => {
      if (y + needed > maxY) {
        doc.addPage({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
        y = M;
      }
    };

    // Document title header
    doc.font(fBold()).fontSize(8.5).fillColor('#64748b').text(`${companyName}  ·  Word (.docx)`, M, y, { width: W });
    y += 14;
    const titleH = doc.font(fBold()).fontSize(15).heightOfString(title, { width: W });
    doc.font(fBold()).fontSize(15).fillColor('#0f1e33').text(title, M, y, { width: W });
    y += titleH + 8;
    doc.moveTo(M, y).lineTo(M + W, y).strokeColor('#cbd5e1').lineWidth(0.9).stroke();
    y += 14;

    if (!blocks.length) {
      const text = rawText || 'Word dokümanında metin içeriği bulunamadı.';
      for (const para of text.split(/\n{2,}/)) {
        const clean = para.trim();
        if (!clean) continue;
        const h = doc.font(fReg()).fontSize(10).heightOfString(clean, { width: W, lineGap: 3 });
        ensureSpace(h + 8);
        doc.font(fReg()).fontSize(10).fillColor('#1e293b').text(clean, M, y, { width: W, lineGap: 3 });
        y += h + 8;
      }
      return;
    }

    for (const blk of blocks) {
      if (blk.type === 'table') {
        const colCount = Math.max(1, ...blk.rows.map((r) => r.length));
        const colW = W / colCount;
        for (let rIdx = 0; rIdx < blk.rows.length; rIdx++) {
          const row = blk.rows[rIdx];
          const isHeaderRow = rIdx === 0 && row.every((c) => c.isHeader);
          const font = isHeaderRow ? fBold() : fReg();
          const fs = 8.5;
          let maxCellH = 14;
          for (let c = 0; c < colCount; c++) {
            const txt = row[c]?.text || '';
            if (txt) {
              const ch = doc.font(font).fontSize(fs).heightOfString(txt, { width: colW - 10, lineGap: 1.5 });
              if (ch > maxCellH) maxCellH = ch;
            }
          }
          const rowH = Math.ceil(maxCellH + 10);
          ensureSpace(rowH);

          doc.rect(M, y, W, rowH).fill(isHeaderRow ? '#0f1e33' : rIdx % 2 === 1 ? '#f8fafc' : '#ffffff');
          doc.rect(M, y, W, rowH).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
          for (let c = 0; c < colCount; c++) {
            const cx = M + c * colW;
            if (c > 0) doc.moveTo(cx, y).lineTo(cx, y + rowH).strokeColor('#cbd5e1').lineWidth(0.5).stroke();
            const txt = row[c]?.text || '';
            if (txt) {
              doc
                .font(font)
                .fontSize(fs)
                .fillColor(isHeaderRow ? '#ffffff' : '#1e293b')
                .text(txt, cx + 5, y + 5, { width: colW - 10, lineGap: 1.5 });
            }
          }
          y += rowH;
        }
        y += 10;
      } else if (blk.type === 'h1' || blk.type === 'h2' || blk.type === 'h3' || blk.type === 'h4') {
        const fs = blk.type === 'h1' ? 13 : blk.type === 'h2' ? 11.5 : 10.5;
        const h = doc.font(fBold()).fontSize(fs).heightOfString(blk.text, { width: W, lineGap: 2 });
        ensureSpace(h + 14);
        y += 4;
        doc.font(fBold()).fontSize(fs).fillColor('#0f1e33').text(blk.text, M, y, { width: W, lineGap: 2 });
        y += h + 6;
      } else if (blk.type === 'li') {
        const h = doc.font(fReg()).fontSize(9.5).heightOfString(blk.text, { width: W - 16, lineGap: 2 });
        ensureSpace(h + 5);
        doc.font(fBold()).fontSize(9.5).fillColor('#0f1e33').text('•', M + 4, y, { lineBreak: false });
        doc.font(fReg()).fontSize(9.5).fillColor('#1e293b').text(blk.text, M + 16, y, { width: W - 16, lineGap: 2 });
        y += h + 4;
      } else {
        const font = blk.isBold ? fBold() : fReg();
        const h = doc.font(font).fontSize(9.8).heightOfString(blk.text, { width: W, lineGap: 2.5 });
        ensureSpace(h + 7);
        doc.font(font).fontSize(9.8).fillColor('#1e293b').text(blk.text, M, y, { width: W, lineGap: 2.5 });
        y += h + 6;
      }
    }
  });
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
    const pdfBuffer = await renderDocxToPdf(fileBuffer, title, companyName);
    return { pdfBuffer, method: 'DOCX_AUTO_PDF' };
  }

  if (lowerExt === '.xlsx') {
    const pdfBuffer = await renderExcelToPdf(fileBuffer, title);
    return { pdfBuffer, method: 'XLSX_FIDELITY_PDF' };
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
  return pdfKitToBuffer({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } }, (doc) => {
    const M = 36;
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
    doc.font(fBold()).fontSize(12.5).fillColor('#ffffff').text('RESMİ ONAY VE DİJİTAL İMZA TABLOSU', M + 14, y + 13, { width: W * 0.64 });
    doc.font(fReg()).fontSize(8.5).fillColor('#cbd5e1').text(`${companyName} · Elektronik Onay ve Denetim Kaydı`, M + 14, y + 33, { width: W * 0.64 });

    doc.font(fMono()).fontSize(10).fillColor('#ffffff').text(docData.docCode, M + W * 0.65, y + 13, { width: W * 0.35 - 14, align: 'right' });
    doc.font(fBold()).fontSize(7.5).fillColor('#e2e8f0').text(statusBadge, M + W * 0.65, y + 33, { width: W * 0.35 - 14, align: 'right' });
    y += 74;

    // Metadata box (dynamically sized — zero overflow even for long filenames/titles)
    const leftMetaW = W * 0.54;
    const rightMetaX = M + W * 0.57;
    const rightMetaW = W * 0.41;

    const titleStr = String(docData.title || '—');
    const ownerStr = `${docData.ownerName || '—'} (${docData.ownerDepartment || 'Genel'})`;
    const fileStr = `${docData.originalFilename || ''} · ${formatTRDate(docData.createdAt)}`;

    const titleH = doc.font(fBold()).fontSize(9.2).heightOfString(titleStr, { width: leftMetaW, lineGap: 1.5 });
    const ownerH = doc.font(fReg()).fontSize(8.5).heightOfString(ownerStr, { width: rightMetaW, lineGap: 1.5 });
    const fileH = doc.font(fReg()).fontSize(7.8).heightOfString(fileStr, { width: rightMetaW, lineGap: 1.5 });

    const leftBlockH = 12 + titleH;
    const rightBlockH = 12 + ownerH + 3 + fileH;
    const metaH = Math.max(54, Math.ceil(Math.max(leftBlockH, rightBlockH) + 18));

    doc.rect(M, y, W, metaH).fill('#f8fafc');
    doc.rect(M, y, W, metaH).strokeColor('#cbd5e1').lineWidth(0.75).stroke();

    doc.font(fBold()).fontSize(7.2).fillColor('#64748b').text('DOKÜMAN BAŞLIĞI', M + 10, y + 9, { width: leftMetaW });
    doc.font(fBold()).fontSize(9.2).fillColor('#0f172a').text(titleStr, M + 10, y + 21, { width: leftMetaW, lineGap: 1.5 });

    doc.font(fBold()).fontSize(7.2).fillColor('#64748b').text('BAŞLATAN / TARİH', rightMetaX, y + 9, { width: rightMetaW });
    doc.font(fReg()).fontSize(8.5).fillColor('#0f172a').text(ownerStr, rightMetaX, y + 21, { width: rightMetaW, lineGap: 1.5 });
    doc.font(fReg()).fontSize(7.8).fillColor('#475569').text(fileStr, rightMetaX, y + 21 + ownerH + 3, { width: rightMetaW, lineGap: 1.5 });
    y += metaH + 14;

    // Rebalanced table columns (gives Yetkili & Unvan generous space so long names & emails never overlap or break awkwardly)
    const cols = [
      { label: 'Sıra', w: W * 0.055, align: 'center' },
      { label: 'Birim / Taraf', w: W * 0.195, align: 'left' },
      { label: 'Yetkili & Unvan', w: W * 0.28, align: 'left' },
      { label: 'Durum · Tarih-Saat · Not', w: W * 0.25, align: 'left' },
      { label: 'Dijital İmza', w: W * 0.22, align: 'center' },
    ];

    const drawHeader = () => {
      doc.rect(M, y, W, 24).fill('#1e3a5f');
      let cx = M;
      for (const col of cols) {
        doc.font(fBold()).fontSize(8).fillColor('#ffffff').text(col.label, cx + 5, y + 7.5, {
          width: col.w - 10,
          align: col.align,
        });
        cx += col.w;
      }
      y += 24;
    };

    drawHeader();

    const ordered = [...(docData.steps || [])].sort((a, b) => a.stepOrder - b.stepOrder);
    for (let idx = 0; idx < ordered.length; idx++) {
      const s = ordered[idx];

      // Pre-measure every column's wrapped lines dynamically so NOTHING can ever collide or overlap
      const padX = 7;
      const c1W = cols[1].w - padX * 2;
      const c2W = cols[2].w - padX * 2;
      const c3W = cols[3].w - padX * 2;

      const deptText = String(s.departmentName || '—');
      const roleTypeText = s.stepType === 'EXTERNAL_CUSTOMER' ? 'Harici Müşteri' : 'İç Onay';
      const deptH = doc.font(fBold()).fontSize(8.4).heightOfString(deptText, { width: c1W, lineGap: 1.5 });
      const roleTypeH = doc.font(fReg()).fontSize(7.2).heightOfString(roleTypeText, { width: c1W, lineGap: 1 });
      const col1H = deptH + 3 + roleTypeH;

      const nameText = String(s.approverName || '—');
      const titleText = String(s.approverTitle || '—');
      const emailText = String(s.approverEmail || '');
      const nameH = doc.font(fBold()).fontSize(8.4).heightOfString(nameText, { width: c2W, lineGap: 1.5 });
      const titleH = doc.font(fReg()).fontSize(7.5).heightOfString(titleText, { width: c2W, lineGap: 1.2 });
      // Slightly scale email font down if unusually long so it stays cleanly on 1 line
      const emailFs = emailText.length > 32 ? 6.2 : 6.8;
      const emailH = emailText ? doc.font(fReg()).fontSize(emailFs).heightOfString(emailText, { width: c2W, lineGap: 1 }) : 0;
      const col2H = nameH + 3 + titleH + (emailH ? 3 + emailH : 0);

      const stText = STEP_STATUS_TR[s.status] || s.status;
      const dateText = s.actedAt ? `Tarih: ${formatTRDate(s.actedAt)}` : '';
      const codeText = s.verificationCode ? `Kod: ${s.verificationCode}` : '';
      const noteText = s.actionNote ? `${s.status === 'REJECTED' ? 'Ret: ' : 'Not: '}${s.actionNote}` : '';

      const stH = doc.font(fBold()).fontSize(8.2).heightOfString(stText, { width: c3W });
      const dateH = dateText ? doc.font(fReg()).fontSize(7.4).heightOfString(dateText, { width: c3W }) : 0;
      const codeH = codeText ? doc.font(fMono()).fontSize(6.8).heightOfString(codeText, { width: c3W }) : 0;
      const noteH = noteText ? doc.font(fReg()).fontSize(7.1).heightOfString(noteText, { width: c3W, lineGap: 1.2 }) : 0;
      let col3H = stH;
      if (dateH) col3H += 2.5 + dateH;
      if (codeH) col3H += 2.5 + codeH;
      if (noteH) col3H += 3 + noteH;

      const rowH = Math.max(58, Math.ceil(Math.max(col1H, col2H, col3H) + 20));

      if (y + rowH > doc.page.height - 88) {
        doc.addPage({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
        y = M;
        drawHeader();
      }

      // Row background & borders
      doc.rect(M, y, W, rowH).fill(idx % 2 === 0 ? '#ffffff' : '#f8fafc');
      doc.rect(M, y, W, rowH).strokeColor('#cbd5e1').lineWidth(0.55).stroke();

      let cx = M;
      for (let i = 0; i < cols.length - 1; i++) {
        cx += cols[i].w;
        doc.moveTo(cx, y).lineTo(cx, y + rowH).strokeColor('#cbd5e1').lineWidth(0.55).stroke();
      }

      // Col 0: Order
      let x = M;
      doc.font(fBold()).fontSize(9.5).fillColor('#0f1e33').text(String(s.stepOrder), x + 2, y + rowH / 2 - 5, {
        width: cols[0].w - 4,
        align: 'center',
      });
      x += cols[0].w;

      // Col 1: Department / Party (vertically centered, sequential flow)
      let cy = y + Math.max(9, (rowH - col1H) / 2);
      doc.font(fBold()).fontSize(8.4).fillColor('#0f1e33').text(deptText, x + padX, cy, { width: c1W, lineGap: 1.5 });
      cy += deptH + 3;
      doc.font(fReg()).fontSize(7.2).fillColor('#64748b').text(roleTypeText, x + padX, cy, { width: c1W, lineGap: 1 });
      x += cols[1].w;

      // Col 2: Approver Name, Title, Email (vertically centered, sequential flow — zero overlap)
      cy = y + Math.max(9, (rowH - col2H) / 2);
      doc.font(fBold()).fontSize(8.4).fillColor('#0f172a').text(nameText, x + padX, cy, { width: c2W, lineGap: 1.5 });
      cy += nameH + 3;
      doc.font(fReg()).fontSize(7.5).fillColor('#475569').text(titleText, x + padX, cy, { width: c2W, lineGap: 1.2 });
      if (emailText) {
        cy += titleH + 3;
        doc.font(fReg()).fontSize(emailFs).fillColor('#64748b').text(emailText, x + padX, cy, { width: c2W, lineGap: 1 });
      }
      x += cols[2].w;

      // Col 3: Status, timestamp, verification code, note (vertically centered, sequential flow)
      const stColor =
        s.status === 'APPROVED'
          ? '#059669'
          : s.status === 'REJECTED'
          ? '#dc2626'
          : s.status === 'ACTIVE'
          ? '#b45309'
          : '#64748b';
      cy = y + Math.max(9, (rowH - col3H) / 2);
      doc.font(fBold()).fontSize(8.2).fillColor(stColor).text(stText, x + padX, cy, { width: c3W });
      cy += stH;
      if (dateText) {
        cy += 2.5;
        doc.font(fReg()).fontSize(7.4).fillColor('#1e293b').text(dateText, x + padX, cy, { width: c3W });
        cy += dateH;
      }
      if (codeText) {
        cy += 2.5;
        doc.font(fMono()).fontSize(6.8).fillColor('#1e3a5f').text(codeText, x + padX, cy, { width: c3W });
        cy += codeH;
      }
      if (noteText) {
        cy += 3;
        doc.font(fReg()).fontSize(7.1).fillColor('#334155').text(noteText, x + padX, cy, { width: c3W, lineGap: 1.2 });
      }
      x += cols[3].w;

      // Col 4: Digital signature PNG
      const sigBuf = s.status === 'APPROVED' ? dataUrlToBuffer(s.signatureDataUrl) : null;
      if (sigBuf) {
        try {
          doc.image(sigBuf, x + 8, y + 7, {
            fit: [cols[4].w - 16, rowH - 14],
            align: 'center',
            valign: 'center',
          });
        } catch {
          doc.font(fBold()).fontSize(8).fillColor('#059669').text('[DİJİTAL İMZALI]', x + 4, y + rowH / 2 - 4, {
            width: cols[4].w - 8,
            align: 'center',
          });
        }
      } else if (s.status === 'REJECTED') {
        doc.font(fBold()).fontSize(8).fillColor('#dc2626').text('REDDEDİLDİ', x + 4, y + rowH / 2 - 4, {
          width: cols[4].w - 8,
          align: 'center',
        });
      } else if (s.status === 'ACTIVE') {
        doc.font(fReg()).fontSize(7.5).fillColor('#b45309').text('İmza Bekleniyor', x + 4, y + rowH / 2 - 4, {
          width: cols[4].w - 8,
          align: 'center',
        });
      } else {
        doc.font(fReg()).fontSize(8).fillColor('#94a3b8').text('—', x + 4, y + rowH / 2 - 4, {
          width: cols[4].w - 8,
          align: 'center',
        });
      }

      y += rowH;
    }

    y += 16;

    // Final Seal Box
    if (docData.isLocked) {
      if (y + 68 > doc.page.height - 36) {
        doc.addPage({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } });
        y = M;
      }
      doc.rect(M, y, W, 60).fill('#ecfdf5');
      doc.rect(M, y, W, 60).strokeColor('#059669').lineWidth(1.2).stroke();
      doc.font(fBold()).fontSize(9.5).fillColor('#065f46').text('NİHAİ ONAY MÜHRÜ — KİLİTLİ DOKÜMAN', M + 12, y + 11);
      doc
        .font(fReg())
        .fontSize(8)
        .fillColor('#064e3b')
        .text(
          `Bu doküman tüm onay adımlarını ${formatTRDate(docData.completedAt || new Date().toISOString())} tarihinde tamamlayarak elektronik olarak mühürlenmiştir.`,
          M + 12,
          y + 28,
          { width: W - 24, lineGap: 1.5 }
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
