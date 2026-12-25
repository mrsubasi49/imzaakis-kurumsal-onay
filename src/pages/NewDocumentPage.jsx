import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Building2,
  CheckCircle2,
  FileUp,
  Globe,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api';
import { isAllowedCorporateEmail } from '../firebase';

const FALLBACK_DEPTS = [
  { id: 'pln', name: 'Planlama', code: 'PLN' },
  { id: 'urt', name: 'Üretim', code: 'URT' },
  { id: 'dpo', name: 'Depo', code: 'DPO' },
  { id: 'bkm', name: 'Bakım', code: 'BKM' },
  { id: 'klt', name: 'Kalite', code: 'KLT' },
  { id: 'sta', name: 'Satınalma', code: 'STA' },
  { id: 'gmd', name: 'Genel Müdürlük', code: 'GMD' },
];

export default function NewDocumentPage({ user, profile, departments }) {
  const navigate = useNavigate();
  const activeDepts = departments?.length > 0 ? departments.filter((d) => d.isActive !== false) : FALLBACK_DEPTS;

  const [directory, setDirectory] = useState([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [notifyAll, setNotifyAll] = useState(true);
  const [steps, setSteps] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    apiRequest('/api/users/directory')
      .then((list) => setDirectory(list))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (steps.length === 0) {
      const defDept = activeDepts.find((d) => d.code === 'KLT') || activeDepts[0];
      setSteps([
        {
          uid: crypto.randomUUID(),
          stepType: 'INTERNAL',
          departmentId: defDept?.id || 'klt',
          departmentName: defDept?.name || 'Kalite',
          approverUid: user?.uid || '',
          approverName: profile?.fullName || user?.displayName || '',
          approverTitle: profile?.title || 'Onay Yetkilisi',
          approverEmail: user?.email || '',
        },
      ]);
    }
  }, [user, profile, departments?.length]);

  const addInternalStep = () => {
    const defDept = activeDepts[0] || FALLBACK_DEPTS[0];
    setSteps((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        stepType: 'INTERNAL',
        departmentId: defDept.id,
        departmentName: defDept.name,
        approverUid: user?.uid || '',
        approverName: profile?.fullName || user?.displayName || '',
        approverTitle: 'Birim Yetkilisi',
        approverEmail: user?.email || '',
      },
    ]);
  };

  const addExternalStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        stepType: 'EXTERNAL_CUSTOMER',
        customerCompany: 'RMA Group',
        approverName: 'Muhammed Subaşı',
        approverTitle: 'Müşteri Yetkilisi',
        approverEmail: 'muhammed.subasi@rmagroup.com',
      },
    ]);
  };

  const updateStep = (uid, patch) => {
    setSteps((prev) => prev.map((s) => (s.uid === uid ? { ...s, ...patch } : s)));
  };

  const moveStep = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  };

  const removeStep = (uid) => {
    setSteps((prev) => prev.filter((s) => s.uid !== uid));
  };

  const handleFileSelect = (picked) => {
    if (!picked) return;
    const ext = picked.name.slice(picked.name.lastIndexOf('.')).toLowerCase();
    if (!['.pdf', '.docx', '.xlsx'].includes(ext)) {
      setError('Yalnızca Word (.docx), Excel (.xlsx) ve PDF (.pdf) dosyaları desteklenmektedir.');
      return;
    }
    setError('');
    setFile(picked);
    if (!title.trim()) {
      setTitle(picked.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!user) {
      setError('Yeni onay süreci başlatmak için önce kurumsal hesabınızla (@rmagroup.com, @ford.com veya @ford.com.tr) giriş yapmalısınız.');
      return;
    }
    if (!file) {
      setError('Lütfen onay akışına sokulacak doküman dosyasını seçin.');
      return;
    }
    if (!title.trim()) {
      setError('Lütfen doküman başlığını girin.');
      return;
    }
    if (steps.length === 0) {
      setError('En az bir onay adımı eklemelisiniz.');
      return;
    }
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      if (st.stepType === 'INTERNAL' && !isAllowedCorporateEmail(st.approverEmail)) {
        setError(
          `${i + 1}. adım (Şirket İçi Onay) için yalnızca @rmagroup.com, @ford.com veya @ford.com.tr kurumsal e-posta adresi girilebilir.`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('notifyAllOnComplete', String(notifyAll));
      formData.append('stepsJson', JSON.stringify(steps));

      const created = await apiRequest('/api/documents', {
        method: 'POST',
        body: formData,
      });
      navigate(`/dokuman/${created.id}`);
    } catch (err) {
      setError(err.message || 'Doküman yüklenirken hata oluştu.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 960, margin: '0 auto' }}>
      <div className="page-header">
        <div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ marginBottom: 8, paddingLeft: 0 }}
            onClick={() => navigate('/')}
          >
            <ArrowLeft size={15} /> Takip Paneline Dön
          </button>
          <h1 className="page-title">Yeni Doküman Onay Akışı Başlat</h1>
          <p className="page-subtitle">
            Word, Excel veya PDF dosyanızı yükleyin; otomatik PDF dönüşümü ve sıralı onay zincirini belirleyin.
          </p>
        </div>
      </div>

      {!user && (
        <div className="alert alert-warning" style={{ marginBottom: 18, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span>
            Yeni onay süreci başlatmak için kurumsal hesabınızla (@rmagroup.com, @ford.com, @ford.com.tr) giriş yapmanız gerekir.
          </span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/')}>
            Kurumsal Giriş Ekranına Git
          </button>
        </div>
      )}

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 18 }}>
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="form-grid" style={{ gap: 20 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">1. Doküman Dosyası ve Bilgileri</h2>
            <span className="badge badge-neutral">.PDF · .DOCX · .XLSX</span>
          </div>
          <div className="card-body form-grid">
            <div
              className={`dropzone ${dragOver ? 'drag-over' : ''} ${file ? 'has-file' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleFileSelect(e.dataTransfer.files?.[0]);
              }}
              onClick={() => document.getElementById('doc-file-input')?.click()}
            >
              <input
                id="doc-file-input"
                type="file"
                accept=".pdf,.docx,.xlsx"
                style={{ display: 'none' }}
                onChange={(e) => handleFileSelect(e.target.files?.[0])}
              />
              {file ? (
                <div>
                  <CheckCircle2 size={30} color="var(--status-success)" style={{ marginBottom: 8 }} />
                  <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink-900)' }}>{file.name}</div>
                  <div className="form-hint" style={{ marginTop: 4 }}>
                    {(file.size / 1024).toFixed(1)} KB · Otomatik PDF dönüşümü ve Onay Tablosu eklenecek
                  </div>
                </div>
              ) : (
                <div>
                  <FileUp size={30} color="var(--ink-500)" style={{ marginBottom: 8 }} />
                  <div style={{ fontWeight: 600, fontSize: 14.5, color: 'var(--ink-800)' }}>
                    Dosyayı buraya sürükleyin veya seçmek için tıklayın
                  </div>
                  <div className="form-hint" style={{ marginTop: 4 }}>
                    Word (.docx) ve Excel (.xlsx) dokümanları arka planda otomatik olarak standart PDF’e çevrilir.
                  </div>
                </div>
              )}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="doc-title-input">
                Doküman Başlığı *
              </label>
              <input
                id="doc-title-input"
                type="text"
                className="form-input"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Örn: 2027 Üretim Hattı Bakım Planı ve Bütçe Onayı"
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="doc-desc-input">
                Kısa Açıklama / Onaylayanlara Not (Opsiyonel)
              </label>
              <textarea
                id="doc-desc-input"
                className="form-textarea"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Dokümanın amacı, aciliyeti veya dikkat edilmesi gereken revizyon detayları..."
              />
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title">2. Dinamik Sıralı Onay Akışı</h2>
              <div className="form-hint">
                Sıralama katıdır: önceki adım onaylanmadan bir sonraki birime veya müşteriye geçilmez.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                id="add-internal-step-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={addInternalStep}
              >
                <Plus size={14} /> Departman Ekle
              </button>
              <button
                id="add-external-step-btn"
                type="button"
                className="btn btn-accent btn-sm"
                onClick={addExternalStep}
              >
                <Globe size={14} /> Harici Müşteri Ekle
              </button>
            </div>
          </div>

          <div className="card-body">
            {steps.length === 0 ? (
              <div className="empty-state" style={{ padding: 28 }}>
                Henüz onay adımı eklenmedi. Yukarıdan departman veya harici müşteri adımı ekleyin.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {steps.map((step, index) => (
                  <div
                    key={step.uid}
                    style={{
                      border: '1px solid var(--border-light)',
                      borderRadius: 9,
                      padding: 14,
                      background:
                        step.stepType === 'EXTERNAL_CUSTOMER' ? '#f8fbff' : 'var(--bg-subtle)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 12,
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          className="step-circle"
                          style={{ background: 'var(--ink-900)', color: '#ffffff', width: 24, height: 24 }}
                        >
                          {index + 1}
                        </span>
                        <span style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--ink-900)' }}>
                          {step.stepType === 'EXTERNAL_CUSTOMER' ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <Globe size={14} color="var(--accent-primary)" />
                              Harici Müşteri Onayı (Misafir Magic Link)
                            </span>
                          ) : (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <Building2 size={14} color="var(--ink-700)" />
                              Şirket İçi Departman Onayı
                            </span>
                          )}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Yukarı Taşı"
                          disabled={index === 0}
                          onClick={() => moveStep(index, -1)}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Aşağı Taşı"
                          disabled={index === steps.length - 1}
                          onClick={() => moveStep(index, 1)}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Adımı Kaldır"
                          onClick={() => removeStep(step.uid)}
                          style={{ color: 'var(--status-danger)' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    {step.stepType === 'INTERNAL' ? (
                      <div className="form-grid" style={{ gap: 10 }}>
                        <div className="form-row-2">
                          <div className="form-group">
                            <label className="form-label">Departman / Birim</label>
                            <select
                              className="form-select"
                              value={step.departmentId}
                              onChange={(e) => {
                                const d = activeDepts.find((x) => x.id === e.target.value);
                                updateStep(step.uid, {
                                  departmentId: e.target.value,
                                  departmentName: d?.name || 'Genel',
                                });
                              }}
                            >
                              {activeDepts.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name} ({d.code})
                                </option>
                              ))}
                            </select>
                          </div>

                          {directory.length > 0 && (
                            <div className="form-group">
                              <label className="form-label">Kayıtlı Kullanıcıdan Seç (Opsiyonel)</label>
                              <select
                                className="form-select"
                                value={step.approverUid || ''}
                                onChange={(e) => {
                                  const u = directory.find((x) => x.uid === e.target.value);
                                  if (u) {
                                    updateStep(step.uid, {
                                      approverUid: u.uid,
                                      approverName: u.fullName,
                                      approverTitle: u.title,
                                      approverEmail: u.email,
                                    });
                                  }
                                }}
                              >
                                <option value="">— Manuel E-posta Girin veya Seçin —</option>
                                {directory.map((u) => (
                                  <option key={u.uid} value={u.uid}>
                                    {u.fullName} ({u.email})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>

                        <div className="form-row-2">
                          <div className="form-group">
                            <label className="form-label">Onay Yetkilisi Ad Soyad *</label>
                            <input
                              type="text"
                              className="form-input"
                              required
                              value={step.approverName}
                              onChange={(e) => updateStep(step.uid, { approverName: e.target.value })}
                              placeholder="Ad Soyad"
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label">Kurumsal E-posta Adresi *</label>
                            <input
                              type="email"
                              className="form-input"
                              required
                              value={step.approverEmail}
                              onChange={(e) =>
                                updateStep(step.uid, { approverEmail: e.target.value, approverUid: '' })
                              }
                              placeholder="ad.soyad@rmagroup.com"
                              style={
                                step.approverEmail.includes('@') && !isAllowedCorporateEmail(step.approverEmail)
                                  ? { borderColor: 'var(--status-danger)' }
                                  : undefined
                              }
                            />
                            <div
                              className="form-hint"
                              style={
                                step.approverEmail.includes('@') && !isAllowedCorporateEmail(step.approverEmail)
                                  ? { color: 'var(--status-danger)', fontWeight: 500 }
                                  : undefined
                              }
                            >
                              Şirket içi adımlarda @rmagroup.com, @ford.com veya @ford.com.tr adresi kullanılmalıdır.
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="form-grid" style={{ gap: 10 }}>
                        <div className="form-row-2">
                          <div className="form-group">
                            <label className="form-label">Müşteri Yetkilisi Ad Soyad *</label>
                            <input
                              type="text"
                              className="form-input"
                              required
                              value={step.approverName}
                              onChange={(e) => updateStep(step.uid, { approverName: e.target.value })}
                              placeholder="Örn: Muhammed Subaşı"
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label">Müşteri E-posta Adresi *</label>
                            <input
                              type="email"
                              className="form-input"
                              required
                              value={step.approverEmail}
                              onChange={(e) => updateStep(step.uid, { approverEmail: e.target.value })}
                              placeholder="muhammed.subasi@rmagroup.com"
                            />
                            <div className="form-hint">
                              Harici müşteri adımı tüm e-posta alan adlarına açıktır (Magic Link ile erişim).
                            </div>
                          </div>
                        </div>
                        <div className="form-row-2">
                          <div className="form-group">
                            <label className="form-label">Müşteri Firma Adı</label>
                            <input
                              type="text"
                              className="form-input"
                              value={step.customerCompany}
                              onChange={(e) => updateStep(step.uid, { customerCompany: e.target.value })}
                              placeholder="Örn: RMA Group"
                            />
                          </div>
                          <div className="form-group">
                            <label className="form-label">Unvan</label>
                            <input
                              type="text"
                              className="form-input"
                              value={step.approverTitle}
                              onChange={(e) => updateStep(step.uid, { approverTitle: e.target.value })}
                              placeholder="Örn: Satınalma Müdürü"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid var(--border-light)' }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={notifyAll}
                  onChange={(e) => setNotifyAll(e.target.checked)}
                />
                <span>
                  Tüm imzalar tamamlandığında kilitli final PDF’i başlatan kişiye ek olarak tüm onaylayıcılara
                  da e-posta ile ilet.
                </span>
              </label>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={() => navigate('/')}>
            Vazgeç
          </button>
          <button
            id="submit-new-document-btn"
            type="submit"
            className="btn btn-primary"
            disabled={submitting || !user}
            style={{ padding: '10px 22px' }}
          >
            <Send size={15} />
            {submitting ? 'PDF Hazırlanıyor ve Süreç Başlatılıyor...' : 'Onay Sürecini Başlat'}
          </button>
        </div>
      </form>
    </div>
  );
}
