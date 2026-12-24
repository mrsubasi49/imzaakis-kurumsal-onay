import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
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
import { apiRequest, buildPdfUrl, DOC_STATUS_TR, formatDateTR } from '../api';
import PdfViewer from '../components/PdfViewer';
import SignaturePad from '../components/SignaturePad';
import { VerticalStepper } from '../components/Stepper';

export default function DocumentDetailPage({ user, onRefreshStats, onUserUpdate }) {
  const { id } = useParams();
  const navigate = useNavigate();

  const [doc, setDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [pdfVersion, setPdfVersion] = useState(Date.now());

  // Decision state
  const [decisionTab, setDecisionTab] = useState('approve'); // approve | reject
  const [sigState, setSigState] = useState({ ready: false, dataUrl: null, method: 'DRAW', useSaved: false });
  const [approvalNote, setApprovalNote] = useState('');
  const [saveAsDefault, setSaveAsDefault] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDocument = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/documents/${id}`);
      setDoc(data);
      setPdfVersion(Date.now());
    } catch (err) {
      setError(err.message || 'Doküman yüklenemedi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocument();
  }, [id]);

  const handleApprove = async () => {
    if (!sigState.ready) {
      setError('Lütfen onaylamak için imzanızı çizin, yazın veya görsel seçin.');
      return;
    }
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      const updated = await apiRequest(`/api/documents/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          signature_data_url: sigState.useSaved ? null : sigState.dataUrl,
          signature_method: sigState.method,
          use_saved_signature: sigState.useSaved,
          save_as_default: saveAsDefault && !sigState.useSaved,
          note: approvalNote.trim() || null,
        }),
      });
      setDoc(updated);
      setPdfVersion(Date.now());
      setApprovalNote('');
      setSuccessMsg(
        updated.is_locked
          ? 'Son onay tamamlandı! Doküman dijital imzanızla mühürlendi ve kilitlendi.'
          : 'Dijital imzanız dokümana basıldı ve bir sonraki onay adımına bildirim gönderildi.'
      );
      onRefreshStats?.();
      if (saveAsDefault) {
        const refreshedUser = await apiRequest('/api/auth/me');
        onUserUpdate?.(refreshedUser);
      }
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
      const updated = await apiRequest(`/api/documents/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setDoc(updated);
      setPdfVersion(Date.now());
      setRejectReason('');
      setSuccessMsg('Doküman reddedildi ve ret gerekçesi süreci başlatan kullanıcıya e-posta ile iletildi.');
      onRefreshStats?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="card">
        <div className="empty-state">Doküman ve denetim kayıtları yükleniyor...</div>
      </div>
    );
  }

  if (!doc) {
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

  const statusBadgeCls =
    doc.status === 'COMPLETED'
      ? 'badge-success'
      : doc.status === 'REJECTED'
      ? 'badge-danger'
      : 'badge-warning';

  return (
    <div>
      {/* Header Bar */}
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
            <span className="doc-code-tag">{doc.doc_code}</span>
            <span className={`badge ${statusBadgeCls}`}>
              {doc.is_locked && <Lock size={11} />}
              {DOC_STATUS_TR[doc.status] || doc.status}
            </span>
          </div>
          <h1 className="page-title">{doc.title}</h1>
          <p className="page-subtitle">
            Başlatan: <strong>{doc.created_by_name}</strong> ({doc.created_by_department}) ·{' '}
            {formatDateTR(doc.created_at)}
            {doc.description ? ` · ${doc.description}` : ''}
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

      {/* Split Workspace: Left PDF Preview, Right Action + Stepper + Audit */}
      <div className="workspace-grid">
        <PdfViewer
          pdfUrl={buildPdfUrl(doc.id, { cacheBust: pdfVersion })}
          downloadUrl={buildPdfUrl(doc.id, { download: true, cacheBust: pdfVersion })}
          filename={doc.original_filename}
          isLocked={doc.is_locked}
          docCode={doc.doc_code}
        />

        <div className="side-stack">
          {/* Active Decision Box */}
          {doc.can_current_user_act && (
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
                      defaultName={user?.full_name || ''}
                      hasSavedSignature={Boolean(user?.has_saved_signature)}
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
                        placeholder="Dokümanın neden reddedildiğini ve hangi düzeltmelerin gerektiğini açıklayın..."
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

          {/* External Customer Magic Link Guidance */}
          {!doc.can_current_user_act &&
            doc.status === 'IN_PROGRESS' &&
            (() => {
              const activeStep = doc.steps.find((s) => s.status === 'ACTIVE');
              if (!activeStep || activeStep.step_type !== 'EXTERNAL_CUSTOMER') return null;
              return (
                <div className="card" style={{ borderColor: 'var(--accent-primary)', background: 'var(--accent-soft)' }}>
                  <div className="card-body">
                    <div style={{ fontWeight: 700, color: '#1e3a8a', marginBottom: 6 }}>
                      Harici Müşteri Onayı Bekleniyor ({activeStep.approver_name})
                    </div>
                    <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#1e3a8a' }}>
                      Harici müşteriler şirket hesabıyla giriş yapmaz; e-postalarına gönderilen şifreli{' '}
                      <strong>Magic Link</strong> ile imzalarlar. Test için E-posta Bildirimleri ekranından
                      bağlantıyı doğrudan açabilirsiniz.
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
              );
            })()}

          {/* Final Sealed Banner */}
          {doc.is_locked && doc.final_sha256 && (
            <div className="card" style={{ borderColor: 'var(--status-success-border)', background: '#f6fef9' }}>
              <div className="card-body">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#065f46', fontWeight: 700, marginBottom: 6 }}>
                  <ShieldCheck size={18} /> Nihai Onay Mührü (Kilitli PDF)
                </div>
                <p style={{ margin: '0 0 8px', fontSize: 12.5, color: '#064e3b' }}>
                  Tüm onay adımları {formatDateTR(doc.completed_at)} tarihinde tamamlanarak doküman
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
                  SHA-256: {doc.final_sha256}
                </div>
              </div>
            </div>
          )}

          {/* Sequential Workflow Progress */}
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Sıralı Onay Akışı ({doc.steps.length} Adım)</h2>
            </div>
            <div className="card-body">
              <VerticalStepper steps={doc.steps} />
            </div>
          </div>

          {/* Audit Log */}
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                <History size={16} /> Denetim İzi (Audit Log)
              </h2>
              <span className="badge badge-neutral">{doc.audit_logs.length} kayıt</span>
            </div>
            <div className="card-body">
              <div className="audit-list">
                {doc.audit_logs.map((log) => {
                  const dotCls =
                    log.action === 'STEP_APPROVED' || log.action === 'DOCUMENT_LOCKED'
                      ? 'approved'
                      : log.action === 'STEP_REJECTED'
                      ? 'rejected'
                      : log.actor_type === 'SYSTEM'
                      ? 'system'
                      : '';
                  return (
                    <div key={log.id} className="audit-item">
                      <span className={`audit-dot ${dotCls}`} />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ color: 'var(--ink-900)' }}>
                            {log.actor_name}
                            {log.actor_department ? ` · ${log.actor_department}` : ''}
                          </strong>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--ink-500)' }}>
                            {formatDateTR(log.created_at)}
                          </span>
                        </div>
                        <div style={{ color: 'var(--ink-700)', marginTop: 2 }}>{log.details}</div>
                        {log.ip_address && (
                          <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-400)', marginTop: 2 }}>
                            IP: {log.ip_address}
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
