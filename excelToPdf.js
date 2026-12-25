import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import PDFKitDocument from 'pdfkit';
import * as XLSX from 'xlsx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(__dirname, 'fonts');

const FONT_PATHS = {
  reg: [
    path.join(FONTS_DIR, 'LiberationSans-Regular.ttf'),
    path.join(FONTS_DIR, 'DejaVuSans.ttf'),
  ],
  bold: [
    path.join(FONTS_DIR, 'LiberationSans-Bold.ttf'),
    path.join(FONTS_DIR, 'DejaVuSans-Bold.ttf'),
  ],
  italic: [
    path.join(FONTS_DIR, 'LiberationSans-Italic.ttf'),
    path.join(FONTS_DIR, 'DejaVuSans.ttf'),
  ],
  boldItalic: [
    path.join(FONTS_DIR, 'LiberationSans-BoldItalic.ttf'),
    path.join(FONTS_DIR, 'DejaVuSans-Bold.ttf'),
  ],
};

function firstExisting(paths) {
  for (const p of paths) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function registerExcelFonts(doc) {
  const reg = firstExisting(FONT_PATHS.reg);
  const bold = firstExisting(FONT_PATHS.bold);
  const italic = firstExisting(FONT_PATHS.italic);
  const boldItalic = firstExisting(FONT_PATHS.boldItalic);

  if (reg) doc.registerFont('XL-Reg', reg);
  if (bold) doc.registerFont('XL-Bold', bold);
  if (italic) doc.registerFont('XL-Italic', italic);
  if (boldItalic) doc.registerFont('XL-BoldItalic', boldItalic);

  return {
    reg: reg ? 'XL-Reg' : 'Helvetica',
    bold: bold ? 'XL-Bold' : 'Helvetica-Bold',
    italic: italic ? 'XL-Italic' : 'Helvetica-Oblique',
    boldItalic: boldItalic ? 'XL-BoldItalic' : 'Helvetica-BoldOblique',
  };
}

function pickFont(fonts, bold, italic) {
  if (bold && italic) return fonts.boldItalic;
  if (bold) return fonts.bold;
  if (italic) return fonts.italic;
  return fonts.reg;
}

// =========================================================================
// EXCEL THEME & INDEXED COLOR RESOLUTION (EXACT OOXML SPEC + HSL TINT)
// =========================================================================
const DEFAULT_THEME_COLORS = [
  'FFFFFF', // 0: lt1
  '000000', // 1: dk1
  'EEECE1', // 2: lt2
  '1F497D', // 3: dk2
  '4F81BD', // 4: accent1
  'C0504D', // 5: accent2
  '9BBB59', // 6: accent3
  '8064A2', // 7: accent4
  '4BACC6', // 8: accent5
  'F79646', // 9: accent6
  '0000FF', // 10: hlink
  '800080', // 11: folHlink
];

const EXCEL_INDEXED_COLORS = [
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080',
  '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF',
  '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696',
  '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333',
];

function applyExcelTint(hex6, tint) {
  if (!tint || Math.abs(tint) < 1e-6) return `#${hex6}`;
  let r = parseInt(hex6.slice(0, 2), 16) / 255;
  let g = parseInt(hex6.slice(2, 4), 16) / 255;
  let b = parseInt(hex6.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }

  if (tint < 0) l = l * (1 + tint);
  else l = l * (1 - tint) + tint;
  l = Math.max(0, Math.min(1, l));

  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  const toHex = (v) =>
    Math.round(Math.max(0, Math.min(255, v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function resolveColor(colorObj, themeColors, fallbackHex = null) {
  if (!colorObj || typeof colorObj !== 'object') return fallbackHex;

  if (typeof colorObj.argb === 'string' && colorObj.argb.length >= 6) {
    const clean = colorObj.argb.toUpperCase();
    if (clean === '00000000') return fallbackHex;
    const hex6 = clean.length === 8 ? clean.slice(2) : clean.slice(0, 6);
    if (/^[0-9A-F]{6}$/.test(hex6)) {
      return applyExcelTint(hex6, colorObj.tint);
    }
  }

  if (typeof colorObj.theme === 'number') {
    const base = themeColors[colorObj.theme] || DEFAULT_THEME_COLORS[colorObj.theme];
    if (base) return applyExcelTint(base, colorObj.tint);
  }

  if (typeof colorObj.indexed === 'number') {
    if (colorObj.indexed === 64) return fallbackHex || '#000000';
    if (colorObj.indexed === 65) return '#FFFFFF';
    const base = EXCEL_INDEXED_COLORS[colorObj.indexed];
    if (base) return applyExcelTint(base, colorObj.tint);
  }

  return fallbackHex;
}

async function extractOoxmlExtras(fileBuffer) {
  const themeColors = [...DEFAULT_THEME_COLORS];
  const sheetRowBreaks = [];

  try {
    const zip = await JSZip.loadAsync(fileBuffer);

    // 1. Parse xl/theme/theme1.xml for exact workbook theme palette
    const themeFile = zip.file('xl/theme/theme1.xml');
    if (themeFile) {
      const xml = await themeFile.async('string');
      const slotMap = [
        ['lt1', 0],
        ['dk1', 1],
        ['lt2', 2],
        ['dk2', 3],
        ['accent1', 4],
        ['accent2', 5],
        ['accent3', 6],
        ['accent4', 7],
        ['accent5', 8],
        ['accent6', 9],
        ['hlink', 10],
        ['folHlink', 11],
      ];
      for (const [tag, idx] of slotMap) {
        const re = new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`, 'i');
        const m = xml.match(re);
        if (!m) continue;
        const inner = m[1];
        const srgb = inner.match(/srgbClr[^>]*val="([0-9A-Fa-f]{6})"/i);
        const sys = inner.match(/sysClr[^>]*lastClr="([0-9A-Fa-f]{6})"/i);
        const hex = (srgb && srgb[1]) || (sys && sys[1]);
        if (hex) themeColors[idx] = hex.toUpperCase();
      }
    }

    // 2. Parse <rowBreaks> from each xl/worksheets/sheetN.xml in sheet order
    const sheetPaths = Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/sheet(\d+)\.xml/i)[1]);
        const nb = Number(b.match(/sheet(\d+)\.xml/i)[1]);
        return na - nb;
      });

    for (const sp of sheetPaths) {
      const xml = await zip.file(sp).async('string');
      const breaks = new Set();
      const rbMatch = xml.match(/<rowBreaks[^>]*>([\s\S]*?)<\/rowBreaks>/i);
      if (rbMatch) {
        const brkRe = /<brk[^>]*\bid="(\d+)"[^>]*>/gi;
        let bm;
        while ((bm = brkRe.exec(rbMatch[1])) !== null) {
          breaks.add(Number(bm[1]));
        }
      }
      sheetRowBreaks.push(breaks);
    }
  } catch {
    // Non-fatal fallback to defaults
  }

  return { themeColors, sheetRowBreaks };
}

// =========================================================================
// CELL VALUE, DATE/NUMBER FORMATTING & RICH TEXT EXTRACTION
// =========================================================================
function sanitizeText(str) {
  return String(str ?? '')
    .replace(/_x000D_/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '');
}

function formatExcelDate(dateObj, numFmt) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return '';
  const dd = String(dateObj.getUTCDate()).padStart(2, '0');
  const mm = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(dateObj.getUTCFullYear());
  const hh = dateObj.getUTCHours();
  const mi = dateObj.getUTCMinutes();
  const fmtLower = String(numFmt || '').toLowerCase();
  if (fmtLower.includes('h') || hh !== 0 || mi !== 0) {
    return `${dd}.${mm}.${yyyy} ${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
  }
  return `${dd}.${mm}.${yyyy}`;
}

function formatScalarValue(val, numFmt) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) return formatExcelDate(val, numFmt);
  if (typeof val === 'number') {
    if (numFmt && numFmt !== 'General' && numFmt !== '@') {
      try {
        const formatted = XLSX.SSF.format(numFmt, val);
        if (formatted !== undefined && formatted !== null) return sanitizeText(formatted);
      } catch {
        // Fallback to raw number
      }
    }
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)));
  }
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'object') {
    if (Object.prototype.hasOwnProperty.call(val, 'result')) {
      return formatScalarValue(val.result, numFmt);
    }
    if (typeof val.text === 'string') return sanitizeText(val.text);
    if (Array.isArray(val.richText)) {
      return sanitizeText(val.richText.map((r) => r.text || '').join(''));
    }
    if (typeof val.error === 'string') return val.error;
    return '';
  }
  return sanitizeText(val);
}

function extractCellRuns(cell, themeColors) {
  const val = cell?.value;
  if (val === null || val === undefined) return [];

  const baseFont = cell.font || {};
  const baseBold = Boolean(baseFont.bold);
  const baseItalic = Boolean(baseFont.italic);
  const baseSize = Number(baseFont.size) || 11;
  const baseColor = resolveColor(baseFont.color, themeColors, '#111827');

  // Rich text array
  if (typeof val === 'object' && Array.isArray(val.richText)) {
    const runs = [];
    for (const part of val.richText) {
      const txt = sanitizeText(part.text || '');
      if (!txt) continue;
      const pf = part.font || {};
      runs.push({
        text: txt,
        bold: pf.bold !== undefined ? Boolean(pf.bold) : baseBold,
        italic: pf.italic !== undefined ? Boolean(pf.italic) : baseItalic,
        size: Number(pf.size) || baseSize,
        color: resolveColor(pf.color, themeColors, baseColor),
      });
    }
    return runs;
  }

  // Hyperlink object with optional richText or text
  if (typeof val === 'object' && val.hyperlink) {
    const txt = formatScalarValue(val.text ?? val.hyperlink, cell.numFmt);
    if (!txt) return [];
    return [
      {
        text: txt,
        bold: baseBold,
        italic: baseItalic,
        size: baseSize,
        color: resolveColor(baseFont.color, themeColors, '#1d4ed8'),
      },
    ];
  }

  // Formula with richText result or scalar result
  if (typeof val === 'object' && (val.formula !== undefined || val.sharedFormula !== undefined)) {
    const txt = formatScalarValue(val.result, cell.numFmt);
    if (!txt) return [];
    return [{ text: txt, bold: baseBold, italic: baseItalic, size: baseSize, color: baseColor }];
  }

  const txt = formatScalarValue(val, cell.numFmt);
  if (!txt) return [];
  return [{ text: txt, bold: baseBold, italic: baseItalic, size: baseSize, color: baseColor }];
}

// =========================================================================
// ACCURATE PARAGRAPH + RICH-TEXT LINE WRAPPER & RENDERER
// =========================================================================
function splitRunsIntoParagraphs(runs) {
  const paragraphs = [[]];
  for (const run of runs) {
    const pieces = run.text.split('\n');
    for (let i = 0; i < pieces.length; i++) {
      if (i > 0) paragraphs.push([]);
      if (pieces[i].length > 0) {
        paragraphs[paragraphs.length - 1].push({ ...run, text: pieces[i] });
      }
    }
  }
  // Remove leading/trailing completely empty lines only if the whole cell has content
  while (paragraphs.length > 1 && paragraphs[0].length === 0) paragraphs.shift();
  while (paragraphs.length > 1 && paragraphs[paragraphs.length - 1].length === 0) paragraphs.pop();
  return paragraphs;
}

function layoutParagraphs(doc, runs, maxW, scale, fonts) {
  const paragraphs = splitRunsIntoParagraphs(runs);
  const lines = [];
  const lineGap = 1.15;

  for (const para of paragraphs) {
    if (para.length === 0) {
      const emptyFs = Math.max(5.5, 9 * scale);
      lines.push({ segments: [], width: 0, height: emptyFs * 1.15 });
      continue;
    }

    // Tokenize runs into words + spaces preserving style per token
    const tokens = [];
    for (const seg of para) {
      const fs = Math.max(5.5, Math.min(22, seg.size * scale));
      const fontName = pickFont(fonts, seg.bold, seg.italic);
      const parts = seg.text.match(/\S+|\s+/g) || [seg.text];
      for (const p of parts) {
        tokens.push({
          text: p,
          font: fontName,
          fs,
          color: seg.color,
          isSpace: /^\s+$/.test(p),
        });
      }
    }

    let curSegs = [];
    let curW = 0;
    let curMaxFs = 0;

    const flushLine = () => {
      // Trim trailing whitespace token for clean center/right alignment
      while (curSegs.length > 0 && curSegs[curSegs.length - 1].isSpace) {
        const popped = curSegs.pop();
        curW -= popped.w;
      }
      const h = (curMaxFs || Math.max(5.5, 9 * scale)) * 1.24;
      lines.push({ segments: curSegs, width: Math.max(0, curW), height: h });
      curSegs = [];
      curW = 0;
      curMaxFs = 0;
    };

    const pushToken = (tok, w) => {
      // Merge adjacent tokens with identical styling for sharper PDF text streams
      const prev = curSegs[curSegs.length - 1];
      if (prev && prev.font === tok.font && prev.fs === tok.fs && prev.color === tok.color && !tok.isSpace && !prev.isSpace) {
        prev.text += tok.text;
        prev.w += w;
      } else {
        curSegs.push({ ...tok, w });
      }
      curW += w;
      if (tok.fs > curMaxFs) curMaxFs = tok.fs;
    };

    for (const tok of tokens) {
      doc.font(tok.font).fontSize(tok.fs);
      const w = doc.widthOfString(tok.text);

      // Skip leading spaces at start of wrapped line
      if (curSegs.length === 0 && tok.isSpace) continue;

      if (curW + w <= maxW + 0.5) {
        pushToken(tok, w);
      } else if (curSegs.length > 0 && !tok.isSpace) {
        flushLine();
        if (w <= maxW + 0.5) {
          pushToken(tok, w);
        } else {
          // Hard-wrap single ultra-long token (e.g., long code or URL)
          let chunk = '';
          let chunkW = 0;
          for (const ch of tok.text) {
            const cw = doc.widthOfString(ch);
            if (chunk && chunkW + cw > maxW) {
              pushToken({ ...tok, text: chunk }, chunkW);
              flushLine();
              chunk = ch;
              chunkW = cw;
            } else {
              chunk += ch;
              chunkW += cw;
            }
          }
          if (chunk) pushToken({ ...tok, text: chunk }, chunkW);
        }
      } else if (!tok.isSpace) {
        // Hard-wrap token wider than entire cell
        let chunk = '';
        let chunkW = 0;
        for (const ch of tok.text) {
          const cw = doc.widthOfString(ch);
          if (chunk && chunkW + cw > maxW) {
            pushToken({ ...tok, text: chunk }, chunkW);
            flushLine();
            chunk = ch;
            chunkW = cw;
          } else {
            chunk += ch;
            chunkW += cw;
          }
        }
        if (chunk) pushToken({ ...tok, text: chunk }, chunkW);
      }
    }

    if (curSegs.length > 0) flushLine();
  }

  let totalH = 0;
  for (let i = 0; i < lines.length; i++) {
    totalH += lines[i].height + (i < lines.length - 1 ? lineGap : 0);
  }
  return { lines, totalH, lineGap };
}

function drawLaidOutLines(doc, layout, boxX, boxY, boxW, boxH, hAlign, vAlign, padX, padY) {
  const { lines, totalH, lineGap } = layout;
  if (!lines.length) return;

  const innerW = Math.max(2, boxW - padX * 2);
  let curY;
  if (vAlign === 'top') {
    curY = boxY + padY;
  } else if (vAlign === 'bottom') {
    curY = Math.max(boxY + padY, boxY + boxH - padY - totalH);
  } else {
    curY = boxY + Math.max(padY, (boxH - totalH) / 2);
  }

  doc.save();
  doc.rect(boxX + 0.5, boxY + 0.5, Math.max(1, boxW - 1), Math.max(1, boxH - 1)).clip();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let curX = boxX + padX;
    if (hAlign === 'center') {
      curX = boxX + padX + Math.max(0, (innerW - line.width) / 2);
    } else if (hAlign === 'right') {
      curX = boxX + padX + Math.max(0, innerW - line.width);
    }

    for (const seg of line.segments) {
      doc
        .font(seg.font)
        .fontSize(seg.fs)
        .fillColor(seg.color)
        .text(seg.text, curX, curY, { lineBreak: false });
      curX += seg.w;
    }
    curY += line.height + lineGap;
  }

  doc.restore();
}

// =========================================================================
// BORDER EXTRACTION & STROKE RENDERING
// =========================================================================
const BORDER_RANK = {
  hair: 1,
  dotted: 2,
  dashed: 2,
  dashDot: 2,
  dashDotDot: 2,
  thin: 3,
  slantDashDot: 3,
  mediumDashed: 4,
  mediumDashDot: 4,
  mediumDashDotDot: 4,
  medium: 5,
  double: 6,
  thick: 7,
};

function borderWidthForStyle(style) {
  switch (style) {
    case 'hair':
      return 0.35;
    case 'thick':
      return 1.5;
    case 'medium':
    case 'mediumDashed':
    case 'mediumDashDot':
    case 'mediumDashDotDot':
      return 1.05;
    case 'double':
      return 1.1;
    default:
      return 0.55;
  }
}

function isDashedStyle(style) {
  return typeof style === 'string' && /dash|dot/i.test(style);
}

function pickStrongestSide(ws, coords, side, themeColors) {
  let best = null;
  let bestRank = 0;
  for (const [r, c] of coords) {
    const b = ws.getCell(r, c)?.border?.[side];
    if (!b || !b.style) continue;
    const rank = BORDER_RANK[b.style] || 3;
    if (rank > bestRank) {
      bestRank = rank;
      best = {
        style: b.style,
        color: resolveColor(b.color, themeColors, '#1f2937'),
      };
    }
  }
  return best;
}

function strokeBorderEdge(doc, x1, y1, x2, y2, edge) {
  if (!edge) return;
  doc.save();
  doc.strokeColor(edge.color || '#1f2937').lineWidth(borderWidthForStyle(edge.style));
  if (isDashedStyle(edge.style)) doc.dash(2.5, { space: 1.5 });
  doc.moveTo(x1, y1).lineTo(x2, y2).stroke();
  doc.restore();
}

// =========================================================================
// MERGE RANGE PARSING & WORKSHEET GEOMETRY
// =========================================================================
function colLettersToNum(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n;
}

function parseA1Range(rangeStr) {
  const m = String(rangeStr || '').match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
  if (!m) return null;
  return {
    c1: colLettersToNum(m[1].toUpperCase()),
    r1: Number(m[2]),
    c2: colLettersToNum(m[3].toUpperCase()),
    r2: Number(m[4]),
  };
}

function hasAnyVisualStyle(cell) {
  if (!cell) return false;
  if (cell.value !== null && cell.value !== undefined && cell.value !== '') return true;
  if (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid') {
    const fg = cell.fill.fgColor;
    if (fg && (fg.theme !== undefined || (fg.argb && fg.argb !== '00000000') || (fg.indexed !== undefined && fg.indexed !== 65))) {
      return true;
    }
  }
  const b = cell.border;
  if (b && (b.top?.style || b.bottom?.style || b.left?.style || b.right?.style)) return true;
  return false;
}

function buildAtomicRowBands(maxRow, merges) {
  // Union rows that share any vertical merge so a vertically merged cell is never split across pages
  const parent = Array.from({ length: maxRow + 1 }, (_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  for (const m of merges) {
    if (m.r2 > m.r1) {
      const rEnd = Math.min(maxRow, m.r2);
      for (let r = m.r1 + 1; r <= rEnd; r++) union(m.r1, r);
    }
  }

  const bands = [];
  let r = 1;
  while (r <= maxRow) {
    const root = find(r);
    let end = r;
    while (end + 1 <= maxRow && find(end + 1) === root) end++;
    bands.push({ r1: r, r2: end });
    r = end + 1;
  }
  return bands;
}

// =========================================================================
// MAIN EXPORT: HIGH-FIDELITY EXCEL (.xlsx) -> PDF BUFFER
// =========================================================================
export async function renderExcelToPdf(fileBuffer, fallbackTitle = 'Excel Dokümanı') {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(fileBuffer);
  const { themeColors, sheetRowBreaks } = await extractOoxmlExtras(fileBuffer);

  const visibleSheets = wb.worksheets.filter(
    (ws) => ws.state !== 'hidden' && ws.state !== 'veryHidden'
  );

  // Build PDFKit document with autoFirstPage: false so every sheet picks its own exact A4 orientation
  return new Promise((resolve, reject) => {
    const doc = new PDFKitDocument({ autoFirstPage: false, bufferPages: true });
    const fonts = registerExcelFonts(doc);
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      let renderedAnySheet = false;

      visibleSheets.forEach((ws, wsIdx) => {
        const rawMerges = Array.isArray(ws.model?.merges) ? ws.model.merges : [];
        const merges = rawMerges.map(parseA1Range).filter(Boolean);
        const images = ws.getImages ? ws.getImages() : [];
        const manualBreaks = sheetRowBreaks[wsIdx] || new Set();

        // 1. Determine tight used bounds (respecting values, borders, fills, merges, images)
        let maxRow = 0;
        let maxCol = 0;
        let explicitBorderCount = 0;

        const scanRows = Math.min(ws.rowCount || 0, 500);
        const scanCols = Math.min(ws.columnCount || 0, 40);

        for (let r = 1; r <= scanRows; r++) {
          const row = ws.getRow(r);
          for (let c = 1; c <= scanCols; c++) {
            const cell = row.getCell(c);
            const b = cell.border;
            if (b && (b.top?.style || b.bottom?.style || b.left?.style || b.right?.style)) {
              explicitBorderCount++;
            }
            if (hasAnyVisualStyle(cell)) {
              if (r > maxRow) maxRow = r;
              if (c > maxCol) maxCol = c;
            }
          }
        }

        for (const m of merges) {
          // Only expand bounds for merges that touch styled/non-empty rows
          if (m.r1 <= maxRow + 2 && m.c1 <= Math.max(maxCol, scanCols)) {
            if (m.r2 <= scanRows && m.r2 > maxRow && hasAnyVisualStyle(ws.getCell(m.r1, m.c1))) {
              maxRow = m.r2;
            }
            if (m.c2 <= scanCols && m.c2 > maxCol && hasAnyVisualStyle(ws.getCell(m.r1, m.c1))) {
              maxCol = m.c2;
            }
          }
        }

        for (const img of images) {
          const tlR = (img.range?.tl?.nativeRow ?? 0) + 1;
          const tlC = (img.range?.tl?.nativeCol ?? 0) + 1;
          if (tlR > maxRow && tlR <= scanRows) maxRow = tlR;
          if (tlC > maxCol && tlC <= scanCols) maxCol = tlC;
        }

        if (maxRow === 0 || maxCol === 0) return;
        renderedAnySheet = true;

        // 2. Column widths (Excel character width -> points)
        const defaultColChars = ws.properties?.defaultColWidth || 8.43;
        const naturalColWidths = [0]; // 1-indexed
        let totalNaturalW = 0;
        for (let c = 1; c <= maxCol; c++) {
          const col = ws.getColumn(c);
          if (col.hidden) {
            naturalColWidths[c] = 0;
          } else {
            const chars = Number(col.width) || defaultColChars;
            const px = Math.floor(chars * 7 + 5);
            const pt = px * 0.75;
            naturalColWidths[c] = pt;
            totalNaturalW += pt;
          }
        }
        if (totalNaturalW <= 0) return;

        // 3. Determine orientation & exact horizontal fit scale on A4
        const psOrient = ws.pageSetup?.orientation;
        let isLandscape;
        if (psOrient === 'landscape') isLandscape = true;
        else if (psOrient === 'portrait') isLandscape = false;
        else isLandscape = totalNaturalW > 760;

        const pageW = isLandscape ? 841.89 : 595.28;
        const pageH = isLandscape ? 595.28 : 841.89;
        const marginX = 22;
        const marginTop = 22;
        const marginBottom = 26;
        const availW = pageW - marginX * 2;
        const availH = pageH - marginTop - marginBottom;

        const scaleX = Math.min(1, availW / totalNaturalW);
        const defaultRowH = Number(ws.properties?.defaultRowHeight) || 15;

        // Compute smart vertical scale honoring Excel manual rowBreaks or fitToHeight=1
        // so structured forms designed for N exact pages don't spill a few orphan rows onto extra pages
        let scaleY = scaleX;
        let fontScale = scaleX;
        const rawRowHeights = [0];
        for (let r = 1; r <= maxRow; r++) {
          const row = ws.getRow(r);
          rawRowHeights[r] = row.hidden ? 0 : Number(row.height) || defaultRowH;
        }

        if (manualBreaks.size > 0) {
          const sortedBreaks = Array.from(manualBreaks)
            .filter((b) => b >= 1 && b < maxRow)
            .sort((a, b) => a - b);
          const sectionBounds = [];
          let sStart = 1;
          for (const brk of sortedBreaks) {
            sectionBounds.push([sStart, brk]);
            sStart = brk + 1;
          }
          sectionBounds.push([sStart, maxRow]);

          let maxSecRawH = 0;
          for (const [rA, rB] of sectionBounds) {
            let sum = 0;
            for (let r = rA; r <= rB; r++) sum += rawRowHeights[r];
            if (sum > maxSecRawH) maxSecRawH = sum;
          }
          if (maxSecRawH > 0 && maxSecRawH * scaleX > availH) {
            const fitY = (availH - 12) / maxSecRawH;
            if (fitY >= scaleX * 0.72) {
              scaleY = fitY;
              fontScale = Math.min(scaleX, fitY * 1.03);
            }
          }
        } else if (ws.pageSetup?.fitToPage && Number(ws.pageSetup?.fitToHeight) === 1) {
          let totalRawH = 0;
          for (let r = 1; r <= maxRow; r++) totalRawH += rawRowHeights[r];
          if (totalRawH > 0 && totalRawH * scaleX > availH) {
            const fitY = (availH - 12) / totalRawH;
            if (fitY >= scaleX * 0.65) {
              scaleY = fitY;
              fontScale = Math.min(scaleX, fitY * 1.03);
            }
          }
        }

        const colWidths = naturalColWidths.map((w) => w * scaleX);
        const colX = [marginX];
        colX[1] = marginX;
        for (let c = 1; c <= maxCol; c++) {
          colX[c + 1] = colX[c] + colWidths[c];
        }

        // 4. Build merge lookup maps
        const masterMap = new Map();
        const coveredSet = new Set();
        const activeMerges = [];
        for (const m of merges) {
          if (m.r1 > maxRow || m.c1 > maxCol) continue;
          const clamped = {
            r1: m.r1,
            c1: m.c1,
            r2: Math.min(maxRow, m.r2),
            c2: Math.min(maxCol, m.c2),
          };
          activeMerges.push(clamped);
          masterMap.set(`${clamped.r1}:${clamped.c1}`, clamped);
          for (let r = clamped.r1; r <= clamped.r2; r++) {
            for (let c = clamped.c1; c <= clamped.c2; c++) {
              if (r !== clamped.r1 || c !== clamped.c1) {
                coveredSet.add(`${r}:${c}`);
              }
            }
          }
        }

        // 5. Initial scaled row heights + pre-extract & measure all visible cells (prevents ANY text clipping!)
        const rowHeights = [0]; // 1-indexed
        const minRowHeights = [0]; // minimum height strictly required by text content in each row
        for (let r = 1; r <= maxRow; r++) {
          rowHeights[r] = rawRowHeights[r] <= 0 ? 0 : Math.max(6, rawRowHeights[r] * scaleY);
          minRowHeights[r] = rawRowHeights[r] <= 0 ? 0 : Math.max(5.5, rawRowHeights[r] * scaleY * 0.62);
        }

        // Add first page for this sheet so PDFKit font metrics are active
        doc.addPage({ size: [pageW, pageH], margins: { top: 0, bottom: 0, left: 0, right: 0 } });

        const padX = Math.max(2.0, 3.0 * scaleX);
        const padY = Math.max(1.0, 1.8 * scaleY);
        const drawFallbackGrid = explicitBorderCount < 6 || ws.pageSetup?.showGridLines === true;

        // Precompute cell descriptors & expand rowHeights gently wherever wrapped text needs extra vertical room
        const cellItems = [];
        for (let r = 1; r <= maxRow; r++) {
          if (rowHeights[r] <= 0) continue;
          for (let c = 1; c <= maxCol; c++) {
            const key = `${r}:${c}`;
            if (coveredSet.has(key)) continue;

            const m = masterMap.get(key) || { r1: r, c1: c, r2: r, c2: c };
            const cellW = colX[m.c2 + 1] - colX[m.c1];
            if (cellW <= 0.1) continue;

            const cell = ws.getCell(m.r1, m.c1);
            const runs = extractCellRuns(cell, themeColors);

            // Background fill
            let fillColor = null;
            if (cell.fill && cell.fill.type === 'pattern' && cell.fill.pattern === 'solid') {
              const resolved = resolveColor(cell.fill.fgColor, themeColors, null);
              if (resolved && resolved.toUpperCase() !== '#FFFFFF') {
                fillColor = resolved;
              } else if (resolved && resolved.toUpperCase() === '#FFFFFF') {
                fillColor = '#FFFFFF';
              }
            }

            // Perimeter borders for single cell or merged range
            const topCoords = [];
            const botCoords = [];
            for (let cc = m.c1; cc <= m.c2; cc++) {
              topCoords.push([m.r1, cc]);
              botCoords.push([m.r2, cc]);
            }
            const leftCoords = [];
            const rightCoords = [];
            for (let rr = m.r1; rr <= m.r2; rr++) {
              leftCoords.push([rr, m.c1]);
              rightCoords.push([rr, m.c2]);
            }

            const borders = {
              top: pickStrongestSide(ws, topCoords, 'top', themeColors),
              bottom: pickStrongestSide(ws, botCoords, 'bottom', themeColors),
              left: pickStrongestSide(ws, leftCoords, 'left', themeColors),
              right: pickStrongestSide(ws, rightCoords, 'right', themeColors),
            };

            // Horizontal & vertical alignment
            const align = cell.alignment || {};
            let hAlign = align.horizontal || 'left';
            if (!['left', 'center', 'right'].includes(hAlign)) {
              hAlign = typeof cell.value === 'number' ? 'right' : 'left';
            }
            let vAlign = align.vertical || 'bottom';
            if (vAlign === 'middle' || vAlign === 'center') vAlign = 'center';
            else if (vAlign !== 'top' && vAlign !== 'bottom') vAlign = 'center';

            // Measure wrapped text layout
            let layout = null;
            if (runs.length > 0) {
              const innerW = Math.max(4, cellW - padX * 2);
              layout = layoutParagraphs(doc, runs, innerW, fontScale, fonts);
              let spanH = 0;
              for (let rr = m.r1; rr <= m.r2; rr++) spanH += rowHeights[rr];
              const neededH = layout.totalH + padY * 2 + 0.5;
              if (neededH > spanH + 0.5) {
                rowHeights[m.r2] += neededH - spanH;
              }
              if (m.r1 === m.r2) {
                minRowHeights[m.r1] = Math.max(minRowHeights[m.r1], neededH);
              } else {
                const perRowMin = neededH / (m.r2 - m.r1 + 1);
                for (let rr = m.r1; rr <= m.r2; rr++) {
                  minRowHeights[rr] = Math.max(minRowHeights[rr], perRowMin);
                }
              }
            }

            cellItems.push({
              ...m,
              fillColor,
              borders,
              hAlign,
              vAlign,
              layout,
            });
          }
        }

        // Slack-only trim for explicit manual-break sections (or fitToHeight=1) that slightly overflow by 1-3 rows
        const trimSections = [];
        if (manualBreaks.size > 0) {
          const sortedBreaks = Array.from(manualBreaks)
            .filter((b) => b >= 1 && b < maxRow)
            .sort((a, b) => a - b);
          let sStart = 1;
          for (const brk of sortedBreaks) {
            trimSections.push([sStart, brk]);
            sStart = brk + 1;
          }
          trimSections.push([sStart, maxRow]);
        } else if (ws.pageSetup?.fitToPage && Number(ws.pageSetup?.fitToHeight) === 1) {
          trimSections.push([1, maxRow]);
        }

        for (const [rA, rB] of trimSections) {
          let secH = 0;
          let totalSlack = 0;
          for (let r = rA; r <= rB; r++) {
            secH += rowHeights[r];
            totalSlack += Math.max(0, rowHeights[r] - minRowHeights[r]);
          }
          if (secH > availH && secH <= availH * 1.22 && totalSlack > 0) {
            const excess = secH - (availH - 2);
            const ratio = Math.min(1, excess / totalSlack);
            for (let r = rA; r <= rB; r++) {
              const sl = Math.max(0, rowHeights[r] - minRowHeights[r]);
              rowHeights[r] -= sl * ratio;
            }
          }
        }

        // 6. Group rows into atomic row bands (never splitting vertically merged cells) and paginate cleanly
        const bands = buildAtomicRowBands(maxRow, activeMerges);
        const pages = [];
        let curPageBands = [];
        let curY = 0;

        for (let bIdx = 0; bIdx < bands.length; bIdx++) {
          const band = bands[bIdx];
          let bandH = 0;
          for (let r = band.r1; r <= band.r2; r++) bandH += rowHeights[r];

          // Check if the previous band ended right at an explicit Excel manual page break
          const prevBand = curPageBands[curPageBands.length - 1];
          const hitManualBreak = prevBand && manualBreaks.has(prevBand.r2);

          if (curPageBands.length > 0 && (hitManualBreak || curY + bandH > availH + 2)) {
            pages.push(curPageBands);
            curPageBands = [];
            curY = 0;
          }

          curPageBands.push(band);
          curY += bandH;
        }
        if (curPageBands.length > 0) pages.push(curPageBands);

        // 7. Render each page (Pass 1: Fills, Pass 2: Embedded Images/Logos, Pass 3: Text, Pass 4: Borders)
        pages.forEach((pageBands, pIdx) => {
          if (pIdx > 0) {
            doc.addPage({ size: [pageW, pageH], margins: { top: 0, bottom: 0, left: 0, right: 0 } });
          }

          const pageStartRow = pageBands[0].r1;
          const pageEndRow = pageBands[pageBands.length - 1].r2;

          // Compute exact Y coordinates of every row on this page
          const rowY = {};
          let yCursor = marginTop;
          for (let r = pageStartRow; r <= pageEndRow; r++) {
            rowY[r] = yCursor;
            yCursor += rowHeights[r];
          }
          rowY[pageEndRow + 1] = yCursor;

          const pageCells = cellItems.filter(
            (ci) => ci.r1 >= pageStartRow && ci.r2 <= pageEndRow
          );

          // Pass 1: Background fills
          for (const ci of pageCells) {
            if (!ci.fillColor) continue;
            const bx = colX[ci.c1];
            const by = rowY[ci.r1];
            const bw = colX[ci.c2 + 1] - bx;
            const bh = rowY[ci.r2 + 1] - by;
            if (bw > 0 && bh > 0) {
              doc.rect(bx, by, bw, bh).fill(ci.fillColor);
            }
          }

          // Pass 2: Embedded images (logos, diagrams) anchored on this page
          for (const imgRef of images) {
            try {
              const tl = imgRef.range?.tl;
              const br = imgRef.range?.br;
              if (!tl) continue;
              const rStart = (tl.nativeRow ?? Math.floor(tl.row || 0)) + 1;
              if (rStart < pageStartRow || rStart > pageEndRow) continue;

              const media = wb.getImage(imgRef.imageId);
              if (!media || !media.buffer) continue;
              const ext = String(media.extension || '').toLowerCase();
              if (!['png', 'jpg', 'jpeg'].includes(ext)) continue;

              const cStart = (tl.nativeCol ?? Math.floor(tl.col || 0)) + 1;
              const x1 = (colX[cStart] ?? marginX) + ((tl.nativeColOff || 0) / 12700) * scaleX;
              const y1 = (rowY[rStart] ?? marginTop) + ((tl.nativeRowOff || 0) / 12700) * scaleY;

              let imgW = 60;
              let imgH = 24;
              if (br) {
                const cEnd = Math.min(maxCol + 1, (br.nativeCol ?? Math.floor(br.col || 0)) + 1);
                const rEnd = Math.min(pageEndRow, (br.nativeRow ?? Math.floor(br.row || 0)) + 1);
                const x2 = (colX[cEnd] ?? colX[maxCol + 1]) + ((br.nativeColOff || 0) / 12700) * scaleX;
                const y2 = (rowY[rEnd] ?? rowY[pageEndRow + 1]) + ((br.nativeRowOff || 0) / 12700) * scaleY;
                imgW = Math.max(8, x2 - x1);
                imgH = Math.max(8, y2 - y1);
              } else if (imgRef.range?.ext) {
                imgW = Math.max(8, imgRef.range.ext.width * 0.75 * scaleX);
                imgH = Math.max(8, imgRef.range.ext.height * 0.75 * scaleY);
              }

              doc.image(media.buffer, x1, y1, {
                fit: [imgW, imgH],
                valign: 'center',
              });
            } catch {
              // Ignore malformed embedded media gracefully
            }
          }

          // Pass 3: Text
          for (const ci of pageCells) {
            if (!ci.layout) continue;
            const bx = colX[ci.c1];
            const by = rowY[ci.r1];
            const bw = colX[ci.c2 + 1] - bx;
            const bh = rowY[ci.r2 + 1] - by;
            if (bw > 0 && bh > 0) {
              drawLaidOutLines(doc, ci.layout, bx, by, bw, bh, ci.hAlign, ci.vAlign, padX, padY);
            }
          }

          // Pass 4: Crisp borders on top
          for (const ci of pageCells) {
            const bx = colX[ci.c1];
            const by = rowY[ci.r1];
            const bw = colX[ci.c2 + 1] - bx;
            const bh = rowY[ci.r2 + 1] - by;
            if (bw <= 0 || bh <= 0) continue;

            if (drawFallbackGrid) {
              doc.save();
              doc.rect(bx, by, bw, bh).strokeColor('#cbd5e1').lineWidth(0.4).stroke();
              doc.restore();
            }

            if (ci.borders.top) strokeBorderEdge(doc, bx, by, bx + bw, by, ci.borders.top);
            if (ci.borders.bottom) strokeBorderEdge(doc, bx, by + bh, bx + bw, by + bh, ci.borders.bottom);
            if (ci.borders.left) strokeBorderEdge(doc, bx, by, bx, by + bh, ci.borders.left);
            if (ci.borders.right) strokeBorderEdge(doc, bx + bw, by, bx + bw, by + bh, ci.borders.right);
          }

          // Subtle sheet & page footer inside bottom margin
          doc
            .font(fonts.reg)
            .fontSize(6.5)
            .fillColor('#64748b')
            .text(
              `${ws.name}  ·  Sayfa ${pIdx + 1} / ${pages.length}`,
              marginX,
              pageH - 16,
              { width: availW, align: 'right', lineBreak: false }
            );
        });
      });

      if (!renderedAnySheet) {
        doc.addPage({ size: 'A4', margin: 48 });
        doc.font(fonts.bold).fontSize(14).fillColor('#0f1e33').text(fallbackTitle);
        doc.moveDown(0.6);
        doc.font(fonts.reg).fontSize(10).fillColor('#475569').text('Excel çalışma kitabında görüntülenecek veri bulunamadı.');
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
