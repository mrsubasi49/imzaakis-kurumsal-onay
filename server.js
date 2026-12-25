import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp as initAdminApp, getApps as getAdminApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import multer from 'multer';
import nodemailer from 'nodemailer';
import {
  convertFileToBasePdf,
  formatTRDate,
  generateSampleCorporatePdf,
  mergeBaseAndApprovalPdf,
} from './pdfEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const firebaseConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8')
);

const COMPANY_NAME = process.env.COMPANY_NAME || 'RMA Group · Ford Kurumsal Onay';
const GUEST_TOKEN_EXPIRE_HOURS = Number(process.env.GUEST_TOKEN_EXPIRE_HOURS || 72);
const CHUNK_SIZE = 550000; // Safe Firestore document size budget (<1 MiB)
const ALLOWED_EXTS = new Set(['.pdf', '.docx', '.xlsx']);
const ALLOWED_CORPORATE_DOMAINS = new Set(['rmagroup.com', 'ford.com', 'ford.com.tr']);
const ADMIN_EXCEPTION_EMAIL = 'mrsubasi49@gmail.com';

function isAllowedCorporateEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm || !norm.includes('@')) return false;
  if (norm === ADMIN_EXCEPTION_EMAIL) return true;
  const parts = norm.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  return ALLOWED_CORPORATE_DOMAINS.has(parts[1]);
}

// Initialize Firebase Admin SDK targeting the named Firestore Enterprise database
const adminApp =
  getAdminApps().length > 0
    ? getAdminApps()[0]
    : initAdminApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAdminAuth(adminApp);
const db = getAdminFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB max
});

// =========================================================================
// HELPERS
// =========================================================================
function nowIso() {
  return new Date().toISOString();
}

function sha256Str(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.ip || '127.0.0.1';
}

function getBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}`;
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =========================================================================
// FIRESTORE CHUNKED PDF STORAGE (SERVER-ONLY COLLECTIONS)
// =========================================================================
async function savePdfToFirestore(docId, kind, pdfBuffer) {
  const b64 = pdfBuffer.toString('base64');
  const totalChunks = Math.max(1, Math.ceil(b64.length / CHUNK_SIZE));
  const batch = db.batch();

  for (let i = 0; i < totalChunks; i++) {
    const slice = b64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
    const chunkRef = db.collection('documentFileChunks').doc(`${docId}_${kind}_${i}`);
    batch.set(chunkRef, {
      documentId: docId,
      kind,
      chunkIndex: i,
      dataBase64: slice,
    });
  }

  const metaRef = db.collection('documentFiles').doc(docId);
  const patch = {
    documentId: docId,
    updatedAt: nowIso(),
  };
  if (kind === 'base') patch.baseChunkCount = totalChunks;
  else patch.currentChunkCount = totalChunks;
  batch.set(metaRef, patch, { merge: true });

  await batch.commit();
}

async function readPdfFromFirestore(docId, kind) {
  const metaSnap = await db.collection('documentFiles').doc(docId).get();
  if (!metaSnap.exists) return null;
  const meta = metaSnap.data();
  const count = kind === 'base' ? meta.baseChunkCount : meta.currentChunkCount;
  if (!count || count < 1) return null;

  const refs = [];
  for (let i = 0; i < count; i++) {
    refs.push(db.collection('documentFileChunks').doc(`${docId}_${kind}_${i}`));
  }
  const snaps = await db.getAll(...refs);
  const parts = snaps.map((s) => (s.exists ? s.data().dataBase64 : ''));
  if (parts.some((p) => !p)) return null;
  return Buffer.from(parts.join(''), 'base64');
}

// =========================================================================
// EMAIL DISPATCH (OPTIONAL SMTP + PERSISTENT FIRESTORE OUTBOX)
// =========================================================================
function renderEmailHtml({ badge, badgeColor, heading, bodyHtml, ctaLabel, ctaUrl }) {
  const ctaBlock =
    ctaLabel && ctaUrl
      ? `<div style="margin:22px 0 8px;">
           <a href="${escHtml(ctaUrl)}" style="display:inline-block;background:#0F1E33;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:11px 22px;border-radius:6px;">${escHtml(ctaLabel)}</a>
         </div>
         <p style="font-size:12px;color:#64748B;word-break:break-all;margin-top:8px;">Bağlantı: ${escHtml(ctaUrl)}</p>`
      : '';
  return `<div style="font-family:'Segoe UI',Arial,sans-serif;background:#F4F6F9;padding:20px;color:#0F172A;">
    <div style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
      <div style="background:#0F1E33;padding:16px 22px;color:#FFFFFF;">
        <div style="font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:#94A3B8;">${escHtml(COMPANY_NAME)}</div>
        <div style="font-size:17px;font-weight:700;margin-top:2px;">İmzaAkış · Kurumsal Doküman Onay Sistemi</div>
      </div>
      <div style="padding:22px;">
        <span style="display:inline-block;padding:4px 10px;border-radius:4px;font-size:11px;font-weight:700;background:${badgeColor};color:#FFFFFF;">${escHtml(badge)}</span>
        <h2 style="margin:12px 0 10px;font-size:17px;color:#0F1E33;">${escHtml(heading)}</h2>
        <div style="font-size:13.5px;line-height:1.6;color:#334155;">${bodyHtml}</div>
        ${ctaBlock}
      </div>
      <div style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:12px 22px;font-size:11.5px;color:#64748B;">
        Bu bildirim ${escHtml(COMPANY_NAME)} İmzaAkış platformu tarafından otomatik üretilmiştir.
      </div>
    </div>
  </div>`;
}

async function dispatchEmail({
  documentId,
  docCode,
  ownerId,
  participantEmails,
  recipientEmail,
  recipientName,
  subject,
  badge,
  badgeColor,
  heading,
  bodyHtml,
  bodyText,
  notificationType,
  ctaLabel = null,
  ctaUrl = null,
  attachmentName = null,
  attachmentBuffer = null,
}) {
  const fullHtml = renderEmailHtml({ badge, badgeColor, heading, bodyHtml, ctaLabel, ctaUrl });
  let deliveryMode = 'SIMULATED';

  if (process.env.SMTP_HOST && process.env.SMTP_ENABLED === 'true') {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT || 587) === 465,
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || '' }
          : undefined,
      });
      await transporter.sendMail({
        from: process.env.SMTP_FROM || 'noreply@rmagroup.com',
        to: `${recipientName} <${recipientEmail}>`,
        subject,
        text: bodyText,
        html: fullHtml,
        attachments:
          attachmentName && attachmentBuffer
            ? [{ filename: attachmentName, content: attachmentBuffer, contentType: 'application/pdf' }]
            : undefined,
      });
      deliveryMode = 'SMTP_SENT';
    } catch (err) {
      console.error('SMTP error:', err.message);
      deliveryMode = 'SMTP_FAILED';
    }
  }

  let storedActionUrl = ctaUrl || '';
  let storedBodyHtml = fullHtml;
  let storedBodyText = bodyText;
  if (deliveryMode !== 'SIMULATED' && notificationType === 'GUEST_MAGIC_LINK' && ctaUrl) {
    storedActionUrl = '';
    storedBodyHtml = fullHtml.split(ctaUrl).join('[GÜVENLİK GEREĞİ E-POSTA İLE İLETİLDİ]');
    storedBodyText = bodyText.split(ctaUrl).join('[GÜVENLİK GEREĞİ E-POSTA İLE İLETİLDİ]');
  }

  await db.collection('emailNotifications').add({
    documentId,
    docCode,
    ownerId,
    participantEmails,
    recipientEmail: recipientEmail.toLowerCase(),
    recipientName,
    subject,
    bodyHtml: storedBodyHtml,
    bodyText: storedBodyText,
    actionUrl: storedActionUrl,
    attachmentName: attachmentName || '',
    notificationType,
    deliveryMode,
    createdAt: nowIso(),
  });
}

async function writeAuditLog({
  documentId,
  ownerId,
  participantEmails,
  actorType,
  actorName,
  actorDepartment = '',
  action,
  details,
  ipAddress = '',
}) {
  await db.collection('auditLogs').add({
    documentId,
    ownerId,
    participantEmails,
    actorType,
    actorName,
    actorDepartment,
    action,
    details,
    ipAddress,
    createdAt: nowIso(),
  });
}

// =========================================================================
// AUTH MIDDLEWARE (STRICT FIREBASE ID TOKEN VERIFICATION)
// =========================================================================
async function requireFirebaseAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const token = bearerToken || (typeof req.query.idToken === 'string' ? req.query.idToken.trim() : null);
    if (!token) {
      return res.status(401).json({ detail: 'Kimlik doğrulama gereklidir. Lütfen kurumsal hesabınızla giriş yapın.' });
    }
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    if (!isAllowedCorporateEmail(email)) {
      return res.status(403).json({
        detail:
          'Yalnızca @rmagroup.com, @ford.com ve @ford.com.tr kurumsal e-posta adresleriyle erişim sağlanabilir.',
      });
    }
    if (decoded.email_verified !== true) {
      return res.status(403).json({
        detail:
          'Devam etmek için lütfen kurumsal e-posta adresinize gönderilen doğrulama bağlantısını onaylayın.',
      });
    }
    req.user = {
      uid: decoded.uid,
      email,
      name: decoded.name || email.split('@')[0] || 'Kullanıcı',
      picture: decoded.picture || '',
    };
    const profSnap = await db.collection('users').doc(decoded.uid).get();
    req.userProfile = profSnap.exists ? profSnap.data() : null;
    if (req.userProfile && req.userProfile.isActive === false) {
      return res.status(403).json({ detail: 'Hesabınız yönetici tarafından pasife alınmıştır.' });
    }
    return next();
  } catch {
    return res.status(401).json({ detail: 'Oturum geçersiz veya süresi dolmuş. Lütfen tekrar giriş yapın.' });
  }
}

function requireAdmin(req, res, next) {
  if (req.userProfile?.role !== 'ADMIN') {
    return res.status(403).json({ detail: 'Bu işlem için yönetici (Admin) yetkisi gereklidir.' });
  }
  return next();
}

// =========================================================================
// SEQUENTIAL WORKFLOW ACTIVATION, APPROVAL & REJECTION
// =========================================================================
async function activateStep({ docId, docData, step, baseUrl }) {
  const ts = nowIso();
  step.status = 'ACTIVE';
  step.activatedAt = ts;
  docData.currentStepOrder = step.stepOrder;
  docData.updatedAt = ts;

  if (step.stepType === 'EXTERNAL_CUSTOMER') {
    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = sha256Str(rawToken);
    const expiresAt = new Date(Date.now() + GUEST_TOKEN_EXPIRE_HOURS * 3600 * 1000).toISOString();
    step.hasMagicLink = true;
    step.tokenExpiresAt = expiresAt;

    await db.collection('guestTokens').doc(tokenHash).set({
      documentId: docId,
      stepOrder: step.stepOrder,
      approverEmail: step.approverEmail.toLowerCase(),
      expiresAt,
      used: false,
      createdAt: ts,
    });

    const magicUrl = `${baseUrl}/imza/${rawToken}`;
    await dispatchEmail({
      documentId: docId,
      docCode: docData.docCode,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      recipientEmail: step.approverEmail,
      recipientName: step.approverName,
      subject: `[İmza Talebi] ${docData.docCode} — ${docData.title}`,
      badge: 'HARİCİ MÜŞTERİ ONAYI',
      badgeColor: '#1D4ED8',
      heading: 'Doküman İnceleme ve Dijital İmza Talebi',
      bodyHtml: `<p>Sayın <b>${escHtml(step.approverName)}</b> (${escHtml(step.departmentName)}),</p>
        <p><b>${escHtml(docData.title)}</b> (${escHtml(docData.docCode)}) dokümanı onayınız ve dijital imzanız için hazırdır.</p>
        <p>Hesap oluşturmanıza gerek kalmadan aşağıdaki tek kullanımlık güvenli bağlantı üzerinden dokümanı görüntüleyip dijital olarak imzalayabilirsiniz.</p>
        <p style="font-size:12.5px;color:#475569;"><b>Geçerlilik Sonu:</b> ${formatTRDate(expiresAt)} (TRT)</p>`,
      bodyText: `Sayın ${step.approverName}, ${docData.docCode} - ${docData.title} dokümanı onayınızı bekliyor. İmza bağlantısı: ${magicUrl}`,
      notificationType: 'GUEST_MAGIC_LINK',
      ctaLabel: 'Dokümanı Görüntüle ve İmzala',
      ctaUrl: magicUrl,
    });

    await writeAuditLog({
      documentId: docId,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      actorType: 'SYSTEM',
      actorName: 'İmzaAkış İş Akışı',
      action: 'EMAIL_SENT',
      details: `Harici müşteri (${step.approverName} · ${step.approverEmail}) için ${GUEST_TOKEN_EXPIRE_HOURS} saat geçerli tek kullanımlık imza bağlantısı üretildi.`,
    });
  } else {
    const docUrl = `${baseUrl}/dokuman/${docId}`;
    await dispatchEmail({
      documentId: docId,
      docCode: docData.docCode,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      recipientEmail: step.approverEmail,
      recipientName: step.approverName,
      subject: `[Onay Sırası Sizde] ${docData.docCode} — ${docData.title}`,
      badge: `ADIM ${step.stepOrder} · ${step.departmentName.toUpperCase()}`,
      badgeColor: '#D97706',
      heading: 'Onayınızı Bekleyen Doküman Var',
      bodyHtml: `<p>Sayın <b>${escHtml(step.approverName)}</b>,</p>
        <p><b>${escHtml(docData.docCode)}</b> kodlu <b>${escHtml(docData.title)}</b> dokümanı sıralı onay akışında <b>${escHtml(step.departmentName)}</b> aşamasına ulaştı.</p>`,
      bodyText: `Sayın ${step.approverName}, ${docData.docCode} - ${docData.title} onayınızı bekliyor: ${docUrl}`,
      notificationType: 'APPROVAL_REQUEST',
      ctaLabel: 'Onay Ekranına Git',
      ctaUrl: docUrl,
    });

    await writeAuditLog({
      documentId: docId,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      actorType: 'SYSTEM',
      actorName: 'İmzaAkış İş Akışı',
      action: 'STEP_ACTIVATED',
      details: `Adım ${step.stepOrder} (${step.departmentName} — ${step.approverName}) aktif edildi ve e-posta bildirimi iletildi.`,
    });
  }
}

async function executeStepApproval({
  docId,
  docData,
  step,
  signatureDataUrl,
  signatureMethod,
  note,
  clientIp,
  baseUrl,
  actorType,
}) {
  const ts = nowIso();
  const vCode = `SIG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  step.status = 'APPROVED';
  step.signatureDataUrl = signatureDataUrl;
  step.signatureMethod = signatureMethod || 'DRAW';
  step.actionNote = (note || '').trim();
  step.verificationCode = vCode;
  step.signerIp = clientIp;
  step.actedAt = ts;
  step.hasMagicLink = false;

  docData.updatedAt = ts;

  await writeAuditLog({
    documentId: docId,
    ownerId: docData.ownerId,
    participantEmails: docData.participantEmails,
    actorType,
    actorName: step.approverName,
    actorDepartment: step.departmentName,
    action: 'STEP_APPROVED',
    details: `Adım ${step.stepOrder} onaylandı ve dijital imza basıldı (Yöntem: ${step.signatureMethod}, Doğrulama: ${vCode}).${step.actionNote ? ' Not: ' + step.actionNote : ''}`,
    ipAddress: clientIp,
  });

  const ordered = [...docData.steps].sort((a, b) => a.stepOrder - b.stepOrder);
  const nextStep = ordered.find((s) => s.stepOrder > step.stepOrder && s.status === 'WAITING');

  const basePdf = await readPdfFromFirestore(docId, 'base');
  if (!basePdf) throw new Error('Temel PDF verisi bulunamadı.');

  if (nextStep) {
    await activateStep({ docId, docData, step: nextStep, baseUrl });
    const { pdfBuffer } = await mergeBaseAndApprovalPdf(basePdf, docData, COMPANY_NAME);
    await savePdfToFirestore(docId, 'current', pdfBuffer);
  } else {
    docData.status = 'COMPLETED';
    docData.isLocked = true;
    docData.currentStepOrder = 0;
    docData.completedAt = ts;

    const { pdfBuffer, sha256 } = await mergeBaseAndApprovalPdf(basePdf, docData, COMPANY_NAME);
    docData.finalSha256 = sha256;
    await savePdfToFirestore(docId, 'current', pdfBuffer);

    await writeAuditLog({
      documentId: docId,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      actorType: 'SYSTEM',
      actorName: 'İmzaAkış Mühürleme Servisi',
      action: 'DOCUMENT_LOCKED',
      details: `Tüm onaylar tamamlandı. Final PDF kilitlendi. SHA-256: ${sha256.slice(0, 24)}...`,
      ipAddress: clientIp,
    });

    const recipients = new Map();
    if (docData.ownerEmail) recipients.set(docData.ownerEmail.toLowerCase(), docData.ownerName);
    if (docData.notifyAllOnComplete) {
      for (const s of ordered) {
        if (s.approverEmail) recipients.set(s.approverEmail.toLowerCase(), s.approverName);
      }
    }

    const docUrl = `${baseUrl}/dokuman/${docId}`;
    const attName = `${docData.docCode}_IMZALI_KILITLI.pdf`;
    for (const [emailAddr, rName] of recipients.entries()) {
      await dispatchEmail({
        documentId: docId,
        docCode: docData.docCode,
        ownerId: docData.ownerId,
        participantEmails: docData.participantEmails,
        recipientEmail: emailAddr,
        recipientName: rName,
        subject: `[Tamamlandı & İmzalandı] ${docData.docCode} — ${docData.title}`,
        badge: 'NİHAİ ONAY TAMAMLANDI',
        badgeColor: '#059669',
        heading: 'Doküman Tüm Taraflarca İmzalandı ve Kilitlendi',
        bodyHtml: `<p>Sayın <b>${escHtml(rName)}</b>,</p>
          <p><b>${escHtml(docData.docCode)}</b> kodlu <b>${escHtml(docData.title)}</b> dokümanının tüm onay adımları tamamlandı ve final PDF kilitlendi.</p>
          <p style="font-size:12px;font-family:monospace;color:#475569;">SHA-256 Mührü: ${sha256}</p>`,
        bodyText: `Sayın ${rName}, ${docData.docCode} - ${docData.title} tamamlanarak kilitlendi. SHA-256: ${sha256}`,
        notificationType: 'COMPLETED_FINAL_PDF',
        ctaLabel: 'Kilitli Final PDF’i Görüntüle',
        ctaUrl: docUrl,
        attachmentName: attName,
        attachmentBuffer: pdfBuffer,
      });
    }
  }

  await db.collection('documents').doc(docId).set(docData);
  return { verificationCode: vCode, docData };
}

