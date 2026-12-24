import { useEffect, useState } from 'react';
import { AlertCircle, Building2, CheckCircle2, Plus, Users } from 'lucide-react';
import { apiRequest } from '../api';

export default function AdminPage() {
  const [subTab, setSubTab] = useState('users');
  const [departments, setDepartments] = useState([]);
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // New department form
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptDesc, setDeptDesc] = useState('');

  // New user form
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('Demo123!');
  const [uTitle, setUTitle] = useState('');
  const [uRole, setURole] = useState('USER');
  const [uDeptId, setUDeptId] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [dList, uList] = await Promise.all([
        apiRequest('/api/departments?include_inactive=true'),
        apiRequest('/api/admin/users'),
      ]);
      setDepartments(dList);
      setUsers(uList);
      if (!uDeptId && dList.length > 0) setUDeptId(String(dList[0].id));
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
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
      setNotice('Yeni departman başarıyla oluşturuldu.');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleDeptActive = async (dept) => {
    try {
      await apiRequest(`/api/admin/departments/${dept.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !dept.is_active }),
      });
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          full_name: uName,
          email: uEmail,
          password: uPass,
          title: uTitle || 'Uzman',
          role: uRole,
          department_id: uDeptId ? Number(uDeptId) : null,
        }),
      });
      setUName('');
      setUEmail('');
      setUTitle('');
      setNotice('Yeni şirket kullanıcısı başarıyla eklendi.');
      loadAll();
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleUserActive = async (u) => {
    setError('');
    try {
      await apiRequest(`/api/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !u.is_active }),
      });
      loadAll();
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
            Kurumsal departman yapısını ve şirket kullanıcılarının yetkilerini yönetin.
          </p>
        </div>

        <div className="tab-group">
          <button
            type="button"
            className={`tab-btn ${subTab === 'users' ? 'active' : ''}`}
            onClick={() => setSubTab('users')}
          >
            <Users size={15} /> Kullanıcılar ({users.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${subTab === 'departments' ? 'active' : ''}`}
            onClick={() => setSubTab('departments')}
          >
            <Building2 size={15} /> Departmanlar ({departments.length})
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

      {subTab === 'users' ? (
        <div className="form-grid" style={{ gap: 20 }}>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                <Plus size={16} /> Yeni Şirket Kullanıcısı Ekle
              </h2>
            </div>
            <div className="card-body">
              <form onSubmit={handleCreateUser} className="form-grid">
                <div className="form-row-2">
                  <div className="form-group">
                    <label className="form-label">Ad Soyad *</label>
                    <input
                      type="text"
                      className="form-input"
                      required
                      value={uName}
                      onChange={(e) => setUName(e.target.value)}
                      placeholder="Örn: Deniz Aydın"
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Kurumsal E-posta *</label>
                    <input
                      type="email"
                      className="form-input"
                      required
                      value={uEmail}
                      onChange={(e) => setUEmail(e.target.value)}
                      placeholder="deniz.aydin@rmagroup.com"
                    />
                    <div className="form-hint">@rmagroup.com, @ford.com veya @ford.com.tr</div>
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="form-group">
                    <label className="form-label">Departman</label>
                    <select
                      className="form-select"
                      value={uDeptId}
                      onChange={(e) => setUDeptId(e.target.value)}
                    >
                      {departments
                        .filter((d) => d.is_active)
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.code})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Unvan</label>
                    <input
                      type="text"
                      className="form-input"
                      value={uTitle}
                      onChange={(e) => setUTitle(e.target.value)}
                      placeholder="Örn: Kalite Mühendisi"
                    />
                  </div>
                </div>
                <div className="form-row-2">
                  <div className="form-group">
                    <label className="form-label">Sistem Rolü</label>
                    <select className="form-select" value={uRole} onChange={(e) => setURole(e.target.value)}>
                      <option value="USER">Şirket Kullanıcısı</option>
                      <option value="ADMIN">Sistem Yöneticisi (Admin)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Başlangıç Şifresi *</label>
                    <input
                      type="text"
                      className="form-input"
                      required
                      minLength={6}
                      value={uPass}
                      onChange={(e) => setUPass(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <button type="submit" className="btn btn-primary">
                    <Plus size={15} /> Kullanıcıyı Kaydet
                  </button>
                </div>
              </form>
            </div>
          </div>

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
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600 }}>{u.full_name}</td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {u.email}
                      </td>
                      <td>
                        <div>{u.department_name || '—'}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-500)' }}>{u.title}</div>
                      </td>
                      <td>
                        <span className={`badge ${u.role === 'ADMIN' ? 'badge-info' : 'badge-neutral'}`}>
                          {u.role === 'ADMIN' ? 'Admin' : 'Kullanıcı'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${u.is_active ? 'badge-success' : 'badge-danger'}`}>
                          {u.is_active ? 'Aktif' : 'Pasif'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => toggleUserActive(u)}
                        >
                          {u.is_active ? 'Pasife Al' : 'Aktifleştir'}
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
                  {departments.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <span className="doc-code-tag">{d.code}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{d.name}</td>
                      <td style={{ color: 'var(--ink-600)' }}>{d.description || '—'}</td>
                      <td>
                        <span className={`badge ${d.is_active ? 'badge-success' : 'badge-danger'}`}>
                          {d.is_active ? 'Aktif' : 'Pasif'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => toggleDeptActive(d)}
                        >
                          {d.is_active ? 'Pasife Al' : 'Aktifleştir'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
