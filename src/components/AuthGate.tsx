import { useState } from 'react';
import { ArrowRight, BookOpenCheck, Building2, Eye, EyeOff, Globe2, ShieldCheck } from 'lucide-react';

interface AuthGateProps {
  onPasswordSignIn: (identifier: string, password: string) => Promise<void>;
  onPasswordSignUp: (fullName: string, usernameOrEmail: string, password: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
  loading: boolean;
  error: string | null;
  onClearError: () => void;
}

export function AuthGate({
  onPasswordSignIn,
  onPasswordSignUp,
  onGoogleSignIn,
  loading,
  error,
  onClearError,
}: AuthGateProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = localError || error;

  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next);
    setLocalError(null);
    onClearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();

    const cleanId = identifier.trim();
    if (!cleanId) {
      setLocalError('Please enter your username or email address.');
      return;
    }
    if (cleanId.length < 3) {
      setLocalError('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup') {
      if (!fullName.trim()) {
        setLocalError('Please enter your full name.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      await onPasswordSignUp(fullName.trim(), cleanId, password);
    } else {
      await onPasswordSignIn(cleanId, password);
    }
  };

  return (
    <div className="min-h-screen bg-white grid grid-cols-1 lg:grid-cols-12">
      {/* Left panel: Brand & Username/Password Authentication */}
      <div className="lg:col-span-5 flex flex-col justify-between px-8 py-8 sm:px-14 lg:px-16">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-[#0F2942] flex items-center justify-center text-white font-display font-bold text-lg">
            C
          </div>
          <span className="font-display text-xl font-bold tracking-tight text-[#0F2942]">
            Comptalys
          </span>
        </div>

        <div className="my-8 max-w-md w-full">
          <p className="text-xs font-medium text-[#1F4E78] tracking-wide mb-2">
            OHADA / SYSCOHADA · British &amp; International (IFRS / UK GAAP)
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
            {mode === 'signin' ? 'Sign in to your ledger workspace' : 'Create your accounting account'}
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            Use your username (or email) and password to manage multi-company books under SYSCOHADA or British/International accounting standards.
          </p>

          {/* Sign In / Create Account tabs */}
          <div className="mt-6 grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`py-2 rounded-md transition-colors cursor-pointer ${
                mode === 'signin' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`py-2 rounded-md transition-colors cursor-pointer ${
                mode === 'signup' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Account
            </button>
          </div>

          {displayedError && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 leading-relaxed">
              {displayedError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Jean Paul Mbarga or Claire Davies"
                  autoComplete="name"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1F4E78] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Username or Email
              </label>
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={mode === 'signin' ? 'e.g. betrand.nk or name@firm.com' : 'Choose a username (e.g. finance.lead) or email'}
                autoComplete="username"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1F4E78] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 pr-10 text-sm focus:border-[#1F4E78] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Confirm Password</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#1F4E78] focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-2 w-full flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] transition-colors disabled:opacity-60 cursor-pointer"
            >
              <span>
                {loading
                  ? mode === 'signin'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : mode === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
              </span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
            <div className="flex-1 h-px bg-slate-200" />
            <span>or</span>
            <div className="flex-1 h-px bg-slate-200" />
          </div>

          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Globe2 className="w-4 h-4 text-[#1F4E78]" />
            <span>Continue with Google (Optional)</span>
          </button>

          <div className="mt-6 space-y-2 text-xs text-slate-600">
            <div className="flex items-center gap-2.5">
              <BookOpenCheck className="w-3.5 h-3.5 text-[#1F4E78] shrink-0" />
              <span>Dual standard charts: SYSCOHADA (Classes 1–8) &amp; IFRS / UK GAAP</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Building2 className="w-3.5 h-3.5 text-[#1F4E78] shrink-0" />
              <span>Switch smoothly between OHADA &amp; British/International entities</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#1F4E78] shrink-0" />
              <span>Private, owner-isolated cloud workspace per account</span>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-400">
          Comptalys · Double-entry bookkeeping · XAF / XOF / GBP / EUR / USD
        </div>
      </div>

      {/* Right panel: Executive financial visual */}
      <div className="hidden lg:block lg:col-span-7 relative bg-[#0F2942] overflow-hidden">
        <img
          src="/src/assets/images/finance_office_douala_1798416951650.jpg"
          alt="Modern financial advisory boardroom"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#081828]/88 via-[#0F2942]/38 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 p-12 text-white">
          <div className="max-w-xl">
            <p className="text-sm text-slate-200 leading-relaxed">
              One cloud accounting platform engineered for both Cameroon &amp; OHADA finance teams (SYSCOHADA, TVA, NIU/RCCM) and British &amp; International practices (UK GAAP / IFRS, VAT, HMRC).
            </p>
            <div className="mt-6 pt-5 border-t border-white/20 grid grid-cols-3 gap-6 text-left">
              <div>
                <div className="font-mono text-lg font-semibold tabular-nums">2</div>
                <div className="text-xs text-slate-300 mt-0.5">Accounting Standards</div>
              </div>
              <div>
                <div className="font-mono text-lg font-semibold tabular-nums">20</div>
                <div className="text-xs text-slate-300 mt-0.5">Audit-Ready Reports</div>
              </div>
              <div>
                <div className="font-mono text-lg font-semibold tabular-nums">5</div>
                <div className="text-xs text-slate-300 mt-0.5">XAF · XOF · GBP · EUR · USD</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
