import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Globe, Mail, Paperclip, RefreshCw } from 'lucide-react';
import { apiRequest, formatDateTR } from '../api';

const TYPE_META = {
  APPROVAL_REQUEST: { label: 'İç Onay Bildirimi', cls: 'badge-warning' },
  GUEST_MAGIC_LINK: { label: 'Harici Müşteri Linki', cls: 'badge-info' },
  REJECTED: { label: 'Ret Bildirimi', cls: 'badge-danger' },
  COMPLETED_FINAL_PDF: { label: 'Final Kilitli PDF', cls: 'badge-success' },
};

export default function EmailOutboxPage() {
  const navigate = useNavigate();
  const [emails, setEmails] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadEmails = () => {
    setLoading(true);
    apiRequest('/api/notifications')
      .then((res) => {
        setEmails(res);
        setSelected((prev) => res.find((e) => e.id === prev?.id) || res[0] || null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadEmails();
  }, []);

  const openActionLink = (url) => {
    if (!url) return;
    try {
      const parsed = new URL(url, window.location.origin);
      if (parsed.pathname.startsWith('/imza/')) {
        window.open(parsed.pathname, '_blank', 'noopener,noreferrer');
      } else {
        navigate(parsed.pathname);
      }
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Otomatik E-posta Bildirimleri ve SMTP Simülatörü</h1>
          <p className="page-subtitle">
            Sistemin onaylayıcılara ve harici müşterilere gönderdiği tüm bildirimleri inceleyin; müşteri
            magic link’lerini tek tıkla test edin.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={loadEmails}>
          <RefreshCw size={15} /> Yenile
        </button>
      </div>

      {loading ? (
        <div className="card">
          <div className="empty-state">Bildirim kayıtları yükleniyor...</div>
        </div>
      ) : emails.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <Mail size={34} color="var(--ink-400)" style={{ marginBottom: 8 }} />
            <div>Henüz gönderilmiş e-posta bildirimi bulunmuyor.</div>
          </div>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(290px, 380px) minmax(0, 1fr)',
            gap: 18,
            alignItems: 'start',
          }}
        >
          {/* Left email list */}
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="card-header">
              <h2 className="card-title">Gönderilenler ({emails.length})</h2>
            </div>
            <div style={{ maxHeight: '72vh', overflowY: 'auto' }}>
              {emails.map((em) => {
                const meta = TYPE_META[em.notification_type] || { label: em.notification_type, cls: 'badge-neutral' };
                const active = selected?.id === em.id;
                return (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => setSelected(em)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '13px 16px',
                      border: 'none',
                      borderBottom: '1px solid var(--border-light)',
                      background: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      cursor: 'pointer',
                      display: 'block',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginBottom: 5 }}>
                      <span className={`badge ${meta.cls}`} style={{ fontSize: 10.5 }}>
                        {meta.label}
                      </span>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--ink-500)' }}>
                        {formatDateTR(em.created_at)}
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--ink-900)', marginBottom: 2 }}>
                      {em.recipient_name}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-500)', marginBottom: 4 }}>
                      {em.recipient_email}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--ink-700)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {em.subject}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right email preview */}
          {selected && (
            <div className="card" style={{ overflow: 'hidden' }}>
              <div className="card-header" style={{ flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink-900)' }}>{selected.subject}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-500)', marginTop: 2 }}>
                    Alıcı: <strong>{selected.recipient_name}</strong> &lt;{selected.recipient_email}&gt; ·{' '}
                    <span className="mono">{selected.delivery_mode}</span>
                  </div>
                </div>

                {selected.action_url && (
                  <button
                    type="button"
                    className={`btn btn-sm ${
                      selected.notification_type === 'GUEST_MAGIC_LINK' ? 'btn-accent' : 'btn-primary'
                    }`}
                    onClick={() => openActionLink(selected.action_url)}
                  >
                    {selected.notification_type === 'GUEST_MAGIC_LINK' ? (
                      <>
                        <Globe size={14} /> Müşteri Magic Link’i Aç (Yeni Sekme)
                      </>
                    ) : (
                      <>
                        <ExternalLink size={14} /> Onay Ekranına Git
                      </>
                    )}
                  </button>
                )}
              </div>

              {selected.attachment_path && (
                <div
                  style={{
                    padding: '10px 20px',
                    background: 'var(--status-success-bg)',
                    borderBottom: '1px solid var(--status-success-border)',
                    fontSize: 12.5,
                    color: '#065f46',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Paperclip size={14} />
                  <span>
                    PDF Eki: <strong className="mono">{selected.attachment_path.split('/').pop()}</strong>
                  </span>
                </div>
              )}

              <div className="card-body" style={{ padding: 0 }}>
                <iframe
                  title={`E-posta Önizleme #${selected.id}`}
                  srcDoc={selected.body_html}
                  style={{ width: '100%', height: 500, border: 'none', display: 'block' }}
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
