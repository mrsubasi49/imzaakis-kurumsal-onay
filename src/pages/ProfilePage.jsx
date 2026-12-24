import { useState } from 'react';
import { doc as fsDoc, updateDoc } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, Save, Trash2 } from 'lucide-react';
import SignaturePad from '../components/SignaturePad';
import { db, handleFirestoreError, OperationType } from '../firebase';

export default function ProfilePage({ user, profile, departments }) {
  const [fullName, setFullName] = useState(profile?.fullName || user?.displayName || '');
  const [title, setTitle] = useState(profile?.title || '');
  const [deptId, setDeptId] = useState(profile?.departmentId || 'klt');
  const [sigState, setSigState] = useState({ ready: false, dataUrl: null, method: 'DRAW', useSaved: false });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  if (!user) {
    return (
      <div className="card">
        <div className="empty-state">Profil ve kayıtlı imza ayarlarınız için kurumsal hesabınızla giriş yapın.</div>
      </div>
    );
  }

  const activeDepts = (departments || []).filter((d) => d.isActive !== false);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const chosenDept = activeDepts.find((d) => d.id === deptId);
      await updateDoc(fsDoc(db, 'users', user.uid), {
        fullName: fullName.trim() || user.displayName || 'Kullanıcı',
        title: title.trim() || 'Uzman',
        departmentId: deptId,
        departmentName: chosenDept?.name || profile?.departmentName || 'Genel',
        updatedAt: new Date().toISOString(),
      });
      setMsg('Profil bilgileriniz güncellendi.');
    } catch (error) {
      setErr('Profil güncellenirken hata oluştu.');
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      } catch {}
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSig = async () => {
    if (!sigState.dataUrl) {
      setErr('Lütfen önce yeni bir imza çizin, yazın veya yükleyin.');
      return;
    }
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await updateDoc(fsDoc(db, 'users', user.uid), {
        savedSignatureDataUrl: sigState.dataUrl,
        updatedAt: new Date().toISOString(),
      });
      setMsg('Varsayılan dijital imzanız profilinize kaydedildi.');
    } catch (error) {
      setErr('İmza kaydedilemedi.');
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      } catch {}
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSig = async () => {
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      await updateDoc(fsDoc(db, 'users', user.uid), {
        savedSignatureDataUrl: '',
        updatedAt: new Date().toISOString(),
      });
      setMsg('Kayıtlı imzanız kaldırıldı.');
    } catch (error) {
      setErr('İmza silinemedi.');
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
      } catch {}
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Profil ve Kayıtlı Dijital İmzam</h1>
          <p className="page-subtitle">
            {user.email} · {profile?.role === 'ADMIN' ? 'Yönetici' : 'Şirket Kullanıcısı'}
          </p>
        </div>
      </div>

      {err && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          <AlertCircle size={16} /> <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="alert alert-success" style={{ marginBottom: 16 }}>
          <CheckCircle2 size={16} /> <span>{msg}</span>
        </div>
      )}

      <div className="form-grid" style={{ gap: 20 }}>
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Kurumsal Profil Bilgileri</h2>
          </div>
          <div className="card-body">
            <form onSubmit={handleSaveProfile} className="form-grid">
              <div className="form-row-2">
                <div className="form-group">
                  <label className="form-label">Ad Soyad</label>
                  <input
                    type="text"
                    className="form-input"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Unvan</label>
                  <input
                    type="text"
                    className="form-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Örn: Kalite Güvence Müdürü"
                  />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Departman</label>
                <select className="form-select" value={deptId} onChange={(e) => setDeptId(e.target.value)}>
                  {activeDepts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Save size={15} /> Bilgileri Güncelle
                </button>
              </div>
            </form>
          </div>
        </div>

        {profile?.savedSignatureDataUrl && (
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Mevcut Kayıtlı İmza Görseliniz</h2>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={saving}
                onClick={handleDeleteSig}
              >
                <Trash2 size={14} /> Kaldır
              </button>
            </div>
            <div className="card-body" style={{ textAlign: 'center', background: 'var(--bg-subtle)' }}>
              <div
                style={{
                  display: 'inline-block',
                  background: '#ffffff',
                  border: '1px solid var(--border-light)',
                  borderRadius: 8,
                  padding: '16px 28px',
                }}
              >
                <img
                  src={profile.savedSignatureDataUrl}
                  alt="Kayıtlı Dijital İmzanız"
                  style={{ maxHeight: 96, maxWidth: '100%', objectFit: 'contain' }}
                />
              </div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              {profile?.savedSignatureDataUrl ? 'Yeni Varsayılan İmza Tanımla' : 'Varsayılan İmza Oluştur'}
            </h2>
          </div>
          <div className="card-body form-grid" style={{ gap: 16 }}>
            <SignaturePad
              defaultName={fullName || user.displayName || ''}
              savedSignatureDataUrl=""
              allowSaved={false}
              onChange={setSigState}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || !sigState.dataUrl}
                onClick={handleSaveSig}
              >
                <Save size={15} /> {saving ? 'Kaydediliyor...' : 'İmzayı Profilime Kaydet'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
