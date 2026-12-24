import { useEffect, useState } from 'react';
import { AlertCircle, Building2, CheckCircle2, Plus, Users } from 'lucide-react';
import { apiRequest } from '../api';

export default function AdminPage({ departments }) {
  const [subTab, setSubTab] = useState('departments');
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptDesc, setDeptDesc] = useState('');

  const loadUsers = () => {
    apiRequest('/api/admin/users')
      .then(setUsers)
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleCreateDept = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/admin/departments', {
        method: 'POST',
        body: JSON.stringify({ name: deptName, code: deptCode, description: deptDesc }),
      });
      setDeptName('');
      setDeptCode('');
      setDeptDesc('');
      setNotice('Yeni departman başarıyla eklendi.');
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleDept = async (dept) => {
    setError('');
    try {
      await apiRequest(`/api/admin/departments/${dept.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !dept.isActive }),
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleRole = async (u) => {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/users/${u.uid}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: u.role === 'ADMIN' ? 'USER' : 'ADMIN' }),
      });
      setNotice(`${u.fullName} kullanıcısının rolü güncellendi.`);
      loadUsers();
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleUserActive = async (u) => {
    setError('');
    try {
      await apiRequest(`/api/admin/users/${u.uid}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      loadUsers();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Sistem Yönetim Paneli</h1>
          <p className="page-subtitle">
            Departman yapısını ve yetkili kurumsal kullanıcıların (@rmagroup.com, @ford.com, @ford.com.tr) rollerini yönetin.
          </p>
        </div>

        <div className="tab-group">
          <button
            type="button"
            className={`tab-btn ${subTab === 'departments' ? 'active' : ''}`}
            onClick={() => setSubTab('departments')}
          >
            <Building2 size={15} /> Departmanlar ({(departments || []).length})
          </button>
          <button
            type="button"
            className={`tab-btn ${subTab === 'users' ? 'active' : ''}`}
            onClick={() => setSubTab('users')}
          >
            <Users size={15} /> Kullanıcılar ({users.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          <AlertCircle size={16} /> <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="alert alert-success" style={{ marginBottom: 16 }}>
          <CheckCircle2 size={16} /> <span>{notice}</span>
        </div>
      )}

      {subTab === 'departments' ? (
        <div className="form-grid" style={{ gap: 20 }}>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                <Plus size={16} /> Yeni Departman Ekle
              </h2>
            </div>
            <div className="card-body">
              <form onSubmit={handleCreateDept} className="form-grid">
                <div className="form-row-2">
                  <div className="form-group">
                    <label className="form-label">Departman Adı *</label>
                    <input
                      type="text"
                      className="form-input"
                      required
                      value={deptName}
                      onChange={(e) => setDeptName(e.target.value)}
                      placeholder="Örn: Ar-Ge ve Tasarım"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Kısa Kod *</label>
                    <input
                      type="text"
                      className="form-input"
                      required
                      maxLength={12}
                      value={deptCode}
                      onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
                      placeholder="Örn: ARGE"
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Açıklama</label>
                  <input
                    type="text"
                    className="form-input"
                    value={deptDesc}
                    onChange={(e) => setDeptDesc(e.target.value)}
                    placeholder="Birimin görev kapsamı..."
                  />
                </div>
                <div>
                  <button type="submit" className="btn btn-primary">
                    <Plus size={15} /> Departmanı Kaydet
                  </button>
                </div>
              </form>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Kurumsal Departman Listesi</h2>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kod</th>
                    <th>Departman Adı</th>
                    <th>Açıklama</th>
                    <th>Durum</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {(departments || []).map((d) => (
                    <tr key={d.id}>
                      <td>
                        <span className="doc-code-tag">{d.code}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{d.name}</td>
                      <td style={{ color: 'var(--ink-600)' }}>{d.description || '—'}</td>
                      <td>
                        <span className={`badge ${d.isActive ? 'badge-success' : 'badge-danger'}`}>
                          {d.isActive ? 'Aktif' : 'Pasif'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => toggleDept(d)}
                        >
                          {d.isActive ? 'Pasife Al' : 'Aktifleştir'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">Kayıtlı Kullanıcılar</h2>
          </div>
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Ad Soyad</th>
                  <th>E-posta</th>
                  <th>Departman & Unvan</th>
                  <th>Rol</th>
                  <th>Durum</th>
                  <th>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.uid}>
                    <td style={{ fontWeight: 600 }}>{u.fullName}</td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {u.email}
                    </td>
                    <td>
                      <div>{u.departmentName || '—'}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-500)' }}>{u.title}</div>
                    </td>
                    <td>
                      <span className={`badge ${u.role === 'ADMIN' ? 'badge-info' : 'badge-neutral'}`}>
                        {u.role === 'ADMIN' ? 'Admin' : 'Kullanıcı'}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${u.isActive ? 'badge-success' : 'badge-danger'}`}>
                        {u.isActive ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleRole(u)}>
                        {u.role === 'ADMIN' ? 'Kullanıcı Yap' : 'Admin Yap'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => toggleUserActive(u)}
                      >
                        {u.isActive ? 'Pasife Al' : 'Aktifleştir'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
