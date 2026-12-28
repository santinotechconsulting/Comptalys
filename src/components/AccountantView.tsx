import { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { computeAnnualDepreciation, computeProfitAndLoss, computeTrialBalance } from '../lib/accountingEngine';
import {
  approveAndPostJournal,
  createJournal,
  deleteDraftJournal,
  postDepreciationRun,
  reversePostedJournal,
  saveAccount,
  saveFixedAsset,
  toggleClosingTask,
  updateCompany,
} from '../lib/dataService';
import { getStandardProfile } from '../lib/accountingStandards';
import { formatMoney, todayISO } from '../lib/syscohada';
import type { AccountType, Company, CompanyDataset, FixedAsset, NormalBalance } from '../types/accounting';

interface AccountantViewProps {
  company: Company;
  dataset: CompanyDataset;
  fiscalYear: number;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
}

export function AccountantView({ company, dataset, fiscalYear, onRefresh, notify }: AccountantViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const [subTab, setSubTab] = useState<'queue' | 'coa' | 'assets' | 'closing'>('queue');
  const [busy, setBusy] = useState(false);

  // Add account state
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('expense');
  const [accOpening, setAccOpening] = useState('0');

  // Add fixed asset state
  const [assetCode, setAssetCode] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetCost, setAssetCost] = useState('');
  const [assetLife, setAssetLife] = useState('5');

  const tb = useMemo(() => computeTrialBalance(dataset.accounts, dataset.journals), [dataset.accounts, dataset.journals]);
  const suspenseBal = tb.find((r) => r.code === std.codes.suspense)?.netBalance ?? 0;
  const totalOpeningDr = tb.reduce((s, r) => s + r.openingDebit, 0);
  const totalOpeningCr = tb.reduce((s, r) => s + r.openingCredit, 0);
  const pendingJournals = useMemo(
    () => dataset.journals.filter((j) => j.status === 'pending_approval' || j.status === 'draft'),
    [dataset.journals]
  );
  const postedJournals = useMemo(() => dataset.journals.filter((j) => j.status === 'posted'), [dataset.journals]);
  const completedTasks = dataset.closingTasks.filter((t) => t.completed).length;

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accCode.trim() || !accName.trim()) return;
    const cleanCode = accCode.trim().replace(/[^0-9A-Za-z]/g, '');
    const classNum = Math.min(8, Math.max(1, parseInt(cleanCode[0], 10) || 6));
    const normalBalance: NormalBalance = accType === 'asset' || accType === 'expense' ? 'debit' : 'credit';
    setBusy(true);
    try {
      await saveAccount(company.id, {
        code: cleanCode,
        name: accName.trim(),
        classNum,
        type: accType,
        normalBalance,
        isSystem: false,
        isActive: true,
        openingBalance: parseFloat(accOpening) || 0,
      });
      setAccCode('');
      setAccName('');
      setAccOpening('0');
      notify(`Account ${cleanCode} added to ${std.shortName} Chart of Accounts.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to add account.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    const cost = parseFloat(assetCost) || 0;
    if (!assetCode.trim() || !assetName.trim() || cost <= 0) return;
    setBusy(true);
    try {
      await saveFixedAsset(company.id, {
        code: assetCode.trim(),
        name: assetName.trim(),
        accountCode: std.codes.defaultFixedAsset,
        accumDeprAccountCode: std.codes.defaultAccumDepr,
        deprExpenseAccountCode: std.codes.deprExpense,
        acquisitionDate: todayISO(),
        cost,
        residualValue: 0,
        usefulLifeYears: Math.max(1, parseInt(assetLife, 10) || 5),
        accumulatedDepreciation: 0,
        method: 'straight_line',
      });
      setAssetCode('');
      setAssetName('');
      setAssetCost('');
      notify('Fixed asset added to register.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to add asset.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRunDepreciation = async (asset: FixedAsset) => {
    const monthly = Math.round(computeAnnualDepreciation(asset) / 12);
    if (monthly <= 0) return;
    setBusy(true);
    try {
      await postDepreciationRun(company.id, asset, monthly, todayISO(), dataset.accounts, company.currency);
      notify(`Posted monthly depreciation of ${formatMoney(monthly, company.currency)} for ${asset.code}.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Depreciation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleYearEndClose = async () => {
    const pl = computeProfitAndLoss(dataset.accounts, dataset.journals, `${fiscalYear}-01-01`, `${fiscalYear}-12-31`);
    if (pl.revenues.length === 0 && pl.expenses.length === 0) {
      notify('No revenue or expense balances to close for this fiscal year.', 'error');
      return;
    }
    const lines = [
      ...pl.revenues.map((r) => ({ accountCode: r.code, accountName: r.name, debit: r.amount, credit: 0, memo: `Close FY${fiscalYear}` })),
      ...pl.expenses.map((e) => ({ accountCode: e.code, accountName: e.name, debit: 0, credit: e.amount, memo: `Close FY${fiscalYear}` })),
    ];
    if (pl.netIncome >= 0) {
      lines.push({
        accountCode: std.codes.netProfit,
        accountName: std.id === 'ifrs_uk' ? 'Current Year Profit / (Loss)' : 'Net Income — Profit',
        debit: 0,
        credit: pl.netIncome,
        memo: `FY${fiscalYear} Net Profit`,
      });
    } else {
      lines.push({
        accountCode: std.codes.netLoss,
        accountName: std.id === 'ifrs_uk' ? 'Current Year Profit / (Loss)' : 'Net Income — Loss',
        debit: Math.abs(pl.netIncome),
        credit: 0,
        memo: `FY${fiscalYear} Net Loss`,
      });
    }
    setBusy(true);
    try {
      await createJournal(
        company.id,
        {
          reference: `CL-${fiscalYear}`,
          date: `${fiscalYear}-12-31`,
          journalCode: 'OD',
          description:
            std.id === 'ifrs_uk'
              ? `Year-End Closing Entry — Transfer Revenue & Expenses to Retained Profit (FY${fiscalYear})`
              : `Year-End Closing Entry — Transfer Class 6 & 7 to Result (FY${fiscalYear})`,
          status: 'pending_approval',
          sourceType: 'closing',
          lines,
        },
        company.currency
      );
      await updateCompany(company.id, { closedThroughDate: `${fiscalYear}-12-31` });
      notify(`Year-end closing journal CL-${fiscalYear} staged in Approval Queue for sign-off.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate closing entry.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900">Professional Accountant Workspace</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Journal approvals, reversals, suspense monitoring ({std.codes.suspense}), {std.shortName} Chart of Accounts, depreciation, and period-end close.
        </p>
      </div>

      {/* Control strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Approval Queue</div>
          <div className={`mt-1 font-mono text-xl font-semibold tabular-nums ${pendingJournals.length ? 'text-amber-700' : 'text-emerald-700'}`}>
            {pendingJournals.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Suspense Account ({std.codes.suspense})</div>
          <div className={`mt-1 font-mono text-xl font-semibold tabular-nums ${Math.abs(suspenseBal) > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {formatMoney(suspenseBal, company.currency)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Opening Balance Check</div>
          <div className={`mt-1 text-sm font-semibold ${Math.abs(totalOpeningDr - totalOpeningCr) < 1 ? 'text-emerald-700' : 'text-amber-700'}`}>
            {Math.abs(totalOpeningDr - totalOpeningCr) < 1 ? 'Balanced' : `Diff: ${formatMoney(totalOpeningDr - totalOpeningCr, company.currency)}`}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Month-End Checklist</div>
          <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {completedTasks}/{dataset.closingTasks.length}
          </div>
        </div>
      </div>

      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {(
          [
            { id: 'queue', label: `Approvals & Reversals (${pendingJournals.length})` },
            { id: 'coa', label: `Chart of Accounts (${dataset.accounts.length})` },
            { id: 'assets', label: `Fixed Assets (${dataset.fixedAssets.length})` },
            { id: 'closing', label: 'Period & Year-End Close' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === t.id ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'queue' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100">
              <h2 className="font-display text-sm font-semibold text-slate-900">Pending Approval & Draft Journals</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                    <th className="text-left px-5 py-2.5">Date</th>
                    <th className="text-left px-4 py-2.5">Reference</th>
                    <th className="text-left px-4 py-2.5">Description</th>
                    <th className="text-right px-4 py-2.5">Total</th>
                    <th className="text-right px-5 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingJournals.map((j) => (
                    <tr key={j.id}>
                      <td className="px-5 py-2.5 font-mono text-xs">{j.date}</td>
                      <td className="px-4 py-2.5 font-mono text-xs font-medium">{j.reference}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-700">{j.description}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{formatMoney(j.totalDebit, company.currency)}</td>
                      <td className="px-5 py-2.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await approveAndPostJournal(company.id, j.id);
                            notify(`Journal ${j.reference} approved and posted.`);
                            await onRefresh();
                          }}
                          className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                        >
                          Approve & Post
                        </button>
                        {j.status === 'draft' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteDraftJournal(company.id, j.id);
                              notify('Draft deleted.');
                              await onRefresh();
                            }}
                            className="text-xs text-red-700 hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!pendingJournals.length && (
                    <tr><td colSpan={5} className="px-5 py-6 text-center text-xs text-slate-500">All journals are reviewed and posted.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100">
              <h2 className="font-display text-sm font-semibold text-slate-900">Posted Journals — Reversal & Correction Control</h2>
              <p className="text-xs text-slate-500">Posted entries are immutable; corrections automatically create a reversing journal.</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                    <th className="text-left px-5 py-2.5">Date</th>
                    <th className="text-left px-4 py-2.5">Ref</th>
                    <th className="text-left px-4 py-2.5">Description</th>
                    <th className="text-right px-4 py-2.5">Amount</th>
                    <th className="text-right px-5 py-2.5">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {postedJournals.slice(0, 10).map((j) => (
                    <tr key={j.id}>
                      <td className="px-5 py-2.5 font-mono text-xs text-slate-600">{j.date}</td>
                      <td className="px-4 py-2.5 font-mono text-xs font-medium">{j.reference}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-700 max-w-md truncate">{j.description}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{formatMoney(j.totalDebit, company.currency)}</td>
                      <td className="px-5 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await reversePostedJournal(company.id, j, todayISO(), company.currency);
                            notify(`Reversing journal posted for ${j.reference}.`);
                            await onRefresh();
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Reverse
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'coa' && (
        <div className="space-y-4">
          <form onSubmit={handleAddAccount} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Code</label>
              <input type="text" value={accCode} onChange={(e) => setAccCode(e.target.value)} placeholder={std.id === 'ifrs_uk' ? '6150' : '6261'} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">Account Title</label>
              <input type="text" value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="Courier & Express Shipping" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select value={accType} onChange={(e) => setAccType(e.target.value as AccountType)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white">
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="expense">Expense</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Opening Bal.</label>
              <input type="number" value={accOpening} onChange={(e) => setAccOpening(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums" />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Account
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                  <tr className="text-xs font-medium text-slate-500">
                    <th className="text-left px-5 py-2.5">Code</th>
                    <th className="text-left px-4 py-2.5">{std.shortName} Account Name</th>
                    <th className="text-left px-4 py-2.5">{std.id === 'ifrs_uk' ? 'Group' : 'Class'}</th>
                    <th className="text-left px-4 py-2.5">Type</th>
                    <th className="text-right px-5 py-2.5">Current Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dataset.accounts.map((a) => {
                    const bal = tb.find((r) => r.code === a.code)?.netBalance ?? a.openingBalance;
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-2 font-mono text-xs font-semibold text-[#0F2942]">{a.code}</td>
                        <td className="px-4 py-2 text-xs text-slate-800">{a.name}</td>
                        <td className="px-4 py-2 text-xs text-slate-500 font-mono">{std.id === 'ifrs_uk' ? `Group ${a.classNum}` : `Class ${a.classNum}`}</td>
                        <td className="px-4 py-2 text-xs text-slate-600 capitalize">{a.type}</td>
                        <td className="px-5 py-2 text-right font-mono text-xs tabular-nums text-slate-900">
                          {formatMoney(bal, company.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'assets' && (
        <div className="space-y-4">
          <form onSubmit={handleAddAsset} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Asset Code</label>
              <input type="text" value={assetCode} onChange={(e) => setAssetCode(e.target.value)} placeholder="IT-002" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <input type="text" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="Executive Laptops (x4)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Cost ({company.currency})</label>
              <input type="number" value={assetCost} onChange={(e) => setAssetCost(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Useful Life (Yrs)</label>
              <input type="number" min="1" value={assetLife} onChange={(e) => setAssetLife(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Asset
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="text-left px-5 py-2.5">Code</th>
                  <th className="text-left px-4 py-2.5">Asset</th>
                  <th className="text-right px-4 py-2.5">Cost</th>
                  <th className="text-right px-4 py-2.5">Accum. Depr.</th>
                  <th className="text-right px-4 py-2.5">Net Book Value</th>
                  <th className="text-right px-5 py-2.5">Monthly Allowance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dataset.fixedAssets.map((a) => {
                  const nbv = Math.max(0, a.cost - a.accumulatedDepreciation);
                  const monthly = Math.round(computeAnnualDepreciation(a) / 12);
                  return (
                    <tr key={a.id}>
                      <td className="px-5 py-2.5 font-mono text-xs font-medium">{a.code}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-800">{a.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{formatMoney(a.cost, company.currency)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600">{formatMoney(a.accumulatedDepreciation, company.currency)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums font-semibold">{formatMoney(nbv, company.currency)}</td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={busy || nbv <= a.residualValue}
                          onClick={() => handleRunDepreciation(a)}
                          className="text-xs font-semibold text-[#1F4E78] hover:underline disabled:opacity-40 cursor-pointer"
                        >
                          Post {formatMoney(monthly, company.currency)}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'closing' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">Year-End Closing Entry (FY{fiscalYear})</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {std.id === 'ifrs_uk'
                  ? `Generates a balanced journal transferring Revenue & Expense balances into Account ${std.codes.netProfit}. Staged in the Approval Queue for sign-off.`
                  : `Generates a balanced OD journal transferring Class 6 & Class 7 balances into Account ${std.codes.netProfit} (Profit) or ${std.codes.netLoss} (Loss). Staged in the Approval Queue for controller sign-off.`}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleYearEndClose}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer whitespace-nowrap"
            >
              Stage Closing Entry
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">Month-End Closing Checklist</h2>
              <span className="text-xs font-mono text-slate-600 tabular-nums">
                {completedTasks} / {dataset.closingTasks.length} completed
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {dataset.closingTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={async () => {
                    await toggleClosingTask(company.id, t.id, !t.completed);
                    await onRefresh();
                  }}
                  className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  {t.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-300 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm ${t.completed ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                      {t.title}
                    </div>
                    <div className="text-xs text-slate-500">{t.category} · {t.period}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Keep unused icon import tidy check
void Trash2;
