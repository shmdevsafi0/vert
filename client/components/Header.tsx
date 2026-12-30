import { useEffect, useState } from 'react';
import { LogOut, Menu } from 'lucide-react';
import { Link } from 'react-router-dom';
import { logoutChef, getCurrentChef } from '../lib/authService';
import { getCurrentAccessMode } from '../lib/sessionStore';

interface HeaderProps { onMenuClick: () => void; }

export default function Header({ onMenuClick }: HeaderProps) {
  const [displayName, setDisplayName] = useState('القائد');
  const [chefRole, setChefRole] = useState<string | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    Promise.all([getCurrentChef(), getCurrentAccessMode()]).then(([chef, mode]) => {
      if (!cancelled) {
        setDisplayName(mode === 'team' ? 'الفريق الميداني' : chef?.firstName || 'القائد');
        setChefRole(mode === 'team' ? 'team' : chef?.role);
      }
    });
    return () => { cancelled = true; };
  }, []);
  const handleLogout = async () => { await logoutChef(); window.location.href = '/login'; };
  return (
    <header className="shm-gradient sticky top-0 z-50 shadow-md shadow-brand-900/20">
      <div className="container mx-auto px-4 py-3 flex items-center justify-between">
        <Link to="/dashboard" className="flex items-center gap-3 rounded-lg transition-opacity hover:opacity-95 active:opacity-80">
          <span className="flex items-center gap-2">
            <img src="/assets/logos/shm-safi.png" alt="Scoutisme Hassaniya Marocain" className="h-11 w-11 rounded-lg bg-white ring-1 ring-white/40 p-1 object-contain md:h-12 md:w-12" />
            <img src="/assets/logos/kachafa.png" alt="بوابة الكشافة" className="h-11 w-11 rounded-lg bg-white ring-1 ring-white/40 p-1 object-contain md:h-12 md:w-12" />
          </span>
          <div className="hidden sm:block"><p className="text-white font-semibold text-sm">بوابة الكشافة</p><p className="text-white/70 text-xs">إدارة وإشراف</p></div>
        </Link>
        <div className="hidden md:flex items-center gap-8"><nav className="flex items-center gap-6">
          <Link to="/dashboard" className="text-white/90 hover:text-white active:text-brand-100 transition-colors font-medium text-sm">لوحة التحكم</Link>
          {chefRole !== 'team' && <Link to="/account" className="text-white/90 hover:text-white active:text-brand-100 transition-colors font-medium text-sm">حسابي</Link>}
        </nav></div>
        <div className="flex items-center gap-3">
          <div className="hidden md:flex items-center gap-3"><div className="text-end">
            <p className="text-white font-semibold text-sm">{displayName}</p><p className="text-white/70 text-xs">{chefRole === 'team' ? 'وضع الفريق' : chefRole === 'main' ? 'القائد الرئيسي' : 'القائد'}</p>
          </div><button onClick={handleLogout} className="btn-icon text-white hover:bg-white/15 active:bg-white/25" title="تسجيل الخروج"><LogOut size={20} /></button></div>
          <button onClick={onMenuClick} className="btn-icon md:hidden text-white hover:bg-white/15 active:bg-white/25"><Menu size={24} /></button>
        </div>
      </div>
    </header>
  );
}
