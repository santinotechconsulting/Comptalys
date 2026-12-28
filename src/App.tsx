import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Plus,
  Receipt,
  Search,
  Settings,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import { AccountantView } from './components/AccountantView';
import { AssistantView } from './components/AssistantView';
import { AuthGate } from './components/AuthGate';
import { BankingView } from './components/BankingView';
import { BookkeepingView } from './components/BookkeepingView';
import { CompanyOnboarding } from './components/CompanyOnboarding';
import { ContactsView } from './components/ContactsView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PurchasesView } from './components/PurchasesView';
import { ReportsView } from './components/ReportsView';
import { SalesView } from './components/SalesView';
import { SettingsView } from './components/SettingsView';
import { computeNotifications } from './lib/accountingEngine';
import { getStandardProfile } from './lib/accountingStandards';
import {
  createCompany,
  listCompanies,
  loadCompanyDataset,
  loadOrCreateUserProfile,
  updateUserPreferences,
} from './lib/dataService';
import { auth, googleProvider, normalizeLoginIdentifier, testConnection } from './lib/firebase';
import { createSeededCameroonCompany, createSeededUkCompany } from './lib/seedData';
import type {
  AccountingStandard,
  AppRoute,
  Company,
  CompanyDataset,
  CurrencyCode,
  InterfaceMode,
  UserProfile,
} from './types/accounting';

