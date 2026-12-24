import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  FileCheck2,
  FilePlus2,
  LayoutDashboard,
  Mail,
  Menu,
  PenTool,
  Shield,
  LogOut,
  X,
} from 'lucide-react';

function getInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export default function Layout({ user, stats, onLogout, children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const go = (path) => {
    setDrawerOpen(false);
    navigate(path);
  };

  const navItems = [
    {
      path: '/',
      label: 'Takip Paneli',
      icon: LayoutDashboard,
      badge: stats?.pending_my_approval > 0 ? stats.pending_my_approval : null,
      urgent: true,
    },
    {
      path: '/epostalar',
      label: 'E-posta Bildirimleri',
      icon: Mail,
      badge: stats?.simulated_emails_count ?? null,
      urgent: false,
    },
    {
      path: '/profil',
      label: 'Kayıtlı İmzam',
      icon: PenTool,
    },
  ];

  if (user?.role === 'ADMIN') {
    navItems.push({
      path: '/yonetim',
      label: 'Yönetim Paneli',
      icon: Shield,
    });
  }

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
      />

      <aside className={`sidebar ${drawerOpen ? 'open' : ''}`} aria-label="Ana menü">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <FileCheck2 size={20} />
          </div>
          <div>
            <div className="brand-title">İmzaAkış</div>
            <div className="brand-sub">Kurumsal Onay Sistemi</div>
          </div>
          <button
            type="button"
            className="mobile-menu-btn"
            style={{ marginLeft: 'auto', color: '#cbd5e1', borderColor: 'rgba(255,255,255,0.18)' }}
            onClick={() => setDrawerOpen(false)}
            aria-label="Menüyü kapat"
          >
            <X size={16} />
          </button>
        </div>

        <div className="sidebar-cta">
          <button
            id="nav-new-document-btn"
            type="button"
            className="btn btn-accent btn-block"
            onClick={() => go('/yeni')}
          >
            <FilePlus2 size={16} />
            Yeni Onay Akışı Başlat
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">Çalışma Alanı</div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.path === '/'
                ? location.pathname === '/' || location.pathname.startsWith('/dokuman/')
                : location.pathname.startsWith(item.path);
            return (
              <button
                key={item.path}
                type="button"
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => go(item.path)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
                {item.badge !== null && item.badge !== undefined && (
                  <span className={`nav-badge ${item.urgent ? 'urgent' : ''}`}>{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-pill">
            <div className="avatar-circle">{getInitials(user?.full_name)}</div>
            <div className="user-pill-info">
              <div className="user-pill-name">{user?.full_name}</div>
              <div className="user-pill-dept">
                {user?.department_name || 'Genel'} · {user?.role === 'ADMIN' ? 'Yönetici' : user?.title}
              </div>
            </div>
          </div>
          <button
            id="logout-btn"
            type="button"
            className="btn btn-ghost-dark btn-sm btn-block"
            onClick={onLogout}
          >
            <LogOut size={14} />
            Güvenli Çıkış
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label="Menüyü aç"
            >
              <Menu size={18} />
            </button>
            <span style={{ fontWeight: 600, color: 'var(--ink-800)', fontSize: 13.5 }}>
              Anadolu Endüstri A.Ş.
            </span>
            <span className="badge badge-neutral" style={{ fontSize: 11 }}>
              On-Premise Kurumsal Portal
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {stats?.pending_my_approval > 0 && (
              <button
                type="button"
                className="badge badge-warning"
                style={{ cursor: 'pointer' }}
                onClick={() => go('/')}
              >
                {stats.pending_my_approval} doküman onayınızı bekliyor
              </button>
            )}
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
