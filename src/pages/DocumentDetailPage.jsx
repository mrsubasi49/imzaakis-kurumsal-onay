import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { collection, doc as fsDoc, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  History,
  Lock,
  PenTool,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, buildAuthenticatedPdfUrl, DOC_STATUS_TR, formatDateTR } from '../api';
import PdfViewer from '../components/PdfViewer';
import SignaturePad from '../components/SignaturePad';
import { VerticalStepper } from '../components/Stepper';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { canUserActOnDoc } from './DashboardPage';

export default function DocumentDetailPage({ user, profile }) {
  const { id } = useParams();
  const navigate = useNavigate();

  const [docData, setDocData] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [pdfUrls, setPdfUrls] = useState({ view: '', download: '' });

  const [decisionTab, setDecisionTab] = useState('approve');
  const [sigState, setSigState] = useState({ ready: false, dataUrl: null, method: 'DRAW', useSaved: false });
  const [approvalNote, setApprovalNote] = useState('');
  const [saveAsDefault, setSaveAsDefault] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);

  const refreshPdfUrls = async (versionKey) => {
    const [view, download] = await Promise.all([
      buildAuthenticatedPdfUrl(id, { cacheBust: versionKey }),
      buildAuthenticatedPdfUrl(id, { download: true, cacheBust: versionKey }),
    ]);
    setPdfUrls({ view, download });
  };

  useEffect(() => {
    if (!user || !id) return;
    setLoading(true);
    setError('');

    const unsubDoc = onSnapshot(
      fsDoc(db, 'documents', id),
      (snap) => {
        if (!snap.exists()) {
          setDocData(null);
          setError('Doküman bulunamadı.');
        } else {
          const d = { id: snap.id, ...snap.data() };
          setDocData(d);
          refreshPdfUrls(d.updatedAt || Date.now());
        }
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setError('Doküman yüklenirken yetki veya bağlantı hatası oluştu.');
        try {
          handleFirestoreError(err, OperationType.GET, `documents/${id}`);
        } catch {}
      }
    );

    const userEmail = (user.email || '').toLowerCase();
    const isActiveAdmin = profile?.role === 'ADMIN' && profile?.isActive !== false;
    const auditQ = isActiveAdmin
      ? query(collection(db, 'auditLogs'), where('documentId', '==', id))
      : query(
          collection(db, 'auditLogs'),
          where('documentId', '==', id),
          where('participantEmails', 'array-contains', userEmail)
        );

    const unsubAudit = onSnapshot(
      auditQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        setAuditLogs(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'auditLogs');
        } catch {}
      }
    );

    return () => {
      unsubDoc();
      unsubAudit();
    };
  }, [user, profile?.role, id]);

  const handleApprove = async () => {
    if (!sigState.ready) {
      setError('Lütfen onaylamak için dijital imzanızı çizin, yazın veya görsel seçin.');
      return;
    }
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const updated = await apiRequest(`/api/documents/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          signatureDataUrl: sigState.useSaved ? '' : sigState.dataUrl,
          signatureMethod: sigState.method,
          useSavedSignature: sigState.useSaved,
          saveAsDefault: saveAsDefault && !sigState.useSaved,
          note: approvalNote.trim(),
        }),
      });
      setApprovalNote('');
      await refreshPdfUrls(Date.now());
      setSuccessMsg(
        updated.isLocked
          ? 'Son onay tamamlandı! Doküman dijital imzanızla mühürlendi ve kilitlendi.'
          : 'Dijital imzanız dokümana basıldı ve bir sonraki onay adımına bildirim gönderildi.'
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (rejectReason.trim().length < 5) {
      setError('Reddetme işlemi için en az 5 karakterlik gerekçe girmek zorunludur.');
      return;
    }
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      await apiRequest(`/api/documents/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setRejectReason('');
      await refreshPdfUrls(Date.now());
      setSuccessMsg('Doküman reddedildi ve ret gerekçesi süreci başlatan kullanıcıya bildirildi.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <div className="card">
        <div className="empty-state">Dokümanı görüntülemek için lütfen kurumsal hesabınızla giriş yapın.</div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="card">
        <div className="empty-state">Doküman ve denetim kayıtları yükleniyor...</div>
      </div>
    );
  }

  if (!docData) {
    return (
      <div className="card">
        <div className="card-body">
          <div className="alert alert-error">{error || 'Doküman bulunamadı.'}</div>
          <button type="button" className="btn btn-secondary" style={{ marginTop: 14 }} onClick={() => navigate('/')}>
            <ArrowLeft size={15} /> Takip Paneline Dön
          </button>
        </div>
      </div>
    );
  }

  const canAct = canUserActOnDoc(docData, user);
  const activeStep = (docData.steps || []).find((s) => s.status === 'ACTIVE');
  const statusBadgeCls =
    docData.status === 'COMPLETED'
      ? 'badge-success'
      : docData.status === 'REJECTED'
      ? 'badge-danger'
      : 'badge-warning';

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 18 }}>
        <div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ marginBottom: 6, paddingLeft: 0 }}
            onClick={() => navigate('/')}
          >
            <ArrowLeft size={15} /> Takip Paneline Dön
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
            <span className="doc-code-tag">{docData.docCode}</span>
            <span className={`badge ${statusBadgeCls}`}>
              {docData.isLocked && <Lock size={11} />}
              {DOC_STATUS_TR[docData.status] || docData.status}
            </span>
          </div>
          <h1 className="page-title">{docData.title}</h1>
          <p className="page-subtitle">
            Başlatan: <strong>{docData.ownerName}</strong> ({docData.ownerDepartment}) ·{' '}
            {formatDateTR(docData.createdAt)}
            {docData.description ? ` · ${docData.description}` : ''}
          </p>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="alert alert-success" style={{ marginBottom: 16 }}>
          <CheckCircle2 size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="workspace-grid">
        <PdfViewer
          pdfUrl={pdfUrls.view}
          downloadUrl={pdfUrls.download}
          filename={docData.originalFilename}
          isLocked={docData.isLocked}
          docCode={docData.docCode}
        />

        <div className="side-stack">
          {canAct && (
            <div className="card" style={{ borderColor: '#f59e0b', boxShadow: 'var(--shadow-sm)' }}>
              <div className="card-header" style={{ background: 'var(--status-warning-bg)' }}>
                <h2 className="card-title" style={{ color: '#92400e' }}>
                  <PenTool size={16} /> Onay ve Dijital İmza Kararınız
                </h2>
              </div>
              <div className="card-body">
                <div className="tab-group" style={{ width: '100%', marginBottom: 14 }}>
                  <button
                    id="decision-tab-approve"
                    type="button"
                    className={`tab-btn ${decisionTab === 'approve' ? 'active' : ''}`}
                    style={{ flex: 1, justifyContent: 'center' }}
                    onClick={() => setDecisionTab('approve')}
                  >
                    <CheckCircle2 size={14} /> Onayla ve İmzala
                  </button>
                  <button
                    id="decision-tab-reject"
                    type="button"
                    className={`tab-btn ${decisionTab === 'reject' ? 'active' : ''}`}
                    style={{
                      flex: 1,
                      justifyContent: 'center',
                      background: decisionTab === 'reject' ? 'var(--status-danger)' : undefined,
                    }}
                    onClick={() => setDecisionTab('reject')}
                  >
                    <XCircle size={14} /> Reddet
                  </button>
                </div>

                {decisionTab === 'approve' ? (
                  <div className="form-grid" style={{ gap: 14 }}>
                    <SignaturePad
                      defaultName={profile?.fullName || user.displayName || ''}
                      savedSignatureDataUrl={profile?.savedSignatureDataUrl || ''}
                      allowSaved={true}
                      onChange={setSigState}
                    />

                    {!sigState.useSaved && (
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={saveAsDefault}
                          onChange={(e) => setSaveAsDefault(e.target.checked)}
                        />
                        <span>Bu imzayı profilime varsayılan imza olarak kaydet</span>
                      </label>
                    )}

                    <div className="form-group">
                      <label className="form-label" htmlFor="approval-note-input">
                        Onay Notu (Opsiyonel)
                      </label>
                      <input
                        id="approval-note-input"
                        type="text"
                        className="form-input"
                        value={approvalNote}
                        onChange={(e) => setApprovalNote(e.target.value)}
                        placeholder="Örn: Kalite standartlarına uygundur."
                      />
                    </div>

                    <button
                      id="confirm-approve-btn"
                      type="button"
                      className="btn btn-success btn-block"
                      disabled={busy || !sigState.ready}
                      onClick={handleApprove}
                      style={{ padding: '11px 16px' }}
                    >
                      <CheckCircle2 size={16} />
                      {busy ? 'İmza Dokümana Basılıyor...' : 'Onayla ve Dijital İmza Bas'}
                    </button>
                  </div>
                ) : (
                  <div className="form-grid" style={{ gap: 14 }}>
                    <div className="form-group">
                      <label className="form-label" htmlFor="reject-reason-input">
                        Ret Gerekçesi (Zorunlu) *
                      </label>
                      <textarea
                        id="reject-reason-input"
                        className="form-textarea"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Dokümanın neden reddedildiğini açıklayın..."
                        required
                      />
                    </div>
                    <button
                      id="confirm-reject-btn"
                      type="button"
                      className="btn btn-danger-solid btn-block"
                      disabled={busy || rejectReason.trim().length < 5}
                      onClick={handleReject}
                      style={{ padding: '11px 16px' }}
                    >
                      <XCircle size={16} />
                      {busy ? 'İşleniyor...' : 'Dokümanı Reddet ve Bildir'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {!canAct && docData.status === 'IN_PROGRESS' && activeStep?.stepType === 'EXTERNAL_CUSTOMER' && (
            <div className="card" style={{ borderColor: 'var(--accent-primary)', background: 'var(--accent-soft)' }}>
              <div className="card-body">
                <div style={{ fontWeight: 700, color: '#1e3a8a', marginBottom: 6 }}>
                  Harici Müşteri Onayı Bekleniyor ({activeStep.approverName})
                </div>
                <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#1e3a8a' }}>
                  Harici müşteriler sisteme kayıt olmadan e-postalarına gönderilen şifreli{' '}
                  <strong>Magic Link</strong> ile dokümanı imzalarlar. Bağlantıyı kopyalamak veya test
                  etmek için E-posta Bildirimleri sayfasını açabilirsiniz.
                </p>
                <button
                  type="button"
                  className="btn btn-accent btn-sm"
                  onClick={() => navigate('/epostalar')}
                >
                  E-posta Bildirimlerinden Magic Link’i Aç
                </button>
              </div>
            </div>
          )}

          {docData.isLocked && docData.finalSha256 && (
            <div className="card" style={{ borderColor: 'var(--status-success-border)', background: '#f6fef9' }}>
              <div className="card-body">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 700, marginBottom: 6 }}>
                  <ShieldCheck size={18} /> Nihai Onay Mührü (Kilitli PDF)
                </div>
                <p style={{ margin: '0 0 8px', fontSize: 12.5, color: '#064e3b' }}>
                  Tüm onay adımları {formatDateTR(docData.completedAt)} tarihinde tamamlanarak doküman
                  değiştirilemez olarak kilitlenmiştir.
                </p>
                <div
                  className="mono"
                  style={{
                    fontSize: 11,
                    background: '#ffffff',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--status-success-border)',
                    wordBreak: 'break-all',
                    color: '#065f46',
                  }}
                >
                  SHA-256: {docData.finalSha256}
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Sıralı Onay Akışı ({(docData.steps || []).length} Adım)</h2>
            </div>
            <div className="card-body">
              <VerticalStepper steps={docData.steps || []} />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                <History size={16} /> Denetim İzi (Audit Log)
              </h2>
              <span className="badge badge-neutral">{auditLogs.length} kayıt</span>
            </div>
            <div className="card-body">
              <div className="audit-list">
                {auditLogs.map((log) => {
                  const dotCls =
                    log.action === 'STEP_APPROVED' || log.action === 'DOCUMENT_LOCKED'
                      ? 'approved'
                      : log.action === 'STEP_REJECTED'
                      ? 'rejected'
                      : log.actorType === 'SYSTEM'
                      ? 'system'
                      : '';
                  return (
                    <div key={log.id} className="audit-item">
                      <span className={`audit-dot ${dotCls}`} />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ color: 'var(--ink-900)' }}>
                            {log.actorName}
                            {log.actorDepartment ? ` · ${log.actorDepartment}` : ''}
                          </strong>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-500)' }}>
                            {formatDateTR(log.createdAt)}
                          </span>
                        </div>
                        <div style={{ color: 'var(--ink-700)', marginTop: 2 }}>{log.details}</div>
                        {log.ipAddress && (
                          <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-400)', marginTop: 2 }}>
                            IP: {log.ipAddress}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