const EMPTY_DATASET: CompanyDataset = {
  accounts: [],
  contacts: [],
  journals: [],
  invoices: [],
  bills: [],
  bankTransactions: [],
  bankRules: [],
  fixedAssets: [],
  budgets: [],
  closingTasks: [],
  savedReports: [],
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState<string | null>(null);
  const [dataset, setDataset] = useState<CompanyDataset>(EMPTY_DATASET);
  const [loadingData, setLoadingData] = useState(false);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [mode, setMode] = useState<InterfaceMode>('simple');
  const [fiscalYear, setFiscalYear] = useState<number>(new Date().getFullYear());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showNewCompany, setShowNewCompany] = useState(false);
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [quickBookTab, setQuickBookTab] = useState<'money_in' | 'money_out' | 'transfer' | 'journal'>('money_out');
  const [toast, setToast] = useState<{ msg: string; kind: 'success' | 'error' } | null>(null);

  const notify = useCallback((msg: string, kind: 'success' | 'error' = 'success') => {
    setToast({ msg, kind });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3600);
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const loadCompaniesAndProfile = useCallback(async () => {
    setLoadingData(true);
    try {
      const [prof, comps] = await Promise.all([loadOrCreateUserProfile(), listCompanies()]);
      setProfile(prof);
      setMode(prof.preferredMode || 'simple');
      setCompanies(comps);
      const chosen =
        comps.find((c) => c.id === prof.activeCompanyId)?.id || comps[0]?.id || null;
      setActiveCompanyId(chosen);
      if (chosen) {
        const compObj = comps.find((c) => c.id === chosen);
        if (compObj) setFiscalYear(compObj.fiscalYear);
        const ds = await loadCompanyDataset(chosen);
        setDataset(ds);
      } else {
        setDataset(EMPTY_DATASET);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load workspace.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [notify]);

  useEffect(() => {
    if (authReady && user) {
      loadCompaniesAndProfile();
    }
  }, [authReady, user, loadCompaniesAndProfile]);

  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) || null,
    [companies, activeCompanyId]
  );

  const refreshActiveDataset = useCallback(async () => {
    if (!activeCompanyId) return;
    const [comps, ds] = await Promise.all([listCompanies(), loadCompanyDataset(activeCompanyId)]);
    setCompanies(comps);
    setDataset(ds);
  }, [activeCompanyId]);

  const switchCompany = async (companyId: string) => {
    setActiveCompanyId(companyId);
    const compObj = companies.find((c) => c.id === companyId);
    if (compObj) setFiscalYear(compObj.fiscalYear);
    setLoadingData(true);
    try {
      const ds = await loadCompanyDataset(companyId);
      setDataset(ds);
      await updateUserPreferences({ activeCompanyId: companyId });
      setRoute('dashboard');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to switch company.', 'error');
    } finally {
      setLoadingData(false);
    }
  };

  const handleModeChange = async (nextMode: InterfaceMode) => {
    setMode(nextMode);
    if (user) {
      await updateUserPreferences({ preferredMode: nextMode });
    }
    notify(`Switched to ${nextMode === 'simple' ? 'Simple Bookkeeping' : 'Professional Accountant'} Mode.`);
  };

  const formatAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed') {
      return 'Username & password sign-in is not yet enabled in Firebase Console. Enable Email/Password under Authentication → Sign-in method, or use Continue with Google.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Invalid username/email or password. Please try again or create a new account.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'That username or email is already registered. Please sign in instead.';
    }
    if (code === 'auth/weak-password') {
      return 'Password is too weak. Please use at least 6 characters.';
    }
    if (code === 'auth/invalid-email') {
      return 'Please enter a valid username (letters, numbers, dots, underscores) or email address.';
    }
    return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  };

  const handlePasswordSignIn = async (identifier: string, password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const { email } = normalizeLoginIdentifier(identifier);
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordSignUp = async (fullName: string, usernameOrEmail: string, password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const { email, displayUsername } = normalizeLoginIdentifier(usernameOrEmail);
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: fullName });
      await loadOrCreateUserProfile(displayUsername);
      await loadCompaniesAndProfile();
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setCompanies([]);
    setActiveCompanyId(null);
    setDataset(EMPTY_DATASET);
    setShowProfileMenu(false);
  };

  const handleCreateBlankCompany = async (input: {
    name: string;
    legalForm: string;
    taxId: string;
    tradeRegister: string;
    country: string;
    city: string;
    address: string;
    accountingStandard: AccountingStandard;
    currency: CurrencyCode;
    fiscalYear: number;
    vatRate: number;
    email: string;
    phone: string;
  }) => {
    const comp = await createCompany({ ...input, closedThroughDate: '', seeded: false });
    await updateUserPreferences({ activeCompanyId: comp.id });
    setShowNewCompany(false);
    setCompanies((prev) => [...prev, comp]);
    setActiveCompanyId(comp.id);
    setFiscalYear(comp.fiscalYear);
    const ds = await loadCompanyDataset(comp.id);
    setDataset(ds);
    const std = getStandardProfile(comp.accountingStandard);
    notify(`Organization "${comp.name}" created with ${std.shortName} Chart of Accounts.`);
  };

  const handleCreateSeededOhada = async () => {
    const comp = await createSeededCameroonCompany();
    await updateUserPreferences({ activeCompanyId: comp.id });
    setShowNewCompany(false);
    setCompanies((prev) => [...prev, comp]);
    setActiveCompanyId(comp.id);
    setFiscalYear(comp.fiscalYear);
    const ds = await loadCompanyDataset(comp.id);
    setDataset(ds);
    notify('Loaded Wouri Logistics SARL (Douala, XAF · SYSCOHADA) sample records.');
  };

  const handleCreateSeededUk = async () => {
    const comp = await createSeededUkCompany();
    await updateUserPreferences({ activeCompanyId: comp.id });
    setShowNewCompany(false);
    setCompanies((prev) => [...prev, comp]);
    setActiveCompanyId(comp.id);
    setFiscalYear(comp.fiscalYear);
    const ds = await loadCompanyDataset(comp.id);
    setDataset(ds);
    notify('Loaded Thames Advisory Ltd (London, GBP · IFRS / UK GAAP) sample records.');
  };

  const notifications = useMemo(
    () => computeNotifications(dataset, activeCompany?.accountingStandard),
    [dataset, activeCompany?.accountingStandard]
  );

  const searchHits = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits: Array<{ id: string; label: string; meta: string; route: AppRoute }> = [];
    for (const inv of dataset.invoices) {
      if (inv.number.toLowerCase().includes(q) || inv.customerName.toLowerCase().includes(q)) {
        hits.push({ id: inv.id, label: `${inv.number} — ${inv.customerName}`, meta: 'Invoice', route: 'sales' });
      }
    }
    for (const bill of dataset.bills) {
      if (bill.number.toLowerCase().includes(q) || bill.supplierName.toLowerCase().includes(q)) {
        hits.push({ id: bill.id, label: `${bill.number} — ${bill.supplierName}`, meta: 'Supplier Bill', route: 'purchases' });
      }
    }
    for (const acc of dataset.accounts) {
      if (acc.code.toLowerCase().includes(q) || acc.name.toLowerCase().includes(q)) {
        hits.push({ id: acc.id, label: `${acc.code} — ${acc.name}`, meta: 'Account', route: 'accountant' });
      }
    }
    for (const j of dataset.journals) {
      if (j.reference.toLowerCase().includes(q) || j.description.toLowerCase().includes(q)) {
        hits.push({ id: j.id, label: `${j.reference} — ${j.description}`, meta: 'Journal', route: 'bookkeeping' });
      }
    }
    return hits.slice(0, 8);
  }, [globalSearch, dataset]);

  const navItems = useMemo(() => {
    const base: Array<{ id: AppRoute; label: string; icon: typeof LayoutDashboard }> = [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'bookkeeping', label: 'Bookkeeping', icon: BookOpen },
      { id: 'sales', label: 'Sales', icon: Receipt },
      { id: 'purchases', label: 'Purchases', icon: ShoppingCart },
      { id: 'banking', label: 'Banking', icon: Landmark },
    ];
    if (mode === 'professional') {
      base.push({ id: 'accountant', label: 'Accountant', icon: FileSpreadsheet });
    }
    base.push(
      { id: 'reports', label: 'Reports', icon: BarChart3 },
      { id: 'contacts', label: 'Contacts', icon: Users },
      { id: 'assistant', label: 'AI Assistant', icon: MessageSquareText },
      { id: 'settings', label: 'Settings', icon: Settings }
    );
    return base;
  }, [mode]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading Comptalys...
      </div>
    );
  }

  if (!user) {
    return (
      <ErrorBoundary>
        <AuthGate
          onPasswordSignIn={handlePasswordSignIn}
          onPasswordSignUp={handlePasswordSignUp}
          onGoogleSignIn={handleGoogleSignIn}
          loading={authLoading}
          error={authError}
          onClearError={() => setAuthError(null)}
        />
      </ErrorBoundary>
    );
  }

  if (!loadingData && !activeCompany) {
    return (
      <ErrorBoundary>
        <CompanyOnboarding
          onCreateBlank={handleCreateBlankCompany}
          onCreateSeededOhada={handleCreateSeededOhada}
          onCreateSeededUk={handleCreateSeededUk}
        />
      </ErrorBoundary>
    );
  }

  const currentYear = new Date().getFullYear();
  const yearOptions = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1];

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#F4F6F9] flex">
        {/* Mobile Sidebar Overlay */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Collapsible Sidebar */}
        <aside
          className={`fixed lg:sticky top-0 left-0 z-50 h-screen bg-[#0F2942] text-slate-100 flex flex-col transition-all duration-200 no-print shrink-0 ${
            sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-[244px]'
          } ${mobileMenuOpen ? 'translate-x-0 w-[244px]' : '-translate-x-full lg:translate-x-0'}`}
        >
          {/* Brand */}
          <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
            <button
              type="button"
              onClick={() => setRoute('dashboard')}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            >
              <div className="h-8 w-8 rounded-lg bg-white text-[#0F2942] font-display font-bold text-base flex items-center justify-center shrink-0">
                C
              </div>
              {!sidebarCollapsed && (
                <span className="font-display text-lg font-bold tracking-tight text-white truncate">
                  Comptalys
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden lg:flex p-1.5 text-slate-300 hover:text-white rounded-md hover:bg-white/10 cursor-pointer"
              aria-label="Toggle sidebar"
            >
              {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setRoute(item.id);
                    setMobileMenuOpen(false);
                  }}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-white/15 text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  } ${sidebarCollapsed ? 'lg:justify-center' : ''}`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {/* Compact Mode Switch */}
          {!sidebarCollapsed && (
            <div className="p-3 border-t border-white/10">
              <div className="grid grid-cols-2 gap-1 bg-white/10 rounded-lg p-1 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => handleModeChange('simple')}
                  className={`py-1.5 rounded-md cursor-pointer transition-colors ${
                    mode === 'simple' ? 'bg-white text-[#0F2942]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Simple
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('professional')}
                  className={`py-1.5 rounded-md cursor-pointer transition-colors ${
                    mode === 'professional' ? 'bg-white text-[#0F2942]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Accountant
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* Main Workspace Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              {/* Company Switcher */}
              {activeCompany && (
                <div className="relative flex items-center gap-1.5 shrink-0">
                  <Building2 className="w-4 h-4 text-slate-400 hidden sm:block" />
                  <select
                    value={activeCompany.id}
                    onChange={(e) => {
                      if (e.target.value === '__new__') {
                        setShowNewCompany(true);
                      } else {
                        switchCompany(e.target.value);
                      }
                    }}
                    className="text-sm font-semibold text-slate-900 bg-transparent pr-1 py-1 focus:outline-none cursor-pointer max-w-[160px] sm:max-w-[220px] truncate"
                  >
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({getStandardProfile(c.accountingStandard).shortName})
                      </option>
                    ))}
                    <option value="__new__">+ Add Organization...</option>
                  </select>
                </div>
              )}

              {/* Global Search */}
              <div className="relative hidden md:block flex-1 max-w-sm ml-4">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search invoices, bills, accounts, journals..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-[#1F4E78] focus:outline-none"
                />
                {searchHits.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50">
                    {searchHits.map((hit) => (
                      <button
                        key={hit.id}
                        type="button"
                        onClick={() => {
                          setRoute(hit.route);
                          setGlobalSearch('');
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs hover:bg-slate-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="truncate text-slate-800 font-medium">{hit.label}</span>
                        <span className="text-slate-400 shrink-0">{hit.meta}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {/* Fiscal Year Selector */}
              <select
                value={fiscalYear}
                onChange={(e) => setFiscalYear(Number(e.target.value))}
                className="hidden sm:block rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono font-medium text-slate-700 cursor-pointer"
                aria-label="Fiscal Year"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>FY {y}</option>
                ))}
              </select>

              {/* Quick Create */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickCreate((v) => !v);
                    setShowNotifs(false);
                    setShowProfileMenu(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">New</span>
                </button>
                {showQuickCreate && (
                  <div className="absolute right-0 mt-2 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50 text-xs">
                    {[
                      { label: 'Record Money Received', action: () => { setQuickBookTab('money_in'); setRoute('bookkeeping'); } },
                      { label: 'Record Money Spent', action: () => { setQuickBookTab('money_out'); setRoute('bookkeeping'); } },
                      { label: activeCompany?.accountingStandard === 'ifrs_uk' ? 'General Journal (GJ)' : 'Manual Journal (OD)', action: () => { setQuickBookTab('journal'); setRoute('bookkeeping'); } },
                      { label: 'Sales Invoice', action: () => setRoute('sales') },
                      { label: 'Supplier Bill', action: () => setRoute('purchases') },
                      { label: 'Import Bank Statement', action: () => setRoute('banking') },
                    ].map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          opt.action();
                          setShowQuickCreate(false);
                        }}
                        className="w-full px-4 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowNotifs((v) => !v);
                    setShowQuickCreate(false);
                    setShowProfileMenu(false);
                  }}
                  className="relative p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {notifications.length > 0 && (
                    <span className="absolute top-1 right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center">
                      {notifications.length}
                    </span>
                  )}
                </button>
                {showNotifs && (
                  <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-50">
                    <div className="text-xs font-semibold text-slate-900 px-1 pb-2 border-b border-slate-100">
                      Attention Centre
                    </div>
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setRoute(n.route);
                            setShowNotifs(false);
                          }}
                          className="w-full text-left py-2.5 px-1 hover:bg-slate-50 rounded cursor-pointer"
                        >
                          <div className={`text-xs font-semibold ${n.severity === 'danger' ? 'text-red-700' : 'text-slate-900'}`}>
                            {n.title}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">{n.detail}</div>
                        </button>
                      ))}
                      {!notifications.length && (
                        <p className="py-4 text-xs text-slate-500 text-center">No pending accounting alerts.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Profile Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowProfileMenu((v) => !v);
                    setShowQuickCreate(false);
                    setShowNotifs(false);
                  }}
                  className="flex items-center gap-2 rounded-lg pl-1 pr-2 py-1 hover:bg-slate-100 cursor-pointer"
                >
                  <img
                    src={user.photoURL || '/src/assets/images/avatar_accountant_cm_1798416951599.jpg'}
                    alt={profile?.displayName || 'User avatar'}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full object-cover border border-slate-200"
                  />
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 hidden sm:block" />
                </button>
                {showProfileMenu && (
                  <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-2 z-50 text-xs">
                    <div className="px-4 py-2 border-b border-slate-100">
                      <div className="font-semibold text-slate-900 truncate">{profile?.displayName || user.displayName || profile?.username}</div>
                      <div className="text-slate-500 truncate">
                        {user.email?.endsWith('@users.comptalys.app')
                          ? `@${profile?.username || user.email.split('@')[0]}`
                          : user.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        handleModeChange(mode === 'simple' ? 'professional' : 'simple');
                        setShowProfileMenu(false);
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Switch to {mode === 'simple' ? 'Accountant Mode' : 'Simple Mode'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRoute('settings');
                        setShowProfileMenu(false);
                      }}
                      className="w-full px-4 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Organization Settings
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full px-4 py-2 text-left text-red-700 hover:bg-red-50 flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Main Content */}
          <main className="flex-1 p-4 sm:p-6 max-w-[1400px] w-full mx-auto">
            {loadingData || !activeCompany ? (
              <div className="space-y-4">
                <div className="h-8 w-56 bg-slate-200/70 rounded animate-pulse" />
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
                  ))}
                </div>
              </div>
            ) : (
              <>
                {route === 'dashboard' && (
                  <DashboardView
                    key={activeCompany.id}
                    company={activeCompany}
                    dataset={dataset}
                    fiscalYear={fiscalYear}
                    mode={mode}
                    onNavigate={setRoute}
                  />
                )}
                {route === 'bookkeeping' && (
                  <BookkeepingView
                    key={`${activeCompany.id}-${quickBookTab}`}
                    company={activeCompany}
                    dataset={dataset}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                    initialTab={quickBookTab}
                  />
                )}
                {route === 'sales' && (
                  <SalesView
                    key={activeCompany.id}
                    company={activeCompany}
                    dataset={dataset}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                  />
                )}
                {route === 'purchases' && (
                  <PurchasesView
                    key={activeCompany.id}
                    company={activeCompany}
                    dataset={dataset}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                  />
                )}
                {route === 'banking' && (
                  <BankingView
                    key={activeCompany.id}
                    company={activeCompany}
                    dataset={dataset}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                  />
                )}
                {route === 'accountant' && (
                  <AccountantView
                    key={activeCompany.id}
                    company={activeCompany}
                    dataset={dataset}
                    fiscalYear={fiscalYear}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                  />
                )}
                {route === 'reports' && (
                  <ReportsView
                    key={activeCompany.id}
                    company={activeCompany}
                    dataset={dataset}
                    fiscalYear={fiscalYear}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                  />
                )}
                {route === 'contacts' && (
                  <ContactsView
                    key={activeCompany.id}
                    company={activeCompany}
                    dataset={dataset}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                  />
                )}
                {route === 'assistant' && (
                  <AssistantView key={activeCompany.id} company={activeCompany} dataset={dataset} />
                )}
                {route === 'settings' && (
                  <SettingsView
                    key={activeCompany.id}
                    company={activeCompany}
                    companies={companies}
                    mode={mode}
                    onModeChange={handleModeChange}
                    onSwitchCompany={switchCompany}
                    onOpenNewCompany={() => setShowNewCompany(true)}
                    onRefresh={refreshActiveDataset}
                    notify={notify}
                  />
                )}
              </>
            )}
          </main>
        </div>

        {/* Add Organization Modal */}
        {showNewCompany && (
          <CompanyOnboarding
            isModal
            onClose={() => setShowNewCompany(false)}
            onCreateBlank={handleCreateBlankCompany}
            onCreateSeededOhada={handleCreateSeededOhada}
            onCreateSeededUk={handleCreateSeededUk}
          />
        )}

        {/* Toast Notification */}
        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-md no-print ${
              toast.kind === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-[#0F2942] border-[#0F2942] text-white'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
