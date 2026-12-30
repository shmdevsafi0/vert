import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { isChefLoggedIn } from '../lib/authService';
import { hasFieldAccess } from '../lib/offline/teamAccess';

export default function Index() {
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;

    Promise.all([isChefLoggedIn(), hasFieldAccess()]).then(([loggedIn, fieldAccess]) => {
      if (cancelled) return;
      navigate(loggedIn ? '/dashboard' : fieldAccess ? '/dashboard' : '/login');
    });

    return () => {
      cancelled = true;
    };
  }, [navigate]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 flex items-center justify-center">
      <div className="text-center">
        <div className="shm-gradient text-white text-6xl font-bold rounded-2xl p-8 inline-flex mb-6 w-32 h-32 items-center justify-center animate-pulse">
          SHM
        </div>
        <h1 className="text-4xl font-bold text-brand-900 mb-2">بوابة الكشافة SHM</h1>
        <p className="text-brand-900/70">جارٍ إعادة التوجيه...</p>
      </div>
    </div>
  );
}