async function executeStepRejection({
  docId,
  docData,
  step,
  reason,
  clientIp,
  baseUrl,
  actorType,
}) {
  const cleanReason = (reason || '').trim();
  if (cleanReason.length < 5) {
    throw new Error('Ret gerekçesi en az 5 karakter olmalıdır.');
  }
  const ts = nowIso();
  step.status = 'REJECTED';
  step.actionNote = cleanReason;
  step.signerIp = clientIp;
  step.actedAt = ts;
  step.hasMagicLink = false;

  for (const s of docData.steps) {
    if (s.stepOrder > step.stepOrder && s.status === 'WAITING') {
      s.status = 'CANCELLED';
    }
  }

  docData.status = 'REJECTED';
  docData.currentStepOrder = 0;
  docData.updatedAt = ts;

  await writeAuditLog({
    documentId: docId,
    ownerId: docData.ownerId,
    participantEmails: docData.participantEmails,
    actorType,
    actorName: step.approverName,
    actorDepartment: step.departmentName,
    action: 'STEP_REJECTED',
    details: `Adım ${step.stepOrder} reddedildi. Gerekçe: ${cleanReason}`,
    ipAddress: clientIp,
  });

  const basePdf = await readPdfFromFirestore(docId, 'base');
  if (basePdf) {
    const { pdfBuffer } = await mergeBaseAndApprovalPdf(basePdf, docData, COMPANY_NAME);
    await savePdfToFirestore(docId, 'current', pdfBuffer);
  }

  if (docData.ownerEmail) {
    const docUrl = `${baseUrl}/dokuman/${docId}`;
    await dispatchEmail({
      documentId: docId,
      docCode: docData.docCode,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      recipientEmail: docData.ownerEmail,
      recipientName: docData.ownerName,
      subject: `[Reddedildi] ${docData.docCode} — ${docData.title}`,
      badge: 'ONAY REDDEDİLDİ',
      badgeColor: '#DC2626',
      heading: 'Başlattığınız Onay Süreci Reddedildi',
      bodyHtml: `<p>Sayın <b>${escHtml(docData.ownerName)}</b>,</p>
        <p><b>${escHtml(docData.docCode)}</b> kodlu doküman <b>${escHtml(step.departmentName)}</b> (${escHtml(step.approverName)}) tarafından reddedildi.</p>
        <div style="background:#FEF2F2;border-left:4px solid #DC2626;padding:12px;margin:12px 0;border-radius:4px;">
          <div style="font-size:11.5px;font-weight:700;color:#991B1B;">RET GEREKÇESİ</div>
          <div style="font-size:13.5px;color:#7F1D1D;margin-top:4px;">${escHtml(cleanReason)}</div>
        </div>`,
      bodyText: `${docData.docCode} reddedildi. Gerekçe: ${cleanReason}`,
      notificationType: 'REJECTED',
      ctaLabel: 'Süreci İncele',
      ctaUrl: docUrl,
    });
  }

  await db.collection('documents').doc(docId).set(docData);
  return docData;
}

