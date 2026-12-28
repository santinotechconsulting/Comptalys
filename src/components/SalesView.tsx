import { useMemo, useState } from 'react';
import { Banknote, FileText, Plus, Printer, Trash2, X } from 'lucide-react';
import { computeAgedReceivables } from '../lib/accountingEngine';
import {
  createSalesDocumentWithJournal,
  recordInvoicePayment,
  updateInvoiceStatus,
} from '../lib/dataService';
import { getStandardProfile } from '../lib/accountingStandards';
import {
  addDaysISO,
  formatMoney,
  resolveInvoiceStatus,
  roundAmount,
  todayISO,
} from '../lib/syscohada';
import type {
  Company,
  CompanyDataset,
  DocItem,
  RecurringFreq,
  SalesDocType,
  SalesDocument,
} from '../types/accounting';

interface SalesViewProps {
  company: Company;
  dataset: CompanyDataset;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
  openCreateOnLoad?: boolean;
}

export function SalesView({ company, dataset, onRefresh, notify, openCreateOnLoad }: SalesViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const [subTab, setSubTab] = useState<'list' | 'ageing' | 'create'>(openCreateOnLoad ? 'create' : 'list');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [previewDoc, setPreviewDoc] = useState<SalesDocument | null>(null);
  const [payDoc, setPayDoc] = useState<SalesDocument | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payBankCode, setPayBankCode] = useState(std.codes.bank);
  const [payMethod, setPayMethod] = useState(std.id === 'ifrs_uk' ? 'BACS / Faster Payments' : 'Bank Transfer');
  const [payDate, setPayDate] = useState(todayISO());
  const [busy, setBusy] = useState(false);

  // Create form state
  const customers = useMemo(
    () => dataset.contacts.filter((c) => c.kind === 'customer' || c.kind === 'both'),
    [dataset.contacts]
  );
  const revAccounts = useMemo(() => dataset.accounts.filter((a) => a.type === 'revenue'), [dataset.accounts]);
  const treasuryAccounts = useMemo(
    () => dataset.accounts.filter((a) => a.classNum === 5 && a.code !== std.codes.transfer),
    [dataset.accounts, std.codes.transfer]
  );

  const [docType, setDocType] = useState<SalesDocType>('invoice');
  const [customerId, setCustomerId] = useState(customers[0]?.id || '');
  const [issueDate, setIssueDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDaysISO(todayISO(), 30));
  const [taxRate, setTaxRate] = useState(String(company.vatRate));
  const [recurringFreq, setRecurringFreq] = useState<RecurringFreq>('none');
  const [notes, setNotes] = useState(
    std.id === 'ifrs_uk'
      ? 'Payment via BACS / Faster Payments to company business bank account.'
      : 'Payment by bank transfer to company treasury account or Mobile Money.'
  );
  const [items, setItems] = useState<Array<{ description: string; accountCode: string; qty: string; price: string }>>([
    { description: '', accountCode: revAccounts[0]?.code || std.codes.defaultRevenue, qty: '1', price: '' },
  ]);

  const ageing = useMemo(() => computeAgedReceivables(dataset.invoices), [dataset.invoices]);

  const calcTotals = useMemo(() => {
    const subtotal = roundAmount(
      items.reduce((s, it) => s + (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), 0),
      company.currency
    );
    const rate = Math.max(0, parseFloat(taxRate) || 0);
    const taxAmount = roundAmount(subtotal * (rate / 100), company.currency);
    return { subtotal, taxAmount, total: subtotal + taxAmount, rate };
  }, [items, taxRate, company.currency]);

  const filteredDocs = useMemo(() => {
    return dataset.invoices.filter((d) => {
      const effectiveStatus = resolveInvoiceStatus(d.status, d.dueDate, d.total, d.amountPaid);
      if (filter !== 'all' && effectiveStatus !== filter && d.docType !== filter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return d.number.toLowerCase().includes(q) || d.customerName.toLowerCase().includes(q);
      }
      return true;
    });
  }, [dataset.invoices, filter, search]);

  const handleCreate = async (postNow: boolean) => {
    const cust = customers.find((c) => c.id === customerId) || customers[0];
    if (!cust) {
      notify('Please create a customer in Contacts first.', 'error');
      return;
    }
    const validItems: DocItem[] = items
      .filter((it) => it.description.trim() && (parseFloat(it.price) || 0) > 0)
      .map((it) => {
        const qty = Math.max(0.01, parseFloat(it.qty) || 1);
        const unitPrice = Math.max(0, parseFloat(it.price) || 0);
        return {
          description: it.description.trim().slice(0, 160),
          accountCode: it.accountCode || std.codes.defaultRevenue,
          quantity: qty,
          unitPrice,
          amount: roundAmount(qty * unitPrice, company.currency),
        };
      });
    if (!validItems.length) {
      notify('Add at least one line item with description and price.', 'error');
      return;
    }

    setBusy(true);
    try {
      const prefix = docType === 'quote' ? std.quotePrefix : docType === 'credit_note' ? std.creditPrefix : std.invoicePrefix;
      const seq = String(dataset.invoices.length + 1).padStart(3, '0');
      const number = `${prefix}-${company.fiscalYear}-${seq}`;

      await createSalesDocumentWithJournal(
        company.id,
        {
          docType,
          number,
          customerId: cust.id,
          customerName: cust.name,
          issueDate,
          dueDate,
          status: postNow ? 'sent' : 'draft',
          subtotal: calcTotals.subtotal,
          taxRate: calcTotals.rate,
          taxAmount: calcTotals.taxAmount,
          total: calcTotals.total,
          amountPaid: 0,
          currency: company.currency,
          notes,
          recurringFreq,
          templateStyle: 'executive',
          items: validItems,
        },
        dataset.accounts,
        postNow && docType !== 'quote',
        company.accountingStandard
      );

      setItems([{ description: '', accountCode: revAccounts[0]?.code || std.codes.defaultRevenue, qty: '1', price: '' }]);
      setSubTab('list');
      notify(postNow ? `${number} issued and posted to Sales Journal.` : `${number} saved as draft.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save sales document.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payDoc) return;
    const amt = roundAmount(parseFloat(payAmount) || 0, payDoc.currency);
    const remaining = payDoc.total - payDoc.amountPaid;
    if (amt <= 0 || amt > remaining + 0.01) {
      notify(`Enter an amount between 1 and ${formatMoney(remaining, payDoc.currency)}.`, 'error');
      return;
    }
    setBusy(true);
    try {
      await recordInvoicePayment(company.id, payDoc, amt, payDate, payBankCode, dataset.accounts, payMethod, company.accountingStandard);
      setPayDoc(null);
      notify(`Receipt recorded for ${payDoc.number} and posted to treasury ledger.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to record receipt.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Sales & Receivables</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Invoices, quotations, credit notes, partial receipts, and aged receivables (Account {std.codes.ar}).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSubTab(subTab === 'create' ? 'list' : 'create')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{subTab === 'create' ? 'Back to Invoices' : 'New Invoice / Quote'}</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg no-print">
        <button
          type="button"
          onClick={() => setSubTab('list')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'list' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          Documents ({dataset.invoices.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('ageing')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'ageing' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          AR Ageing Report
        </button>
        <button
          type="button"
          onClick={() => setSubTab('create')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'create' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          Create Document
        </button>
      </div>

      {subTab === 'list' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {['all', 'draft', 'sent', 'partially_paid', 'paid', 'overdue', 'quote'].map((st) => (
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
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer or number..."
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs w-56 focus:border-[#1F4E78] focus:outline-none"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="text-left px-5 py-2.5">Number</th>
                  <th className="text-left px-4 py-2.5">Customer</th>
                  <th className="text-left px-4 py-2.5">Issued</th>
                  <th className="text-left px-4 py-2.5">Due</th>
                  <th className="text-left px-4 py-2.5">Status</th>
                  <th className="text-right px-4 py-2.5">Total {std.id === 'ifrs_uk' ? 'Gross' : 'TTC'}</th>
                  <th className="text-right px-4 py-2.5">Balance Due</th>
                  <th className="text-right px-5 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDocs.map((docItem) => {
                  const st = resolveInvoiceStatus(docItem.status, docItem.dueDate, docItem.total, docItem.amountPaid);
                  const balance = Math.max(0, docItem.total - docItem.amountPaid);
                  return (
                    <tr key={docItem.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-2.5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {docItem.number}
                        {docItem.docType !== 'invoice' && (
                          <span className="ml-1.5 text-slate-400 font-sans">({docItem.docType.replace('_', ' ')})</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-800">{docItem.customerName}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">{docItem.issueDate}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">{docItem.dueDate}</td>
                      <td className="px-4 py-2.5 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            st === 'paid'
                              ? 'text-emerald-700'
                              : st === 'overdue'
                              ? 'text-red-700'
                              : st === 'partially_paid'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }
                        >
                          {st.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatMoney(docItem.total, docItem.currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatMoney(balance, docItem.currency)}
                      </td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(docItem)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1F4E78] hover:underline cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" /> Print
                        </button>
                        {docItem.docType === 'invoice' && st !== 'paid' && st !== 'cancelled' && st !== 'draft' && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayDoc(docItem);
                              setPayAmount(String(balance));
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" /> Receive
                          </button>
                        )}
                        {st === 'draft' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateInvoiceStatus(company.id, docItem.id, 'sent');
                              notify(`${docItem.number} marked as sent.`);
                              await onRefresh();
                            }}
                            className="text-xs font-medium text-slate-600 hover:underline cursor-pointer"
                          >
                            Mark sent
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!filteredDocs.length && (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-500">
                      No matching sales documents found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'ageing' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-display text-sm font-semibold text-slate-900">Accounts Receivable Ageing</h2>
            <p className="text-xs text-slate-500">Open customer invoice balances grouped by overdue days</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="text-left px-5 py-2.5">Customer</th>
                  <th className="text-right px-4 py-2.5">Current</th>
                  <th className="text-right px-4 py-2.5">1–30 Days</th>
                  <th className="text-right px-4 py-2.5">31–60 Days</th>
                  <th className="text-right px-4 py-2.5">61–90 Days</th>
                  <th className="text-right px-4 py-2.5">90+ Days</th>
                  <th className="text-right px-5 py-2.5">Total Due</th>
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
                  <tr>
                    <td colSpan={7} className="px-5 py-8 text-center font-sans text-xs text-slate-500">
                      No outstanding receivables to age.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'create' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Document Type</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as SalesDocType)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="invoice">{std.invoiceTitle}</option>
                <option value="quote">{std.quoteTitle}</option>
                <option value="credit_note">{std.creditNoteTitle}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Customer *</label>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {customers.length === 0 && <option value="">No customers yet</option>}
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Issue Date</label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-left px-3 py-2 w-48">Revenue Account</th>
                  <th className="text-right px-3 py-2 w-24">Qty</th>
                  <th className="text-right px-3 py-2 w-36">Unit Price ({std.id === 'ifrs_uk' ? 'Net' : 'HT'})</th>
                  <th className="text-right px-3 py-2 w-36">Line Total</th>
                  <th className="w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((it, idx) => {
                  const lineAmt = roundAmount((parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), company.currency);
                  return (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={it.description}
                          onChange={(e) => {
                            const next = [...items];
                            next[idx].description = e.target.value;
                            setItems(next);
                          }}
                          placeholder="Service or goods description"
                          className="w-full rounded border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={it.accountCode}
                          onChange={(e) => {
                            const next = [...items];
                            next[idx].accountCode = e.target.value;
                            setItems(next);
                          }}
                          className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs bg-white font-mono"
                        >
                          {revAccounts.map((a) => (
                            <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={it.qty}
                          onChange={(e) => {
                            const next = [...items];
                            next[idx].qty = e.target.value;
                            setItems(next);
                          }}
                          className="w-full text-right rounded border border-slate-200 px-2 py-1.5 text-xs font-mono tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="0"
                          value={it.price}
                          onChange={(e) => {
                            const next = [...items];
                            next[idx].price = e.target.value;
                            setItems(next);
                          }}
                          placeholder="0"
                          className="w-full text-right rounded border border-slate-200 px-2 py-1.5 text-xs font-mono tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs tabular-nums text-slate-800">
                        {formatMoney(lineAmt, company.currency)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setItems(items.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="px-3 py-2 bg-slate-50 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setItems([...items, { description: '', accountCode: revAccounts[0]?.code || std.codes.defaultRevenue, qty: '1', price: '' }])}
                className="text-xs font-medium text-[#1F4E78] hover:underline cursor-pointer"
              >
                + Add line item
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-3">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{std.taxLabel} Rate (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Recurring Schedule</label>
                  <select
                    value={recurringFreq}
                    onChange={(e) => setRecurringFreq(e.target.value as RecurringFreq)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="none">One-time</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="annual">Annual</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Terms / Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal ({std.id === 'ifrs_uk' ? 'Net' : 'HT'})</span>
                <span className="font-mono tabular-nums">{formatMoney(calcTotals.subtotal, company.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{std.taxLabel} ({calcTotals.rate}%)</span>
                <span className="font-mono tabular-nums">{formatMoney(calcTotals.taxAmount, company.currency)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                <span>Total ({std.id === 'ifrs_uk' ? 'Gross' : 'TTC'})</span>
                <span className="font-mono tabular-nums">{formatMoney(calcTotals.total, company.currency)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleCreate(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleCreate(true)}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer"
            >
              {busy ? 'Issuing...' : docType === 'quote' ? 'Issue Quotation' : 'Issue & Post to Ledger'}
            </button>
          </div>
        </div>
      )}

      {/* Receive Payment Modal */}
      {payDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <form onSubmit={handleRecordPayment} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">Record Customer Receipt</h3>
              <button type="button" onClick={() => setPayDoc(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              {payDoc.number} · {payDoc.customerName} · Remaining:{' '}
              <span className="font-mono font-semibold">{formatMoney(payDoc.total - payDoc.amountPaid, payDoc.currency)}</span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount Received</label>
                <input
                  type="number"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Deposit Account</label>
                <select
                  value={payBankCode}
                  onChange={(e) => setPayBankCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {treasuryAccounts.map((a) => (
                    <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Payment Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="BACS / Faster Payments">BACS / Faster Payments</option>
                  <option value="Card / Stripe">Card / Stripe</option>
                  <option value="MTN Mobile Money">MTN Mobile Money</option>
                  <option value="Orange Money">Orange Money</option>
                  <option value="Cheque">Cheque</option>
                  <option value="Cash">Cash</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPayDoc(null)} className="px-4 py-2 text-xs text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
              >
                {busy ? 'Posting...' : 'Post Receipt'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Invoice Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full p-8 print-surface">
            <div className="flex items-center justify-between mb-6 no-print">
              <h3 className="font-display text-sm font-semibold text-slate-700">Print-Ready Invoice Preview</h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>
                <button type="button" onClick={() => setPreviewDoc(null)} className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex justify-between items-start border-b border-slate-200 pb-6">
              <div>
                <div className="font-display text-2xl font-bold text-[#0F2942]">{company.name}</div>
                <div className="text-xs text-slate-600 mt-1 space-y-0.5">
                  <div>{company.address || `${company.city}, ${company.country}`}</div>
                  {company.taxId && <div className="font-mono">{std.regIdLabel}: {company.taxId}</div>}
                  {company.tradeRegister && <div className="font-mono">{std.tradeRegLabel}: {company.tradeRegister}</div>}
                  {company.phone && <div>Tel: {company.phone}</div>}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {previewDoc.docType === 'quote' ? std.quoteTitle : previewDoc.docType === 'credit_note' ? std.creditNoteTitle : std.invoiceTitle}
                </div>
                <div className="font-mono text-lg font-bold text-slate-900 mt-1">{previewDoc.number}</div>
                <div className="text-xs text-slate-600 mt-2 space-y-0.5 font-mono">
                  <div>Issued: {previewDoc.issueDate}</div>
                  <div>Due: {previewDoc.dueDate}</div>
                </div>
              </div>
            </div>

            <div className="py-5 text-sm">
              <div className="text-xs text-slate-500">Bill To</div>
              <div className="font-semibold text-slate-900 mt-0.5">{previewDoc.customerName}</div>
            </div>

            <table className="w-full text-sm border-y border-slate-200">
              <thead>
                <tr className="text-xs font-medium text-slate-500 bg-slate-50 border-b border-slate-200">
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-right px-3 py-2 w-20">Qty</th>
                  <th className="text-right px-3 py-2 w-32">Unit Price</th>
                  <th className="text-right px-3 py-2 w-36">Amount ({std.id === 'ifrs_uk' ? 'Net' : 'HT'})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewDoc.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2.5 text-slate-800">{it.description}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{it.quantity}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatMoney(it.unitPrice, previewDoc.currency)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatMoney(it.amount, previewDoc.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-5 flex justify-end">
              <div className="w-72 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal ({std.id === 'ifrs_uk' ? 'Net' : 'HT'})</span>
                  <span className="font-mono tabular-nums">{formatMoney(previewDoc.subtotal, previewDoc.currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">{std.taxLabel} ({previewDoc.taxRate}%)</span>
                  <span className="font-mono tabular-nums">{formatMoney(previewDoc.taxAmount, previewDoc.currency)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-900 font-bold text-slate-900">
                  <span>Total ({std.id === 'ifrs_uk' ? 'Gross' : 'TTC'})</span>
                  <span className="font-mono tabular-nums">{formatMoney(previewDoc.total, previewDoc.currency)}</span>
                </div>
                {previewDoc.amountPaid > 0 && (
                  <div className="flex justify-between text-emerald-700 text-xs">
                    <span>Paid to Date</span>
                    <span className="font-mono tabular-nums">{formatMoney(previewDoc.amountPaid, previewDoc.currency)}</span>
                  </div>
                )}
              </div>
            </div>

            {previewDoc.notes && (
              <div className="mt-8 pt-4 border-t border-slate-200 text-xs text-slate-500">
                {previewDoc.notes}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
