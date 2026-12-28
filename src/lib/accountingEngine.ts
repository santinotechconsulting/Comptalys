import type {
  Account,
  AccountingStandard,
  BankTransaction,
  Budget,
  Company,
  CompanyDataset,
  FixedAsset,
  JournalEntry,
  NotificationItem,
  SalesDocument,
  SupplierBill,
} from '../types/accounting';
import { daysBetween, resolveBillStatus, resolveInvoiceStatus, todayISO } from './syscohada';
import { getStandardProfile, isContraFixedAsset } from './accountingStandards';

export interface AccountBalanceRow {
  code: string;
  name: string;
  classNum: number;
  type: Account['type'];
  normalBalance: Account['normalBalance'];
  openingDebit: number;
  openingCredit: number;
  periodDebit: number;
  periodCredit: number;
  closingDebit: number;
  closingCredit: number;
  netBalance: number; // signed according to normalBalance
}

export interface LedgerTransactionRow {
  id: string;
  date: string;
  reference: string;
  journalCode: string;
  description: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  runningBalance: number;
  journalId: string;
}

export interface AgeingBucketRow {
  contactId: string;
  contactName: string;
  current: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d90plus: number;
  total: number;
}

export function getPostedJournals(journals: JournalEntry[]): JournalEntry[] {
  return journals.filter((j) => j.status === 'posted');
}

export function computeTrialBalance(
  accounts: Account[],
  journals: JournalEntry[],
  dateFrom?: string,
  dateTo?: string
): AccountBalanceRow[] {
  const posted = getPostedJournals(journals);
  const map = new Map<string, AccountBalanceRow>();

  for (const acc of accounts) {
    const obDr = acc.normalBalance === 'debit' ? Math.max(0, acc.openingBalance) : Math.max(0, -acc.openingBalance);
    const obCr = acc.normalBalance === 'credit' ? Math.max(0, acc.openingBalance) : Math.max(0, -acc.openingBalance);
    map.set(acc.code, {
      code: acc.code,
      name: acc.name,
      classNum: acc.classNum,
      type: acc.type,
      normalBalance: acc.normalBalance,
      openingDebit: obDr,
      openingCredit: obCr,
      periodDebit: 0,
      periodCredit: 0,
      closingDebit: obDr,
      closingCredit: obCr,
      netBalance: acc.openingBalance,
    });
  }

  for (const j of posted) {
    if (dateTo && j.date > dateTo) continue;
    const isBeforePeriod = Boolean(dateFrom && j.date < dateFrom);
    for (const line of j.lines) {
      let row = map.get(line.accountCode);
      if (!row) {
        const firstDigit = Number(line.accountCode[0]) || 6;
        const type: Account['type'] =
          firstDigit === 1
            ? 'equity'
            : firstDigit === 2 || firstDigit === 3 || firstDigit === 5
            ? 'asset'
            : firstDigit === 6
            ? 'expense'
            : firstDigit === 7
            ? 'revenue'
            : 'liability';
        const normalBalance: Account['normalBalance'] =
          type === 'asset' || type === 'expense' ? 'debit' : 'credit';
        row = {
          code: line.accountCode,
          name: line.accountName,
          classNum: firstDigit,
          type,
          normalBalance,
          openingDebit: 0,
          openingCredit: 0,
          periodDebit: 0,
          periodCredit: 0,
          closingDebit: 0,
          closingCredit: 0,
          netBalance: 0,
        };
        map.set(line.accountCode, row);
      }

      if (isBeforePeriod) {
        row.openingDebit += Number(line.debit) || 0;
        row.openingCredit += Number(line.credit) || 0;
      } else {
        row.periodDebit += Number(line.debit) || 0;
        row.periodCredit += Number(line.credit) || 0;
      }
    }
  }

  const rows: AccountBalanceRow[] = [];
  for (const row of map.values()) {
    const totalDr = row.openingDebit + row.periodDebit;
    const totalCr = row.openingCredit + row.periodCredit;
    const diff = totalDr - totalCr;
    row.closingDebit = diff > 0 ? diff : 0;
    row.closingCredit = diff < 0 ? Math.abs(diff) : 0;
    row.netBalance = row.normalBalance === 'debit' ? diff : -diff;
    rows.push(row);
  }

  return rows.sort((a, b) => a.code.localeCompare(b.code));
}

