import { useState } from 'react';
import { Building2, Check, Globe2, Sparkles, X } from 'lucide-react';
import { ACCOUNTING_STANDARDS, getStandardProfile } from '../lib/accountingStandards';
import type { AccountingStandard, CurrencyCode } from '../types/accounting';

interface CompanyOnboardingProps {
  onCreateBlank: (input: {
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
  }) => Promise<void>;
  onCreateSeededOhada: () => Promise<void>;
  onCreateSeededUk: () => Promise<void>;
  isModal?: boolean;
  onClose?: () => void;
}

export function CompanyOnboarding({
  onCreateBlank,
  onCreateSeededOhada,
  onCreateSeededUk,
  isModal,
  onClose,
}: CompanyOnboardingProps) {
  const [standard, setStandard] = useState<AccountingStandard>('syscohada');
  const profile = getStandardProfile(standard);

  const [name, setName] = useState('');
  const [legalForm, setLegalForm] = useState(profile.legalForms[0]);
  const [country, setCountry] = useState(profile.defaultCountry);
  const [city, setCity] = useState(profile.defaultCity);
  const [currency, setCurrency] = useState<CurrencyCode>(profile.defaultCurrency);
  const [taxId, setTaxId] = useState('');
  const [tradeRegister, setTradeRegister] = useState('');
  const [address, setAddress] = useState('');
  const [vatRate, setVatRate] = useState(String(profile.defaultVatRate));
  const [fiscalYear, setFiscalYear] = useState(String(new Date().getFullYear()));
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState<'none' | 'blank' | 'ohada' | 'uk'>('none');
  const [error, setError] = useState<string | null>(null);

  const handleStandardChange = (next: AccountingStandard) => {
    setStandard(next);
    const p = getStandardProfile(next);
    setLegalForm(p.legalForms[0]);
    setCountry(p.defaultCountry);
    setCity(p.defaultCity);
    setCurrency(p.defaultCurrency);
    setVatRate(String(p.defaultVatRate));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Company legal name is required.');
      return;
    }
    setBusy('blank');
    setError(null);
    try {
      await onCreateBlank({
        name: name.trim(),
        legalForm,
        taxId: taxId.trim(),
        tradeRegister: tradeRegister.trim(),
        country,
        city: city.trim(),
        address: address.trim(),
        accountingStandard: standard,
        currency,
        fiscalYear: parseInt(fiscalYear, 10) || new Date().getFullYear(),
        vatRate: parseFloat(vatRate) || 0,
        email: email.trim(),
        phone: phone.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create company.');
    } finally {
      setBusy('none');
    }
  };

  const handleSeed = async (kind: 'ohada' | 'uk') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'uk') await onCreateSeededUk();
      else await onCreateSeededOhada();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load sample company.');
    } finally {
      setBusy('none');
    }
  };

  const content = (
    <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-6 sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900">
            {isModal ? 'Add Organization' : 'Set up your first organization'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Choose either OHADA / SYSCOHADA or British / International (IFRS &amp; UK GAAP). Each organization keeps its own chart of accounts, journals, tax rules, and reports.
          </p>
        </div>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Two one-click sample companies */}
      <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div>
            <div className="text-xs font-semibold text-[#1F4E78]">OHADA / SYSCOHADA Demo</div>
            <div className="text-sm font-semibold text-slate-900 mt-0.5">Wouri Logistics SARL</div>
            <p className="text-xs text-slate-600 mt-1">
              Douala, Cameroon · XAF (FCFA) · 19.25% TVA, Classes 1–8, invoices, bills, bank lines &amp; payroll.
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== 'none'}
            onClick={() => handleSeed('ohada')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F2942] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{busy === 'ohada' ? 'Loading...' : 'Load Cameroon Demo'}</span>
          </button>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div>
            <div className="text-xs font-semibold text-[#1F4E78]">British / IFRS Demo</div>
            <div className="text-sm font-semibold text-slate-900 mt-0.5">Thames Advisory Ltd</div>
            <p className="text-xs text-slate-600 mt-1">
              London, UK · GBP (£) · 20% VAT, 4-digit nominal ledger, HMRC/PAYE, Barclays bank lines &amp; accruals.
            </p>
          </div>
          <button
            type="button"
            disabled={busy !== 'none'}
            onClick={() => handleSeed('uk')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F2942] bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Globe2 className="w-3.5 h-3.5" />
            <span>{busy === 'uk' ? 'Loading...' : 'Load UK / IFRS Demo'}</span>
          </button>
        </div>
      </div>

      <div className="my-6 flex items-center gap-3 text-xs text-slate-400">
        <div className="flex-1 h-px bg-slate-200" />
        <span>or create a blank company</span>
        <div className="flex-1 h-px bg-slate-200" />
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Accounting Standard Selector */}
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-2">Accounting Standard *</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(['syscohada', 'ifrs_uk'] as AccountingStandard[]).map((stdKey) => {
              const std = ACCOUNTING_STANDARDS[stdKey];
              const active = standard === stdKey;
              return (
                <button
                  key={stdKey}
                  type="button"
                  onClick={() => handleStandardChange(stdKey)}
                  className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0F2942] bg-[#0F2942]/[0.03]'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{std.name}</span>
                    {active && (
                      <span className="h-5 w-5 rounded-full bg-[#0F2942] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">{std.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Company Name *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={standard === 'ifrs_uk' ? 'e.g. Northgate Consulting Ltd' : 'e.g. Littoral Trading SARL'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Legal Form</label>
            <select
              value={legalForm}
              onChange={(e) => setLegalForm(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#1F4E78] focus:outline-none"
            >
              {profile.legalForms.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {standard === 'ifrs_uk' ? 'Country' : 'Country (OHADA)'}
            </label>
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#1F4E78] focus:outline-none"
            >
              {profile.countries.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={profile.defaultCity}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Base Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#1F4E78] focus:outline-none"
            >
              <option value="XAF">XAF (FCFA — CEMAC)</option>
              <option value="XOF">XOF (FCFA — UEMOA)</option>
              <option value="GBP">GBP (£ — British Pound)</option>
              <option value="EUR">EUR (€ — Euro)</option>
              <option value="USD">USD ($ — US Dollar)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{profile.regIdLabel}</label>
            <input
              type="text"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              placeholder={standard === 'ifrs_uk' ? '12489302' : 'M081912749502G'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{profile.tradeRegLabel}</label>
            <input
              type="text"
              value={tradeRegister}
              onChange={(e) => setTradeRegister(e.target.value)}
              placeholder={standard === 'ifrs_uk' ? 'GB 349 8821 44' : 'RC/DLA/2026/B/1024'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {profile.taxLabel} Rate (%)
            </label>
            <input
              type="number"
              step="0.01"
              value={vatRate}
              onChange={(e) => setVatRate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Fiscal Year</label>
            <input
              type="number"
              value={fiscalYear}
              onChange={(e) => setFiscalYear(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={standard === 'ifrs_uk' ? '+44 20 7946...' : '+237 233 42...'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Billing Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={standard === 'ifrs_uk' ? 'accounts@company.co.uk' : 'finance@company.cm'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Street Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={standard === 'ifrs_uk' ? '14 Bishopsgate, London' : 'Akwa, Douala'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
        </div>

        <div className="pt-2 flex items-center justify-end gap-3">
          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={busy !== 'none'}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Building2 className="w-4 h-4" />
            <span>{busy === 'blank' ? 'Creating...' : 'Create Organization'}</span>
          </button>
        </div>
      </form>
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
        {content}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center p-4 sm:p-8">
      <div className="mb-6 flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-lg bg-[#0F2942] flex items-center justify-center text-white font-display font-bold">
          C
        </div>
        <span className="font-display text-lg font-bold text-[#0F2942]">Comptalys</span>
      </div>
      {content}
    </div>
  );
}