// =========================================================================
// ROUTES
// =========================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    companyName: COMPANY_NAME,
    mailMode: process.env.SMTP_HOST && process.env.SMTP_ENABLED === 'true' ? 'SMTP' : 'SIMULATED_OUTBOX',
  });
});

// Bootstrap user profile, default corporate departments, and first-time sample workflows
app.post('/api/bootstrap', requireFirebaseAuth, async (req, res) => {
  try {
    const ts = nowIso();
    // 1. Seed corporate departments once if empty
    const deptSnap = await db.collection('departments').limit(1).get();
    if (deptSnap.empty) {
      const defaults = [
        { id: 'pln', name: 'Planlama', code: 'PLN', description: 'Üretim ve kapasite planlama birimi' },
        { id: 'urt', name: 'Üretim', code: 'URT', description: 'İmalat ve montaj operasyonları' },
        { id: 'dpo', name: 'Depo', code: 'DPO', description: 'Hammadde, sevkiyat ve stok yönetimi' },
        { id: 'bkm', name: 'Bakım', code: 'BKM', description: 'Tesis ve makine bakım mühendisliği' },
        { id: 'klt', name: 'Kalite', code: 'KLT', description: 'Kalite güvence ve test laboratuvarı' },
        { id: 'sta', name: 'Satınalma', code: 'STA', description: 'Tedarik zinciri ve satınalma yönetimi' },
        { id: 'gmd', name: 'Genel Müdürlük', code: 'GMD', description: 'Üst yönetim ve icra onay makamı' },
        { id: 'bim', name: 'Bilgi İşlem', code: 'BIM', description: 'Kurumsal BT ve sistem yönetimi' },
      ];
      const batch = db.batch();
      for (const d of defaults) {
        batch.set(db.collection('departments').doc(d.id), {
          name: d.name,
          code: d.code,
          description: d.description,
          isActive: true,
          createdAt: ts,
        });
      }
      await batch.commit();
    }

    // 2. Ensure caller profile exists (first user in workspace becomes ADMIN automatically)
    const userRef = db.collection('users').doc(req.user.uid);
    let profileSnap = await userRef.get();
    let profile;
    if (!profileSnap.exists) {
      const existingAdmins = await db.collection('users').where('role', '==', 'ADMIN').limit(1).get();
      const assignedRole =
        existingAdmins.empty || req.user.email === ADMIN_EXCEPTION_EMAIL ? 'ADMIN' : 'USER';
      profile = {
        uid: req.user.uid,
        fullName: req.user.name,
        email: req.user.email,
        title: assignedRole === 'ADMIN' ? 'Sistem Yöneticisi' : 'Kurumsal Kullanıcı',
        departmentId: assignedRole === 'ADMIN' ? 'gmd' : 'klt',
        departmentName: assignedRole === 'ADMIN' ? 'Genel Müdürlük' : 'Kalite',
        role: assignedRole,
        savedSignatureDataUrl: '',
        isActive: true,
        createdAt: ts,
        updatedAt: ts,
      };
      await userRef.set(profile);
    } else {
      profile = profileSnap.data();
    }

    // 3. Seed starter sample documents once for this user if they participate in zero docs
    const myDocsSnap = await db
      .collection('documents')
      .where('participantEmails', 'array-contains', req.user.email)
      .limit(1)
      .get();

    if (myDocsSnap.empty) {
      const baseUrl = getBaseUrl(req);
      // Sample 1: Waiting for signed-in user -> Harici Müşteri (Muhammed Subaşı) -> Signed-in user (Final GM)
      const doc1Ref = db.collection('documents').doc();
      const basePdf1 = await generateSampleCorporatePdf({
        companyName: COMPANY_NAME,
        docCode: 'DOK-2026-0001',
        title: 'CNC-04 Üretim Hattı Teknik Revizyon ve Kalite Onay Formu',
        department: 'Kalite Güvence',
        subtitle: 'AL-4820 alüminyum gövde parçası için kesici takım ve tolerans revizyonu onay akışı.',
        sections: [
          {
            h: '1. Revizyon Kapsamı ve Amaç',
            p: 'CNC-04 işleme merkezinde AL-4820 gövde parçasının yüzey pürüzlülük toleransı Ra 1.6 mikrondan Ra 1.2 mikrona iyileştirilmiştir. Pilot 25 adetlik üretimde %100 CMM uygunluğu doğrulanmıştır.',
          },
          {
            h: '2. Sıralı Onay Planı',
            p: '1. Adım Kalite onayı tamamlandıktan sonra 2. Adım Harici Müşteri (Muhammed Subaşı · RMA Group) için şifreli Magic Link üretilir; müşteri onayı ardından nihai onay ile belge SHA-256 mührüyle kilitlenir.',
          },
        ],
        table: {
          headers: ['Parametre', 'Mevcut Değer', 'Revize Değer', 'Doğrulama'],
          rows: [
            ['Yüzey Pürüzlülüğü', 'Ra 1.6 µm', 'Ra 1.2 µm', 'Profilometre Testi'],
            ['İlerleme Hızı', '420 mm/dk', '465 mm/dk', 'CNC Log Kaydı'],
            ['Çevrim Süresi', '68,5 sn', '64,3 sn', 'Zaman Etüdü'],
          ],
        },
      });
      await savePdfToFirestore(doc1Ref.id, 'base', basePdf1);
      const doc1Data = {
        docCode: 'DOK-2026-0001',
        title: 'CNC-04 Üretim Hattı Teknik Revizyon ve Kalite Onay Formu',
        description: 'Sıralı iç onay + Harici Müşteri Magic Link + SHA-256 kilitli PDF sürecini canlı test edebileceğiniz örnek doküman.',
        originalFilename: 'CNC04_Teknik_Revizyon_Formu.docx',
        originalExt: '.docx',
        status: 'IN_PROGRESS',
        currentStepOrder: 1,
        notifyAllOnComplete: true,
        isLocked: false,
        finalSha256: '',
        ownerId: req.user.uid,
        ownerName: profile.fullName,
        ownerEmail: req.user.email,
        ownerDepartment: profile.departmentName || 'Kalite',
        participantUids: [req.user.uid],
        participantEmails: Array.from(new Set([req.user.email, 'muhammed.subasi@rmagroup.com'])),
        steps: [
          {
            stepOrder: 1,
            stepType: 'INTERNAL',
            departmentId: 'klt',
            departmentName: 'Kalite',
            approverUid: req.user.uid,
            approverName: profile.fullName,
            approverTitle: profile.title || 'Kalite Onay Yetkilisi',
            approverEmail: req.user.email,
            status: 'WAITING',
            hasMagicLink: false,
            tokenExpiresAt: '',
            signatureDataUrl: '',
            signatureMethod: '',
            actionNote: '',
            verificationCode: '',
            signerIp: '',
            activatedAt: '',
            actedAt: '',
          },
          {
            stepOrder: 2,
            stepType: 'EXTERNAL_CUSTOMER',
            departmentId: '',
            departmentName: 'Müşteri · RMA Group',
            approverUid: '',
            approverName: 'Muhammed Subaşı',
            approverTitle: 'Müşteri Yetkilisi',
            approverEmail: 'muhammed.subasi@rmagroup.com',
            status: 'WAITING',
            hasMagicLink: false,
            tokenExpiresAt: '',
            signatureDataUrl: '',
            signatureMethod: '',
            actionNote: '',
            verificationCode: '',
            signerIp: '',
            activatedAt: '',
            actedAt: '',
          },
          {
            stepOrder: 3,
            stepType: 'INTERNAL',
            departmentId: 'gmd',
            departmentName: 'Genel Müdürlük',
            approverUid: req.user.uid,
            approverName: profile.fullName,
            approverTitle: 'Nihai Onay Makamı',
            approverEmail: req.user.email,
            status: 'WAITING',
            hasMagicLink: false,
            tokenExpiresAt: '',
            signatureDataUrl: '',
            signatureMethod: '',
            actionNote: '',
            verificationCode: '',
            signerIp: '',
            activatedAt: '',
            actedAt: '',
          },
        ],
        createdAt: ts,
        updatedAt: ts,
        completedAt: '',
      };

      await writeAuditLog({
        documentId: doc1Ref.id,
        ownerId: req.user.uid,
        participantEmails: doc1Data.participantEmails,
        actorType: 'USER',
        actorName: profile.fullName,
        actorDepartment: profile.departmentName,
        action: 'DOCUMENT_UPLOADED',
        details: `'CNC04_Teknik_Revizyon_Formu.docx' yüklendi, PDF’e dönüştürüldü ve 3 adımlı sıralı onay akışı başlatıldı.`,
        ipAddress: getClientIp(req),
      });
      await activateStep({ docId: doc1Ref.id, docData: doc1Data, step: doc1Data.steps[0], baseUrl });
      const { pdfBuffer: cur1 } = await mergeBaseAndApprovalPdf(basePdf1, doc1Data, COMPANY_NAME);
      await savePdfToFirestore(doc1Ref.id, 'current', cur1);
      await doc1Ref.set(doc1Data);

      // Sample 2: Active External Customer Magic Link right away (Muhammed Subaşı · RMA Group)
      const doc2Ref = db.collection('documents').doc();
      const basePdf2 = await generateSampleCorporatePdf({
        companyName: COMPANY_NAME,
        docCode: 'DOK-2026-0002',
        title: 'Müşteri İlk Numune (PPAP) ve Sevkiyat Kabul Protokolü',
        department: 'Üretim',
        subtitle: 'RMA Group için hazırlanan PPAP Seviye-3 numune kabul dokümanı.',
        sections: [
          {
            h: '1. Test ve Kabul Özeti',
            p: '50 adet hidrolik manifold bloğu 320 Bar hidrostatik basınç ve CMM boyutsal testlerinden geçmiştir. Harici müşteri onayı sonrasında sevkiyat çıkışı yapılacaktır.',
          },
        ],
        table: {
          headers: ['Kontrol Kalemi', 'Kriter', 'Ölçülen Sonuç', 'Durum'],
          rows: [
            ['Hidrostatik Basınç', '320 Bar / 15 dk', 'Sızdırma Yok', 'UYGUN'],
            ['Malzeme Alaşımı', 'EN AW-6082 T6', 'Doğrulandı', 'UYGUN'],
            ['Kritik Delik Ekseni', '±0.02 mm', '+0.008 mm', 'UYGUN'],
          ],
        },
      });
      await savePdfToFirestore(doc2Ref.id, 'base', basePdf2);
      const doc2Data = {
        docCode: 'DOK-2026-0002',
        title: 'Müşteri İlk Numune (PPAP) ve Sevkiyat Kabul Protokolü',
        description: 'Harici müşteri tek kullanımlık Magic Link deneyimini hemen test edebileceğiniz örnek doküman.',
        originalFilename: 'PPAP_Sevkiyat_Kabul_Protokolu.pdf',
        originalExt: '.pdf',
        status: 'IN_PROGRESS',
        currentStepOrder: 1,
        notifyAllOnComplete: true,
        isLocked: false,
        finalSha256: '',
        ownerId: req.user.uid,
        ownerName: profile.fullName,
        ownerEmail: req.user.email,
        ownerDepartment: profile.departmentName || 'Üretim',
        participantUids: [req.user.uid],
        participantEmails: Array.from(new Set([req.user.email, 'muhammed.subasi@rmagroup.com'])),
        steps: [
          {
            stepOrder: 1,
            stepType: 'EXTERNAL_CUSTOMER',
            departmentId: '',
            departmentName: 'Müşteri · RMA Group',
            approverUid: '',
            approverName: 'Muhammed Subaşı',
            approverTitle: 'Müşteri Yetkilisi',
            approverEmail: 'muhammed.subasi@rmagroup.com',
            status: 'WAITING',
            hasMagicLink: false,
            tokenExpiresAt: '',
            signatureDataUrl: '',
            signatureMethod: '',
            actionNote: '',
            verificationCode: '',
            signerIp: '',
            activatedAt: '',
            actedAt: '',
          },
          {
            stepOrder: 2,
            stepType: 'INTERNAL',
            departmentId: 'dpo',
            departmentName: 'Depo',
            approverUid: req.user.uid,
            approverName: profile.fullName,
            approverTitle: 'Sevkiyat Onay Sorumlusu',
            approverEmail: req.user.email,
            status: 'WAITING',
            hasMagicLink: false,
            tokenExpiresAt: '',
            signatureDataUrl: '',
            signatureMethod: '',
            actionNote: '',
            verificationCode: '',
            signerIp: '',
            activatedAt: '',
            actedAt: '',
          },
        ],
        createdAt: ts,
        updatedAt: ts,
        completedAt: '',
      };
      await writeAuditLog({
        documentId: doc2Ref.id,
        ownerId: req.user.uid,
        participantEmails: doc2Data.participantEmails,
        actorType: 'USER',
        actorName: profile.fullName,
        actorDepartment: profile.departmentName,
        action: 'DOCUMENT_UPLOADED',
        details: `'PPAP_Sevkiyat_Kabul_Protokolu.pdf' yüklendi ve harici müşteri onay adımı başlatıldı.`,
        ipAddress: getClientIp(req),
      });
      await activateStep({ docId: doc2Ref.id, docData: doc2Data, step: doc2Data.steps[0], baseUrl });
      const { pdfBuffer: cur2 } = await mergeBaseAndApprovalPdf(basePdf2, doc2Data, COMPANY_NAME);
      await savePdfToFirestore(doc2Ref.id, 'current', cur2);
      await doc2Ref.set(doc2Data);
    } else {
      // Idempotent migration: update previously seeded sample external customer emails to muhammed.subasi@rmagroup.com
      const legacyEmails = new Set(['murat.kaya@yildizotomotiv.com.tr', 'elif.sahin@egemakina.com.tr']);
      const ownedDocsSnap = await db.collection('documents').where('ownerId', '==', req.user.uid).get();
      const baseUrl = getBaseUrl(req);
      for (const dSnap of ownedDocsSnap.docs) {
        const dData = dSnap.data();
        if (dData.status !== 'IN_PROGRESS') continue;
        if (dData.docCode !== 'DOK-2026-0001' && dData.docCode !== 'DOK-2026-0002') continue;
        let changed = false;
        let reactivateStep = null;
        for (const s of dData.steps || []) {
          if (
            s.stepType === 'EXTERNAL_CUSTOMER' &&
            (s.status === 'WAITING' || s.status === 'ACTIVE') &&
            legacyEmails.has(String(s.approverEmail || '').toLowerCase())
          ) {
            s.approverName = 'Muhammed Subaşı';
            s.approverEmail = 'muhammed.subasi@rmagroup.com';
            s.approverTitle = 'Müşteri Yetkilisi';
            s.departmentName = 'Müşteri · RMA Group';
            changed = true;
            if (s.status === 'ACTIVE') reactivateStep = s;
          }
        }
        if (changed) {
          dData.participantEmails = Array.from(
            new Set(
              (dData.participantEmails || [])
                .map((e) => (legacyEmails.has(String(e).toLowerCase()) ? 'muhammed.subasi@rmagroup.com' : e))
                .concat(['muhammed.subasi@rmagroup.com'])
            )
          );
          dData.updatedAt = nowIso();
          if (reactivateStep) {
            await activateStep({ docId: dSnap.id, docData: dData, step: reactivateStep, baseUrl });
          }
          const basePdf = await readPdfFromFirestore(dSnap.id, 'base');
          if (basePdf) {
            const { pdfBuffer } = await mergeBaseAndApprovalPdf(basePdf, dData, COMPANY_NAME);
            await savePdfToFirestore(dSnap.id, 'current', pdfBuffer);
          }
          await dSnap.ref.set(dData);
          const logsSnap = await db.collection('auditLogs').where('documentId', '==', dSnap.id).get();
          if (!logsSnap.empty) {
            const b = db.batch();
            for (const l of logsSnap.docs) {
              b.update(l.ref, { participantEmails: dData.participantEmails });
            }
            await b.commit();
          }
        }
      }
    }

    return res.json({ profile });
  } catch (err) {
    console.error('Bootstrap error:', err);
    return res.status(500).json({ detail: 'Başlangıç verileri hazırlanırken hata oluştu.' });
  }
});