export function computeGeneralLedger(
  accounts: Account[],
  journals: JournalEntry[],
  accountCodeFilter?: string,
  dateFrom?: string,
  dateTo?: string
): LedgerTransactionRow[] {
  const posted = getPostedJournals(journals)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.reference.localeCompare(b.reference));

  const accMap = new Map(accounts.map((a) => [a.code, a]));
  const runningMap = new Map<string, number>();

  for (const acc of accounts) {
    runningMap.set(acc.code, acc.openingBalance);
  }

  const rows: LedgerTransactionRow[] = [];

  for (const j of posted) {
    if (dateTo && j.date > dateTo) continue;
    for (let idx = 0; idx < j.lines.length; idx++) {
      const line = j.lines[idx];
      const acc = accMap.get(line.accountCode);
      const normalBalance = acc?.normalBalance ?? 'debit';
      const delta = normalBalance === 'debit' ? line.debit - line.credit : line.credit - line.debit;
      const nextBal = (runningMap.get(line.accountCode) ?? 0) + delta;
      runningMap.set(line.accountCode, nextBal);

      if (dateFrom && j.date < dateFrom) continue;
      if (accountCodeFilter && line.accountCode !== accountCodeFilter) continue;

      rows.push({
        id: `${j.id}_${idx}`,
        date: j.date,
        reference: j.reference,
        journalCode: j.journalCode,
        description: line.memo ? `${j.description} — ${line.memo}` : j.description,
        accountCode: line.accountCode,
        accountName: line.accountName,
        debit: line.debit,
        credit: line.credit,
        runningBalance: nextBal,
        journalId: j.id,
      });
    }
  }

  return rows;
}

export function computeProfitAndLoss(
  accounts: Account[],
  journals: JournalEntry[],
  dateFrom: string,
  dateTo: string
) {
  const posted = getPostedJournals(journals).filter((j) => j.date >= dateFrom && j.date <= dateTo);
  const accMap = new Map(accounts.map((a) => [a.code, a]));
  const revTotals = new Map<string, { code: string; name: string; amount: number }>();
  const expTotals = new Map<string, { code: string; name: string; amount: number }>();

  for (const j of posted) {
    for (const line of j.lines) {
      const acc = accMap.get(line.accountCode);
      const cls = acc?.classNum ?? Number(line.accountCode[0]);
      if (cls === 7 || acc?.type === 'revenue') {
        const cur = revTotals.get(line.accountCode) ?? { code: line.accountCode, name: acc?.name ?? line.accountName, amount: 0 };
        cur.amount += line.credit - line.debit;
        revTotals.set(line.accountCode, cur);
      } else if (cls === 6 || acc?.type === 'expense') {
        const cur = expTotals.get(line.accountCode) ?? { code: line.accountCode, name: acc?.name ?? line.accountName, amount: 0 };
        cur.amount += line.debit - line.credit;
        expTotals.set(line.accountCode, cur);
      }
    }
  }

  const revenues = Array.from(revTotals.values()).sort((a, b) => a.code.localeCompare(b.code));
  const expenses = Array.from(expTotals.values()).sort((a, b) => a.code.localeCompare(b.code));
  const totalRevenue = revenues.reduce((s, r) => s + r.amount, 0);
  const totalExpenses = expenses.reduce((s, e) => s + e.amount, 0);
  const netIncome = totalRevenue - totalExpenses;

  return { revenues, expenses, totalRevenue, totalExpenses, netIncome };
}

