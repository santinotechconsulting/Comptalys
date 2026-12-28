import { useMemo, useState } from 'react';
import { Banknote, Paperclip, Plus, Trash2, X } from 'lucide-react';
import { computeAgedPayables } from '../lib/accountingEngine';
import { createBillWithJournal, recordBillPayment } from '../lib/dataService';
import { getStandardProfile } from '../lib/accountingStandards';
import { addDaysISO, formatMoney, resolveBillStatus, roundAmount, todayISO } from '../lib/syscohada';
import type { BillDocType, Company, CompanyDataset, DocItem, RecurringFreq, SupplierBill } from '../types/accounting';

interface PurchasesViewProps {
  company: Company;
  dataset: CompanyDataset;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
  openCreateOnLoad?: boolean;
}

export function PurchasesView({ company, dataset, onRefresh, notify, openCreateOnLoad }: PurchasesViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const [subTab, setSubTab] = useState<'list' | 'ageing' | 'create'>(openCreateOnLoad ? 'create' : 'list');
  const [filter, setFilter] = useState('all');
  const [payBill, setPayBill] = useState<SupplierBill | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payBankCode, setPayBankCode] = useState(std.codes.bank);
  const [payMethod, setPayMethod] = useState(std.id === 'ifrs_uk' ? 'BACS / Bank Transfer' : 'Bank Transfer');
  const [payDate, setPayDate] = useState(todayISO());
  const [busy, setBusy] = useState(false);

  const suppliers = useMemo(
    () => dataset.contacts.filter((c) => c.kind === 'supplier' || c.kind === 'both'),
    [dataset.contacts]
  );
  const expAccounts = useMemo(
    () => dataset.accounts.filter((a) => a.type === 'expense' || a.classNum === 2),
    [dataset.accounts]
  );
  const treasuryAccounts = useMemo(
    () => dataset.accounts.filter((a) => a.classNum === 5 && a.code !== std.codes.transfer),
    [dataset.accounts, std.codes.transfer]
  );

  const [docType, setDocType] = useState<BillDocType>('bill');
  const [supplierId, setSupplierId] = useState(suppliers[0]?.id || '');
  const [billNumber, setBillNumber] = useState('');
  const [issueDate, setIssueDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDaysISO(todayISO(), 30));
  const [taxRate, setTaxRate] = useState(String(company.vatRate));
  const [recurringFreq, setRecurringFreq] = useState<RecurringFreq>('none');
  const [attachmentName, setAttachmentName] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<Array<{ description: string; accountCode: string; qty: string; price: string }>>([
    { description: '', accountCode: std.codes.defaultExpense, qty: '1', price: '' },
  ]);

  const ageing = useMemo(() => computeAgedPayables(dataset.bills), [dataset.bills]);

  const totals = useMemo(() => {
    const subtotal = roundAmount(
      items.reduce((s, it) => s + (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), 0),
      company.currency
    );
    const rate = Math.max(0, parseFloat(taxRate) || 0);
    const taxAmount = roundAmount(subtotal * (rate / 100), company.currency);
    return { subtotal, taxAmount, total: subtotal + taxAmount, rate };
  }, [items, taxRate, company.currency]);

  const filtered = useMemo(() => {
    return dataset.bills.filter((b) => {
      if (filter === 'all') return true;
      return resolveBillStatus(b.status, b.dueDate, b.total, b.amountPaid) === filter;
    });
  }, [dataset.bills, filter]);

  const handleCreate = async (postNow: boolean) => {
    const sup = suppliers.find((s) => s.id === supplierId) || suppliers[0];
    if (!sup) {
      notify('Please add a supplier in Contacts first.', 'error');
      return;
    }
    const validItems: DocItem[] = items
      .filter((it) => it.description.trim() && (parseFloat(it.price) || 0) > 0)
      .map((it) => {
        const qty = Math.max(0.01, parseFloat(it.qty) || 1);
        const unitPrice = Math.max(0, parseFloat(it.price) || 0);
        return {
          description: it.description.trim().slice(0, 160),
          accountCode: it.accountCode || std.codes.defaultExpense,
          quantity: qty,
          unitPrice,
          amount: roundAmount(qty * unitPrice, company.currency),
        };
      });
    if (!validItems.length) {
      notify('Add at least one bill line item.', 'error');
      return;
    }
    setBusy(true);
    try {
      const seq = String(dataset.bills.length + 1).padStart(3, '0');
      const num = billNumber.trim() || `${std.billPrefix}-${company.fiscalYear}-${seq}`;
      await createBillWithJournal(
        company.id,
        {
          docType,
          number: num,
          supplierId: sup.id,
          supplierName: sup.name,
          issueDate,
          dueDate,
          status: postNow ? 'received' : 'draft',
          subtotal: totals.subtotal,
          taxRate: totals.rate,
          taxAmount: totals.taxAmount,
          total: totals.total,
          amountPaid: 0,
          currency: company.currency,
          notes,
          attachmentName,
          recurringFreq,
          items: validItems,
        },
        dataset.accounts,
        postNow,
        company.accountingStandard
      );
      setBillNumber('');
      setAttachmentName('');
      setItems([{ description: '', accountCode: std.codes.defaultExpense, qty: '1', price: '' }]);
      setSubTab('list');
      notify(postNow ? `${num} entered and posted to Purchases Journal.` : `${num} saved as draft.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save supplier bill.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payBill) return;
    const amt = roundAmount(parseFloat(payAmount) || 0, payBill.currency);
    const rem = payBill.total - payBill.amountPaid;
    if (amt <= 0 || amt > rem + 0.01) {
      notify(`Enter an amount between 1 and ${formatMoney(rem, payBill.currency)}.`, 'error');
      return;
    }
    setBusy(true);
    try {
      await recordBillPayment(company.id, payBill, amt, payDate, payBankCode, dataset.accounts, payMethod, company.accountingStandard);
      setPayBill(null);
      notify(`Payment posted for supplier bill ${payBill.number}.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to post payment.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Purchases & Payables</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Supplier bills, credit notes, partial settlements, attachments, and AP ageing (Account {std.codes.ap}).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSubTab(subTab === 'create' ? 'list' : 'create')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{subTab === 'create' ? 'Back to Bills' : 'Enter Supplier Bill'}</span>
        </button>
      </div>

      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setSubTab('list')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'list' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          Bills ({dataset.bills.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('ageing')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'ageing' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          AP Ageing Report
        </button>
        <button
          type="button"
          onClick={() => setSubTab('create')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'create' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          Enter Bill
        </button>
      </div>

      {subTab === 'list' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-wrap gap-1.5">
            {['all', 'received', 'partially_paid', 'paid', 'overdue', 'draft'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-2.5 py-1 text-xs rounded-md font-medium cursor-pointer ${
                  filter === st ? 'bg-[#0F2942] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {st === 'all' ? 'All' : st.replace('_', ' ')}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="text-left px-5 py-2.5">Bill #</th>
                  <th className="text-left px-4 py-2.5">Supplier</th>
                  <th className="text-left px-4 py-2.5">Due Date</th>
                  <th className="text-left px-4 py-2.5">Status</th>
                  <th className="text-left px-4 py-2.5">Attachment</th>
                  <th className="text-right px-4 py-2.5">Total {std.id === 'ifrs_uk' ? 'Gross' : 'TTC'}</th>
                  <th className="text-right px-4 py-2.5">Balance Due</th>
                  <th className="text-right px-5 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((b) => {
                  const st = resolveBillStatus(b.status, b.dueDate, b.total, b.amountPaid);
                  const balance = Math.max(0, b.total - b.amountPaid);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-2.5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">{b.number}</td>
                      <td className="px-4 py-2.5 text-slate-800">{b.supplierName}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">{b.dueDate}</td>
                      <td className="px-4 py-2.5 text-xs font-medium whitespace-nowrap">
                        <span className={st === 'paid' ? 'text-emerald-700' : st === 'overdue' ? 'text-red-700' : st === 'partially_paid' ? 'text-amber-700' : 'text-slate-600'}>
                          {st.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">
                        {b.attachmentName ? (
                          <span className="inline-flex items-center gap-1"><Paperclip className="w-3 h-3" /> {b.attachmentName}</span>
                        ) : (
                          <span className="text-amber-700">Missing</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">{formatMoney(b.total, b.currency)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">{formatMoney(balance, b.currency)}</td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap">
                        {st !== 'paid' && st !== 'cancelled' && st !== 'draft' && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayBill(b);
                              setPayAmount(String(balance));
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#1F4E78] hover:underline cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" /> Pay
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!filtered.length && (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-500">
                      No supplier bills matching this filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'ageing' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-display text-sm font-semibold text-slate-900">Accounts Payable Ageing</h2>
            <p className="text-xs text-slate-500">Unpaid supplier obligations grouped by overdue days</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="text-left px-5 py-2.5">Supplier</th>
                  <th className="text-right px-4 py-2.5">Current</th>
                  <th className="text-right px-4 py-2.5">1–30 Days</th>
                  <th className="text-right px-4 py-2.5">31–60 Days</th>
                  <th className="text-right px-4 py-2.5">61–90 Days</th>
                  <th className="text-right px-4 py-2.5">90+ Days</th>
                  <th className="text-right px-5 py-2.5">Total Owed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-xs tabular-nums">
                {ageing.map((r) => (
                  <tr key={r.contactId}>
                    <td className="px-5 py-2.5 font-sans text-sm font-medium text-slate-900">{r.contactName}</td>
                    <td className="px-4 py-2.5 text-right">{formatMoney(r.current, company.currency)}</td>
                    <td className="px-4 py-2.5 text-right">{formatMoney(r.d1_30, company.currency)}</td>
                    <td className="px-4 py-2.5 text-right text-amber-700">{formatMoney(r.d31_60, company.currency)}</td>
                    <td className="px-4 py-2.5 text-right text-red-700">{formatMoney(r.d61_90, company.currency)}</td>
                    <td className="px-4 py-2.5 text-right text-red-700 font-semibold">{formatMoney(r.d90plus, company.currency)}</td>
                    <td className="px-5 py-2.5 text-right font-semibold text-slate-900">{formatMoney(r.total, company.currency)}</td>
                  </tr>
                ))}
                {!ageing.length && (
                  <tr><td colSpan={7} className="px-5 py-8 text-center font-sans text-xs text-slate-500">All supplier accounts are settled.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'create' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select value={docType} onChange={(e) => setDocType(e.target.value as BillDocType)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="bill">Supplier Bill</option>
                <option value="credit_note">Supplier Credit Note</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier *</label>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                {suppliers.length === 0 && <option value="">No suppliers yet</option>}
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Supplier Invoice #</label>
              <input type="text" value={billNumber} onChange={(e) => setBillNumber(e.target.value)} placeholder="Auto if empty" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-left px-3 py-2 w-52">Expense / Asset Account</th>
                  <th className="text-right px-3 py-2 w-24">Qty</th>
                  <th className="text-right px-3 py-2 w-36">Unit Cost ({std.id === 'ifrs_uk' ? 'Net' : 'HT'})</th>
                  <th className="text-right px-3 py-2 w-32">Amount</th>
                  <th className="w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2">
                      <input type="text" value={it.description} onChange={(e) => { const n = [...items]; n[idx].description = e.target.value; setItems(n); }} placeholder="Goods or service purchased" className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs" />
                    </td>
                    <td className="px-3 py-2">
                      <select value={it.accountCode} onChange={(e) => { const n = [...items]; n[idx].accountCode = e.target.value; setItems(n); }} className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs bg-white font-mono">
                        {expAccounts.map((a) => <option key={a.code} value={a.code}>{a.code} — {a.name}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" min="0.01" step="0.01" value={it.qty} onChange={(e) => { const n = [...items]; n[idx].qty = e.target.value; setItems(n); }} className="w-full text-right rounded border border-slate-200 px-2 py-1.5 text-xs font-mono tabular-nums" />
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" min="0" value={it.price} onChange={(e) => { const n = [...items]; n[idx].price = e.target.value; setItems(n); }} className="w-full text-right rounded border border-slate-200 px-2 py-1.5 text-xs font-mono tabular-nums" />
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs tabular-nums">
                      {formatMoney((parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), company.currency)}
                    </td>
                    <td className="px-2 py-2 text-center">
                      {items.length > 1 && <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="text-slate-400 hover:text-red-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-3 py-2 bg-slate-50 border-t border-slate-100">
              <button type="button" onClick={() => setItems([...items, { description: '', accountCode: std.codes.defaultExpense, qty: '1', price: '' }])} className="text-xs font-medium text-[#1F4E78] hover:underline cursor-pointer">+ Add line</button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date</label>
                <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{std.taxLabel} Rate (%)</label>
                <input type="number" step="0.01" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Supporting Document Reference</label>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => setAttachmentName(e.target.files?.[0]?.name || '')}
                  className="w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-2.5 file:rounded file:border-0 file:bg-slate-100 file:text-xs file:font-medium"
                />
                {attachmentName && <p className="text-xs text-emerald-700 mt-1">Attached: {attachmentName}</p>}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Recurring Bill</label>
                <select value={recurringFreq} onChange={(e) => setRecurringFreq(e.target.value as RecurringFreq)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                  <option value="none">One-time</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Internal approval memo" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-600">Subtotal ({std.id === 'ifrs_uk' ? 'Net' : 'HT'})</span><span className="font-mono tabular-nums">{formatMoney(totals.subtotal, company.currency)}</span></div>
              <div className="flex justify-between"><span className="text-slate-600">{std.id === 'ifrs_uk' ? `Input ${std.taxLabel}` : `Deductible ${std.taxLabel}`} ({totals.rate}%)</span><span className="font-mono tabular-nums">{formatMoney(totals.taxAmount, company.currency)}</span></div>
              <div className="pt-2 border-t border-slate-200 flex justify-between font-bold"><span>Total ({std.id === 'ifrs_uk' ? 'Gross' : 'TTC'})</span><span className="font-mono tabular-nums">{formatMoney(totals.total, company.currency)}</span></div>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-100">
            <button type="button" disabled={busy} onClick={() => handleCreate(false)} className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer">
              Save Draft
            </button>
            <button type="button" disabled={busy} onClick={() => handleCreate(true)} className="px-5 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer">
              {busy ? 'Posting...' : 'Enter & Post to Purchases Journal'}
            </button>
          </div>
        </div>
      )}

      {payBill && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handlePay} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">Record Supplier Payment</h3>
              <button type="button" onClick={() => setPayBill(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-xs text-slate-600">
              {payBill.number} · {payBill.supplierName} · Balance: <span className="font-mono font-semibold">{formatMoney(payBill.total - payBill.amountPaid, payBill.currency)}</span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount Paid</label>
                <input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pay From</label>
                <select value={payBankCode} onChange={(e) => setPayBankCode(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                  {treasuryAccounts.map((a) => <option key={a.code} value={a.code}>{a.code} — {a.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Method</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="BACS / Faster Payments">BACS / Faster Payments</option>
                  <option value="Direct Debit">Direct Debit</option>
                  <option value="Cheque">Cheque</option>
                  <option value="MTN Mobile Money">MTN Mobile Money</option>
                  <option value="Cash">Cash</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayBill(null)} className="px-4 py-2 text-xs text-slate-600 cursor-pointer">Cancel</button>
              <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer">
                {busy ? 'Posting...' : 'Post Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