// Active internal user directory (for workflow approver selection)
app.get('/api/users/directory', requireFirebaseAuth, async (_req, res) => {
  try {
    const snap = await db.collection('users').where('isActive', '==', true).limit(100).get();
    const users = snap.docs.map((d) => {
      const x = d.data();
      return {
        uid: d.id,
        fullName: x.fullName,
        email: x.email,
        title: x.title || 'Uzman',
        departmentId: x.departmentId || '',
        departmentName: x.departmentName || 'Genel',
        role: x.role || 'USER',
        isActive: Boolean(x.isActive),
      };
    });
    res.json(users);
  } catch (err) {
    res.status(500).json({ detail: err.message });
  }
});

// Admin: Departments CRUD
app.post('/api/admin/departments', requireFirebaseAuth, requireAdmin, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const code = String(req.body.code || '').trim().toUpperCase();
    const description = String(req.body.description || '').trim();
    if (name.length < 2 || !/^[A-Z0-9_-]{2,20}$/.test(code)) {
      return res.status(400).json({ detail: 'Geçerli bir departman adı ve 2-20 karakterlik kod girin.' });
    }
    const id = code.toLowerCase();
    const ref = db.collection('departments').doc(id);
    if ((await ref.get()).exists) {
      return res.status(409).json({ detail: 'Bu departman kodu zaten mevcut.' });
    }
    const data = { name, code, description, isActive: true, createdAt: nowIso() };
    await ref.set(data);
    res.status(201).json({ id, ...data });
  } catch (err) {
    res.status(500).json({ detail: err.message });
  }
});