export function computeBalanceSheet(
  accounts: Account[],
  journals: JournalEntry[],
  asOfDate: string,
  standard?: AccountingStandard
) {
  const tb = computeTrialBalance(accounts, journals, undefined, asOfDate);

  const fixedAssets: AccountBalanceRow[] = [];
  const currentAssets: AccountBalanceRow[] = [];
  const treasuryAssets: AccountBalanceRow[] = [];
  const equity: AccountBalanceRow[] = [];
  const longTermLiabilities: AccountBalanceRow[] = [];
  const currentLiabilities: AccountBalanceRow[] = [];

  let revenueSum = 0;
  let expenseSum = 0;

  for (const row of tb) {
    if (row.classNum === 7) {
      revenueSum += row.netBalance;
    } else if (row.classNum === 6) {
      expenseSum += row.netBalance;
    } else if (row.classNum === 2) {
      // Contra-asset accumulated depreciation reduces fixed assets
      if (isContraFixedAsset(row, standard)) {
        fixedAssets.push({ ...row, netBalance: -row.netBalance });
      } else {
        fixedAssets.push(row);
      }
    } else if (row.classNum === 5) {
      if (row.netBalance >= 0) {
        treasuryAssets.push(row);
      } else {
        currentLiabilities.push({ ...row, netBalance: Math.abs(row.netBalance) });
      }
    } else if (row.classNum === 1) {
      if (row.type === 'liability') longTermLiabilities.push(row);
      else equity.push(row);
    } else if (row.classNum === 3) {
      currentAssets.push(row);
    } else if (row.classNum === 4) {
      if (row.type === 'asset') currentAssets.push(row);
      else currentLiabilities.push(row);
    }
  }

  const currentPeriodResult = revenueSum - expenseSum;
  const totalFixedAssets = fixedAssets.reduce((s, r) => s + r.netBalance, 0);
  const totalCurrentAssets = currentAssets.reduce((s, r) => s + r.netBalance, 0);
  const totalTreasury = treasuryAssets.reduce((s, r) => s + r.netBalance, 0);
  const totalAssets = totalFixedAssets + totalCurrentAssets + totalTreasury;

  const totalEquity = equity.reduce((s, r) => s + r.netBalance, 0) + currentPeriodResult;
  const totalLongTermLiab = longTermLiabilities.reduce((s, r) => s + r.netBalance, 0);
  const totalCurrentLiab = currentLiabilities.reduce((s, r) => s + r.netBalance, 0);
  const totalEquityAndLiabilities = totalEquity + totalLongTermLiab + totalCurrentLiab;

  return {
    fixedAssets,
    currentAssets,
    treasuryAssets,
    equity,
    currentPeriodResult,
    longTermLiabilities,
    currentLiabilities,
    totalFixedAssets,
    totalCurrentAssets,
    totalTreasury,
    totalAssets,
    totalEquity,
    totalLongTermLiab,
    totalCurrentLiab,
    totalEquityAndLiabilities,
    isBalanced: Math.abs(totalAssets - totalEquityAndLiabilities) < 1,
  };
}

export function computeCashFlow(
  accounts: Account[],
  journals: JournalEntry[],
  dateFrom: string,
  dateTo: string,
  standard?: AccountingStandard
) {
  const profile = getStandardProfile(standard);
  const posted = getPostedJournals(journals);
  const accMap = new Map(accounts.map((a) => [a.code, a]));
  const cashCodes = new Set(
    accounts.filter((a) => a.classNum === 5 && a.code !== profile.codes.transfer).map((a) => a.code)
  );

  let openingCash = accounts
    .filter((a) => cashCodes.has(a.code))
    .reduce((s, a) => s + a.openingBalance, 0);

  let operatingIn = 0;
  let operatingOut = 0;
  let investingIn = 0;
  let investingOut = 0;
  let financingIn = 0;
  let financingOut = 0;

  for (const j of posted) {
    if (j.date > dateTo) continue;
    const cashLines = j.lines.filter((l) => cashCodes.has(l.accountCode));
    if (!cashLines.length) continue;
    const netCash = cashLines.reduce((s, l) => s + (l.debit - l.credit), 0);

    if (j.date < dateFrom) {
      openingCash += netCash;
      continue;
    }

    // Classify based on counterpart account logical group (skip internal transfers)
    const counterLines = j.lines.filter((l) => !cashCodes.has(l.accountCode));
    if (!counterLines.length || j.sourceType === 'transfer') continue;

    const hasClass2 = counterLines.some((l) => {
      const cls = accMap.get(l.accountCode)?.classNum;
      return cls === 2 || (!cls && l.accountCode.startsWith('2'));
    });
    const hasClass1 = counterLines.some((l) => {
      const cls = accMap.get(l.accountCode)?.classNum;
      return cls === 1 || (!cls && l.accountCode.startsWith('1'));
    });

    if (hasClass2) {
      if (netCash >= 0) investingIn += netCash;
      else investingOut += Math.abs(netCash);
    } else if (hasClass1) {
      if (netCash >= 0) financingIn += netCash;
      else financingOut += Math.abs(netCash);
    } else {
      if (netCash >= 0) operatingIn += netCash;
      else operatingOut += Math.abs(netCash);
    }
  }

  const operatingNet = operatingIn - operatingOut;
  const investingNet = investingIn - investingOut;
  const financingNet = financingIn - financingOut;
  const netChange = operatingNet + investingNet + financingNet;
  const closingCash = openingCash + netChange;

  return {
    openingCash,
    operatingIn,
    operatingOut,
    operatingNet,
    investingIn,
    investingOut,
    investingNet,
    financingIn,
    financingOut,
    financingNet,
    netChange,
    closingCash,
  };
}

