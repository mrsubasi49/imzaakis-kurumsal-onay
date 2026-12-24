import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Building2,
  FileUp,
  Globe,
  Plus,
  Send,
  Trash2,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest } from '../api';

export default function NewDocumentPage({ onRefreshStats }) {
  const navigate = useNavigate();
  const [departments, setDepartments] = useState([]);
  const [users, setUsers] = useState([]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [notifyAll, setNotifyAll] = useState(true);

  const [steps, setSteps] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      apiRequest('/api/departments'),
      apiRequest('/api/users/directory'),
    ])
      .then(([depts, dirUsers]) => {
        setDepartments(depts);
        setUsers(dirUsers);
        // Pre-populate 1 internal step for quick usability
        if (depts.length > 0 && dirUsers.length > 0) {
          const defaultDept = depts.find((d) => d.code === 'KLT') || depts[0];
          const matchUser = dirUsers.find((u) => u.department_id === defaultDept.id) || dirUsers[0];
          setSteps([
            {
              uid: crypto.randomUUID(),
              step_type: 'INTERNAL',
              department_id: defaultDept.id,
              approver_user_id: matchUser.id,
            },
          ]);
        }
      })
      .catch((err) => setError(err.message));
  }, []);

  const addInternalStep = () => {
    const defaultDept = departments[0];
    const matchUser =
      users.find((u) => u.department_id === defaultDept?.id) || users[0];
    setSteps((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        step_type: 'INTERNAL',
        department_id: defaultDept?.id || '',
        approver_user_id: matchUser?.id || '',
      },
    ]);
  };

  const addExternalStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        uid: crypto.randomUUID(),
        step_type: 'EXTERNAL_CUSTOMER',
        customer_name: '',
        customer_company: '',
        customer_title: 'Müşteri Yetkilisi',
        customer_email: '',
      },
    ]);
  };

  const updateStep = (uid, patch) => {
    setSteps((prev) => prev.map((s) => (s.uid === uid ? { ...s, ...patch } : s)));
  };

  const handleDeptChange = (uid, deptIdStr) => {
    const deptId = Number(deptIdStr);
    const deptUsers = users.filter((u) => u.department_id === deptId);
    updateStep(uid, {
      department_id: deptId,
      approver_user_id: deptUsers[0]?.id || users[0]?.id || '',
    });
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
      const cleanName = picked.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      setTitle(cleanName);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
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

    const payloadSteps = steps.map((s) =>
      s.step_type === 'EXTERNAL_CUSTOMER'
        ? {
            step_type: 'EXTERNAL_CUSTOMER',
            customer_name: s.customer_name,
            customer_company: s.customer_company,
            customer_title: s.customer_title,
            customer_email: s.customer_email,
          }
        : {
            step_type: 'INTERNAL',
            department_id: Number(s.department_id) || null,
            approver_user_id: Number(s.approver_user_id),
          }
    );

    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', title.trim());
    formData.append('description', description.trim());
    formData.append('notify_all_on_complete', String(notifyAll));
    formData.append('steps_json', JSON.stringify(payloadSteps));

    setSubmitting(true);
    try {
      const created = await apiRequest('/api/documents', {
        method: 'POST',
        body: formData,
      });
      onRefreshStats?.();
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

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 18 }}>
          <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="form-grid" style={{ gap: 20 }}>
        {/* 1. File Upload & Document Metadata */}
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

        {/* 2. Dynamic Sequential Approval Workflow Builder */}
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="card-title">2. Dinamik Sıralı Onay Akışı</h2>
              <div className="form-hint">
                Sıralama katıdır: önceki adım onaylanmadan bir sonraki birime veya müşteriye bildirim gitmez.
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
                Henüz onay adımı eklenmedi. Yukarıdan şirket içi departman veya harici müşteri adımı ekleyin.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {steps.map((step, index) => {
                  const deptUsers =
                    step.step_type === 'INTERNAL'
                      ? users.filter((u) => u.department_id === Number(step.department_id))
                      : [];
                  const selectableUsers = deptUsers.length > 0 ? deptUsers : users;

                  return (
                    <div
                      key={step.uid}
                      style={{
                        border: '1px solid var(--border-light)',
                        borderRadius: 9,
                        padding: 14,
                        background:
                          step.step_type === 'EXTERNAL_CUSTOMER' ? '#f8fbff' : 'var(--bg-subtle)',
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
                            {step.step_type === 'EXTERNAL_CUSTOMER' ? (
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

                      {step.step_type === 'INTERNAL' ? (
                        <div className="form-row-2">
                          <div className="form-group">
                            <label className="form-label">Departman / Birim</label>
                            <select
                              className="form-select"
                              value={step.department_id}
                              onChange={(e) => handleDeptChange(step.uid, e.target.value)}
                            >
                              {departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.name} ({d.code})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="form-group">
                            <label className="form-label">Onay Yetkilisi</label>
                            <select
                              className="form-select"
                              value={step.approver_user_id}
                              onChange={(e) =>
                                updateStep(step.uid, { approver_user_id: Number(e.target.value) })
                              }
                            >
                              {selectableUsers.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.full_name} — {u.title}
                                </option>
                              ))}
                            </select>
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
                                value={step.customer_name}
                                onChange={(e) =>
                                  updateStep(step.uid, { customer_name: e.target.value })
                                }
                                placeholder="Örn: Murat Kaya"
                              />
                            </div>
                            <div className="form-group">
                              <label className="form-label">Müşteri E-posta Adresi *</label>
                              <input
                                type="email"
                                className="form-input"
                                required
                                value={step.customer_email}
                                onChange={(e) =>
                                  updateStep(step.uid, { customer_email: e.target.value })
                                }
                                placeholder="yetkili@musterifirma.com.tr"
                              />
                            </div>
                          </div>
                          <div className="form-row-2">
                            <div className="form-group">
                              <label className="form-label">Müşteri Firma Adı</label>
                              <input
                                type="text"
                                className="form-input"
                                value={step.customer_company}
                                onChange={(e) =>
                                  updateStep(step.uid, { customer_company: e.target.value })
                                }
                                placeholder="Örn: Yıldız Otomotiv A.Ş."
                              />
                            </div>
                            <div className="form-group">
                              <label className="form-label">Unvan</label>
                              <input
                                type="text"
                                className="form-input"
                                value={step.customer_title}
                                onChange={(e) =>
                                  updateStep(step.uid, { customer_title: e.target.value })
                                }
                                placeholder="Örn: Satınalma Müdürü"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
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
            disabled={submitting}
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
