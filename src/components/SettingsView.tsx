import { useState } from 'react';
import { Building2, Save } from 'lucide-react';
import { updateCompany } from '../lib/dataService';
import { ACCOUNTING_STANDARDS, getStandardProfile } from '../lib/accountingStandards';
import type { AccountingStandard, Company, CurrencyCode, InterfaceMode } from '../types/accounting';

interface SettingsViewProps {
  company: Company;
  companies: Company[];
  mode: InterfaceMode;
  onModeChange: (m: InterfaceMode) => void;
  onSwitchCompany: (id: string) => void;
  onOpenNewCompany: () => void;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
}

export function SettingsView({
  company,
  companies,
  mode,
  onModeChange,
  onSwitchCompany,
  onOpenNewCompany,
  onRefresh,
  notify,
}: SettingsViewProps) {
  const [accountingStandard, setAccountingStandard] = useState<AccountingStandard>(company.accountingStandard || 'syscohada');
  const [name, setName] = useState(company.name);
  const [legalForm, setLegalForm] = useState(company.legalForm);
  const [taxId, setTaxId] = useState(company.taxId || '');
  const [tradeRegister, setTradeRegister] = useState(company.tradeRegister || '');
  const [country, setCountry] = useState(company.country);
  const [city, setCity] = useState(company.city || '');
  const [address, setAddress] = useState(company.address || '');
  const [currency, setCurrency] = useState<CurrencyCode>(company.currency);
  const [vatRate, setVatRate] = useState(String(company.vatRate));
  const [fiscalYear, setFiscalYear] = useState(String(company.fiscalYear));
  const [closedThrough, setClosedThrough] = useState(company.closedThroughDate || '');
  const [email, setEmail] = useState(company.email || '');
  const [phone, setPhone] = useState(company.phone || '');
  const [busy, setBusy] = useState(false);

  const profile = getStandardProfile(accountingStandard);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateCompany(company.id, {
        accountingStandard,
        name: name.trim(),
        legalForm,
        taxId: taxId.trim(),
        tradeRegister: tradeRegister.trim(),
        country,
        city: city.trim(),
        address: address.trim(),
        currency,
        vatRate: parseFloat(vatRate) || 0,
        fiscalYear: parseInt(fiscalYear, 10) || company.fiscalYear,
        closedThroughDate: closedThrough,
        email: email.trim(),
        phone: phone.trim(),
      });
      notify('Organization settings updated.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900">Organization & Workspace Settings</h1>
        <p className="text-xs text-slate-500 mt-0.5">Configure entity tax credentials, currency, period locking, and interface mode.</p>
      </div>

      {/* Interface mode */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="font-display text-sm font-semibold text-slate-900">Interface Mode</h2>
        <p className="text-xs text-slate-500 mt-1">Switch between simplified bookkeeping workflows and full accountant controls.</p>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onModeChange('simple')}
            className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
              mode === 'simple' ? 'border-[#0F2942] bg-[#F2F6FA]' : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="text-sm font-semibold text-slate-900">Simple Bookkeeping Mode</div>
            <p className="text-xs text-slate-600 mt-1">Guided money in/out forms, simplified summaries, invoices, and bills.</p>
          </button>
          <button
            type="button"
            onClick={() => onModeChange('professional')}
            className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
              mode === 'professional' ? 'border-[#0F2942] bg-[#F2F6FA]' : 'border-slate-200 hover:bg-slate-50'
            }`}
          >
            <div className="text-sm font-semibold text-slate-900">Professional Accountant Mode</div>
            <p className="text-xs text-slate-600 mt-1">Full SYSCOHADA / IFRS Chart of Accounts, manual journals, approvals, closing controls, and audit reports.</p>
          </button>
        </div>
      </div>

      {/* Legal Entity Form */}
      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-sm font-semibold text-slate-900">Legal Entity & Tax Profile</h2>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">Accounting Standard</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(Object.values(ACCOUNTING_STANDARDS)).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setAccountingStandard(s.id)}
                className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                  accountingStandard === s.id ? 'border-[#0F2942] bg-[#F2F6FA]' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">{s.name}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{s.description}</div>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5">
            Updates labels, tax terminology, and default account codes for new entries while keeping existing ledger accounts intact.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Company Name</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Legal Form</label>
            <input type="text" value={legalForm} onChange={(e) => setLegalForm(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{profile.regIdLabel}</label>
            <input type="text" value={taxId} onChange={(e) => setTaxId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{profile.tradeRegLabel}</label>
            <input type="text" value={tradeRegister} onChange={(e) => setTradeRegister(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{profile.taxLabel} Rate (%)</label>
            <input type="number" step="0.01" value={vatRate} onChange={(e) => setVatRate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Country</label>
            <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              {profile.countries.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">City</label>
            <input type="text" value={city} onChange={(e) => setCity(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Currency</label>
            <select value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="XAF">XAF (FCFA)</option>
              <option value="XOF">XOF (FCFA)</option>
              <option value="GBP">GBP (£)</option>
              <option value="EUR">EUR (€)</option>
              <option value="USD">USD ($)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Fiscal Year</label>
            <input type="number" value={fiscalYear} onChange={(e) => setFiscalYear(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Closed Through Date</label>
            <input type="date" value={closedThrough} onChange={(e) => setClosedThrough(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
            <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
            <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer">
            <Save className="w-3.5 h-3.5" /> {busy ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>

      {/* Multi-Organization List */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-sm font-semibold text-slate-900">Your Organizations ({companies.length})</h2>
          <button type="button" onClick={onOpenNewCompany} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2942] bg-[#F2F6FA] border border-[#CBD9E6] rounded-lg hover:bg-[#E6EEF5] cursor-pointer">
            <Building2 className="w-3.5 h-3.5" /> Add Organization
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {companies.map((c) => (
            <div key={c.id} className="py-3 flex items-center justify-between text-sm">
              <div>
                <div className="font-medium text-slate-900">{c.name}</div>
                <div className="text-xs text-slate-500">
                  {getStandardProfile(c.accountingStandard).shortName} · {c.legalForm} · {c.country} · {c.currency}
                </div>
              </div>
              {c.id === company.id ? (
                <span className="text-xs font-semibold text-emerald-700">Active</span>
              ) : (
                <button type="button" onClick={() => onSwitchCompany(c.id)} className="text-xs font-medium text-[#1F4E78] hover:underline cursor-pointer">
                  Switch
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
