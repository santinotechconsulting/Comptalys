import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Eye,
  EyeOff,
  SlidersHorizontal,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeBalanceSheet,
  computeMonthlyPerformance,
  computeProfitAndLoss,
  computeVatReport,
} from '../lib/accountingEngine';
import { getStandardProfile } from '../lib/accountingStandards';
import { formatMoney, resolveBillStatus, resolveInvoiceStatus } from '../lib/syscohada';
import type {
  AppRoute,
  Company,
  CompanyDataset,
  DashboardWidgetId,
  InterfaceMode,
} from '../types/accounting';

interface DashboardViewProps {
  company: Company;
  dataset: CompanyDataset;
  fiscalYear: number;
  mode: InterfaceMode;
  onNavigate: (route: AppRoute) => void;
}

const DEFAULT_WIDGETS: Array<{ id: DashboardWidgetId; label: string; visible: boolean }> = [
  { id: 'kpis', label: 'Key Financial Balances & P&L', visible: true },
  { id: 'performance_chart', label: 'Monthly Revenue & Expenditure', visible: true },
  { id: 'cashflow_chart', label: 'Monthly Cash Flow Trend', visible: true },
  { id: 'receivables_payables', label: 'Outstanding Invoices & Supplier Bills', visible: true },
  { id: 'tax_reconcile', label: 'Tax Liabilities & Bank Reconciliation', visible: true },
  { id: 'recent_transactions', label: 'Recent Posted Journals', visible: true },
  { id: 'upcoming_obligations', label: 'Upcoming Payment Obligations', visible: true },
];

