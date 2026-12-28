import { useMemo, useState } from 'react';
import { Bookmark, Download, Printer, Search, Trash2, X } from 'lucide-react';
import {
  computeAgedPayables,
  computeAgedReceivables,
  computeAnnualDepreciation,
  computeBalanceSheet,
  computeBudgetVsActual,
  computeCashFlow,
  computeFinancialRatios,
  computeGeneralLedger,
  computeProfitAndLoss,
  computeTrialBalance,
  computeVatReport,
} from '../lib/accountingEngine';
import { deleteSavedReport, saveReportConfig } from '../lib/dataService';
import { exportToCsv, exportToExcel } from '../lib/exportUtils';
import { getStandardProfile } from '../lib/accountingStandards';
import { formatMoney } from '../lib/syscohada';
import type { Company, CompanyDataset } from '../types/accounting';

interface ReportsViewProps {
  company: Company;
  dataset: CompanyDataset;
  fiscalYear: number;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
}

const REPORT_LIBRARY = [
  { key: 'pnl', group: 'Financial Statements', title: 'Profit and Loss Statement' },
  { key: 'balance_sheet', group: 'Financial Statements', title: 'Balance Sheet (Bilan)' },
  { key: 'cash_flow', group: 'Financial Statements', title: 'Cash Flow Statement' },
  { key: 'ratios', group: 'Financial Statements', title: 'Financial Ratios' },
  { key: 'trial_balance', group: 'Ledgers & Audit', title: 'Trial Balance' },
  { key: 'general_ledger', group: 'Ledgers & Audit', title: 'General Ledger' },
  { key: 'journal_report', group: 'Ledgers & Audit', title: 'Journal Report' },
  { key: 'account_tx', group: 'Ledgers & Audit', title: 'Account Transactions' },
  { key: 'customer_bal', group: 'Sales & Receivables', title: 'Customer Balances' },
  { key: 'aged_ar', group: 'Sales & Receivables', title: 'Aged Receivables' },
  { key: 'revenue_analysis', group: 'Sales & Receivables', title: 'Revenue Analysis' },
  { key: 'supplier_bal', group: 'Purchases & Payables', title: 'Supplier Balances' },
  { key: 'aged_ap', group: 'Purchases & Payables', title: 'Aged Payables' },
  { key: 'expense_analysis', group: 'Purchases & Payables', title: 'Expense Analysis' },
  { key: 'vat_report', group: 'Tax & Compliance', title: 'VAT / TVA Report' },
  { key: 'tax_liability', group: 'Tax & Compliance', title: 'Tax Liability Report' },
  { key: 'bank_recon', group: 'Banking & Assets', title: 'Bank Reconciliation Report' },
  { key: 'fixed_assets', group: 'Banking & Assets', title: 'Fixed Assets Register' },
  { key: 'depreciation', group: 'Banking & Assets', title: 'Depreciation Report' },
  { key: 'budget_actual', group: 'Planning', title: 'Budget versus Actual' },
] as const;

