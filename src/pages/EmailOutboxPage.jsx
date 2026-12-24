import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Copy, ExternalLink, Globe, Mail, Paperclip } from 'lucide-react';
import { formatDateTR } from '../api';

const TYPE_META = {
  APPROVAL_REQUEST: { label: 'İç Onay Bildirimi', cls: 'badge-warning' },
  GUEST_MAGIC_LINK: { label: 'Harici Müşteri Linki', cls: 'badge-info' },
  REJECTED: { label: 'Ret Bildirimi', cls: 'badge-danger' },
  COMPLETED_FINAL_PDF: { label: 'Final Kilitli PDF', cls: 'badge-success' },
};

export default function EmailOutboxPage({ user, emails }) {
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState(null);
  const [copied, setCopied] = useState(false);

  const selected = emails.find((e) => e.id === selectedId) || emails[0] || null;

  const openActionLink = (url) => {
    if (!url) return;
    try {
      const parsed = new URL(url, window.location.origin);
      if (parsed.pathname.startsWith('/imza/')) {
        window.open(parsed.href, '_blank', 'noopener,noreferrer');
      } else {
        navigate(parsed.pathname);
      }
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const copyLink = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  if (!user) {
    return (
      <div className="card">
        <div className="empty-state">Bildirim kutusunu görüntülemek için kurumsal hesabınızla giriş yapın.</div>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Otomatik E-posta Bildirimleri</h1>
          <p className="page-subtitle">
            Onaylayıcılara ve harici müşterilere iletilen tüm bildirimleri inceleyin; harici müşteri
            bağlantılarını tek tıkla paylaşın veya yeni sekmede açın.
          </p>
        </div>
      </div>

      {emails.length === 0 ? (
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
            gridTemplateColumns: 'minmax(280px, 370px) minmax(0, 1fr)',
            gap: 18,
            alignItems: 'start',
          }}
        >
          <div className="card" style={{ overflow: 'hidden' }}>
            <div className="card-header">
              <h2 className="card-title">Gönderilenler ({emails.length})</h2>
            </div>
            <div style={{ maxHeight: '72vh', overflowY: 'auto' }}>
              {emails.map((em) => {
                const meta = TYPE_META[em.notificationType] || { label: em.notificationType, cls: 'badge-neutral' };
                const active = selected?.id === em.id;
                return (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => setSelectedId(em.id)}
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
                        {formatDateTR(em.createdAt)}
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--ink-900)', marginBottom: 2 }}>
                      {em.recipientName}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-500)', marginBottom: 4 }}>
                      {em.recipientEmail}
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

          {selected && (
            <div className="card" style={{ overflow: 'hidden' }}>
              <div className="card-header" style={{ flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink-900)' }}>{selected.subject}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-500)', marginTop: 2 }}>
                    Alıcı: <strong>{selected.recipientName}</strong> &lt;{selected.recipientEmail}&gt;
                  </div>
                </div>

                {selected.actionUrl && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {selected.notificationType === 'GUEST_MAGIC_LINK' && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => copyLink(selected.actionUrl)}
                      >
                        <Copy size={13} /> {copied ? 'Kopyalandı!' : 'Linki Kopyala'}
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        selected.notificationType === 'GUEST_MAGIC_LINK' ? 'btn-accent' : 'btn-primary'
                      }`}
                      onClick={() => openActionLink(selected.actionUrl)}
                    >
                      {selected.notificationType === 'GUEST_MAGIC_LINK' ? (
                        <>
                          <Globe size={14} /> Müşteri Magic Link’ini Aç
                        </>
                      ) : (
                        <>
                          <ExternalLink size={14} /> Onay Ekranına Git
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {selected.attachmentName && (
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
                    PDF Eki: <strong className="mono">{selected.attachmentName}</strong>
                  </span>
                </div>
              )}

              <div className="card-body" style={{ padding: 0 }}>
                <iframe
                  title={`E-posta Önizleme #${selected.id}`}
                  srcDoc={selected.bodyHtml}
                  style={{ width: '100%', height: 480, border: 'none', display: 'block' }}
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