app.patch('/api/admin/departments/:id', requireFirebaseAuth, requireAdmin, async (req, res) => {
  try {
    const ref = db.collection('departments').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ detail: 'Departman bulunamadı.' });
    const patch = {};
    if (typeof req.body.name === 'string') patch.name = req.body.name.trim();
    if (typeof req.body.description === 'string') patch.description = req.body.description.trim();
    if (typeof req.body.isActive === 'boolean') patch.isActive = req.body.isActive;
    await ref.update(patch);
    res.json({ id: ref.id, ...snap.data(), ...patch });
  } catch (err) {
    res.status(500).json({ detail: err.message });
  }
});

// Admin: Manage users (roles, departments, active state)
app.get('/api/admin/users', requireFirebaseAuth, requireAdmin, async (_req, res) => {
  try {
    const snap = await db.collection('users').limit(200).get();
    res.json(
      snap.docs.map((d) => {
        const x = d.data();
        return {
          uid: d.id,
          fullName: x.fullName,
          email: x.email,
          title: x.title || 'Uzman',
          departmentId: x.departmentId || '',
          departmentName: x.departmentName || 'Genel',
          role: x.role || 'USER',
          isActive: Boolean(x.isActive),
        };
      })
    );
  } catch (err) {
    res.status(500).json({ detail: err.message });
  }
});

app.patch('/api/admin/users/:uid', requireFirebaseAuth, requireAdmin, async (req, res) => {
  try {
    const ref = db.collection('users').doc(req.params.uid);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ detail: 'Kullanıcı bulunamadı.' });
    const patch = { updatedAt: nowIso() };
    if (typeof req.body.title === 'string') patch.title = req.body.title.trim();
    if (typeof req.body.departmentId === 'string') patch.departmentId = req.body.departmentId;
    if (typeof req.body.departmentName === 'string') patch.departmentName = req.body.departmentName;
    if (req.body.role === 'ADMIN' || req.body.role === 'USER') {
      if (req.params.uid === req.user.uid && req.body.role !== 'ADMIN') {
        return res.status(400).json({ detail: 'Kendi yönetici yetkinizi kaldıramazsınız.' });
      }
      patch.role = req.body.role;
    }
    if (typeof req.body.isActive === 'boolean') {
      if (req.params.uid === req.user.uid && !req.body.isActive) {
        return res.status(400).json({ detail: 'Kendi hesabınızı pasife alamazsınız.' });
      }
      patch.isActive = req.body.isActive;
    }
    await ref.update(patch);
    res.json({ uid: ref.id, ...snap.data(), ...patch });
  } catch (err) {
    res.status(500).json({ detail: err.message });
  }
});

