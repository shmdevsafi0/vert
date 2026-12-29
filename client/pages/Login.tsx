import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { IdCard, Lock, AlertCircle, Eye, EyeOff, WifiOff } from 'lucide-react';
import { loginChef } from '../lib/authService';
import { runInitialSync } from '../lib/offline';

interface FieldErrors {
  firstName?: string;
  lastName?: string;
  cin?: string;
  password?: string;
}

export default function Login() {
  const navigate = useNavigate();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [cin, setCin] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isLoading, setIsLoading] = useState(false);

  const handleFieldChange = (field: keyof FieldErrors, value: string) => {
    if (field === 'firstName') setFirstName(value);
    if (field === 'lastName') setLastName(value);
    if (field === 'cin') setCin(value);
    if (field === 'password') setPassword(value);

    // Supprimer l'erreur du champ quand l'utilisateur le modifie
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({
        ...prev,
        [field]: undefined,
      }));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    setIsLoading(true);

    try {
      // Normalisation: trim automatique de tous les champs
      const trimmedFirstName = firstName.trim();
      const trimmedLastName = lastName.trim();
      const trimmedCin = cin.trim();
      const trimmedPassword = password;


      // Validation des champs requis
      const newFieldErrors: FieldErrors = {};

      if (!trimmedFirstName) {
        newFieldErrors.firstName = 'الاسم الأول مطلوب';
      }
      if (!trimmedLastName) {
        newFieldErrors.lastName = 'اسم العائلة مطلوب';
      }
      if (!trimmedCin) {
        newFieldErrors.cin = 'رقم البطاقة الوطنية مطلوب';
      }
      if (!trimmedPassword) {
        newFieldErrors.password = 'كلمة المرور مطلوبة';
      }

      if (Object.keys(newFieldErrors).length > 0) {
        setFieldErrors(newFieldErrors);
        setIsLoading(false);
        return;
      }


      const { data, error: authError, errorCode, email: unverifiedEmail } = await loginChef(
        trimmedCin,
        trimmedPassword,
        trimmedFirstName,
        trimmedLastName,
        rememberMe
      );


      if (authError) {
        if (errorCode === 'EMAIL_NOT_VERIFIED' && unverifiedEmail) {
          navigate(`/signup?verify=1&email=${encodeURIComponent(unverifiedEmail)}`);
          setIsLoading(false);
          return;
        }
        setError(authError);
        setIsLoading(false);
        return;
      }

      if (data) {

        // Verify name matches (case-insensitive and trimmed)
        if (
          data.first_name.trim().toLowerCase() !==
            trimmedFirstName.toLowerCase() ||
          data.last_name.trim().toLowerCase() !== trimmedLastName.toLowerCase()
        ) {
          const newErrors: FieldErrors = {};
          if (
            data.first_name.trim().toLowerCase() !==
            trimmedFirstName.toLowerCase()
          ) {
            newErrors.firstName = 'الاسم الأول لا يطابق رقم البطاقة الوطنية';
          }
          if (
            data.last_name.trim().toLowerCase() !==
            trimmedLastName.toLowerCase()
          ) {
            newErrors.lastName = 'اسم العائلة لا يطابق رقم البطاقة الوطنية';
          }
          setFieldErrors(newErrors);
          setIsLoading(false);
          return;
        }


        // Kick off the initial offline sync (reports cache) in the
        // background. Deliberately not awaited: the
        // chef shouldn't wait on a download before
        // seeing the dashboard, and if it fails (e.g. flaky network
        // right after login) the app still works normally online —
        // it'll just retry on the next reconnect (see
        // client/App.tsx's 'online' listener).
        runInitialSync().catch((syncError) => {
          console.warn('[offline] Initial sync failed, will retry on next reconnect:', syncError);
        });

        navigate('/dashboard');
      }
    } catch (err) {
      setError('خطأ في الاتصال. يرجى المحاولة مرة أخرى.');
      console.error('[ERROR LOGIN]', err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-brand-50 via-white to-brand-100 flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl border border-brand-100 shadow-xl shadow-brand-900/5 p-8 animate-fade-in">
          {/* Header */}
          <div className="text-center mb-8">
            <div className="mb-4 flex justify-center gap-4">
              <img
                src="/assets/logos/shm-safi.png"
                alt="Scoutisme Hassaniya Marocain"
                className="h-16 w-16 rounded-xl bg-white ring-1 ring-brand-100 p-1 object-contain"
              />
              <img
                src="/assets/logos/kachafa.png"
                alt="بوابة الكشافة"
                className="h-16 w-16 rounded-xl bg-white ring-1 ring-brand-100 p-1 object-contain"
              />
            </div>
            <h1 className="text-3xl font-bold text-brand-900 mb-2">
              بوابة الكشافة SHM
            </h1>
            <p className="text-brand-900/70">تسجيل الدخول إلى حسابك</p>
          </div>

          {/* General Error Message */}
          {error && (
            <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg flex items-start gap-3 animate-slide-down">
              <AlertCircle
                className="text-red-600 flex-shrink-0 mt-0.5"
                size={20}
              />
              <p className="text-red-700 text-sm">{error}</p>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleLogin} className="space-y-4">
            {/* Name Row */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  اسم العائلة *
                </label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) =>
                    handleFieldChange('lastName', e.target.value)
                  }
                  placeholder="مثال: العلمي"
                  className={`w-full px-4 py-2 border rounded-lg focus:ring-2 focus:border-transparent outline-none transition ${
                    fieldErrors.lastName
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:ring-brand-500'
                  }`}
                  required
                />
                {fieldErrors.lastName && (
                  <p className="text-red-500 text-xs mt-1">
                    {fieldErrors.lastName}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  الاسم الأول *
                </label>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) =>
                    handleFieldChange('firstName', e.target.value)
                  }
                  placeholder="مثال: يوسف"
                  className={`w-full px-4 py-2 border rounded-lg focus:ring-2 focus:border-transparent outline-none transition ${
                    fieldErrors.firstName
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:ring-brand-500'
                  }`}
                  required
                />
                {fieldErrors.firstName && (
                  <p className="text-red-500 text-xs mt-1">
                    {fieldErrors.firstName}
                  </p>
                )}
              </div>
            </div>

            {/* CIN */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                رقم البطاقة الوطنية *
              </label>
              <div className="relative">
                <IdCard
                  className="absolute start-3 top-3 text-gray-400"
                  size={20}
                />
                <input
                  type="text"
                  value={cin}
                  onChange={(e) => handleFieldChange('cin', e.target.value)}
                  placeholder="أدخل رقم بطاقتك الوطنية"
                  className={`w-full ps-10 pe-4 py-2 border rounded-lg focus:ring-2 focus:border-transparent outline-none transition ${
                    fieldErrors.cin
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:ring-brand-500'
                  }`}
                  required
                />
              </div>
              {fieldErrors.cin && (
                <p className="text-red-500 text-xs mt-1">{fieldErrors.cin}</p>
              )}
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                كلمة المرور *
              </label>
              <div className="relative">
                <Lock
                  className="absolute start-3 top-3 text-gray-400"
                  size={20}
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) =>
                    handleFieldChange('password', e.target.value)
                  }
                  placeholder="••••••••"
                  className={`w-full ps-10 pe-10 py-2 border rounded-lg focus:ring-2 focus:border-transparent outline-none transition ${
                    fieldErrors.password
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-gray-300 focus:ring-brand-500'
                  }`}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute end-3 top-3 text-brand-900/70 hover:text-brand-900 transition-colors"
                  aria-label={
                    showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                  }
                >
                  {showPassword ? (
                    <EyeOff size={20} />
                  ) : (
                    <Eye size={20} />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p className="text-red-500 text-xs mt-1">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            {/* Remember me */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="rememberMe"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              <label htmlFor="rememberMe" className="text-sm text-brand-900/70 select-none">
                تذكّرني (البقاء متصلاً لمدة 21 يوماً)
              </label>
            </div>

            {/* Login Button */}
            <button
              type="submit"
              disabled={isLoading}
              className="btn btn-primary w-full py-2.5"
            >
              {isLoading ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول'}
            </button>
          </form>

          {/* Links */}
          <div className="mt-6 space-y-4">
            <div className="text-center text-xs text-brand-900/60">
              <p>نسيت كلمة المرور؟</p>
              <p className="mt-1">تواصل مع مسؤول SHM</p>
            </div>

            <div className="pt-4 border-t border-brand-100 text-center">
              <p className="text-brand-900/70 text-sm">
                قائد جديد؟{' '}
                <Link
                  to="/signup"
                  className="font-semibold text-brand-700 hover:text-brand-600 active:text-brand-800 underline-offset-4 hover:underline transition-colors"
                >
                  إنشاء حساب
                </Link>
              </p>
              </div>

            {/* Accès hors ligne — bouton pleine largeur, bien visible,
                pas juste un petit lien texte : sur le terrain (camp,
                sans réseau, situation parfois pressée), ce chemin doit
                être trouvable en un coup d'œil, pas caché en bas de
                page en petit texte gris. */}
            <Link
              to="/offline-access"
              className="btn btn-secondary w-full py-2.5"
            >
              <WifiOff size={18} />
              في الميدان، بدون اتصال؟
            </Link>
          </div>
      </div>
    </div>
    </div>
  );
}
