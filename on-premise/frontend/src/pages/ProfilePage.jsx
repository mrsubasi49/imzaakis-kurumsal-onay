import { useState } from 'react';
import { AlertCircle, CheckCircle2, Save, Trash2 } from 'lucide-react';
import { apiRequest, buildSavedSignatureUrl } from '../api';
import SignaturePad from '../components/SignaturePad';

export default function ProfilePage({ user, onUserUpdate }) {
  const [sigState, setSigState] = useState({ ready: false, dataUrl: null, method: 'DRAW', useSaved: false });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [imgKey, setImgKey] = useState(Date.now());

  const handleSave = async () => {
    if (!sigState.dataUrl) {
      setErr('Lütfen önce yeni bir imza çizin, yazın veya yükleyin.');
      return;
    }
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const updated = await apiRequest('/api/auth/signature', {
        method: 'PUT',
        body: JSON.stringify({ signature_data_url: sigState.dataUrl }),
      });
      onUserUpdate?.(updated);
      setImgKey(Date.now());
      setMsg('Varsayılan dijital imzanız profilinize kaydedildi. Bundan sonra tek tıkla kullanabilirsiniz.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const updated = await apiRequest('/api/auth/signature', { method: 'DELETE' });
      onUserUpdate?.(updated);
      setMsg('Kayıtlı imzanız kaldırıldı.');
    } catch (e) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">Kayıtlı Dijital İmzam</h1>
          <p className="page-subtitle">
            {user?.full_name} · {user?.department_name} ({user?.title})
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
        {user?.has_saved_signature && (
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Mevcut Kayıtlı İmza Görseliniz</h2>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={saving}
                onClick={handleDelete}
              >
                <Trash2 size={14} /> Kayıtlı İmzayı Sil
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
                  src={buildSavedSignatureUrl(imgKey)}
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
              {user?.has_saved_signature ? 'Yeni Varsayılan İmza Tanımla' : 'Varsayılan İmza Oluştur'}
            </h2>
          </div>
          <div className="card-body form-grid" style={{ gap: 16 }}>
            <SignaturePad
              defaultName={user?.full_name || ''}
              hasSavedSignature={false}
              allowSaved={false}
              onChange={setSigState}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saving || !sigState.dataUrl}
                onClick={handleSave}
              >
                <Save size={15} /> {saving ? 'Kaydediliyor...' : 'Profilime Kaydet'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