export function computeAgedReceivables(invoices: SalesDocument[], asOfDate = todayISO()): AgeingBucketRow[] {
  const map = new Map<string, AgeingBucketRow>();
  for (const inv of invoices) {
    if (inv.docType !== 'invoice') continue;
    const st = resolveInvoiceStatus(inv.status, inv.dueDate, inv.total, inv.amountPaid);
    if (st === 'draft' || st === 'cancelled' || st === 'paid') continue;
    const due = Math.max(0, inv.total - inv.amountPaid);
    if (due <= 0) continue;

    const overdueDays = daysBetween(inv.dueDate, asOfDate);
    const row = map.get(inv.customerId) ?? {
      contactId: inv.customerId,
      contactName: inv.customerName,
      current: 0,
      d1_30: 0,
      d31_60: 0,
      d61_90: 0,
      d90plus: 0,
      total: 0,
    };

    if (overdueDays <= 0) row.current += due;
    else if (overdueDays <= 30) row.d1_30 += due;
    else if (overdueDays <= 60) row.d31_60 += due;
    else if (overdueDays <= 90) row.d61_90 += due;
    else row.d90plus += due;
    row.total += due;
    map.set(inv.customerId, row);
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

export function computeAgedPayables(bills: SupplierBill[], asOfDate = todayISO()): AgeingBucketRow[] {
  const map = new Map<string, AgeingBucketRow>();
  for (const bill of bills) {
    if (bill.docType !== 'bill') continue;
    const st = resolveBillStatus(bill.status, bill.dueDate, bill.total, bill.amountPaid);
    if (st === 'draft' || st === 'cancelled' || st === 'paid') continue;
    const due = Math.max(0, bill.total - bill.amountPaid);
    if (due <= 0) continue;

    const overdueDays = daysBetween(bill.dueDate, asOfDate);
    const row = map.get(bill.supplierId) ?? {
      contactId: bill.supplierId,
      contactName: bill.supplierName,
      current: 0,
      d1_30: 0,
      d31_60: 0,
      d61_90: 0,
      d90plus: 0,
      total: 0,
    };

    if (overdueDays <= 0) row.current += due;
    else if (overdueDays <= 30) row.d1_30 += due;
    else if (overdueDays <= 60) row.d31_60 += due;
    else if (overdueDays <= 90) row.d61_90 += due;
    else row.d90plus += due;
    row.total += due;
    map.set(bill.supplierId, row);
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total);
}

export function computeVatReport(
  journals: JournalEntry[],
  dateFrom: string,
  dateTo: string,
  standard?: AccountingStandard
) {
  const { codes } = getStandardProfile(standard);
  const posted = getPostedJournals(journals).filter((j) => j.date >= dateFrom && j.date <= dateTo);
  let vatCollected = 0;
  let vatDeductible = 0;
  let vatSettled = 0;

  for (const j of posted) {
    for (const line of j.lines) {
      if (line.accountCode === codes.vatOut) vatCollected += line.credit - line.debit;
      if (line.accountCode === codes.vatIn) vatDeductible += line.debit - line.credit;
      if (line.accountCode === codes.vatNet) vatSettled += line.debit - line.credit;
    }
  }

  return {
    vatCollected,
    vatDeductible,
    netVatLiability: vatCollected - vatDeductible,
    vatSettled,
  };
}

export function computeMonthlyPerformance(
  accounts: Account[],
  journals: JournalEntry[],
  year: number,
  standard?: AccountingStandard
) {
  const profile = getStandardProfile(standard);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const accMap = new Map(accounts.map((a) => [a.code, a]));
  const cashCodes = new Set(
    accounts.filter((a) => a.classNum === 5 && a.code !== profile.codes.transfer).map((a) => a.code)
  );

  const data = months.map((label, idx) => ({
    month: label,
    period: `${year}-${String(idx + 1).padStart(2, '0')}`,
    revenue: 0,
    expenses: 0,
    profit: 0,
    cashIn: 0,
    cashOut: 0,
    netCash: 0,
  }));

  for (const j of getPostedJournals(journals)) {
    if (!j.date.startsWith(`${year}-`)) continue;
    const monthIdx = parseInt(j.date.slice(5, 7), 10) - 1;
    if (monthIdx < 0 || monthIdx > 11) continue;
    const bucket = data[monthIdx];

    for (const line of j.lines) {
      const acc = accMap.get(line.accountCode);
      const cls = acc?.classNum ?? Number(line.accountCode[0]);
      if (cls === 7) bucket.revenue += line.credit - line.debit;
      if (cls === 6) bucket.expenses += line.debit - line.credit;
      if (cashCodes.has(line.accountCode)) {
        const d = line.debit - line.credit;
        if (d > 0) bucket.cashIn += d;
        else bucket.cashOut += Math.abs(d);
      }
    }
  }

  for (const b of data) {
    b.profit = b.revenue - b.expenses;
    b.netCash = b.cashIn - b.cashOut;
  }

  return data;
}

export function computeFinancialRatios(
  accounts: Account[],
  journals: JournalEntry[],
  dateFrom: string,
  dateTo: string,
  standard?: AccountingStandard
) {
  const { codes } = getStandardProfile(standard);
  const bs = computeBalanceSheet(accounts, journals, dateTo, standard);
  const pl = computeProfitAndLoss(accounts, journals, dateFrom, dateTo);

  const liquidCurrentAssets = bs.totalCurrentAssets + bs.totalTreasury;
  const totalDebt = bs.totalLongTermLiab + bs.totalCurrentLiab;
  const receivables = bs.currentAssets
    .filter((a) => a.code.startsWith(codes.ar))
    .reduce((s, r) => s + Math.max(0, r.netBalance), 0);

  return [
    {
      label: 'Current Ratio (Liquidity)',
      value: bs.totalCurrentLiab > 0 ? (liquidCurrentAssets / bs.totalCurrentLiab).toFixed(2) + 'x' : 'N/A',
      benchmark: '≥ 1.50x',
      status: bs.totalCurrentLiab > 0 && liquidCurrentAssets / bs.totalCurrentLiab >= 1.5 ? 'good' : 'warn',
    },
    {
      label: 'Net Profit Margin',
      value: pl.totalRevenue > 0 ? ((pl.netIncome / pl.totalRevenue) * 100).toFixed(1) + '%' : '0.0%',
      benchmark: '≥ 12.0%',
      status: pl.totalRevenue > 0 && pl.netIncome / pl.totalRevenue >= 0.12 ? 'good' : 'warn',
    },
    {
      label: 'Debt-to-Equity Ratio',
      value: bs.totalEquity > 0 ? (totalDebt / bs.totalEquity).toFixed(2) + 'x' : 'N/A',
      benchmark: '≤ 1.00x',
      status: bs.totalEquity > 0 && totalDebt / bs.totalEquity <= 1 ? 'good' : 'warn',
    },
    {
      label: 'Return on Assets (ROA)',
      value: bs.totalAssets > 0 ? ((pl.netIncome / bs.totalAssets) * 100).toFixed(1) + '%' : '0.0%',
      benchmark: '≥ 8.0%',
      status: bs.totalAssets > 0 && pl.netIncome / bs.totalAssets >= 0.08 ? 'good' : 'warn',
    },
    {
      label: 'Average Collection Period (DSO)',
      value: pl.totalRevenue > 0 ? Math.round((receivables / pl.totalRevenue) * 365) + ' days' : '0 days',
      benchmark: '≤ 45 days',
      status: pl.totalRevenue === 0 || (receivables / pl.totalRevenue) * 365 <= 45 ? 'good' : 'warn',
    },
  ];
}

export function computeBudgetVsActual(
  budgets: Budget[],
  accounts: Account[],
  journals: JournalEntry[],
  fiscalYear: number
) {
  const pl = computeProfitAndLoss(accounts, journals, `${fiscalYear}-01-01`, `${fiscalYear}-12-31`);
  const actualMap = new Map<string, number>();
  for (const r of pl.revenues) actualMap.set(r.code, r.amount);
  for (const e of pl.expenses) actualMap.set(e.code, e.amount);

  return budgets
    .filter((b) => b.fiscalYear === fiscalYear)
    .map((b) => {
      const actual = actualMap.get(b.accountCode) ?? 0;
      const variance = actual - b.annualAmount;
      const variancePct = b.annualAmount > 0 ? (variance / b.annualAmount) * 100 : 0;
      return {
        ...b,
        actual,
        variance,
        variancePct,
      };
    });
}

export function computeAnnualDepreciation(asset: FixedAsset): number {
  if (asset.usefulLifeYears <= 0) return 0;
  const depreciable = Math.max(0, asset.cost - asset.residualValue);
  return Math.round(depreciable / asset.usefulLifeYears);
}

export function computeNotifications(
  dataset: CompanyDataset,
  standard?: AccountingStandard
): NotificationItem[] {
  const items: NotificationItem[] = [];
  const today = todayISO();
  const profile = getStandardProfile(standard);

  const overdueInv = dataset.invoices.filter(
    (i) => i.docType === 'invoice' && resolveInvoiceStatus(i.status, i.dueDate, i.total, i.amountPaid) === 'overdue'
  );
  if (overdueInv.length) {
    items.push({
      id: 'notif_overdue_inv',
      kind: 'overdue_invoice',
      title: `${overdueInv.length} overdue customer invoice${overdueInv.length > 1 ? 's' : ''}`,
      detail: `Review receivables and send payment reminders.`,
      route: 'sales',
      severity: 'danger',
    });
  }

  const overdueBills = dataset.bills.filter(
    (b) => b.docType === 'bill' && resolveBillStatus(b.status, b.dueDate, b.total, b.amountPaid) === 'overdue'
  );
  if (overdueBills.length) {
    items.push({
      id: 'notif_overdue_bills',
      kind: 'overdue_bill',
      title: `${overdueBills.length} overdue supplier bill${overdueBills.length > 1 ? 's' : ''}`,
      detail: `Schedule settlement to protect supplier credit terms.`,
      route: 'purchases',
      severity: 'danger',
    });
  }

  const unreconciled = dataset.bankTransactions.filter((t) => t.status !== 'reconciled');
  if (unreconciled.length) {
    items.push({
      id: 'notif_unrec',
      kind: 'unreconciled',
      title: `${unreconciled.length} bank line${unreconciled.length > 1 ? 's' : ''} awaiting reconciliation`,
      detail: `Confirm matches in Banking before closing ${today.slice(0, 7)}.`,
      route: 'banking',
      severity: 'warning',
    });
  }

  const pendingApprovals = dataset.journals.filter((j) => j.status === 'pending_approval' || j.status === 'draft');
  if (pendingApprovals.length) {
    items.push({
      id: 'notif_approvals',
      kind: 'approval',
      title: `${pendingApprovals.length} draft or pending journal${pendingApprovals.length > 1 ? 's' : ''}`,
      detail: `Approve and post inside the Accountant Workspace.`,
      route: 'accountant',
      severity: 'info',
    });
  }

  const tb = computeTrialBalance(dataset.accounts, dataset.journals);
  const suspense = tb.find((r) => r.code === profile.codes.suspense);
  if (suspense && Math.abs(suspense.netBalance) > 0) {
    items.push({
      id: 'notif_suspense',
      kind: 'suspense',
      title: `Non-zero suspense account (${profile.codes.suspense})`,
      detail: `Clear remaining suspense balance prior to period close.`,
      route: 'accountant',
      severity: 'warning',
    });
  }

  return items;
}

export function buildCompanyAiContext(company: Company, dataset: CompanyDataset) {
  const year = company.fiscalYear;
  const standard = company.accountingStandard || 'syscohada';
  const dateFrom = `${year}-01-01`;
  const dateTo = `${year}-12-31`;
  const pl = computeProfitAndLoss(dataset.accounts, dataset.journals, dateFrom, dateTo);
  const bs = computeBalanceSheet(dataset.accounts, dataset.journals, dateTo, standard);
  const vat = computeVatReport(dataset.journals, dateFrom, dateTo, standard);
  const ratios = computeFinancialRatios(dataset.accounts, dataset.journals, dateFrom, dateTo, standard);
  const monthly = computeMonthlyPerformance(dataset.accounts, dataset.journals, year, standard);

  const overdueInvoices = dataset.invoices
    .filter((i) => i.docType === 'invoice' && resolveInvoiceStatus(i.status, i.dueDate, i.total, i.amountPaid) === 'overdue')
    .map((i) => ({
      number: i.number,
      customer: i.customerName,
      dueDate: i.dueDate,
      balanceDue: i.total - i.amountPaid,
    }));

  const bankBalances = bs.treasuryAssets.map((a) => ({ code: a.code, name: a.name, balance: a.netBalance }));
  const topExpenses = pl.expenses
    .slice()
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 7);

  const unreconciledCount = dataset.bankTransactions.filter((t) => t.status !== 'reconciled').length;
  const pendingJournalsCount = dataset.journals.filter((j) => j.status === 'pending_approval' || j.status === 'draft').length;
  const missingAttachmentBills = dataset.bills.filter((b) => !b.attachmentName).length;

  return {
    company: {
      name: company.name,
      accountingStandard: standard,
      country: company.country,
      currency: company.currency,
      fiscalYear: company.fiscalYear,
      vatRate: company.vatRate,
      taxId: company.taxId || '',
    },
    profitAndLossYTD: {
      totalRevenue: pl.totalRevenue,
      totalExpenses: pl.totalExpenses,
      netIncome: pl.netIncome,
      topExpenses,
      revenues: pl.revenues,
    },
    balanceSheetSummary: {
      totalAssets: bs.totalAssets,
      totalFixedAssets: bs.totalFixedAssets,
      totalCurrentAssets: bs.totalCurrentAssets,
      totalTreasury: bs.totalTreasury,
      totalEquity: bs.totalEquity,
      totalLiabilities: bs.totalLongTermLiab + bs.totalCurrentLiab,
      bankAndCashBreakdown: bankBalances,
    },
    vatSummary: vat,
    ratios,
    overdueInvoices,
    monthlyPerformance: monthly.filter((m) => m.revenue > 0 || m.expenses > 0 || m.cashIn > 0 || m.cashOut > 0),
    controls: {
      unreconciledBankTransactions: unreconciledCount,
      draftOrPendingJournals: pendingJournalsCount,
      billsWithoutAttachments: missingAttachmentBills,
      totalPostedJournals: dataset.journals.filter((j) => j.status === 'posted').length,
    },
  };
}

export function getBankBookBalance(accounts: Account[], journals: JournalEntry[], bankAccountCode: string): number {
  const tb = computeTrialBalance(accounts, journals);
  return tb.find((r) => r.code === bankAccountCode)?.netBalance ?? 0;
}

export function getBankStatementBalance(bankTransactions: BankTransaction[], bankAccountCode: string): number {
  return bankTransactions
    .filter((t) => t.bankAccountCode === bankAccountCode)
    .reduce((s, t) => s + t.amount, 0);
}