// Upload new document & start sequential approval workflow
app.post('/api/documents', requireFirebaseAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ detail: 'Lütfen .pdf, .docx veya .xlsx dosyası seçin.' });
    const originalFilename = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const ext = path.extname(originalFilename).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      return res.status(400).json({ detail: 'Yalnızca .pdf, .docx ve .xlsx dosyaları desteklenmektedir.' });
    }

    const title = String(req.body.title || '').trim();
    if (title.length < 2) return res.status(400).json({ detail: 'Doküman başlığı zorunludur.' });
    const description = String(req.body.description || '').trim();
    const notifyAllOnComplete = String(req.body.notifyAllOnComplete) !== 'false';

    let rawSteps;
    try {
      rawSteps = JSON.parse(req.body.stepsJson || '[]');
    } catch {
      return res.status(400).json({ detail: 'Onay adımları formatı geçersiz.' });
    }
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
      return res.status(400).json({ detail: 'En az bir onay adımı eklemelisiniz.' });
    }

    const participantEmailsSet = new Set([req.user.email]);
    const participantUidsSet = new Set([req.user.uid]);

    const resolvedSteps = rawSteps.map((s, idx) => {
      const email = String(s.approverEmail || '').trim().toLowerCase();
      const name = String(s.approverName || '').trim();
      if (!email || !name) {
        throw new Error(`${idx + 1}. adım için ad-soyad ve e-posta zorunludur.`);
      }
      participantEmailsSet.add(email);
      if (s.approverUid) participantUidsSet.add(s.approverUid);

      const isExt = s.stepType === 'EXTERNAL_CUSTOMER';
      if (!isExt && !isAllowedCorporateEmail(email)) {
        throw new Error(
          `${idx + 1}. adım (Şirket İçi Onay) için yalnızca @rmagroup.com, @ford.com veya @ford.com.tr kurumsal e-posta adresi girilebilir.`
        );
      }
      return {
        stepOrder: idx + 1,
        stepType: isExt ? 'EXTERNAL_CUSTOMER' : 'INTERNAL',
        departmentId: isExt ? '' : String(s.departmentId || ''),
        departmentName: isExt
          ? `Müşteri · ${String(s.customerCompany || 'Harici Müşteri').trim()}`
          : String(s.departmentName || 'Genel').trim(),
        approverUid: isExt ? '' : String(s.approverUid || ''),
        approverName: name,
        approverTitle: String(s.approverTitle || (isExt ? 'Müşteri Yetkilisi' : 'Yetkili')).trim(),
        approverEmail: email,
        status: 'WAITING',
        hasMagicLink: false,
        tokenExpiresAt: '',
        signatureDataUrl: '',
        signatureMethod: '',
        actionNote: '',
        verificationCode: '',
        signerIp: '',
        activatedAt: '',
        actedAt: '',
      };
    });

    const { pdfBuffer: basePdf, method } = await convertFileToBasePdf(
      req.file.buffer,
      ext,
      title,
      COMPANY_NAME
    );

    const existingCountSnap = await db.collection('documents').count().get();
    const seq = (existingCountSnap.data().count || 0) + 1;
    const year = new Date().getFullYear();
    const docCode = `DOK-${year}-${String(seq).padStart(4, '0')}`;
    const docRef = db.collection('documents').doc();
    const ts = nowIso();

    const docData = {
      docCode,
      title,
      description,
      originalFilename,
      originalExt: ext,
      status: 'IN_PROGRESS',
      currentStepOrder: 1,
      notifyAllOnComplete,
      isLocked: false,
      finalSha256: '',
      ownerId: req.user.uid,
      ownerName: req.userProfile?.fullName || req.user.name,
      ownerEmail: req.user.email,
      ownerDepartment: req.userProfile?.departmentName || 'Genel',
      participantUids: Array.from(participantUidsSet),
      participantEmails: Array.from(participantEmailsSet),
      steps: resolvedSteps,
      createdAt: ts,
      updatedAt: ts,
      completedAt: '',
    };

    await savePdfToFirestore(docRef.id, 'base', basePdf);
    await writeAuditLog({
      documentId: docRef.id,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      actorType: 'USER',
      actorName: docData.ownerName,
      actorDepartment: docData.ownerDepartment,
      action: 'DOCUMENT_UPLOADED',
      details: `'${originalFilename}' yüklendi ve ${resolvedSteps.length} adımlı sıralı onay akışı başlatıldı.`,
      ipAddress: getClientIp(req),
    });
    if (ext !== '.pdf') {
      await writeAuditLog({
        documentId: docRef.id,
        ownerId: docData.ownerId,
        participantEmails: docData.participantEmails,
        actorType: 'SYSTEM',
        actorName: 'PDF Dönüştürme Motoru',
        action: 'PDF_CONVERTED',
        details: `${ext.toUpperCase()} dosyası otomatik olarak standart PDF formatına dönüştürüldü (${method}).`,
      });
    }

    await activateStep({
      docId: docRef.id,
      docData,
      step: docData.steps[0],
      baseUrl: getBaseUrl(req),
    });

    const { pdfBuffer: currentPdf } = await mergeBaseAndApprovalPdf(basePdf, docData, COMPANY_NAME);
    await savePdfToFirestore(docRef.id, 'current', currentPdf);
    await docRef.set(docData);

    res.status(201).json({ id: docRef.id, ...docData });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(400).json({ detail: err.message || 'Doküman yüklenirken hata oluştu.' });
  }
});

// Stream document PDF (verified Firebase auth + participant/owner/admin check)
app.get('/api/documents/:id/pdf', requireFirebaseAuth, async (req, res) => {
  try {
    const docSnap = await db.collection('documents').doc(req.params.id).get();
    if (!docSnap.exists) return res.status(404).json({ detail: 'Doküman bulunamadı.' });
    const docData = docSnap.data();

    const isAllowed =
      req.userProfile?.role === 'ADMIN' ||
      docData.ownerId === req.user.uid ||
      (docData.participantEmails || []).includes(req.user.email);
    if (!isAllowed) return res.status(403).json({ detail: 'Bu dokümanı görüntüleme yetkiniz yok.' });

    const pdfBuf = await readPdfFromFirestore(req.params.id, 'current');
    if (!pdfBuf) return res.status(404).json({ detail: 'PDF dosyası bulunamadı.' });

    const suffix = docData.isLocked ? 'IMZALI_KILITLI' : 'ONAY_SURECINDE';
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${docData.docCode}_${suffix}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(pdfBuf);
  } catch (err) {
    return res.status(500).json({ detail: err.message });
  }
});

// Internal sequential approve
app.post('/api/documents/:id/approve', requireFirebaseAuth, async (req, res) => {
  try {
    const docRef = db.collection('documents').doc(req.params.id);
    const snap = await docRef.get();
    if (!snap.exists) return res.status(404).json({ detail: 'Doküman bulunamadı.' });
    const docData = snap.data();
    if (docData.status !== 'IN_PROGRESS' || docData.isLocked) {
      return res.status(400).json({ detail: 'Bu doküman üzerinde artık işlem yapılamaz.' });
    }

    const activeStep = (docData.steps || []).find((s) => s.status === 'ACTIVE');
    if (
      !activeStep ||
      activeStep.stepType !== 'INTERNAL' ||
      (activeStep.approverEmail.toLowerCase() !== req.user.email && activeStep.approverUid !== req.user.uid)
    ) {
      return res.status(403).json({ detail: 'Bu dokümanda onay sırası şu an sizde değil.' });
    }

    let sigDataUrl = req.body.signatureDataUrl || '';
    let sigMethod = req.body.signatureMethod || 'DRAW';
    if (req.body.useSavedSignature) {
      sigDataUrl = req.userProfile?.savedSignatureDataUrl || '';
      sigMethod = 'SAVED';
    }
    const validSigRe = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
    if (!sigDataUrl || sigDataUrl.length > 350000 || !validSigRe.test(sigDataUrl)) {
      return res.status(400).json({ detail: 'Onay işlemi için geçerli bir PNG/JPG/WEBP dijital imza zorunludur (maks. 350 KB).' });
    }

    if (req.body.saveAsDefault && !req.body.useSavedSignature) {
      await db.collection('users').doc(req.user.uid).set(
        { savedSignatureDataUrl: sigDataUrl, updatedAt: nowIso() },
        { merge: true }
      );
    }

    const { verificationCode } = await executeStepApproval({
      docId: docRef.id,
      docData,
      step: activeStep,
      signatureDataUrl: sigDataUrl,
      signatureMethod: sigMethod,
      note: req.body.note,
      clientIp: getClientIp(req),
      baseUrl: getBaseUrl(req),
      actorType: 'USER',
    });

    return res.json({ id: docRef.id, verificationCode, ...docData });
  } catch (err) {
    console.error('Approve error:', err);
    return res.status(400).json({ detail: err.message });
  }
});

