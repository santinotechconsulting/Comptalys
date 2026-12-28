import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { createContact, deleteContact } from '../lib/dataService';
import { getStandardProfile } from '../lib/accountingStandards';
import { formatMoney, resolveBillStatus, resolveInvoiceStatus } from '../lib/syscohada';
import type { Company, CompanyDataset } from '../types/accounting';

interface ContactsViewProps {
  company: Company;
  dataset: CompanyDataset;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
}

export function ContactsView({ company, dataset, onRefresh, notify }: ContactsViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const [filter, setFilter] = useState<'all' | 'customer' | 'supplier'>('all');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'customer' | 'supplier' | 'both'>('customer');
  const [taxId, setTaxId] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState(company.city || std.defaultCity);
  const [terms, setTerms] = useState('30');
  const [busy, setBusy] = useState(false);

  const balances = useMemo(() => {
    const arMap = new Map<string, number>();
    const apMap = new Map<string, number>();
    for (const inv of dataset.invoices) {
      if (inv.docType !== 'invoice') continue;
      const st = resolveInvoiceStatus(inv.status, inv.dueDate, inv.total, inv.amountPaid);
      if (st === 'draft' || st === 'cancelled' || st === 'paid') continue;
      arMap.set(inv.customerId, (arMap.get(inv.customerId) ?? 0) + Math.max(0, inv.total - inv.amountPaid));
    }
    for (const bill of dataset.bills) {
      if (bill.docType !== 'bill') continue;
      const st = resolveBillStatus(bill.status, bill.dueDate, bill.total, bill.amountPaid);
      if (st === 'draft' || st === 'cancelled' || st === 'paid') continue;
      apMap.set(bill.supplierId, (apMap.get(bill.supplierId) ?? 0) + Math.max(0, bill.total - bill.amountPaid));
    }
    return { arMap, apMap };
  }, [dataset.invoices, dataset.bills]);

  const filtered = dataset.contacts.filter((c) => {
    if (filter === 'all') return true;
    return c.kind === filter || c.kind === 'both';
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await createContact(company.id, {
        kind,
        name: name.trim(),
        taxId: taxId.trim(),
        email: email.trim(),
        phone: phone.trim(),
        city: city.trim(),
        address: city.trim(),
        paymentTermsDays: parseInt(terms, 10) || 30,
      });
      setName('');
      setTaxId('');
      setEmail('');
      setPhone('');
      notify(`Contact "${name.trim()}" added.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save contact.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900">Customers & Suppliers</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Third-party directory linked to Accounts Receivable ({std.codes.ar}) and Accounts Payable ({std.codes.ap}).
        </p>
      </div>

      <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-3">
          <label className="block text-xs font-medium text-slate-700 mb-1">Entity Name *</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={std.id === 'ifrs_uk' ? 'e.g. Albion Logistics Ltd' : 'e.g. Camrail SA'} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
          <select value={kind} onChange={(e) => setKind(e.target.value as 'customer' | 'supplier' | 'both')} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
            <option value="customer">Customer</option>
            <option value="supplier">Supplier</option>
            <option value="both">Both</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">{std.regIdLabel}</label>
          <input type="text" value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder={std.id === 'ifrs_uk' ? 'GB ...' : 'M0...'} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={std.id === 'ifrs_uk' ? 'ap@firm.co.uk' : 'ap@firm.cm'} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
        </div>
        <div className="sm:col-span-1">
          <label className="block text-xs font-medium text-slate-700 mb-1">Terms</label>
          <input type="number" value={terms} onChange={(e) => setTerms(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs font-mono" />
        </div>
        <div className="sm:col-span-2">
          <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Add Contact
          </button>
        </div>
      </form>

      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {(['all', 'customer', 'supplier'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${filter === f ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
          >
            {f === 'all' ? `All (${dataset.contacts.length})` : `${f}s`}
          </button>
        ))}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                <th className="text-left px-5 py-2.5">Name</th>
                <th className="text-left px-4 py-2.5">Type</th>
                <th className="text-left px-4 py-2.5">{std.regIdLabel}</th>
                <th className="text-left px-4 py-2.5">Email / City</th>
                <th className="text-right px-4 py-2.5">Receivable ({std.codes.ar})</th>
                <th className="text-right px-4 py-2.5">Payable ({std.codes.ap})</th>
                <th className="text-right px-5 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-2.5 font-medium text-slate-900 text-xs">{c.name}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 capitalize">{c.kind}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{c.taxId || '—'}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{c.email || '—'}{c.city ? ` · ${c.city}` : ''}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-900">
                    {balances.arMap.get(c.id) ? formatMoney(balances.arMap.get(c.id)!, company.currency) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-900">
                    {balances.apMap.get(c.id) ? formatMoney(balances.apMap.get(c.id)!, company.currency) : '—'}
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteContact(company.id, c.id);
                        notify('Contact removed.');
                        await onRefresh();
                      }}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label="Delete contact"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
