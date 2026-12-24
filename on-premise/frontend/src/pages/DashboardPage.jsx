import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  FilePlus2,
  FileText,
  FolderOpen,
  Lock,
  Search,
  Send,
  XCircle,
  ArrowRight,
} from 'lucide-react';
import { apiRequest, DOC_STATUS_TR, formatDateTR } from '../api';
import { HorizontalStepper } from '../components/Stepper';

export default function DashboardPage({ user, stats, onRefreshStats }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [initializedTab, setInitializedTab] = useState(false);

  // If user has 0 pending items on initial load, default smoothly to 'all' or 'initiated'
  useEffect(() => {
    if (!initializedTab && stats) {
      if (stats.pending_my_approval === 0 && stats.total_all > 0) {
        setTab(user?.role === 'ADMIN' ? 'all' : 'initiated');
      }
      setInitializedTab(true);
    }
  }, [stats, initializedTab, user]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({ tab });
    if (search.trim()) params.set('q', search.trim());

    apiRequest(`/api/documents?${params.toString()}`)
      .then((res) => {
        if (active) setDocs(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tab, search]);

  useEffect(() => {
    onRefreshStats?.();
  }, []);

  const tabs = [
    { key: 'pending', label: 'Onayımı Bekleyenler', count: stats?.pending_my_approval ?? 0 },
    { key: 'initiated', label: 'Başlattığım Süreçler', count: stats?.initiated_by_me ?? 0 },
    { key: 'completed', label: 'Tamamlananlar', count: stats?.completed ?? 0 },
    { key: 'rejected', label: 'Reddedilenler', count: stats?.rejected ?? 0 },
  ];
  if (user?.role === 'ADMIN') {
    tabs.push({ key: 'all', label: 'Tüm Süreçler', count: stats?.total_all ?? 0 });
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Doküman Onay Takip Paneli</h1>
          <p className="page-subtitle">
            Sıralı onay akışlarınızı izleyin, sırası size gelen dokümanları dijital olarak imzalayın.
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

      {/* KPI Summary Strip */}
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
          <div className="kpi-value" style={{ color: stats?.pending_my_approval > 0 ? '#b45309' : 'var(--ink-900)' }}>
            {stats?.pending_my_approval ?? 0}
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
          <div className="kpi-value">{stats?.initiated_by_me ?? 0}</div>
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

      {/* Tabs + Search */}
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

      {/* Document Cards */}
      {loading ? (
        <div className="card">
          <div className="empty-state">Dokümanlar yükleniyor...</div>
        </div>
      ) : docs.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <FolderOpen size={36} color="var(--ink-400)" style={{ marginBottom: 10 }} />
            <div style={{ fontWeight: 600, color: 'var(--ink-700)', marginBottom: 4 }}>
              Bu sekmede görüntülenecek doküman bulunmuyor
            </div>
            <div style={{ fontSize: 13 }}>
              {tab === 'pending'
                ? 'Şu an onay sırası sizde olan bir doküman yok. Diğer sekmelere göz atabilir veya yeni bir süreç başlatabilirsiniz.'
                : 'Yeni bir doküman yükleyerek departmanlar arası onay akışı başlatabilirsiniz.'}
            </div>
          </div>
        </div>
      ) : (
        <div className="doc-list">
          {docs.map((doc) => {
            const activeStep = doc.steps.find((s) => s.status === 'ACTIVE');
            const badgeCls =
              doc.status === 'COMPLETED'
                ? 'badge-success'
                : doc.status === 'REJECTED'
                ? 'badge-danger'
                : 'badge-warning';

            return (
              <article
                key={doc.id}
                className={`doc-card ${doc.can_current_user_act ? 'action-required' : ''}`}
                onClick={() => navigate(`/dokuman/${doc.id}`)}
              >
                <div className="doc-card-top">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="doc-meta-row">
                      <span className="doc-code-tag">{doc.doc_code}</span>
                      <span className={`badge ${badgeCls}`}>
                        {doc.is_locked && <Lock size={11} />}
                        {DOC_STATUS_TR[doc.status] || doc.status}
                      </span>
                      <span className="badge badge-neutral" style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                        {doc.original_ext.replace('.', '').toUpperCase()} → PDF
                      </span>
                      {doc.can_current_user_act && (
                        <span className="badge badge-warning" style={{ fontWeight: 700 }}>
                          Onay Sırası Sizde
                        </span>
                      )}
                    </div>

                    <h2 className="doc-card-title">{doc.title}</h2>

                    <div className="doc-card-sub">
                      <span>
                        <FileText size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                        {doc.original_filename}
                      </span>
                      <span>
                        Başlatan: <strong>{doc.created_by_name}</strong> ({doc.created_by_department})
                      </span>
                      <span>Oluşturulma: {formatDateTR(doc.created_at)}</span>
                      {activeStep && (
                        <span style={{ color: '#b45309', fontWeight: 600 }}>
                          Bekleyen Aşama: {activeStep.department_name} ({activeStep.approver_name})
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`btn btn-sm ${doc.can_current_user_act ? 'btn-accent' : 'btn-secondary'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/dokuman/${doc.id}`);
                    }}
                  >
                    {doc.can_current_user_act ? 'İncele ve İmzala' : 'Detayı Gör'}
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
