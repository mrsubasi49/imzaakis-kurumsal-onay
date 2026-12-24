import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  FileText,
  FolderOpen,
  Globe,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  MailCheck,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { DOC_STATUS_TR, formatDateTR } from '../api';
import { HorizontalStepper } from '../components/Stepper';
import { DOMAIN_ERROR_MESSAGE, isAllowedCorporateEmail } from '../firebase';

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
  unverifiedUser,
  profile,
  documents,
  docsLoading,
  stats,
  authError,
  authNotice,
  showOpenInBrowser,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailRegister,
  onPasswordReset,
  onResendVerification,
  onCheckVerification,
  onSignOut,
  authLoading,
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');

  // Corporate login / registration form state
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register'
  const [fullName, setFullName] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [localError, setLocalError] = useState('');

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

  const emailHasAt = emailInput.includes('@');
  const emailDomainInvalid = emailHasAt && emailInput.trim().length > 4 && !isAllowedCorporateEmail(emailInput);

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setLocalError('');
    const norm = emailInput.trim().toLowerCase();
    if (!isAllowedCorporateEmail(norm)) {
      setLocalError(DOMAIN_ERROR_MESSAGE);
      return;
    }
    if (passwordInput.length < 6) {
      setLocalError('Şifreniz en az 6 karakter uzunluğunda olmalıdır.');
      return;
    }
    if (authMode === 'register') {
      if (fullName.trim().length < 2) {
        setLocalError('Lütfen adınızı ve soyadınızı girin.');
        return;
      }
      await onEmailRegister(fullName.trim(), norm, passwordInput);
    } else {
      await onEmailSignIn(norm, passwordInput);
    }
  };

  const handleResetClick = async () => {
    setLocalError('');
    const norm = emailInput.trim().toLowerCase();
    if (!norm || !isAllowedCorporateEmail(norm)) {
      setLocalError('Şifre sıfırlamak için önce geçerli kurumsal e-posta adresinizi (@rmagroup.com, @ford.com veya @ford.com.tr) girin.');
      return;
    }
    await onPasswordReset(norm);
  };

  // Waiting for corporate email verification
  if (!user && unverifiedUser) {
    return (
      <div style={{ maxWidth: 640, margin: '24px auto 0' }}>
        <div className="card" style={{ overflow: 'hidden' }}>
          <div style={{ background: 'var(--ink-900)', color: '#ffffff', padding: '24px 28px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="brand-mark" style={{ width: 40, height: 40 }}>
                <MailCheck size={20} />
              </div>
              <div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>Kurumsal E-posta Doğrulaması Bekleniyor</div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>RMA Group · Ford Kurumsal Onay Portalı</div>
              </div>
            </div>
          </div>

          <div className="card-body" style={{ padding: 28 }}>
            <p style={{ margin: '0 0 14px', fontSize: 14, color: 'var(--ink-700)', lineHeight: 1.6 }}>
              <strong className="mono">{unverifiedUser.email}</strong> adresine bir doğrulama bağlantısı gönderildi.
              Güvenlik gereği onay süreçlerine erişmeden önce kurumsal e-posta kutunuzdaki bağlantıya tıklayarak
              hesabınızı doğrulamanız gerekmektedir.
            </p>

            {authNotice && (
              <div className="alert alert-success" style={{ marginBottom: 14 }}>
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span>{authNotice}</span>
              </div>
            )}
            {authError && (
              <div className="alert alert-warning" style={{ marginBottom: 14 }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{authError}</span>
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 18 }}>
              <button
                id="check-verification-btn"
                type="button"
                className="btn btn-primary"
                disabled={authLoading}
                onClick={onCheckVerification}
              >
                <RefreshCw size={15} />
                {authLoading ? 'Kontrol Ediliyor...' : 'Doğruladım, Devam Et'}
              </button>
              <button
                id="resend-verification-btn"
                type="button"
                className="btn btn-secondary"
                disabled={authLoading}
                onClick={onResendVerification}
              >
                <Send size={15} />
                Doğrulama E-postasını Tekrar Gönder
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={authLoading}
                onClick={onSignOut}
              >
                <LogOut size={15} />
                Çıkış Yap / Farklı Hesap
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Corporate Sign-In & Portal Overview (no unauth Firestore reads)
  if (!user) {
    const displayedError = localError || authError;
    return (
      <div style={{ maxWidth: 1040, margin: '10px auto 0' }}>
        <div
          className="card"
          style={{
            overflow: 'hidden',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          }}
        >
          {/* Left brand & corporate domain policy panel */}
          <div
            style={{
              background: 'var(--ink-900)',
              color: '#ffffff',
              padding: '34px 30px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 24,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
                <div className="brand-mark" style={{ width: 42, height: 42 }}>
                  <FileCheck2 size={22} />
                </div>
                <div>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>İmzaAkış</div>
                  <div style={{ fontSize: 12, color: '#94a3b8' }}>RMA Group · Ford Kurumsal Onay Portalı</div>
                </div>
              </div>

              <h1 style={{ margin: '0 0 12px', fontSize: 25, lineHeight: 1.25, letterSpacing: '-0.02em' }}>
                Kurumsal Doküman Onay ve Dijital İmza Platformu
              </h1>
              <p style={{ margin: '0 0 22px', color: '#cbd5e1', fontSize: 13.5, lineHeight: 1.6 }}>
                Word (.docx), Excel (.xlsx) ve PDF dokümanlarını departmanlarınız ve harici müşterileriniz
                arasında sıralı olarak onaylatın; her aşamayı dijital imza, tarih damgası ve SHA-256
                mührüyle güvence altına alın.
              </p>

              <div
                style={{
                  background: 'rgba(255,255,255,0.07)',
                  border: '1px solid rgba(255,255,255,0.14)',
                  borderRadius: 8,
                  padding: '12px 14px',
                  marginBottom: 22,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: '#93c5fd',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    marginBottom: 6,
                  }}
                >
                  <ShieldCheck size={14} /> Yetkili Kurumsal Alan Adları
                </div>
                <div className="mono" style={{ fontSize: 12.5, color: '#f8fafc', fontWeight: 600 }}>
                  @rmagroup.com &nbsp;·&nbsp; @ford.com &nbsp;·&nbsp; @ford.com.tr
                </div>
                <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 4 }}>
                  Harici müşteriler kayıt olmadan yalnızca kendilerine özel şifreli Magic Link ile imza atar.
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <CheckCircle2 size={16} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                    <strong style={{ color: '#ffffff' }}>Otomatik PDF & İmza Tablosu:</strong> Word/Excel
                    dosyaları otomatik PDF’e çevrilir ve resmi imza tablosu eklenir.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <Globe size={16} color="#60a5fa" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                    <strong style={{ color: '#ffffff' }}>Harici Müşteri Magic Link:</strong> Süreli ve tek
                    kullanımlık güvenli bağlantıyla sıfır hesaplı müşteri onayı.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <Lock size={16} color="#fbbf24" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div style={{ fontSize: 12.5, color: '#cbd5e1' }}>
                    <strong style={{ color: '#ffffff' }}>Kilitli Final PDF & Denetim İzi:</strong> Son imzada
                    SHA-256 mühürlü değiştirilemez final doküman.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right corporate login / registration form */}
          <div style={{ padding: '32px 30px', background: 'var(--bg-surface)' }}>
            <div className="tab-group" style={{ width: '100%', marginBottom: 20 }}>
              <button
                id="auth-tab-login"
                type="button"
                className={`tab-btn ${authMode === 'login' ? 'active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => {
                  setAuthMode('login');
                  setLocalError('');
                }}
              >
                <LogIn size={14} /> Kurumsal Giriş
              </button>
              <button
                id="auth-tab-register"
                type="button"
                className={`tab-btn ${authMode === 'register' ? 'active' : ''}`}
                style={{ flex: 1, justifyContent: 'center' }}
                onClick={() => {
                  setAuthMode('register');
                  setLocalError('');
                }}
              >
                <UserPlus size={14} /> İlk Kez Kayıt Ol
              </button>
            </div>

            <h2 style={{ margin: '0 0 4px', fontSize: 19, color: 'var(--ink-900)' }}>
              {authMode === 'login' ? 'Kurumsal Hesabınızla Giriş Yapın' : 'Kurumsal Hesap Oluşturun'}
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--ink-500)' }}>
              {authMode === 'login'
                ? 'Onay bekleyen dokümanlarınıza ve süreçlerinize erişin.'
                : 'Şirket e-posta adresinizle kayıt olun; doğrulama bağlantısı adresinize iletilir.'}
            </p>

            {authNotice && (
              <div className="alert alert-success" style={{ marginBottom: 14 }}>
                <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{authNotice}</span>
              </div>
            )}
            {displayedError && (
              <div className="alert alert-error" style={{ marginBottom: 14 }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{displayedError}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="form-grid" style={{ gap: 14 }}>
              {authMode === 'register' && (
                <div className="form-group">
                  <label className="form-label" htmlFor="auth-fullname-input">
                    Ad Soyad *
                  </label>
                  <input
                    id="auth-fullname-input"
                    type="text"
                    className="form-input"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Örn: Ahmet Yılmaz"
                  />
                </div>
              )}

              <div className="form-group">
                <label className="form-label" htmlFor="auth-email-input">
                  Kurumsal E-posta Adresi *
                </label>
                <input
                  id="auth-email-input"
                  type="email"
                  className="form-input"
                  required
                  autoComplete="email"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setLocalError('');
                  }}
                  placeholder="ad.soyad@rmagroup.com"
                  style={emailDomainInvalid ? { borderColor: 'var(--status-danger)' } : undefined}
                />
                {emailDomainInvalid ? (
                  <div className="form-hint" style={{ color: 'var(--status-danger)', fontWeight: 500 }}>
                    Yalnızca @rmagroup.com, @ford.com ve @ford.com.tr adresleri kabul edilir.
                  </div>
                ) : (
                  <div className="form-hint">İzin verilenler: @rmagroup.com, @ford.com, @ford.com.tr</div>
                )}
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label" htmlFor="auth-password-input" style={{ marginBottom: 0 }}>
                    Şifre *
                  </label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 4px', fontSize: 12, color: 'var(--accent-primary)' }}
                      disabled={authLoading}
                      onClick={handleResetClick}
                    >
                      <KeyRound size={12} /> Şifremi Unuttum
                    </button>
                  )}
                </div>
                <input
                  id="auth-password-input"
                  type="password"
                  className="form-input"
                  required
                  minLength={6}
                  autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="En az 6 karakter"
                />
              </div>

              <button
                id="corporate-email-submit-btn"
                type="submit"
                className="btn btn-primary btn-block"
                disabled={authLoading || emailDomainInvalid}
                style={{ padding: '11px 18px', fontSize: 14, marginTop: 2 }}
              >
                {authMode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
                {authLoading
                  ? 'İşleniyor...'
                  : authMode === 'login'
                  ? 'Kurumsal Hesapla Giriş Yap'
                  : 'Kayıt Ol ve Doğrulama Gönder'}
              </button>
            </form>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                margin: '20px 0 16px',
                color: 'var(--ink-400)',
                fontSize: 12,
              }}
            >
              <div style={{ flex: 1, height: 1, background: 'var(--border-light)' }} />
              <span>veya</span>
              <div style={{ flex: 1, height: 1, background: 'var(--border-light)' }} />
            </div>

            <button
              id="hero-google-signin-btn"
              type="button"
              className="btn btn-secondary btn-block"
              disabled={authLoading}
              onClick={onGoogleSignIn}
              style={{ padding: '10px 16px' }}
            >
              <LogIn size={15} />
              {authLoading ? 'Bağlanıyor...' : 'Google ile Giriş Yap (Kurumsal / Yönetici)'}
            </button>

            {showOpenInBrowser && (
              <div style={{ marginTop: 12, textAlign: 'center' }}>
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm"
                >
                  <ExternalLink size={14} /> Open in Browser to Sign In (Yeni Sekmede Aç)
                </a>
              </div>
            )}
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