export function DashboardView({ company, dataset, fiscalYear, mode, onNavigate }: DashboardViewProps) {
  const storageKey = `comptalys_widgets_${company.id}`;
  const [widgets, setWidgets] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Array<{ id: DashboardWidgetId; visible: boolean }>;
        const mapped = parsed
          .map((p) => {
            const def = DEFAULT_WIDGETS.find((w) => w.id === p.id);
            return def ? { ...def, visible: p.visible } : null;
          })
          .filter(Boolean) as typeof DEFAULT_WIDGETS;
        if (mapped.length === DEFAULT_WIDGETS.length) return mapped;
      }
    } catch {
      // fallback to defaults
    }
    return DEFAULT_WIDGETS;
  });
  const [customizing, setCustomizing] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(widgets.map(({ id, visible }) => ({ id, visible }))));
    } catch {
      // ignore storage errors
    }
  }, [storageKey, widgets]);

  const std = getStandardProfile(company.accountingStandard);
  const dateFrom = `${fiscalYear}-01-01`;
  const dateTo = `${fiscalYear}-12-31`;

  const metrics = useMemo(() => {
    const standard = company.accountingStandard;
    const pl = computeProfitAndLoss(dataset.accounts, dataset.journals, dateFrom, dateTo);
    const bs = computeBalanceSheet(dataset.accounts, dataset.journals, dateTo, standard);
    const vat = computeVatReport(dataset.journals, dateFrom, dateTo, standard);
    const monthly = computeMonthlyPerformance(dataset.accounts, dataset.journals, fiscalYear, standard);

    const openInvoices = dataset.invoices.filter((i) => {
      if (i.docType !== 'invoice') return false;
      const st = resolveInvoiceStatus(i.status, i.dueDate, i.total, i.amountPaid);
      return st !== 'draft' && st !== 'cancelled' && st !== 'paid';
    });
    const overdueInvoices = openInvoices.filter(
      (i) => resolveInvoiceStatus(i.status, i.dueDate, i.total, i.amountPaid) === 'overdue'
    );
    const arTotal = openInvoices.reduce((s, i) => s + Math.max(0, i.total - i.amountPaid), 0);

    const openBills = dataset.bills.filter((b) => {
      if (b.docType !== 'bill') return false;
      const st = resolveBillStatus(b.status, b.dueDate, b.total, b.amountPaid);
      return st !== 'draft' && st !== 'cancelled' && st !== 'paid';
    });
    const overdueBills = openBills.filter(
      (b) => resolveBillStatus(b.status, b.dueDate, b.total, b.amountPaid) === 'overdue'
    );
    const apTotal = openBills.reduce((s, b) => s + Math.max(0, b.total - b.amountPaid), 0);

    const unreconciledTx = dataset.bankTransactions.filter((t) => t.status !== 'reconciled');
    const pendingJournals = dataset.journals.filter((j) => j.status === 'pending_approval' || j.status === 'draft');

    return { pl, bs, vat, monthly, openInvoices, overdueInvoices, arTotal, openBills, overdueBills, apTotal, unreconciledTx, pendingJournals };
  }, [dataset, dateFrom, dateTo, fiscalYear, company.accountingStandard]);

  const moveWidget = (index: number, delta: number) => {
    const next = [...widgets];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setWidgets(next);
  };

  const toggleWidget = (id: DashboardWidgetId) => {
    setWidgets(widgets.map((w) => (w.id === id ? { ...w, visible: !w.visible } : w)));
  };

  const renderWidget = (id: DashboardWidgetId) => {
    switch (id) {
      case 'kpis':
        return (
          <section key={id} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Cash & Bank Balances</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {formatMoney(metrics.bs.totalTreasury, company.currency)}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                {metrics.bs.treasuryAssets.length} active treasury account{metrics.bs.treasuryAssets.length === 1 ? '' : 's'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Total Income ({fiscalYear})</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
                {formatMoney(metrics.pl.totalRevenue, company.currency)}
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                Expenses: {formatMoney(metrics.pl.totalExpenses, company.currency, true)}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Net Profit / Loss</div>
              <div
                className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
                  metrics.pl.netIncome >= 0 ? 'text-slate-900' : 'text-red-700'
                }`}
              >
                {formatMoney(metrics.pl.netIncome, company.currency)}
              </div>
              <div className="mt-2 text-xs text-slate-500 tabular-nums">
                Margin:{' '}
                {metrics.pl.totalRevenue > 0
                  ? `${((metrics.pl.netIncome / metrics.pl.totalRevenue) * 100).toFixed(1)}%`
                  : '0.0%'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Net {std.taxLabel} Liability</div>
              <div
                className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
                  metrics.vat.netVatLiability > 0 ? 'text-slate-900' : 'text-emerald-700'
                }`}
              >
                {formatMoney(metrics.vat.netVatLiability, company.currency)}
              </div>
              <div className="mt-2 text-xs text-slate-500">
                {metrics.vat.netVatLiability >= 0 ? `Payable to ${std.taxAuthority}` : `${std.taxLabel} credit carry-forward`}
              </div>
            </div>
          </section>
        );

      case 'performance_chart':
        return (
          <section key={id} className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">Monthly Financial Performance</h2>
                <p className="text-xs text-slate-500">
                  {std.id === 'ifrs_uk' ? `Revenue vs Cost of Sales & Operating Expenses — ${fiscalYear}` : `Revenue (Class 7) vs Operating Expenditure (Class 6) — ${fiscalYear}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1F4E78] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open P&L Report</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.monthly} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(0)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  />
                  <Tooltip
                    formatter={(val) => formatMoney(Number(val ?? 0), company.currency)}
                    contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                  />
                  <Bar dataKey="revenue" name="Revenue" fill="#0F2942" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="expenses" name="Expenses" fill="#94A3B8" radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        );

      case 'cashflow_chart':
        return (
          <section key={id} className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">Cash Flow Movement</h2>
                <p className="text-xs text-slate-500">
                  {std.id === 'ifrs_uk' ? 'Cash and bank inflows vs outflows' : 'Treasury inflows and outflows across Class 5 accounts'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('banking')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1F4E78] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Open Banking</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.monthly} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cashInGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#15803D" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#15803D" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(0)}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))}
                  />
                  <Tooltip
                    formatter={(val) => formatMoney(Number(val ?? 0), company.currency)}
                    contentStyle={{ borderRadius: 8, border: '1px solid #E2E8F0', fontSize: 12 }}
                  />
                  <Area type="monotone" dataKey="cashIn" name="Cash In" stroke="#15803D" strokeWidth={2} fill="url(#cashInGrad)" />
                  <Area type="monotone" dataKey="cashOut" name="Cash Out" stroke="#B91C1C" strokeWidth={1.75} fillOpacity={0} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>
        );

      case 'receivables_payables':
        return (
          <section key={id} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900">Outstanding Customer Invoices</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('sales')}
                  className="text-xs font-medium text-[#1F4E78] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View sales
                </button>
              </div>
              <div className="mt-3 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {formatMoney(metrics.arTotal, company.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {metrics.openInvoices.length} unpaid invoice{metrics.openInvoices.length === 1 ? '' : 's'}
                {metrics.overdueInvoices.length > 0 && (
                  <>
                    {' · '}
                    <span className="text-red-700 font-medium">{metrics.overdueInvoices.length} overdue</span>
                  </>
                )}
              </div>
              <div className="mt-4 divide-y divide-slate-100">
                {metrics.openInvoices.slice(0, 4).map((inv) => {
                  const st = resolveInvoiceStatus(inv.status, inv.dueDate, inv.total, inv.amountPaid);
                  return (
                    <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{inv.customerName}</div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">{inv.number}</span> · Due {inv.dueDate} ·{' '}
                          <span className={st === 'overdue' ? 'text-red-700 font-medium' : 'text-slate-600'}>
                            {st.replace('_', ' ')}
                          </span>
                        </div>
                      </div>
                      <div className="font-mono text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                        {formatMoney(inv.total - inv.amountPaid, company.currency)}
                      </div>
                    </div>
                  );
                })}
                {!metrics.openInvoices.length && (
                  <p className="py-4 text-xs text-slate-500">All posted customer invoices are settled.</p>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900">Outstanding Supplier Bills</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('purchases')}
                  className="text-xs font-medium text-[#1F4E78] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  View purchases
                </button>
              </div>
              <div className="mt-3 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                {formatMoney(metrics.apTotal, company.currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {metrics.openBills.length} unpaid bill{metrics.openBills.length === 1 ? '' : 's'}
                {metrics.overdueBills.length > 0 && (
                  <>
                    {' · '}
                    <span className="text-red-700 font-medium">{metrics.overdueBills.length} overdue</span>
                  </>
                )}
              </div>
              <div className="mt-4 divide-y divide-slate-100">
                {metrics.openBills.slice(0, 4).map((bill) => {
                  const st = resolveBillStatus(bill.status, bill.dueDate, bill.total, bill.amountPaid);
                  return (
                    <div key={bill.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">{bill.supplierName}</div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">{bill.number}</span> · Due {bill.dueDate} ·{' '}
                          <span className={st === 'overdue' ? 'text-red-700 font-medium' : 'text-slate-600'}>
                            {st.replace('_', ' ')}
                          </span>
                        </div>
                      </div>
                      <div className="font-mono text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                        {formatMoney(bill.total - bill.amountPaid, company.currency)}
                      </div>
                    </div>
                  );
                })}
                {!metrics.openBills.length && (
                  <p className="py-4 text-xs text-slate-500">No unpaid supplier obligations pending.</p>
                )}
              </div>
            </div>
          </section>
        );

      case 'tax_reconcile':
        return (
          <section key={id} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <h2 className="font-display text-sm font-semibold text-slate-900">Tax & {std.taxLabel} Reconciliation</h2>
              <p className="text-xs text-slate-500 mt-0.5">Rate: {company.vatRate}% · Fiscal Year {fiscalYear} · {std.taxAuthority}</p>
              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">{std.id === 'ifrs_uk' ? `Output ${std.taxLabel}` : `Collected ${std.taxLabel}`} (Account {std.codes.vatOut})</dt>
                  <dd className="font-mono tabular-nums text-slate-900">{formatMoney(metrics.vat.vatCollected, company.currency)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-600">{std.id === 'ifrs_uk' ? `Input ${std.taxLabel}` : `Deductible ${std.taxLabel}`} (Account {std.codes.vatIn})</dt>
                  <dd className="font-mono tabular-nums text-emerald-700">- {formatMoney(metrics.vat.vatDeductible, company.currency)}</dd>
                </div>
                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between font-semibold">
                  <dt className="text-slate-900">Net {std.taxLabel} {metrics.vat.netVatLiability >= 0 ? 'Payable' : 'Credit'}</dt>
                  <dd className="font-mono tabular-nums text-slate-900">{formatMoney(metrics.vat.netVatLiability, company.currency)}</dd>
                </div>
              </dl>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900">Accounts Requiring Attention</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('accountant')}
                  className="text-xs font-medium text-[#1F4E78] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open workspace
                </button>
              </div>
              <div className="mt-4 divide-y divide-slate-100 text-sm">
                <button
                  type="button"
                  onClick={() => onNavigate('banking')}
                  className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg cursor-pointer"
                >
                  <span className="text-slate-700">Unreconciled bank statement lines</span>
                  <span className={`font-mono font-semibold tabular-nums ${metrics.unreconciledTx.length ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {metrics.unreconciledTx.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('accountant')}
                  className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg cursor-pointer"
                >
                  <span className="text-slate-700">Journals awaiting review / posting</span>
                  <span className={`font-mono font-semibold tabular-nums ${metrics.pendingJournals.length ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {metrics.pendingJournals.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('accountant')}
                  className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg cursor-pointer"
                >
                  <span className="text-slate-700">Period-end closing checklist</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {dataset.closingTasks.filter((t) => t.completed).length}/{dataset.closingTasks.length}
                  </span>
                </button>
              </div>
            </div>
          </section>
        );

      case 'recent_transactions':
        return (
          <section key={id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                {mode === 'simple' ? 'Recent Accounting Entries' : 'Recent Journal Entries'}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('bookkeeping')}
                className="text-xs font-medium text-[#1F4E78] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Record transaction
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                    <th className="text-left px-5 py-2.5">Date</th>
                    <th className="text-left px-4 py-2.5">Reference</th>
                    <th className="text-left px-4 py-2.5">Description</th>
                    <th className="text-left px-4 py-2.5">Status</th>
                    <th className="text-right px-5 py-2.5">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dataset.journals.slice(0, 6).map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">{j.date}</td>
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">{j.reference}</td>
                      <td className="px-4 py-2.5 text-slate-700 max-w-xs truncate">{j.description}</td>
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                        <span
                          className={
                            j.status === 'posted'
                              ? 'text-emerald-700 font-medium'
                              : j.status === 'reversed'
                              ? 'text-red-700 font-medium'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {j.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                        {formatMoney(j.totalDebit, company.currency)}
                      </td>
                    </tr>
                  ))}
                  {!dataset.journals.length && (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">
                        No transactions recorded yet. Record money in, money out, or an invoice to populate your ledger.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        );

      case 'upcoming_obligations': {
        const upcoming = [
          ...metrics.openBills.map((b) => ({
            id: b.id,
            title: `${b.supplierName} (${b.number})`,
            dueDate: b.dueDate,
            amount: b.total - b.amountPaid,
            kind: 'Supplier Bill',
          })),
          ...(metrics.vat.netVatLiability > 0
            ? [
                {
                  id: 'vat_due',
                  title: `${std.taxAuthority} ${std.taxLabel} Return Obligation`,
                  dueDate: `${fiscalYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}-15`,
                  amount: metrics.vat.netVatLiability,
                  kind: 'Tax Obligation',
                },
              ]
            : []),
        ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

        return (
          <section key={id} className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900">Upcoming Payment Obligations</h2>
            <div className="mt-3 divide-y divide-slate-100">
              {upcoming.slice(0, 5).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <div className="text-slate-900 font-medium truncate">{item.title}</div>
                    <div className="text-xs text-slate-500">
                      {item.kind} · Due <span className="font-mono">{item.dueDate}</span>
                    </div>
                  </div>
                  <div className="font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap shrink-0">
                    {formatMoney(item.amount, company.currency)}
                  </div>
                </div>
              ))}
              {!upcoming.length && (
                <p className="py-4 text-xs text-slate-500">No upcoming obligations due.</p>
              )}
            </div>
          </section>
        );
      }
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {mode === 'simple' ? 'Financial Overview' : 'Executive Accounting Dashboard'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {company.name} · {company.city ? `${company.city}, ` : ''}{company.country} · {std.name} · FY {fiscalYear} · {company.currency}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCustomizing((v) => !v)}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{customizing ? 'Done customizing' : 'Customize widgets'}</span>
        </button>
      </div>

      {customizing && (
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-slate-700 mb-3">
            Toggle visibility and reorder dashboard sections
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {widgets.map((w, idx) => (
              <div
                key={w.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
              >
                <span className={`truncate ${w.visible ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
                  {w.label}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveWidget(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                    aria-label="Move up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveWidget(idx, 1)}
                    disabled={idx === widgets.length - 1}
                    className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                    aria-label="Move down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleWidget(w.id)}
                    className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                    aria-label={w.visible ? 'Hide widget' : 'Show widget'}
                  >
                    {w.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {widgets.filter((w) => w.visible).map((w) => renderWidget(w.id))}
    </div>
  );
}