// Internal sequential reject (mandatory reason)
app.post('/api/documents/:id/reject', requireFirebaseAuth, async (req, res) => {
  try {
    const docRef = db.collection('documents').doc(req.params.id);
    const snap = await docRef.get();
    if (!snap.exists) return res.status(404).json({ detail: 'Doküman bulunamadı.' });
    const docData = snap.data();
    if (docData.status !== 'IN_PROGRESS' || docData.isLocked) {
      return res.status(400).json({ detail: 'Bu doküman üzerinde artık işlem yapılamaz.' });
    }

    const activeStep = (docData.steps || []).find((s) => s.status === 'ACTIVE');
    if (
      !activeStep ||
      activeStep.stepType !== 'INTERNAL' ||
      (activeStep.approverEmail.toLowerCase() !== req.user.email && activeStep.approverUid !== req.user.uid)
    ) {
      return res.status(403).json({ detail: 'Bu dokümanda işlem sırası şu an sizde değil.' });
    }

    await executeStepRejection({
      docId: docRef.id,
      docData,
      step: activeStep,
      reason: req.body.reason,
      clientIp: getClientIp(req),
      baseUrl: getBaseUrl(req),
      actorType: 'USER',
    });

    return res.json({ id: docRef.id, ...docData });
  } catch (err) {
    return res.status(400).json({ detail: err.message });
  }
});

// =========================================================================
// EXTERNAL CUSTOMER MAGIC LINK ENDPOINTS (ZERO-ACCOUNT GUEST ACCESS)
// =========================================================================
async function resolveGuestToken(rawToken) {
  const tokenHash = sha256Str(rawToken);
  const tokRef = db.collection('guestTokens').doc(tokenHash);
  const tokSnap = await tokRef.get();
  if (!tokSnap.exists) {
    const e = new Error('Bu imza bağlantısı geçersiz veya kullanılmıştır.');
    e.status = 404;
    throw e;
  }
  const tok = tokSnap.data();
  if (tok.used) {
    const e = new Error('Bu tek kullanımlık imza bağlantısı daha önce kullanılmıştır.');
    e.status = 409;
    throw e;
  }
  if (tok.expiresAt && new Date() > new Date(tok.expiresAt)) {
    const e = new Error('Bu imza bağlantısının geçerlilik süresi dolmuştur.');
    e.status = 410;
    throw e;
  }

  const docRef = db.collection('documents').doc(tok.documentId);
  const docSnap = await docRef.get();
  if (!docSnap.exists) {
    const e = new Error('Doküman bulunamadı.');
    e.status = 404;
    throw e;
  }
  const docData = docSnap.data();
  const step = (docData.steps || []).find(
    (s) => s.stepOrder === tok.stepOrder && s.stepType === 'EXTERNAL_CUSTOMER' && s.status === 'ACTIVE'
  );
  if (!step || docData.status !== 'IN_PROGRESS') {
    const e = new Error('Bu onay adımı artık aktif değildir.');
    e.status = 409;
    throw e;
  }

  return { tokRef, tok, docRef, docData, step };
}

app.get('/api/guest/:rawToken', async (req, res) => {
  try {
    const { tok, docRef, docData, step } = await resolveGuestToken(req.params.rawToken);
    await writeAuditLog({
      documentId: docRef.id,
      ownerId: docData.ownerId,
      participantEmails: docData.participantEmails,
      actorType: 'GUEST',
      actorName: step.approverName,
      actorDepartment: step.departmentName,
      action: 'DOCUMENT_VIEWED',
      details: 'Harici müşteri güvenli bağlantı üzerinden dokümanı görüntüledi.',
      ipAddress: getClientIp(req),
    });

    // Omit signature blobs from step list to keep response lean
    const safeSteps = docData.steps.map(({ signatureDataUrl: _s, ...rest }) => rest);
    const { signatureDataUrl: _s2, ...safeActiveStep } = step;

    res.json({
      docCode: docData.docCode,
      title: docData.title,
      description: docData.description,
      originalFilename: docData.originalFilename,
      status: docData.status,
      ownerName: docData.ownerName,
      ownerDepartment: docData.ownerDepartment,
      createdAt: docData.createdAt,
      tokenExpiresAt: tok.expiresAt,
      step: safeActiveStep,
      steps: safeSteps,
    });
  } catch (err) {
    res.status(err.status || 400).json({ detail: err.message });
  }
});

app.get('/api/guest/:rawToken/pdf', async (req, res) => {
  try {
    const { docRef, docData } = await resolveGuestToken(req.params.rawToken);
    const pdfBuf = await readPdfFromFirestore(docRef.id, 'current');
    if (!pdfBuf) return res.status(404).json({ detail: 'PDF bulunamadı.' });
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${docData.docCode}_ONIZLEME.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pdfBuf);
  } catch (err) {
    res.status(err.status || 400).json({ detail: err.message });
  }
});

app.post('/api/guest/:rawToken/approve', async (req, res) => {
  try {
    const { tokRef, docRef, docData, step } = await resolveGuestToken(req.params.rawToken);
    const sigDataUrl = req.body.signatureDataUrl || '';
    const validSigRe = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
    if (!sigDataUrl || sigDataUrl.length > 350000 || !validSigRe.test(sigDataUrl)) {
      return res.status(400).json({ detail: 'Lütfen geçerli bir dijital imza tamamlayın (maks. 350 KB).' });
    }

    await tokRef.update({ used: true, usedAt: nowIso() });
    const { verificationCode } = await executeStepApproval({
      docId: docRef.id,
      docData,
      step,
      signatureDataUrl: sigDataUrl,
      signatureMethod: req.body.signatureMethod || 'DRAW',
      note: req.body.note,
      clientIp: getClientIp(req),
      baseUrl: getBaseUrl(req),
      actorType: 'GUEST',
    });

    res.json({
      message: 'Dijital imzanız başarıyla dokümana işlendi. Teşekkür ederiz.',
      docCode: docData.docCode,
      documentStatus: docData.status,
      verificationCode,
    });
  } catch (err) {
    res.status(err.status || 400).json({ detail: err.message });
  }
});

app.post('/api/guest/:rawToken/reject', async (req, res) => {
  try {
    const { tokRef, docRef, docData, step } = await resolveGuestToken(req.params.rawToken);
    await tokRef.update({ used: true, usedAt: nowIso() });
    await executeStepRejection({
      docId: docRef.id,
      docData,
      step,
      reason: req.body.reason,
      clientIp: getClientIp(req),
      baseUrl: getBaseUrl(req),
      actorType: 'GUEST',
    });

    res.json({
      message: 'Ret kararınız ve gerekçeniz doküman sahibine iletildi.',
      docCode: docData.docCode,
      documentStatus: docData.status,
    });
  } catch (err) {
    res.status(err.status || 400).json({ detail: err.message });
  }
});

// =========================================================================
// SERVE BUILT REACT SPA
// =========================================================================
const DIST_DIR = path.join(__dirname, 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log(`İmzaAkış listening on http://localhost:${PORT}`);
});
