import { useMemo, useState } from 'react';
import { Check, CheckCheck, Plus, Trash2, Upload } from 'lucide-react';
import { getBankBookBalance, getBankStatementBalance } from '../lib/accountingEngine';
import {
  deleteBankRule,
  importBankTransactions,
  reconcileBankTxWithJournal,
  saveBankRule,
} from '../lib/dataService';
import { parseBankStatementFile } from '../lib/exportUtils';
import { getStandardProfile } from '../lib/accountingStandards';
import { buildDuplicateHash, formatMoney, suggestAccountByRules } from '../lib/syscohada';
import type { BankTransaction, Company, CompanyDataset, RuleDirection } from '../types/accounting';

interface BankingViewProps {
  company: Company;
  dataset: CompanyDataset;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
}

export function BankingView({ company, dataset, onRefresh, notify }: BankingViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const [subTab, setSubTab] = useState<'reconcile' | 'history' | 'rules'>('reconcile');
  const [bankCode, setBankCode] = useState(std.codes.bank);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [catOverride, setCatOverride] = useState<Record<string, string>>({});
  const [vatOverride, setVatOverride] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  // Rule creation form
  const [ruleName, setRuleName] = useState('');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleAccount, setRuleAccount] = useState(std.codes.utilities);
  const [ruleDir, setRuleDir] = useState<RuleDirection>('out');
  const [ruleTax, setRuleTax] = useState(true);

  const treasuryAccounts = useMemo(
    () => dataset.accounts.filter((a) => a.classNum === 5 && a.code !== std.codes.transfer),
    [dataset.accounts, std.codes.transfer]
  );

  const bankLines = useMemo(
    () => dataset.bankTransactions.filter((t) => t.bankAccountCode === bankCode),
    [dataset.bankTransactions, bankCode]
  );
  const unreconciled = useMemo(() => bankLines.filter((t) => t.status !== 'reconciled'), [bankLines]);
  const reconciled = useMemo(() => bankLines.filter((t) => t.status === 'reconciled'), [bankLines]);

  const bookBalance = useMemo(
    () => getBankBookBalance(dataset.accounts, dataset.journals, bankCode),
    [dataset.accounts, dataset.journals, bankCode]
  );
  const stmtBalance = useMemo(
    () => getBankStatementBalance(dataset.bankTransactions, bankCode),
    [dataset.bankTransactions, bankCode]
  );

  const existingHashes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of dataset.bankTransactions) {
      if (t.duplicateHash) counts.set(t.duplicateHash, (counts.get(t.duplicateHash) ?? 0) + 1);
    }
    return counts;
  }, [dataset.bankTransactions]);

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const parsed = await parseBankStatementFile(file);
      if (!parsed.length) {
        notify('No valid transaction rows found. Expected columns: Date, Description, Amount (or Debit/Credit).', 'error');
        return;
      }

      const knownHashes = new Set(dataset.bankTransactions.map((t) => t.duplicateHash).filter(Boolean));
      const newRows = parsed
        .map((r) => {
          const hash = buildDuplicateHash(r.date, r.amount, r.description);
          const sug = suggestAccountByRules(r.description, r.amount >= 0 ? 'in' : 'out', dataset.bankRules, company.accountingStandard);
          return {
            bankAccountCode: bankCode,
            date: r.date,
            description: r.description,
            reference: r.reference,
            amount: r.amount,
            status: 'unreconciled' as const,
            suggestedAccountCode: sug.accountCode,
            matchedJournalId: '',
            duplicateHash: hash,
            statementBatch: file.name.slice(0, 60),
            isDup: knownHashes.has(hash),
          };
        });

      const dupCount = newRows.filter((r) => r.isDup).length;
      const toInsert = newRows.filter((r) => !r.isDup).map(({ isDup: _drop, ...rest }) => rest);

      if (!toInsert.length) {
        notify(`All ${dupCount} rows were already imported (duplicate protection).`, 'error');
        return;
      }

      await importBankTransactions(company.id, toInsert);
      notify(`Imported ${toInsert.length} statement line${toInsert.length > 1 ? 's' : ''}${dupCount ? ` (${dupCount} duplicates skipped)` : ''}. Review and confirm matches below.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to parse statement file.', 'error');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const confirmReconcile = async (tx: BankTransaction) => {
    const sug = suggestAccountByRules(tx.description, tx.amount >= 0 ? 'in' : 'out', dataset.bankRules, company.accountingStandard);
    const targetCode = catOverride[tx.id] || tx.suggestedAccountCode || sug.accountCode;
    const applyVat = vatOverride[tx.id] ?? sug.taxApplicable;
    setBusy(true);
    try {
      await reconcileBankTxWithJournal(
        company.id,
        tx,
        targetCode,
        dataset.accounts,
        company.vatRate,
        applyVat,
        company.currency,
        company.accountingStandard
      );
      setSelectedIds((prev) => prev.filter((id) => id !== tx.id));
      notify(`Reconciled "${tx.description.slice(0, 32)}" and posted to ledger.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Reconciliation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const batchReconcile = async () => {
    const list = unreconciled.filter((t) => selectedIds.includes(t.id));
    if (!list.length) return;
    setBusy(true);
    try {
      for (const tx of list) {
        const sug = suggestAccountByRules(tx.description, tx.amount >= 0 ? 'in' : 'out', dataset.bankRules, company.accountingStandard);
        const targetCode = catOverride[tx.id] || tx.suggestedAccountCode || sug.accountCode;
        const applyVat = vatOverride[tx.id] ?? sug.taxApplicable;
        await reconcileBankTxWithJournal(
          company.id,
          tx,
          targetCode,
          dataset.accounts,
          company.vatRate,
          applyVat,
          company.currency,
          company.accountingStandard
        );
      }
      setSelectedIds([]);
      notify(`Confirmed and reconciled ${list.length} selected bank lines.`);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Batch reconciliation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || !rulePattern.trim()) return;
    setBusy(true);
    try {
      await saveBankRule(company.id, {
        name: ruleName.trim(),
        pattern: rulePattern.trim(),
        targetAccountCode: ruleAccount,
        taxApplicable: ruleTax,
        direction: ruleDir,
        isActive: true,
      });
      setRuleName('');
      setRulePattern('');
      notify('Bank categorization rule saved.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save rule.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Banking & Automated Reconciliation</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Import CSV/Excel bank statements, detect duplicates, apply rules, and confirm matches explicitly.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <select
            value={bankCode}
            onChange={(e) => setBankCode(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white font-medium"
          >
            {treasuryAccounts.map((a) => (
              <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
            ))}
          </select>
          <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV / Excel</span>
            <input type="file" accept=".csv,.xlsx,.xls" onChange={handleImportFile} className="hidden" disabled={busy} />
          </label>
        </div>
      </div>

      {/* Side-by-side Balance Comparison */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Statement Balance (Imported Lines)</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(stmtBalance, company.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">{bankLines.length} statement lines imported</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Accounting Book Balance ({bankCode})</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(bookBalance, company.currency)}
          </div>
          <div className="mt-1 text-xs text-slate-500">Posted General Ledger balance</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Awaiting Confirmation</div>
          <div className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${unreconciled.length ? 'text-amber-700' : 'text-emerald-700'}`}>
            {unreconciled.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">Never auto-reconciled without your review</div>
        </div>
      </div>

      <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        <button
          type="button"
          onClick={() => setSubTab('reconcile')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'reconcile' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          Review & Match ({unreconciled.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('history')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'history' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          Reconciled History ({reconciled.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('rules')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${subTab === 'rules' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'}`}
        >
          Bank Rules ({dataset.bankRules.length})
        </button>
      </div>

      {subTab === 'reconcile' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {selectedIds.length > 0 && (
            <div className="px-5 py-3 bg-[#F2F6FA] border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-medium text-[#0F2942]">
                {selectedIds.length} statement line{selectedIds.length > 1 ? 's' : ''} selected
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={batchReconcile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Confirm & Reconcile Selected
              </button>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="w-10 px-4 py-2.5"></th>
                  <th className="text-left px-3 py-2.5">Date</th>
                  <th className="text-left px-3 py-2.5">Statement Line</th>
                  <th className="text-right px-3 py-2.5">Amount</th>
                  <th className="text-left px-3 py-2.5">Suggested Account</th>
                  <th className="text-center px-3 py-2.5">{std.taxLabel}</th>
                  <th className="text-right px-5 py-2.5">Confirm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {unreconciled.map((tx) => {
                  const sug = suggestAccountByRules(tx.description, tx.amount >= 0 ? 'in' : 'out', dataset.bankRules, company.accountingStandard);
                  const activeCode = catOverride[tx.id] || tx.suggestedAccountCode || sug.accountCode;
                  const activeVat = vatOverride[tx.id] ?? sug.taxApplicable;
                  const dupFlag = tx.duplicateHash ? (existingHashes.get(tx.duplicateHash) ?? 0) > 1 : false;

                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(tx.id)}
                          onChange={(e) => {
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, tx.id] : prev.filter((id) => id !== tx.id)
                            );
                          }}
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">{tx.date}</td>
                      <td className="px-3 py-3">
                        <div className="text-slate-900 font-medium text-xs">{tx.description}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {tx.reference && <span className="font-mono">{tx.reference} · </span>}
                          <span>{tx.status === 'matched' ? 'Potential match ready' : 'Needs confirmation'}</span>
                          {dupFlag && <span className="text-red-700 font-medium"> · Duplicate detected</span>}
                        </div>
                      </td>
                      <td className={`px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${tx.amount >= 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                        {formatMoney(tx.amount, company.currency)}
                      </td>
                      <td className="px-3 py-3">
                        <select
                          value={activeCode}
                          onChange={(e) => setCatOverride({ ...catOverride, [tx.id]: e.target.value })}
                          className="rounded border border-slate-200 px-2 py-1 text-xs bg-white font-mono max-w-[200px]"
                        >
                          {dataset.accounts.map((a) => (
                            <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={activeVat}
                          onChange={(e) => setVatOverride({ ...vatOverride, [tx.id]: e.target.checked })}
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => confirmReconcile(tx)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer whitespace-nowrap"
                        >
                          <Check className="w-3.5 h-3.5" /> Confirm Match
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!unreconciled.length && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                      All imported lines for account {bankCode} are reconciled. Upload a CSV or Excel bank statement to review new transactions.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="text-left px-5 py-2.5">Date</th>
                  <th className="text-left px-4 py-2.5">Description</th>
                  <th className="text-left px-4 py-2.5">Account</th>
                  <th className="text-right px-4 py-2.5">Amount</th>
                  <th className="text-left px-5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reconciled.map((tx) => (
                  <tr key={tx.id}>
                    <td className="px-5 py-2.5 font-mono text-xs text-slate-600">{tx.date}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-800">{tx.description}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{tx.suggestedAccountCode || '—'}</td>
                    <td className={`px-4 py-2.5 text-right font-mono text-xs tabular-nums ${tx.amount >= 0 ? 'text-emerald-700' : 'text-slate-900'}`}>
                      {formatMoney(tx.amount, company.currency)}
                    </td>
                    <td className="px-5 py-2.5 text-xs font-medium text-emerald-700">Reconciled</td>
                  </tr>
                ))}
                {!reconciled.length && (
                  <tr><td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-500">No reconciled history yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'rules' && (
        <div className="space-y-4">
          <form onSubmit={handleAddRule} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Rule Name</label>
              <input type="text" value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder={std.id === 'ifrs_uk' ? 'e.g. British Gas Electricity' : 'e.g. ENEO Electricity'} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Description Contains</label>
              <input type="text" value={rulePattern} onChange={(e) => setRulePattern(e.target.value)} placeholder={std.id === 'ifrs_uk' ? 'e.g. BRITISH GAS' : 'e.g. ENEO'} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono" />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Suggest Account</label>
              <select value={ruleAccount} onChange={(e) => setRuleAccount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white font-mono">
                {dataset.accounts.map((a) => <option key={a.code} value={a.code}>{a.code} — {a.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-1">
              <label className="block text-xs font-medium text-slate-700 mb-1">Dir</label>
              <select value={ruleDir} onChange={(e) => setRuleDir(e.target.value as RuleDirection)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-xs bg-white">
                <option value="out">Out</option>
                <option value="in">In</option>
                <option value="both">Both</option>
              </select>
            </div>
            <div className="sm:col-span-2 flex items-center gap-2">
              <label className="text-xs text-slate-600 flex items-center gap-1 whitespace-nowrap">
                <input type="checkbox" checked={ruleTax} onChange={(e) => setRuleTax(e.target.checked)} /> {std.taxLabel}
              </label>
              <button type="submit" disabled={busy} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer whitespace-nowrap">
                <Plus className="w-3.5 h-3.5" /> Add Rule
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                  <th className="text-left px-5 py-2.5">Rule Name</th>
                  <th className="text-left px-4 py-2.5">Matches Keyword</th>
                  <th className="text-left px-4 py-2.5">Target Account</th>
                  <th className="text-left px-4 py-2.5">Direction</th>
                  <th className="text-left px-4 py-2.5">{std.taxLabel}</th>
                  <th className="text-right px-5 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dataset.bankRules.map((r) => (
                  <tr key={r.id}>
                    <td className="px-5 py-2.5 font-medium text-slate-900 text-xs">{r.name}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{r.pattern}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">{r.targetAccountCode}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{r.direction}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{r.taxApplicable ? 'Yes' : 'No'}</td>
                    <td className="px-5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteBankRule(company.id, r.id);
                          notify('Rule deleted.');
                          await onRefresh();
                        }}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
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
      )}
    </div>
  );
}
