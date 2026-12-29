import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { KeyRound, WifiOff, AlertCircle, ShieldCheck } from 'lucide-react';
import { unlockFieldAccess } from '../lib/offline/teamAccess';
import { runReconnectSync } from '../lib/offline/orchestrator';

/**
 * Field-access entry point for the hardcoded field key (see
 * client/lib/offline/teamAccess.ts). Deliberately NOT a login form:
 * no CIN, no name, no individual identity is asked for or recorded
 * here — the key alone is the credential, by design.
 *
 * Purely local check, on purpose: the whole point of this screen is
 * to work with ZERO connectivity, so there is no server round-trip
 * here at all (contrast with a real chef login, which needs
 * Supabase). If a connection happens to be available right now, an
 * opportunistic sync is kicked off afterwards to refresh the local
 * cache, but that's a bonus, never a requirement to get in.
 */
export default function OfflineAccess() {
  const navigate = useNavigate();
  const [key, setKey] = useState('');
  const [error, setError] = useState('');

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');

    const result = await unlockFieldAccess(key);
    if (result !== "success") {
      setError(
        result === "invalid"
          ? "المفتاح غير صحيح"
          : result === "not-configured"
            ? "الوصول الميداني غير مُهيّأ على الخادم. يرجى التواصل مع المسؤول."
            : "تعذّر الاتصال بالخادم. يرجى المحاولة مرة أخرى.",
      );
      return;
    }

    if (navigator.onLine) {
      runReconnectSync().catch((syncError) => {
        console.warn('[offline] Post field-key sync failed, will retry on reconnect:', syncError);
      });
    }

    navigate('/reports');
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-brand-50 via-white to-brand-100 flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex justify-center mb-4">
            <div className="bg-brand-100 p-3 rounded-full">
              <WifiOff className="text-brand-700" size={28} />
            </div>
          </div>
          <h1 className="text-xl font-bold text-center text-brand-900 mb-2">
            الوصول الميداني بدون اتصال
          </h1>
          <p className="text-center text-sm text-brand-900/70 mb-6">
            أدخل مفتاح الفريق للوصول إلى التقارير دون الحاجة إلى حساب فردي.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="field-key" className="block text-sm font-medium text-gray-700 mb-1">
                مفتاح الفريق
              </label>
              <div className="relative">
                <KeyRound className="absolute start-3 top-3 text-gray-400" size={20} />
                <input
                  id="field-key"
                  type="text"
                  value={key}
                  onChange={(event) => setKey(event.target.value)}
                  className="w-full ps-10 pe-4 py-2 border border-brand-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                  autoFocus
                />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 p-3">
                <AlertCircle className="text-red-600 flex-shrink-0 mt-0.5" size={16} />
                <p className="text-sm text-red-700">{error}</p>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary w-full py-2.5"
            >
              دخول
            </button>
          </form>

          <div className="mt-6 flex items-start gap-2 rounded-lg bg-brand-50 border border-brand-200 p-3">
            <ShieldCheck className="text-brand-700 flex-shrink-0 mt-0.5" size={16} />
            <p className="text-xs text-brand-800">
            يتيح هذا الوضع الوصول إلى التقارير لكامل الفريق دون تحديد الشخص الذي نفّذ كل إجراء بعينه. للوصول الشخصي والمتابعة الفردية، استخدم حساب القائد الخاص بك.
            </p>
          </div>

          <div className="mt-6 pt-4 border-t border-brand-100 text-center">
            <p className="text-brand-900/70 text-sm">
              لديك حساب؟{' '}
              <Link to="/login" className="font-semibold text-brand-700 hover:text-brand-600 transition-colors">
                تسجيل الدخول
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
