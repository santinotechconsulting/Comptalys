import { useMemo, useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { createJournal } from '../lib/dataService';
import { getStandardProfile } from '../lib/accountingStandards';
import {
  formatMoney,
  roundAmount,
  suggestAccountByRules,
  todayISO,
} from '../lib/syscohada';
import type {
  Company,
  CompanyDataset,
  JournalCode,
  JournalEntry,
  JournalLine,
} from '../types/accounting';

interface BookkeepingViewProps {
  company: Company;
  dataset: CompanyDataset;
  onRefresh: () => Promise<void>;
  notify: (msg: string, kind?: 'success' | 'error') => void;
  initialTab?: 'money_in' | 'money_out' | 'transfer' | 'journal';
}

export function BookkeepingView({
  company,
  dataset,
  onRefresh,
  notify,
  initialTab = 'money_out',
}: BookkeepingViewProps) {
  const std = getStandardProfile(company.accountingStandard);
  const [tab, setTab] = useState<'money_in' | 'money_out' | 'transfer' | 'journal'>(initialTab);
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [treasuryCode, setTreasuryCode] = useState(std.codes.bank);
  const [transferToCode, setTransferToCode] = useState(std.codes.cash);
  const [categoryCode, setCategoryCode] = useState(initialTab === 'money_in' ? std.codes.defaultRevenue : std.codes.defaultExpense);
  const [includeVat, setIncludeVat] = useState(true);
  const [reference, setReference] = useState('');
  const [saveAsPending, setSaveAsPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestNote, setSuggestNote] = useState<string | null>(null);

  // Manual journal state
  const [jCode, setJCode] = useState<JournalCode>('OD');
  const [lines, setLines] = useState<Array<{ accountCode: string; debit: string; credit: string; memo: string }>>([
    { accountCode: std.codes.defaultExpense, debit: '', credit: '', memo: '' },
    { accountCode: std.codes.bank, debit: '', credit: '', memo: '' },
  ]);

  const treasuryAccounts = useMemo(
    () => dataset.accounts.filter((a) => a.classNum === 5 && a.code !== std.codes.transfer),
    [dataset.accounts, std.codes.transfer]
  );
  const revenueAccounts = useMemo(
    () => dataset.accounts.filter((a) => a.type === 'revenue' || a.code === std.codes.ar || a.code === std.codes.suspense),
    [dataset.accounts, std.codes.ar, std.codes.suspense]
  );
  const expenseAccounts = useMemo(
    () => dataset.accounts.filter((a) => a.type === 'expense' || a.code === std.codes.ap || a.code === std.codes.social || a.code === std.codes.vatNet || a.code === std.codes.suspense || a.classNum === 2),
    [dataset.accounts, std.codes.ap, std.codes.social, std.codes.vatNet, std.codes.suspense]
  );
  const accMap = useMemo(() => new Map(dataset.accounts.map((a) => [a.code, a.name])), [dataset.accounts]);

  const parsedAmt = Math.max(0, parseFloat(amount) || 0);
  const vatCalc = useMemo(() => {
    if (!includeVat || company.vatRate <= 0 || parsedAmt <= 0 || tab === 'transfer') {
      return { base: parsedAmt, vat: 0, total: parsedAmt };
    }
    const base = roundAmount(parsedAmt / (1 + company.vatRate / 100), company.currency);
    const vat = roundAmount(parsedAmt - base, company.currency);
    return { base, vat, total: parsedAmt };
  }, [includeVat, company.vatRate, company.currency, parsedAmt, tab]);

  const manualTotals = useMemo(() => {
    const dr = lines.reduce((s, l) => s + (parseFloat(l.debit) || 0), 0);
    const cr = lines.reduce((s, l) => s + (parseFloat(l.credit) || 0), 0);
    return { dr: roundAmount(dr, company.currency), cr: roundAmount(cr, company.currency), balanced: dr > 0 && Math.abs(dr - cr) < 0.01 };
  }, [lines, company.currency]);

  const runSmartSuggest = async () => {
    if (!description.trim()) return;
    const direction = tab === 'money_in' ? 'in' : 'out';
    // Fast local rule engine first
    const local = suggestAccountByRules(description, direction, dataset.bankRules, company.accountingStandard);
    setCategoryCode(local.accountCode);
    setIncludeVat(local.taxApplicable);
    setSuggestNote(
      local.matchedRuleName
        ? `Matched rule "${local.matchedRuleName}" → ${local.accountCode}`
        : `Suggested ${local.accountCode} — ${accMap.get(local.accountCode) || ''}`
    );

    // Optional AI refinement via server-side Gemini endpoint
    setSuggesting(true);
    try {
      const resp = await fetch('/api/ai/suggest-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: description.trim(),
          direction,
          accountingStandard: company.accountingStandard || 'syscohada',
          accounts: (direction === 'in' ? revenueAccounts : expenseAccounts).map((a) => ({
            code: a.code,
            name: a.name,
            type: a.type,
          })),
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.accountCode && accMap.has(data.accountCode)) {
          setCategoryCode(data.accountCode);
          setIncludeVat(Boolean(data.taxApplicable));
          setSuggestNote(`AI suggestion: ${data.accountCode} (${accMap.get(data.accountCode)}) — ${data.rationale}`);
        }
      }
    } catch {
      // Keep local suggestion if AI endpoint unavailable
    } finally {
      setSuggesting(false);
    }
  };

  const handleSimpleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim() || parsedAmt <= 0) {
      notify('Enter a description and positive amount.', 'error');
      return;
    }
    setBusy(true);
    try {
      const ref = reference.trim() || `${tab === 'money_in' ? 'REC' : tab === 'money_out' ? 'DEP' : 'TRF'}-${Date.now().toString(36).slice(-5).toUpperCase()}`;
      const status: JournalEntry['status'] = saveAsPending ? 'pending_approval' : 'posted';
      let jLines: JournalLine[] = [];
      let journalCode: JournalCode = treasuryCode === std.codes.cash ? 'CA' : 'BQ';
      let sourceType: JournalEntry['sourceType'] = 'manual';

      if (tab === 'money_in') {
        sourceType = 'receipt';
        jLines = [
          { accountCode: treasuryCode, accountName: accMap.get(treasuryCode) || 'Treasury', debit: vatCalc.total, credit: 0, memo: ref },
          { accountCode: categoryCode, accountName: accMap.get(categoryCode) || 'Income', debit: 0, credit: vatCalc.base, memo: description.trim().slice(0, 80) },
        ];
        if (vatCalc.vat > 0) {
          jLines.push({ accountCode: std.codes.vatOut, accountName: accMap.get(std.codes.vatOut) || `${std.taxLabel} Collected`, debit: 0, credit: vatCalc.vat, memo: `${std.taxLabel} ${company.vatRate}%` });
        }
      } else if (tab === 'money_out') {
        sourceType = 'payment';
        jLines = [
          { accountCode: categoryCode, accountName: accMap.get(categoryCode) || 'Expense', debit: vatCalc.base, credit: 0, memo: description.trim().slice(0, 80) },
        ];
        if (vatCalc.vat > 0) {
          jLines.push({ accountCode: std.codes.vatIn, accountName: accMap.get(std.codes.vatIn) || `${std.taxLabel} Deductible`, debit: vatCalc.vat, credit: 0, memo: `${std.taxLabel} ${company.vatRate}%` });
        }
        jLines.push({ accountCode: treasuryCode, accountName: accMap.get(treasuryCode) || 'Treasury', debit: 0, credit: vatCalc.total, memo: ref });
      } else {
        if (treasuryCode === transferToCode) {
          notify('Source and destination accounts must differ.', 'error');
          setBusy(false);
          return;
        }
        sourceType = 'transfer';
        jLines = [
          { accountCode: transferToCode, accountName: accMap.get(transferToCode) || 'Destination', debit: parsedAmt, credit: 0, memo: `Transfer from ${treasuryCode}` },
          { accountCode: treasuryCode, accountName: accMap.get(treasuryCode) || 'Source', debit: 0, credit: parsedAmt, memo: `Transfer to ${transferToCode}` },
        ];
      }

      await createJournal(company.id, {
        reference: ref,
        date,
        journalCode,
        description: description.trim(),
        status,
        sourceType,
        lines: jLines,
      }, company.currency);

      setDescription('');
      setAmount('');
      setReference('');
      setSuggestNote(null);
      notify(saveAsPending ? 'Saved to Journal Approval Queue.' : 'Transaction posted to general ledger.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to record transaction.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim() || !manualTotals.balanced) {
      notify('Manual journal must have a description and balanced Debit/Credit totals.', 'error');
      return;
    }
    setBusy(true);
    try {
      const ref = reference.trim() || `${jCode}-${Date.now().toString(36).slice(-5).toUpperCase()}`;
      const jLines: JournalLine[] = lines
        .filter((l) => (parseFloat(l.debit) || 0) > 0 || (parseFloat(l.credit) || 0) > 0)
        .map((l) => ({
          accountCode: l.accountCode,
          accountName: accMap.get(l.accountCode) || 'Account',
          debit: roundAmount(parseFloat(l.debit) || 0, company.currency),
          credit: roundAmount(parseFloat(l.credit) || 0, company.currency),
          memo: l.memo.trim(),
        }));

      await createJournal(company.id, {
        reference: ref,
        date,
        journalCode: jCode,
        description: description.trim(),
        status: saveAsPending ? 'pending_approval' : 'posted',
        sourceType: 'manual',
        lines: jLines,
      }, company.currency);

      setDescription('');
      setReference('');
      setLines([
        { accountCode: std.codes.defaultExpense, debit: '', credit: '', memo: '' },
        { accountCode: std.codes.bank, debit: '', credit: '', memo: '' },
      ]);
      notify(saveAsPending ? 'Journal submitted for controller approval.' : 'Balanced journal entry posted.');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to post journal.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900">Smart Bookkeeping Workspace</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Every entry generates balanced double-entry {std.shortName} records with optional {std.taxLabel} ({company.vatRate}%) separation.
        </p>
      </div>

      {/* Mode tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
        {(
          [
            { id: 'money_out', label: 'Money Spent' },
            { id: 'money_in', label: 'Money Received' },
            { id: 'transfer', label: 'Internal Transfer' },
            { id: 'journal', label: std.id === 'ifrs_uk' ? 'General Journal (GJ)' : 'Manual Journal (OD)' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setTab(item.id);
              setSuggestNote(null);
              if (item.id === 'money_in') setCategoryCode(std.codes.defaultRevenue);
              if (item.id === 'money_out') setCategoryCode(std.codes.defaultExpense);
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab !== 'journal' ? (
        <form onSubmit={handleSimpleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Transaction Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tab === 'money_in' ? 'Deposit Into' : 'Pay From'}
              </label>
              <select
                value={treasuryCode}
                onChange={(e) => setTreasuryCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#1F4E78] focus:outline-none"
              >
                {treasuryAccounts.map((a) => (
                  <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference (Optional)</label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Receipt or cheque #"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
            <div className="sm:col-span-8">
              <label className="block text-xs font-medium text-slate-700 mb-1">Description *</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  tab === 'money_in'
                    ? std.id === 'ifrs_uk' ? 'e.g. Consulting retainer from London client' : 'e.g. Consulting fee from Akwa client'
                    : tab === 'money_out'
                    ? std.id === 'ifrs_uk' ? 'e.g. British Gas electricity bill office' : 'e.g. ENEO electricity bill head office Douala'
                    : 'e.g. Replenish petty cash box from bank account'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1F4E78] focus:outline-none"
              />
            </div>
            {tab !== 'transfer' && (
              <div className="sm:col-span-4">
                <button
                  type="button"
                  onClick={runSmartSuggest}
                  disabled={!description.trim() || suggesting}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#0F2942] bg-[#F2F6FA] border border-[#CBD9E6] rounded-lg hover:bg-[#E6EEF5] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{suggesting ? 'Analyzing...' : `Suggest ${std.shortName} Account`}</span>
                </button>
              </div>
            )}
          </div>

          {suggestNote && (
            <p className="text-xs text-[#1F4E78] bg-[#F2F6FA] border border-[#D8E5F0] rounded-lg px-3.5 py-2">
              {suggestNote}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tab === 'transfer' ? 'Destination Account' : 'Category / Counterpart Account'}
              </label>
              {tab === 'transfer' ? (
                <select
                  value={transferToCode}
                  onChange={(e) => setTransferToCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#1F4E78] focus:outline-none"
                >
                  {treasuryAccounts.map((a) => (
                    <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
                  ))}
                </select>
              ) : (
                <select
                  value={categoryCode}
                  onChange={(e) => setCategoryCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#1F4E78] focus:outline-none"
                >
                  {(tab === 'money_in' ? revenueAccounts : expenseAccounts).map((a) => (
                    <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Total Amount ({company.currency}, {std.id === 'ifrs_uk' ? 'Gross' : 'TTC'}) *
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-[#1F4E78] focus:outline-none"
              />
            </div>

            {tab !== 'transfer' && (
              <div className="flex flex-col justify-end pb-1">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeVat}
                    onChange={(e) => setIncludeVat(e.target.checked)}
                    className="rounded border-slate-300 text-[#0F2942]"
                  />
                  <span>Includes {std.taxLabel} ({company.vatRate}%)</span>
                </label>
                {parsedAmt > 0 && includeVat && (
                  <span className="text-xs font-mono text-slate-500 mt-1 tabular-nums">
                    {std.id === 'ifrs_uk' ? 'Net' : 'HT'}: {formatMoney(vatCalc.base, company.currency)} · {std.taxLabel}: {formatMoney(vatCalc.vat, company.currency)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Double-entry preview */}
          {parsedAmt > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-xs font-semibold text-slate-700 mb-2">Double-Entry Journal Preview</div>
              <div className="space-y-1 text-xs font-mono tabular-nums">
                {tab === 'money_in' && (
                  <>
                    <div className="flex justify-between"><span>DR {treasuryCode} {accMap.get(treasuryCode)}</span><span>{formatMoney(vatCalc.total, company.currency)}</span></div>
                    <div className="flex justify-between text-slate-600"><span className="pl-4">CR {categoryCode} {accMap.get(categoryCode)}</span><span>{formatMoney(vatCalc.base, company.currency)}</span></div>
                    {vatCalc.vat > 0 && <div className="flex justify-between text-slate-600"><span className="pl-4">CR {std.codes.vatOut} {std.id === 'ifrs_uk' ? 'Output VAT' : 'VAT Collected'}</span><span>{formatMoney(vatCalc.vat, company.currency)}</span></div>}
                  </>
                )}
                {tab === 'money_out' && (
                  <>
                    <div className="flex justify-between"><span>DR {categoryCode} {accMap.get(categoryCode)}</span><span>{formatMoney(vatCalc.base, company.currency)}</span></div>
                    {vatCalc.vat > 0 && <div className="flex justify-between"><span>DR {std.codes.vatIn} {std.id === 'ifrs_uk' ? 'Input VAT' : 'VAT Deductible'}</span><span>{formatMoney(vatCalc.vat, company.currency)}</span></div>}
                    <div className="flex justify-between text-slate-600"><span className="pl-4">CR {treasuryCode} {accMap.get(treasuryCode)}</span><span>{formatMoney(vatCalc.total, company.currency)}</span></div>
                  </>
                )}
                {tab === 'transfer' && (
                  <>
                    <div className="flex justify-between"><span>DR {transferToCode} {accMap.get(transferToCode)}</span><span>{formatMoney(parsedAmt, company.currency)}</span></div>
                    <div className="flex justify-between text-slate-600"><span className="pl-4">CR {treasuryCode} {accMap.get(treasuryCode)}</span><span>{formatMoney(parsedAmt, company.currency)}</span></div>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={saveAsPending}
                onChange={(e) => setSaveAsPending(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Submit to Approval Queue instead of posting immediately</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] transition-colors disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Posting...' : saveAsPending ? 'Save for Approval' : 'Post Entry'}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleManualSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Journal Book</label>
              <select
                value={jCode}
                onChange={(e) => setJCode(e.target.value as JournalCode)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#1F4E78] focus:outline-none"
              >
                {Object.entries(std.journalLabels).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Reference</label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Auto-generated if empty"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1F4E78] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Journal Narrative *</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={std.id === 'ifrs_uk' ? 'e.g. Monthly payroll accrual and HMRC PAYE provision' : 'e.g. Monthly payroll accrual and CNPS provision'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1F4E78] focus:outline-none"
            />
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-200">
                  <th className="text-left px-3 py-2">{std.shortName} Account</th>
                  <th className="text-left px-3 py-2">Line Memo</th>
                  <th className="text-right px-3 py-2 w-36">Debit</th>
                  <th className="text-right px-3 py-2 w-36">Credit</th>
                  <th className="w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2">
                      <select
                        value={line.accountCode}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].accountCode = e.target.value;
                          setLines(next);
                        }}
                        className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs bg-white font-mono"
                      >
                        {dataset.accounts.map((a) => (
                          <option key={a.code} value={a.code}>{a.code} — {a.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={line.memo}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].memo = e.target.value;
                          setLines(next);
                        }}
                        placeholder="Optional memo"
                        className="w-full rounded border border-slate-200 px-2 py-1.5 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        value={line.debit}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].debit = e.target.value;
                          if (e.target.value) next[idx].credit = '';
                          setLines(next);
                        }}
                        placeholder="0"
                        className="w-full text-right rounded border border-slate-200 px-2 py-1.5 text-xs font-mono tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min="0"
                        value={line.credit}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].credit = e.target.value;
                          if (e.target.value) next[idx].debit = '';
                          setLines(next);
                        }}
                        placeholder="0"
                        className="w-full text-right rounded border border-slate-200 px-2 py-1.5 text-xs font-mono tabular-nums"
                      />
                    </td>
                    <td className="px-2 py-2 text-center">
                      {lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label="Remove line"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs font-mono font-semibold tabular-nums">
                  <td colSpan={2} className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => setLines([...lines, { accountCode: std.codes.defaultExpense, debit: '', credit: '', memo: '' }])}
                      className="inline-flex items-center gap-1 font-sans font-medium text-[#1F4E78] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add line
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-right">{formatMoney(manualTotals.dr, company.currency)}</td>
                  <td className="px-3 py-2.5 text-right">{formatMoney(manualTotals.cr, company.currency)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className={`text-xs font-medium ${manualTotals.balanced ? 'text-emerald-700' : 'text-red-700'}`}>
              {manualTotals.balanced
                ? 'Balanced — Ready to post'
                : `Out of balance by ${formatMoney(Math.abs(manualTotals.dr - manualTotals.cr), company.currency)}`}
            </div>
            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsPending}
                  onChange={(e) => setSaveAsPending(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Submit for approval</span>
              </label>
              <button
                type="submit"
                disabled={busy || !manualTotals.balanced}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] transition-colors disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Saving...' : saveAsPending ? 'Submit Journal' : 'Post Journal'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Recent entries list */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900">Recorded Ledger Entries</h2>
          <span className="text-xs text-slate-500 tabular-nums">{dataset.journals.length} total</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-xs font-medium text-slate-500 border-b border-slate-100">
                <th className="text-left px-5 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Ref</th>
                <th className="text-left px-4 py-2.5">Book</th>
                <th className="text-left px-4 py-2.5">Description</th>
                <th className="text-left px-4 py-2.5">Status</th>
                <th className="text-right px-5 py-2.5">Total Dr / Cr</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dataset.journals.slice(0, 12).map((j) => (
                <tr key={j.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">{j.date}</td>
                  <td className="px-4 py-2.5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">{j.reference}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{j.journalCode}</td>
                  <td className="px-4 py-2.5 text-slate-700 max-w-md truncate">{j.description}</td>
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
                  <td className="px-5 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                    {formatMoney(j.totalDebit, company.currency)}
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
