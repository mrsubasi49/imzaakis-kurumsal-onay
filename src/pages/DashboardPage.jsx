import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderOpen,
  Globe,
  Lock,
  LogIn,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { DOC_STATUS_TR, formatDateTR } from '../api';
import { HorizontalStepper } from '../components/Stepper';

export function canUserActOnDoc(doc, user) {
  if (!user || doc.status !== 'IN_PROGRESS' || doc.isLocked) return false;
  const email = (user.email || '').toLowerCase();
  const active = (doc.steps || []).find((s) => s.status === 'ACTIVE');
  return Boolean(
    active &&
      active.stepType === 'INTERNAL' &&
      ((active.approverEmail || '').toLowerCase() === email || active.approverUid === user.uid)
  );
}

export default function DashboardPage({
  user,
  profile,
  documents,
  docsLoading,
  stats,
  authError,
  showOpenInBrowser,
  onSignIn,
  authLoading,
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');

  const filteredDocs = useMemo(() => {
    if (!user) return [];
    let list = documents;
    if (tab === 'pending') list = documents.filter((d) => canUserActOnDoc(d, user));
    else if (tab === 'initiated') list = documents.filter((d) => d.ownerId === user.uid);
    else if (tab === 'completed') list = documents.filter((d) => d.status === 'COMPLETED');
    else if (tab === 'rejected') list = documents.filter((d) => d.status === 'REJECTED');

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          (d.title || '').toLowerCase().includes(q) ||
          (d.docCode || '').toLowerCase().includes(q) ||
          (d.originalFilename || '').toLowerCase().includes(q) ||
          (d.steps || []).some(
            (s) =>
              (s.departmentName || '').toLowerCase().includes(q) ||
              (s.approverName || '').toLowerCase().includes(q)
          )
      );
    }
    return list;
  }, [documents, tab, search, user]);

  // Public overview screen before sign-in (no login wall blocking render; no unauth Firestore reads)
  if (!user) {
    return (
      <div style={{ maxWidth: 980, margin: '12px auto 0' }}>
        <div className="card" style={{ overflow: 'hidden' }}>
          <div style={{ background: 'var(--ink-900)', color: '#ffffff', padding: '36px 32px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
              <div className="brand-mark" style={{ width: 42, height: 42 }}>
                <FileCheck2 size={22} />
              </div>
              <div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>İmzaAkış</div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>Anadolu Endüstri A.Ş. · Kurumsal Onay Portalı</div>
              </div>
            </div>

            <h1 style={{ margin: '0 0 12px', fontSize: 28, lineHeight: 1.24, letterSpacing: '-0.02em' }}>
              Kurumsal Doküman Onay ve Dijital İmza Platformu
            </h1>
            <p style={{ margin: '0 0 24px', color: '#cbd5e1', fontSize: 14.5, maxWidth: 660 }}>
              Word (.docx), Excel (.xlsx) ve PDF dokümanlarını departmanlarınız ve harici müşterileriniz
              arasında sıralı olarak onaylatın; her aşamayı dijital imza, tarih damgası ve SHA-256
              mührüyle güvence altına alın.
            </p>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <button
                id="hero-google-signin-btn"
                type="button"
                className="btn btn-accent"
                disabled={authLoading}
                onClick={onSignIn}
                style={{ padding: '11px 22px', fontSize: 14 }}
              >
                <LogIn size={16} />
                {authLoading ? 'Bağlanıyor...' : 'Google ile Giriş Yap'}
              </button>
              <button
                type="button"
                className="btn btn-ghost-dark"
                onClick={() => navigate('/yeni')}
                style={{ padding: '11px 18px' }}
              >
                <FilePlus2 size={16} />
                Yeni Akış Oluştur
              </button>
            </div>

            {authError && (
              <div className="alert alert-warning" style={{ marginTop: 18, maxWidth: 620 }}>
                <span>{authError}</span>
              </div>
            )}

            {showOpenInBrowser && (
              <div style={{ marginTop: 14 }}>
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <ExternalLink size={14} /> Open in Browser to Sign In (Yeni Sekmede Aç)
                </a>
              </div>
            )}
          </div>

          <div
            className="card-body"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 16,
              padding: 26,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 6 }}>
                <CheckCircle2 size={17} color="var(--status-success)" /> Otomatik PDF & İmza Tablosu
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-600)' }}>
                Yüklenen Word ve Excel dosyaları otomatik PDF’e çevrilir; onaylar kaymadan resmi imza
                tablosuna işlenir.
              </p>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 6 }}>
                <Globe size={17} color="var(--accent-primary)" /> Harici Müşteri Magic Link
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-600)' }}>
                Müşteriler sisteme kayıt olmadan kendilerine özel süreli ve tek kullanımlık şifreli
                bağlantıyla dokümanı imzalar.
              </p>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 6 }}>
                <Lock size={17} color="#d97706" /> Kilitli Final PDF & Denetim İzi
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-600)' }}>
                Son imza tamamlandığında doküman SHA-256 mührüyle kilitlenir, tüm işlem geçmişi eksiksiz
                kaydedilir.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const tabs = [
    { key: 'pending', label: 'Onayımı Bekleyenler', count: stats?.pending ?? 0 },
    { key: 'initiated', label: 'Başlattığım Süreçler', count: stats?.initiated ?? 0 },
    { key: 'completed', label: 'Tamamlananlar', count: stats?.completed ?? 0 },
    { key: 'rejected', label: 'Reddedilenler', count: stats?.rejected ?? 0 },
  ];
  if (profile?.role === 'ADMIN') {
    tabs.push({ key: 'all', label: 'Tüm Süreçler', count: stats?.all ?? 0 });
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Doküman Onay Takip Paneli</h1>
          <p className="page-subtitle">
            Sıralı onay akışlarınızı izleyin, sırası size gelen dokümanları dijital imzanızla onaylayın.
          </p>
        </div>
        <button
          id="dashboard-new-doc-btn"
          type="button"
          className="btn btn-primary"
          onClick={() => navigate('/yeni')}
        >
          <FilePlus2 size={16} />
          Yeni Doküman Yükle
        </button>
      </div>

      <div className="kpi-strip">
        <button
          type="button"
          className={`kpi-tile ${tab === 'pending' ? 'active' : ''}`}
          onClick={() => setTab('pending')}
        >
          <div className="kpi-label">
            <span>Onayımı Bekleyen</span>
            <Clock size={16} color="#d97706" />
          </div>
          <div className="kpi-value" style={{ color: stats?.pending > 0 ? '#b45309' : 'var(--ink-900)' }}>
            {stats?.pending ?? 0}
          </div>
        </button>

        <button
          type="button"
          className={`kpi-tile ${tab === 'initiated' ? 'active' : ''}`}
          onClick={() => setTab('initiated')}
        >
          <div className="kpi-label">
            <span>Başlattığım Süreçler</span>
            <Send size={16} color="var(--accent-primary)" />
          </div>
          <div className="kpi-value">{stats?.initiated ?? 0}</div>
        </button>

        <button
          type="button"
          className={`kpi-tile ${tab === 'completed' ? 'active' : ''}`}
          onClick={() => setTab('completed')}
        >
          <div className="kpi-label">
            <span>Tamamlanan & Kilitli</span>
            <CheckCircle2 size={16} color="var(--status-success)" />
          </div>
          <div className="kpi-value">{stats?.completed ?? 0}</div>
        </button>

        <button
          type="button"
          className={`kpi-tile ${tab === 'rejected' ? 'active' : ''}`}
          onClick={() => setTab('rejected')}
        >
          <div className="kpi-label">
            <span>Reddedilenler</span>
            <XCircle size={16} color="var(--status-danger)" />
          </div>
          <div className="kpi-value">{stats?.rejected ?? 0}</div>
        </button>
      </div>

      <div className="tabs-toolbar">
        <div className="tab-group" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.key}
              id={`tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              className={`tab-btn ${tab === t.key ? 'active' : ''}`}
              onClick={() => setTab(t.key)}
            >
              {t.label}
              <span className="tab-count">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="search-box">
          <Search size={15} className="search-icon" />
          <input
            id="dashboard-search-input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Kod, başlık, departman ara..."
          />
        </div>
      </div>

      {docsLoading ? (
        <div className="card">
          <div className="empty-state">Dokümanlar yükleniyor...</div>
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <FolderOpen size={36} color="var(--ink-400)" style={{ marginBottom: 10 }} />
            <div style={{ fontWeight: 600, color: 'var(--ink-700)', marginBottom: 4 }}>
              Bu sekmede görüntülenecek doküman bulunmuyor
            </div>
            <div style={{ fontSize: 13 }}>
              {tab === 'pending'
                ? 'Onay sırası sizde olan bir doküman bulunmuyor. Diğer sekmelere geçebilir veya yeni bir süreç başlatabilirsiniz.'
                : 'Yeni bir doküman yükleyerek sıralı onay akışı başlatabilirsiniz.'}
            </div>
          </div>
        </div>
      ) : (
        <div className="doc-list">
          {filteredDocs.map((doc) => {
            const canAct = canUserActOnDoc(doc, user);
            const activeStep = (doc.steps || []).find((s) => s.status === 'ACTIVE');
            const badgeCls =
              doc.status === 'COMPLETED'
                ? 'badge-success'
                : doc.status === 'REJECTED'
                ? 'badge-danger'
                : 'badge-warning';

            return (
              <article
                key={doc.id}
                className={`doc-card ${canAct ? 'action-required' : ''}`}
                onClick={() => navigate(`/dokuman/${doc.id}`)}
              >
                <div className="doc-card-top">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="doc-meta-row">
                      <span className="doc-code-tag">{doc.docCode}</span>
                      <span className={`badge ${badgeCls}`}>
                        {doc.isLocked && <Lock size={11} />}
                        {DOC_STATUS_TR[doc.status] || doc.status}
                      </span>
                      <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                        {(doc.originalExt || '.pdf').replace('.', '').toUpperCase()} → PDF
                      </span>
                      {canAct && (
                        <span className="badge badge-warning" style={{ fontWeight: 700 }}>
                          Onay Sırası Sizde
                        </span>
                      )}
                    </div>

                    <h2 className="doc-card-title">{doc.title}</h2>

                    <div className="doc-card-sub">
                      <span>
                        <FileText size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                        {doc.originalFilename}
                      </span>
                      <span>
                        Başlatan: <strong>{doc.ownerName}</strong> ({doc.ownerDepartment})
                      </span>
                      <span>Oluşturulma: {formatDateTR(doc.createdAt)}</span>
                      {activeStep && (
                        <span style={{ color: '#b45309', fontWeight: 600 }}>
                          Bekleyen Aşama: {activeStep.departmentName} ({activeStep.approverName})
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`btn btn-sm ${canAct ? 'btn-accent' : 'btn-secondary'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/dokuman/${doc.id}`);
                    }}
                  >
                    {canAct ? 'İncele ve İmzala' : 'Detayı Gör'}
                    <ArrowRight size={14} />
                  </button>
                </div>

                <HorizontalStepper steps={doc.steps} />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