export function ReportsView({ company, dataset, fiscalYear, onRefresh, notify }: ReportsViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const [selectedKey, setSelectedKey] = useState<string>('pnl');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState(`${fiscalYear}-01-01`);
  const [dateTo, setDateTo] = useState(`${fiscalYear}-12-31`);
  const [comparePrior, setComparePrior] = useState(false);
  const [drillAccount, setDrillAccount] = useState<string | null>(null);
  const [saveName, setSaveName] = useState('');

  const dynamicLibrary = useMemo(
    () =>
      REPORT_LIBRARY.map((r) => {
        if (r.key === 'balance_sheet') {
          return { ...r, title: std.id === 'ifrs_uk' ? 'Balance Sheet' : 'Balance Sheet (Bilan)' };
        }
        if (r.key === 'vat_report') {
          return { ...r, title: `${std.taxLabel} Report` };
        }
        return r;
      }),
    [std.id, std.taxLabel]
  );

  const filteredLibrary = useMemo(
    () =>
      dynamicLibrary.filter(
        (r) =>
          !search.trim() ||
          r.title.toLowerCase().includes(search.toLowerCase()) ||
          r.group.toLowerCase().includes(search.toLowerCase())
      ),
    [dynamicLibrary, search]
  );

  const priorFrom = `${parseInt(dateFrom.slice(0, 4), 10) - 1}${dateFrom.slice(4)}`;
  const priorTo = `${parseInt(dateTo.slice(0, 4), 10) - 1}${dateTo.slice(4)}`;

  const reportData = useMemo(() => {
    const pl = computeProfitAndLoss(dataset.accounts, dataset.journals, dateFrom, dateTo);
    const plPrior = computeProfitAndLoss(dataset.accounts, dataset.journals, priorFrom, priorTo);
    const bs = computeBalanceSheet(dataset.accounts, dataset.journals, dateTo, company.accountingStandard);
    const cf = computeCashFlow(dataset.accounts, dataset.journals, dateFrom, dateTo, company.accountingStandard);
    const tb = computeTrialBalance(dataset.accounts, dataset.journals, dateFrom, dateTo);
    const gl = computeGeneralLedger(dataset.accounts, dataset.journals, undefined, dateFrom, dateTo);
    const ar = computeAgedReceivables(dataset.invoices, dateTo);
    const ap = computeAgedPayables(dataset.bills, dateTo);
    const vat = computeVatReport(dataset.journals, dateFrom, dateTo, company.accountingStandard);
    const ratios = computeFinancialRatios(dataset.accounts, dataset.journals, dateFrom, dateTo, company.accountingStandard);
    const budget = computeBudgetVsActual(dataset.budgets, dataset.accounts, dataset.journals, fiscalYear);
    return { pl, plPrior, bs, cf, tb, gl, ar, ap, vat, ratios, budget };
  }, [dataset, dateFrom, dateTo, priorFrom, priorTo, fiscalYear, company.accountingStandard]);

  const drillRows = useMemo(() => {
    if (!drillAccount) return [];
    return computeGeneralLedger(dataset.accounts, dataset.journals, drillAccount, dateFrom, dateTo);
  }, [drillAccount, dataset, dateFrom, dateTo]);

  const currentMeta = dynamicLibrary.find((r) => r.key === selectedKey) || dynamicLibrary[0];

  const buildExportRows = (): Array<Record<string, string | number>> => {
    switch (selectedKey) {
      case 'pnl':
      case 'revenue_analysis':
      case 'expense_analysis':
        return [
          ...reportData.pl.revenues.map((r) => ({ Section: 'Revenue', Code: r.code, Account: r.name, Amount: r.amount })),
          ...reportData.pl.expenses.map((e) => ({ Section: 'Expense', Code: e.code, Account: e.name, Amount: e.amount })),
          { Section: 'Summary', Code: '', Account: 'Net Income', Amount: reportData.pl.netIncome },
        ];
      case 'trial_balance':
        return reportData.tb.map((r) => ({
          Code: r.code,
          Account: r.name,
          OpeningDr: r.openingDebit,
          OpeningCr: r.openingCredit,
          PeriodDr: r.periodDebit,
          PeriodCr: r.periodCredit,
          ClosingDr: r.closingDebit,
          ClosingCr: r.closingCredit,
        }));
      case 'general_ledger':
      case 'account_tx':
        return reportData.gl.map((r) => ({
          Date: r.date,
          Reference: r.reference,
          Account: r.accountCode,
          Description: r.description,
          Debit: r.debit,
          Credit: r.credit,
          Balance: r.runningBalance,
        }));
      case 'aged_ar':
      case 'customer_bal':
        return reportData.ar.map((r) => ({ Customer: r.contactName, Current: r.current, '1-30': r.d1_30, '31-60': r.d31_60, '61-90': r.d61_90, '90+': r.d90plus, Total: r.total }));
      case 'aged_ap':
      case 'supplier_bal':
        return reportData.ap.map((r) => ({ Supplier: r.contactName, Current: r.current, '1-30': r.d1_30, '31-60': r.d31_60, '61-90': r.d61_90, '90+': r.d90plus, Total: r.total }));
      case 'fixed_assets':
      case 'depreciation':
        return dataset.fixedAssets.map((a) => ({
          Code: a.code,
          Asset: a.name,
          Cost: a.cost,
          AccumulatedDepreciation: a.accumulatedDepreciation,
          NetBookValue: Math.max(0, a.cost - a.accumulatedDepreciation),
          AnnualDepreciation: computeAnnualDepreciation(a),
        }));
      default:
        return reportData.tb.map((r) => ({ Code: r.code, Account: r.name, NetBalance: r.netBalance }));
    }
  };

  const handleSaveConfig = async () => {
    const label = saveName.trim() || `${currentMeta.title} (${dateFrom.slice(0, 7)})`;
    await saveReportConfig(company.id, {
      name: label,
      reportKey: selectedKey,
      dateFrom,
      dateTo,
      comparePrior,
    });
    setSaveName('');
    notify('Report configuration saved.');
    await onRefresh();
  };

  const renderBody = () => {
    switch (selectedKey) {
      case 'pnl':
      case 'revenue_analysis':
      case 'expense_analysis':
        return (
          <div className="space-y-6">
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                {std.id === 'ifrs_uk' ? 'Operating Revenue' : 'Operating & Financial Revenue (Class 7)'}
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {reportData.pl.revenues.map((r) => (
                    <tr key={r.code} className="hover:bg-slate-50">
                      <td className="py-2 font-mono text-xs text-slate-500 w-20">{r.code}</td>
                      <td className="py-2">
                        <button type="button" onClick={() => setDrillAccount(r.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left">
                          {r.name}
                        </button>
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">{formatMoney(r.amount, company.currency)}</td>
                      {comparePrior && (
                        <td className="py-2 text-right font-mono tabular-nums text-slate-500 w-36">
                          {formatMoney(reportData.plPrior.revenues.find((p) => p.code === r.code)?.amount ?? 0, company.currency)}
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr className="font-semibold border-t border-slate-200">
                    <td colSpan={2} className="py-2.5 text-slate-900">Total Revenue</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-emerald-700">{formatMoney(reportData.pl.totalRevenue, company.currency)}</td>
                    {comparePrior && <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">{formatMoney(reportData.plPrior.totalRevenue, company.currency)}</td>}
                  </tr>
                </tbody>
              </table>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                {std.id === 'ifrs_uk' ? 'Operating & Other Expenses' : 'Operating & Other Expenses (Class 6)'}
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {reportData.pl.expenses.map((e) => (
                    <tr key={e.code} className="hover:bg-slate-50">
                      <td className="py-2 font-mono text-xs text-slate-500 w-20">{e.code}</td>
                      <td className="py-2">
                        <button type="button" onClick={() => setDrillAccount(e.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left">
                          {e.name}
                        </button>
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">{formatMoney(e.amount, company.currency)}</td>
                      {comparePrior && (
                        <td className="py-2 text-right font-mono tabular-nums text-slate-500 w-36">
                          {formatMoney(reportData.plPrior.expenses.find((p) => p.code === e.code)?.amount ?? 0, company.currency)}
                        </td>
                      )}
                    </tr>
                  ))}
                  <tr className="font-semibold border-t border-slate-200">
                    <td colSpan={2} className="py-2.5 text-slate-900">Total Expenses</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-900">{formatMoney(reportData.pl.totalExpenses, company.currency)}</td>
                    {comparePrior && <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">{formatMoney(reportData.plPrior.totalExpenses, company.currency)}</td>}
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="pt-3 border-t-2 border-slate-900 flex justify-between text-base font-bold">
              <span>Net Profit / (Loss)</span>
              <span className={`font-mono tabular-nums ${reportData.pl.netIncome >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {formatMoney(reportData.pl.netIncome, company.currency)}
              </span>
            </div>
          </div>
        );

      case 'balance_sheet':
        return (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-4">
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{std.assetsTitle}</div>
              {reportData.bs.fixedAssets.map((r) => (
                <div key={r.code} className="flex justify-between text-sm py-1 border-b border-slate-100">
                  <button type="button" onClick={() => setDrillAccount(r.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left"><span className="font-mono text-xs mr-2">{r.code}</span>{r.name}</button>
                  <span className="font-mono tabular-nums">{formatMoney(r.netBalance, company.currency)}</span>
                </div>
              ))}
              {reportData.bs.currentAssets.map((r) => (
                <div key={r.code} className="flex justify-between text-sm py-1 border-b border-slate-100">
                  <button type="button" onClick={() => setDrillAccount(r.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left"><span className="font-mono text-xs mr-2">{r.code}</span>{r.name}</button>
                  <span className="font-mono tabular-nums">{formatMoney(r.netBalance, company.currency)}</span>
                </div>
              ))}
              {reportData.bs.treasuryAssets.map((r) => (
                <div key={r.code} className="flex justify-between text-sm py-1 border-b border-slate-100">
                  <button type="button" onClick={() => setDrillAccount(r.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left"><span className="font-mono text-xs mr-2">{r.code}</span>{r.name}</button>
                  <span className="font-mono tabular-nums">{formatMoney(r.netBalance, company.currency)}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold text-sm pt-2 border-t-2 border-slate-900">
                <span>Total Assets</span>
                <span className="font-mono tabular-nums">{formatMoney(reportData.bs.totalAssets, company.currency)}</span>
              </div>
            </div>

            <div className="space-y-4">
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{std.liabilitiesTitle}</div>
              {reportData.bs.equity.map((r) => (
                <div key={r.code} className="flex justify-between text-sm py-1 border-b border-slate-100">
                  <button type="button" onClick={() => setDrillAccount(r.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left"><span className="font-mono text-xs mr-2">{r.code}</span>{r.name}</button>
                  <span className="font-mono tabular-nums">{formatMoney(r.netBalance, company.currency)}</span>
                </div>
              ))}
              <div className="flex justify-between text-sm py-1 border-b border-slate-100 font-medium">
                <span>Current Period Result</span>
                <span className={`font-mono tabular-nums ${reportData.bs.currentPeriodResult >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  {formatMoney(reportData.bs.currentPeriodResult, company.currency)}
                </span>
              </div>
              {reportData.bs.longTermLiabilities.map((r) => (
                <div key={r.code} className="flex justify-between text-sm py-1 border-b border-slate-100">
                  <span><span className="font-mono text-xs mr-2">{r.code}</span>{r.name}</span>
                  <span className="font-mono tabular-nums">{formatMoney(r.netBalance, company.currency)}</span>
                </div>
              ))}
              {reportData.bs.currentLiabilities.map((r) => (
                <div key={r.code} className="flex justify-between text-sm py-1 border-b border-slate-100">
                  <button type="button" onClick={() => setDrillAccount(r.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left"><span className="font-mono text-xs mr-2">{r.code}</span>{r.name}</button>
                  <span className="font-mono tabular-nums">{formatMoney(r.netBalance, company.currency)}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold text-sm pt-2 border-t-2 border-slate-900">
                <span>Total Equity & Liabilities</span>
                <span className="font-mono tabular-nums">{formatMoney(reportData.bs.totalEquityAndLiabilities, company.currency)}</span>
              </div>
            </div>
          </div>
        );

      case 'cash_flow':
        return (
          <div className="space-y-3 text-sm max-w-xl">
            <div className="flex justify-between py-2 border-b border-slate-100"><span className="text-slate-600">Opening Cash & Bank</span><span className="font-mono tabular-nums">{formatMoney(reportData.cf.openingCash, company.currency)}</span></div>
            <div className="flex justify-between py-2 border-b border-slate-100"><span className="text-slate-600">Operating Cash Flow (Net)</span><span className="font-mono tabular-nums">{formatMoney(reportData.cf.operatingNet, company.currency)}</span></div>
            <div className="flex justify-between py-2 border-b border-slate-100"><span className="text-slate-600">{std.id === 'ifrs_uk' ? 'Investing Cash Flow' : 'Investing Cash Flow (Class 2)'}</span><span className="font-mono tabular-nums">{formatMoney(reportData.cf.investingNet, company.currency)}</span></div>
            <div className="flex justify-between py-2 border-b border-slate-100"><span className="text-slate-600">{std.id === 'ifrs_uk' ? 'Financing Cash Flow' : 'Financing Cash Flow (Class 1)'}</span><span className="font-mono tabular-nums">{formatMoney(reportData.cf.financingNet, company.currency)}</span></div>
            <div className="flex justify-between py-2.5 font-bold border-t-2 border-slate-900"><span>Closing Cash & Bank</span><span className="font-mono tabular-nums">{formatMoney(reportData.cf.closingCash, company.currency)}</span></div>
          </div>
        );

      case 'trial_balance':
        return (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <th className="text-left px-3 py-2">Code</th>
                  <th className="text-left px-3 py-2">Account</th>
                  <th className="text-right px-3 py-2">Period Dr</th>
                  <th className="text-right px-3 py-2">Period Cr</th>
                  <th className="text-right px-3 py-2">Closing Dr</th>
                  <th className="text-right px-3 py-2">Closing Cr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {reportData.tb.filter((r) => r.openingDebit || r.openingCredit || r.periodDebit || r.periodCredit).map((r) => (
                  <tr key={r.code} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-semibold">{r.code}</td>
                    <td className="px-3 py-2 font-sans">
                      <button type="button" onClick={() => setDrillAccount(r.code)} className="text-[#1F4E78] hover:underline cursor-pointer text-left">{r.name}</button>
                    </td>
                    <td className="px-3 py-2 text-right">{formatMoney(r.periodDebit, company.currency)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(r.periodCredit, company.currency)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(r.closingDebit, company.currency)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(r.closingCredit, company.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'general_ledger':
      case 'account_tx':
        return (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <th className="text-left px-3 py-2">Date</th>
                  <th className="text-left px-3 py-2">Ref</th>
                  <th className="text-left px-3 py-2">Account</th>
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-right px-3 py-2">Debit</th>
                  <th className="text-right px-3 py-2">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {reportData.gl.slice(0, 120).map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{r.date}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.reference}</td>
                    <td className="px-3 py-2">{r.accountCode}</td>
                    <td className="px-3 py-2 font-sans max-w-xs truncate">{r.description}</td>
                    <td className="px-3 py-2 text-right">{r.debit ? formatMoney(r.debit, company.currency) : '—'}</td>
                    <td className="px-3 py-2 text-right">{r.credit ? formatMoney(r.credit, company.currency) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'journal_report':
        return (
          <div className="space-y-4">
            {dataset.journals.filter((j) => j.date >= dateFrom && j.date <= dateTo).slice(0, 30).map((j) => (
              <div key={j.id} className="border border-slate-200 rounded-lg p-3 text-xs">
                <div className="flex justify-between font-medium text-slate-900 mb-2">
                  <span><span className="font-mono">{j.date} · {j.reference}</span> — {j.description}</span>
                  <span className="text-slate-500">{j.status}</span>
                </div>
                {j.lines.map((l, idx) => (
                  <div key={idx} className="flex justify-between font-mono py-0.5 text-slate-600 tabular-nums">
                    <span>{l.accountCode} {l.accountName}</span>
                    <span>Dr {formatMoney(l.debit, company.currency)} / Cr {formatMoney(l.credit, company.currency)}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        );

      case 'aged_ar':
      case 'customer_bal':
        return (
          <table className="w-full text-xs font-mono tabular-nums">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="text-left px-3 py-2 font-sans">Customer</th>
                <th className="text-right px-3 py-2">Current</th>
                <th className="text-right px-3 py-2">1–30</th>
                <th className="text-right px-3 py-2">31–60</th>
                <th className="text-right px-3 py-2">61–90</th>
                <th className="text-right px-3 py-2">90+</th>
                <th className="text-right px-3 py-2">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.ar.map((r) => (
                <tr key={r.contactId}>
                  <td className="px-3 py-2 font-sans font-medium">{r.contactName}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.current, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.d1_30, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.d31_60, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.d61_90, company.currency)}</td>
                  <td className="px-3 py-2 text-right text-red-700">{formatMoney(r.d90plus, company.currency)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{formatMoney(r.total, company.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );

      case 'aged_ap':
      case 'supplier_bal':
        return (
          <table className="w-full text-xs font-mono tabular-nums">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="text-left px-3 py-2 font-sans">Supplier</th>
                <th className="text-right px-3 py-2">Current</th>
                <th className="text-right px-3 py-2">1–30</th>
                <th className="text-right px-3 py-2">31–60</th>
                <th className="text-right px-3 py-2">61–90</th>
                <th className="text-right px-3 py-2">90+</th>
                <th className="text-right px-3 py-2">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportData.ap.map((r) => (
                <tr key={r.contactId}>
                  <td className="px-3 py-2 font-sans font-medium">{r.contactName}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.current, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.d1_30, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.d31_60, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(r.d61_90, company.currency)}</td>
                  <td className="px-3 py-2 text-right text-red-700">{formatMoney(r.d90plus, company.currency)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{formatMoney(r.total, company.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );

      case 'vat_report':
      case 'tax_liability':
        return (
          <div className="max-w-lg space-y-3 text-sm">
            <div className="flex justify-between py-2 border-b border-slate-100"><span>{std.taxLabel} Collected on Sales ({std.codes.vatOut})</span><span className="font-mono tabular-nums">{formatMoney(reportData.vat.vatCollected, company.currency)}</span></div>
            <div className="flex justify-between py-2 border-b border-slate-100"><span>{std.taxLabel} Deductible on Purchases ({std.codes.vatIn})</span><span className="font-mono tabular-nums text-emerald-700">- {formatMoney(reportData.vat.vatDeductible, company.currency)}</span></div>
            <div className="flex justify-between py-2.5 font-bold border-t-2 border-slate-900"><span>Net {std.taxLabel} Payable / (Credit)</span><span className="font-mono tabular-nums">{formatMoney(reportData.vat.netVatLiability, company.currency)}</span></div>
            <div className="pt-4 text-xs text-slate-500">Tax Rate Applied: {company.vatRate}% · {std.regIdLabel}: {company.taxId || 'Not configured'}</div>
          </div>
        );

      case 'ratios':
        return (
          <div className="divide-y divide-slate-100">
            {reportData.ratios.map((r) => (
              <div key={r.label} className="py-3 flex items-center justify-between text-sm">
                <div>
                  <div className="font-medium text-slate-900">{r.label}</div>
                  <div className="text-xs text-slate-500">Benchmark: {r.benchmark}</div>
                </div>
                <div className={`font-mono text-base font-semibold tabular-nums ${r.status === 'good' ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {r.value}
                </div>
              </div>
            ))}
          </div>
        );

      case 'bank_recon':
        return (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="text-left px-3 py-2">Date</th>
                <th className="text-left px-3 py-2">Description</th>
                <th className="text-left px-3 py-2">Status</th>
                <th className="text-right px-3 py-2">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dataset.bankTransactions.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2 font-mono">{t.date}</td>
                  <td className="px-3 py-2">{t.description}</td>
                  <td className={`px-3 py-2 font-medium ${t.status === 'reconciled' ? 'text-emerald-700' : 'text-amber-700'}`}>{t.status}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{formatMoney(t.amount, company.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );

      case 'fixed_assets':
      case 'depreciation':
        return (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="text-left px-3 py-2">Code</th>
                <th className="text-left px-3 py-2">Asset</th>
                <th className="text-right px-3 py-2">Cost</th>
                <th className="text-right px-3 py-2">Accum. Depr.</th>
                <th className="text-right px-3 py-2">NBV</th>
                <th className="text-right px-3 py-2">Annual Depr.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {dataset.fixedAssets.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2">{a.code}</td>
                  <td className="px-3 py-2 font-sans">{a.name}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(a.cost, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(a.accumulatedDepreciation, company.currency)}</td>
                  <td className="px-3 py-2 text-right font-semibold">{formatMoney(Math.max(0, a.cost - a.accumulatedDepreciation), company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(computeAnnualDepreciation(a), company.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );

      case 'budget_actual':
        return (
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <th className="text-left px-3 py-2">Account</th>
                <th className="text-right px-3 py-2">Budget ({fiscalYear})</th>
                <th className="text-right px-3 py-2">Actual</th>
                <th className="text-right px-3 py-2">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
              {reportData.budget.map((b) => (
                <tr key={b.id}>
                  <td className="px-3 py-2 font-sans font-medium">{b.accountCode} — {b.accountName}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(b.annualAmount, company.currency)}</td>
                  <td className="px-3 py-2 text-right">{formatMoney(b.actual, company.currency)}</td>
                  <td className={`px-3 py-2 text-right font-semibold ${b.variance <= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {formatMoney(b.variance, company.currency)} ({b.variancePct.toFixed(1)}%)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        );

      default:
        return null;
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left searchable report library */}
      <aside className="lg:col-span-3 space-y-4 no-print">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="relative mb-3">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search 20 reports..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:border-[#1F4E78] focus:outline-none"
            />
          </div>
          <div className="space-y-0.5 max-h-[540px] overflow-y-auto">
            {filteredLibrary.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setSelectedKey(r.key)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                  selectedKey === r.key
                    ? 'bg-[#0F2942] text-white font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div>{r.title}</div>
                <div className={`text-[10px] ${selectedKey === r.key ? 'text-slate-300' : 'text-slate-400'}`}>{r.group}</div>
              </button>
            ))}
          </div>
        </div>

        {dataset.savedReports.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-700 mb-2">Saved Configurations</div>
            <div className="space-y-1.5">
              {dataset.savedReports.map((sr) => (
                <div key={sr.id} className="flex items-center justify-between text-xs gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedKey(sr.reportKey);
                      setDateFrom(sr.dateFrom);
                      setDateTo(sr.dateTo);
                      setComparePrior(sr.comparePrior);
                    }}
                    className="text-left text-[#1F4E78] hover:underline truncate cursor-pointer"
                  >
                    {sr.name}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteSavedReport(company.id, sr.id);
                      await onRefresh();
                    }}
                    className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>

      {/* Main Report Viewport */}
      <div className="lg:col-span-9 space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono" />
            <span className="text-slate-400">to</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono" />
            <label className="inline-flex items-center gap-1.5 ml-2 text-slate-600 cursor-pointer">
              <input type="checkbox" checked={comparePrior} onChange={(e) => setComparePrior(e.target.checked)} /> Compare prior year
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder="Save preset..."
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs w-28"
            />
            <button type="button" onClick={handleSaveConfig} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
              <Bookmark className="w-3.5 h-3.5" /> Save
            </button>
            <button type="button" onClick={() => exportToCsv(`${selectedKey}_${dateTo}`, buildExportRows())} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button type="button" onClick={() => exportToExcel(`${selectedKey}_${dateTo}`, currentMeta.title, buildExportRows())} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer">
              <Download className="w-3.5 h-3.5" /> Excel
            </button>
            <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer">
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 print-surface">
          <div className="border-b border-slate-200 pb-4 mb-6 flex justify-between items-end">
            <div>
              <div className="text-xs font-medium text-slate-500">{company.name} · {std.shortName} · {company.currency}</div>
              <h2 className="font-display text-xl font-bold text-slate-900 mt-0.5">{currentMeta.title}</h2>
            </div>
            <div className="text-right text-xs font-mono text-slate-500">
              {dateFrom} → {dateTo}
            </div>
          </div>

          {renderBody()}
        </div>
      </div>

      {/* Ledger Drill-Down Modal */}
      {drillAccount && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-slate-200 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">Ledger Drill-Down — Account {drillAccount}</h3>
                <p className="text-xs text-slate-500">Underlying posted journal lines ({dateFrom} to {dateTo})</p>
              </div>
              <button type="button" onClick={() => setDrillAccount(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-6 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <th className="text-left px-3 py-2">Date</th>
                    <th className="text-left px-3 py-2">Ref</th>
                    <th className="text-left px-3 py-2">Description</th>
                    <th className="text-right px-3 py-2">Debit</th>
                    <th className="text-right px-3 py-2">Credit</th>
                    <th className="text-right px-3 py-2">Running Bal.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {drillRows.map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2 whitespace-nowrap">{row.date}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{row.reference}</td>
                      <td className="px-3 py-2 font-sans">{row.description}</td>
                      <td className="px-3 py-2 text-right">{row.debit ? formatMoney(row.debit, company.currency) : '—'}</td>
                      <td className="px-3 py-2 text-right">{row.credit ? formatMoney(row.credit, company.currency) : '—'}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatMoney(row.runningBalance, company.currency)}</td>
                    </tr>
                  ))}
                  {!drillRows.length && (
                    <tr><td colSpan={6} className="px-3 py-6 text-center font-sans text-slate-500">No posted movements in this period.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
