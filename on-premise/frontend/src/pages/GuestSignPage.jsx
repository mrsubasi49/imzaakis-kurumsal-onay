import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileCheck2,
  PenTool,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, formatDateTR } from '../api';
import PdfViewer from '../components/PdfViewer';
import SignaturePad from '../components/SignaturePad';
import { VerticalStepper } from '../components/Stepper';

export default function GuestSignPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [decisionTab, setDecisionTab] = useState('approve');
  const [sigState, setSigState] = useState({ ready: false, dataUrl: null, method: 'DRAW', useSaved: false });
  const [note, setNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [completedResult, setCompletedResult] = useState(null);

  useEffect(() => {
    setLoading(true);
    setLoadError('');
    apiRequest(`/api/guest/${token}`, { skipAuth: true })
      .then(setData)
      .catch((err) => setLoadError(err.message || 'Bağlantı doğrulanamadı.'))
      .finally(() => setLoading(false));
  }, [token]);

  const handleApprove = async () => {
    if (!sigState.ready || !sigState.dataUrl) {
      setActionError('Lütfen dijital imzanızı tamamlayın.');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const res = await apiRequest(`/api/guest/${token}/approve`, {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          signature_data_url: sigState.dataUrl,
          signature_method: sigState.method,
          use_saved_signature: false,
          save_as_default: false,
          note: note.trim() || null,
        }),
      });
      setCompletedResult({ type: 'APPROVED', ...res });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (rejectReason.trim().length < 5) {
      setActionError('Ret gerekçesi en az 5 karakter olmalıdır.');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const res = await apiRequest(`/api/guest/${token}/reject`, {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setCompletedResult({ type: 'REJECTED', ...res });
    } catch (err) {
      setActionError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-canvas)' }}>
      <header className="guest-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="brand-mark">
            <FileCheck2 size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>İmzaAkış · Harici Müşteri Onay Portalı</div>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Anadolu Endüstri A.Ş. · Tek Kullanımlık Şifreli Misafir Erişimi
            </div>
          </div>
        </div>

        {data?.token_expires_at && !completedResult && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              background: 'rgba(255,255,255,0.1)',
              padding: '6px 12px',
              borderRadius: 6,
              color: '#e2e8f0',
            }}
          >
            <Clock size={14} />
            Bağlantı Geçerlilik Sonu: <strong>{formatDateTR(data.token_expires_at)}</strong>
          </div>
        )}
      </header>

      <main className="page-content">
        {loading ? (
          <div className="card">
            <div className="empty-state">Güvenli imza bağlantısı doğrulanıyor...</div>
          </div>
        ) : loadError ? (
          <div className="card" style={{ maxWidth: 620, margin: '40px auto' }}>
            <div className="card-body" style={{ textAlign: 'center', padding: 36 }}>
              <AlertCircle size={40} color="var(--status-danger)" style={{ marginBottom: 12 }} />
              <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>Bağlantı Kullanılamıyor</h1>
              <p style={{ color: 'var(--ink-600)', margin: 0 }}>{loadError}</p>
            </div>
          </div>
        ) : completedResult ? (
          <div className="card" style={{ maxWidth: 640, margin: '40px auto' }}>
            <div className="card-body" style={{ textAlign: 'center', padding: 40 }}>
              {completedResult.type === 'APPROVED' ? (
                <ShieldCheck size={48} color="var(--status-success)" style={{ marginBottom: 12 }} />
              ) : (
                <XCircle size={48} color="var(--status-danger)" style={{ marginBottom: 12 }} />
              )}
              <h1 style={{ margin: '0 0 8px', fontSize: 22 }}>
                {completedResult.type === 'APPROVED'
                  ? 'Dijital İmzanız Başarıyla Kaydedildi'
                  : 'Ret Kararınız İletildi'}
              </h1>
              <p style={{ color: 'var(--ink-600)', margin: '0 0 18px', fontSize: 14.5 }}>
                {completedResult.message}
              </p>
              <div
                style={{
                  display: 'inline-flex',
                  flexDirection: 'column',
                  gap: 4,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-light)',
                  borderRadius: 8,
                  padding: '12px 22px',
                  fontSize: 13,
                }}
              >
                <div>
                  Doküman Kodu: <strong className="mono">{completedResult.doc_code}</strong>
                </div>
                {completedResult.verification_code && (
                  <div>
                    İmza Doğrulama Kodu:{' '}
                    <strong className="mono" style={{ color: 'var(--status-success)' }}>
                      {completedResult.verification_code}
                    </strong>
                  </div>
                )}
              </div>
              <p style={{ fontSize: 12, color: 'var(--ink-500)', marginTop: 18 }}>
                Güvenlik gereği bu tek kullanımlık bağlantı devre dışı bırakılmıştır. Bu pencereyi kapatabilirsiniz.
              </p>
            </div>
          </div>
        ) : (
          <div>
            <div style={{ marginBottom: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
                <span className="doc-code-tag">{data.doc_code}</span>
                <span className="badge badge-info">
                  Sayın {data.step.approver_name} ({data.step.department_name})
                </span>
              </div>
              <h1 className="page-title">{data.title}</h1>
              <p className="page-subtitle">
                Gönderen: <strong>{data.created_by_name}</strong> ({data.created_by_department}) ·{' '}
                {formatDateTR(data.created_at)}
              </p>
            </div>

            {actionError && (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{actionError}</span>
              </div>
            )}

            <div className="workspace-grid">
              <PdfViewer
                pdfUrl={`/api/guest/${token}/pdf`}
                downloadUrl={`/api/guest/${token}/pdf?download=1`}
                filename={data.original_filename}
                isLocked={false}
                docCode={data.doc_code}
              />

              <div className="side-stack">
                <div className="card" style={{ borderColor: 'var(--accent-primary)', boxShadow: 'var(--shadow-sm)' }}>
                  <div className="card-header" style={{ background: 'var(--accent-soft)' }}>
                    <h2 className="card-title" style={{ color: '#1e3a8a' }}>
                      <PenTool size={16} /> Müşteri Onay ve Dijital İmza
                    </h2>
                  </div>
                  <div className="card-body">
                    <div className="tab-group" style={{ width: '100%', marginBottom: 14 }}>
                      <button
                        type="button"
                        className={`tab-btn ${decisionTab === 'approve' ? 'active' : ''}`}
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={() => setDecisionTab('approve')}
                      >
                        <CheckCircle2 size={14} /> Onayla ve İmzala
                      </button>
                      <button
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
                          defaultName={data.step.approver_name}
                          hasSavedSignature={false}
                          allowSaved={false}
                          onChange={setSigState}
                        />
                        <div className="form-group">
                          <label className="form-label" htmlFor="guest-note-input">
                            Onay Notunuz (Opsiyonel)
                          </label>
                          <input
                            id="guest-note-input"
                            type="text"
                            className="form-input"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="Örn: Numune teknik şartnameye uygundur."
                          />
                        </div>
                        <button
                          id="guest-approve-btn"
                          type="button"
                          className="btn btn-success btn-block"
                          disabled={busy || !sigState.ready}
                          onClick={handleApprove}
                          style={{ padding: '11px 16px' }}
                        >
                          <CheckCircle2 size={16} />
                          {busy ? 'İmzanız İşleniyor...' : 'Dokümanı Onayla ve İmzala'}
                        </button>
                      </div>
                    ) : (
                      <div className="form-grid" style={{ gap: 14 }}>
                        <div className="form-group">
                          <label className="form-label" htmlFor="guest-reject-reason">
                            Ret Gerekçesi (Zorunlu) *
                          </label>
                          <textarea
                            id="guest-reject-reason"
                            className="form-textarea"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="Reddetme gerekçenizi açıkça yazınız..."
                          />
                        </div>
                        <button
                          id="guest-reject-btn"
                          type="button"
                          className="btn btn-danger-solid btn-block"
                          disabled={busy || rejectReason.trim().length < 5}
                          onClick={handleReject}
                          style={{ padding: '11px 16px' }}
                        >
                          <XCircle size={16} />
                          {busy ? 'Gönderiliyor...' : 'Reddet ve Bildir'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h2 className="card-title">Süreç Akışı</h2>
                  </div>
                  <div className="card-body">
                    <VerticalStepper steps={data.steps} />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
