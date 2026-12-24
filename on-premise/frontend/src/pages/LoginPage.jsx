import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  Globe,
  Lock,
  Mail,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { apiRequest } from '../api';

const ALLOWED_CORPORATE_DOMAINS = ['rmagroup.com', 'ford.com', 'ford.com.tr'];
const ADMIN_EXCEPTION_EMAIL = 'mrsubasi49@gmail.com';
const DOMAIN_ERROR_MESSAGE =
  'Yalnızca @rmagroup.com, @ford.com ve @ford.com.tr kurumsal e-posta adresleriyle giriş yapılabilir.';

function isAllowedCorporateEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm || !norm.includes('@')) return false;
  if (norm === ADMIN_EXCEPTION_EMAIL) return true;
  const parts = norm.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  return ALLOWED_CORPORATE_DOMAINS.includes(parts[1]);
}

export default function LoginPage({ onLoginSuccess }) {
  const [email, setEmail] = useState('kalite@ford.com.tr');
  const [password, setPassword] = useState('Demo123!');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState([]);

  useEffect(() => {
    apiRequest('/api/auth/demo-accounts', { skipAuth: true })
      .then(setDemoAccounts)
      .catch(() => {});
  }, []);

  const performLogin = async (loginEmail, loginPass) => {
    setError('');
    if (!isAllowedCorporateEmail(loginEmail)) {
      setError(DOMAIN_ERROR_MESSAGE);
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email: loginEmail, password: loginPass }),
      });
      onLoginSuccess(data.access_token, data.user);
    } catch (err) {
      setError(err.message || 'Giriş yapılamadı.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    performLogin(email, password);
  };

  const emailDomainInvalid = email.includes('@') && email.trim().length > 4 && !isAllowedCorporateEmail(email);

  return (
    <div className="login-page">
      <section className="login-hero">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 36 }}>
            <div className="brand-mark" style={{ width: 42, height: 42 }}>
              <FileCheck2 size={22} />
            </div>
            <div>
              <div style={{ fontSize: 19, fontWeight: 700, letterSpacing: '-0.02em' }}>İmzaAkış</div>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>RMA Group · Ford · On-Premise</div>
            </div>
          </div>

          <h1>Kurumsal Doküman Onay ve Dijital İmza Platformu</h1>
          <p style={{ color: '#cbd5e1', fontSize: 14.5, maxWidth: 460, margin: 0 }}>
            Word, Excel ve PDF dokümanlarını departmanlar ve harici müşteriler arasında sıralı olarak
            onaylatın; her adımı görsel dijital imza, tarih damgası ve tam denetim iziyle güvence altına alın.
          </p>

          <div
            style={{
              marginTop: 20,
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: 8,
              padding: '10px 14px',
              maxWidth: 460,
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#93c5fd', textTransform: 'uppercase' }}>
              Yetkili Kurumsal Alan Adları
            </div>
            <div className="mono" style={{ fontSize: 12.5, color: '#ffffff', marginTop: 4 }}>
              @rmagroup.com &nbsp;·&nbsp; @ford.com &nbsp;·&nbsp; @ford.com.tr
            </div>
          </div>

          <div className="login-features">
            <div className="login-feature-item">
              <CheckCircle2 size={18} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>Otomatik PDF & İmza Tablosu:</strong> Word (.docx) ve Excel (.xlsx) dosyaları
                standart PDF’e çevrilir, imzalar kaymadan resmi onay sayfasına işlenir.
              </span>
            </div>
            <div className="login-feature-item">
              <Globe size={18} color="#60a5fa" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>Misafir Müşteri Onayı (Magic Link):</strong> Harici müşteriler hesap açmadan
                şifreli ve süreli tek kullanımlık bağlantı üzerinden imzalayabilir.
              </span>
            </div>
            <div className="login-feature-item">
              <Lock size={18} color="#fbbf24" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>SHA-256 Mühürleme & Denetim İzi:</strong> Son imza tamamlandığında final PDF
                kilitlenir ve kim, ne zaman, hangi IP’den onayladı eksiksiz kayıt altına alınır.
              </span>
            </div>
            <div className="login-feature-item">
              <Mail size={18} color="#94a3b8" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>Otomatik E-posta & Simülatör:</strong> Kurumsal SMTP desteği ve lokal testler
                için yerleşik e-posta önizleme kutusu ile sıfır yapılandırmayla çalışır.
              </span>
            </div>
          </div>
        </div>

        <div style={{ fontSize: 12, color: '#64748b', marginTop: 32 }}>
          <ShieldCheck size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          Şirket İçi Sunucu (On-Premise) Sürümü · v1.1
        </div>
      </section>

      <section className="login-form-pane">
        <div className="login-box">
          <div className="card">
            <div className="card-body" style={{ padding: 28 }}>
              <h2 style={{ margin: '0 0 4px', fontSize: 20, color: 'var(--ink-900)' }}>Kurumsal Giriş</h2>
              <p style={{ margin: '0 0 22px', fontSize: 13.5, color: 'var(--ink-500)' }}>
                @rmagroup.com, @ford.com veya @ford.com.tr hesabınızla oturum açın.
              </p>

              {error && (
                <div className="alert alert-error" style={{ marginBottom: 16 }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="form-grid">
                <div className="form-group">
                  <label className="form-label" htmlFor="login-email">
                    Kurumsal E-posta
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    className="form-input"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError('');
                    }}
                    required
                    placeholder="ad.soyad@rmagroup.com"
                    style={emailDomainInvalid ? { borderColor: 'var(--status-danger)' } : undefined}
                  />
                  {emailDomainInvalid && (
                    <div className="form-hint" style={{ color: 'var(--status-danger)' }}>
                      {DOMAIN_ERROR_MESSAGE}
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="login-password">
                    Şifre
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    className="form-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="••••••••"
                  />
                </div>

                <button
                  id="login-submit-btn"
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={loading || emailDomainInvalid}
                  style={{ padding: '11px 16px' }}
                >
                  {loading ? 'Doğrulanıyor...' : 'Oturum Aç'}
                </button>
              </form>

              {demoAccounts.length > 0 && (
                <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--border-light)' }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 6,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-700)' }}>
                      Hızlı Demo Geçişi (Tek Tıkla Giriş)
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--ink-500)' }}>
                      Şifre: Demo123!
                    </span>
                  </div>
                  <div className="demo-accounts-grid">
                    {demoAccounts.map((acct) => (
                      <button
                        key={acct.id}
                        type="button"
                        className="demo-acct-btn"
                        disabled={loading}
                        onClick={() => {
                          setEmail(acct.email);
                          setPassword('Demo123!');
                          performLogin(acct.email, 'Demo123!');
                        }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-900)' }}>
                          {acct.full_name}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--ink-500)' }}>
                          {acct.department_name} {acct.role === 'ADMIN' ? '· Admin' : ''}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
