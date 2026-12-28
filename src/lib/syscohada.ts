import type {
  AccountingStandard,
  AccountType,
  BankRule,
  BillDocStatus,
  CurrencyCode,
  NormalBalance,
  SalesDocStatus,
} from '../types/accounting';

export interface SyscohadaAccountSeed {
  code: string;
  name: string;
  classNum: number;
  type: AccountType;
  normalBalance: NormalBalance;
  isSystem: boolean;
}

export const SYSCOHADA_CLASS_LABELS: Record<number, string> = {
  1: 'Class 1 — Equity & Long-Term Liabilities',
  2: 'Class 2 — Fixed Assets',
  3: 'Class 3 — Inventory',
  4: 'Class 4 — Third-Party Accounts',
  5: 'Class 5 — Treasury & Cash Accounts',
  6: 'Class 6 — Operating & Other Expenses',
  7: 'Class 7 — Operating & Other Revenues',
  8: 'Class 8 — Other Income & Charges (HAO)',
};

export const OHADA_COUNTRIES = [
  'Cameroon',
  'Senegal',
  'Côte d’Ivoire',
  'Gabon',
  'Congo',
  'Chad',
  'Equatorial Guinea',
  'Central African Republic',
  'Benin',
  'Togo',
  'Mali',
  'Burkina Faso',
  'Niger',
  'Guinea',
  'Guinea-Bissau',
  'Comoros',
  'DR Congo',
];

export const DEFAULT_SYSCOHADA_ACCOUNTS: SyscohadaAccountSeed[] = [
  // Class 1: Equity & Long-Term Financing
  { code: '101', name: 'Share Capital', classNum: 1, type: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '111', name: 'Legal Reserve', classNum: 1, type: 'equity', normalBalance: 'credit', isSystem: false },
  { code: '121', name: 'Retained Earnings (Carry Forward)', classNum: 1, type: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '120', name: 'Net Income — Profit', classNum: 1, type: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '129', name: 'Net Income — Loss', classNum: 1, type: 'equity', normalBalance: 'debit', isSystem: true },
  { code: '162', name: 'Bank Loans & Credit Facilities', classNum: 1, type: 'liability', normalBalance: 'credit', isSystem: false },

  // Class 2: Fixed Assets & Depreciation
  { code: '213', name: 'Software & Intangible Licenses', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '231', name: 'Buildings & Improvements', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '241', name: 'Industrial Equipment & Machinery', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '244', name: 'Office Furniture & IT Equipment', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '245', name: 'Transport Vehicles', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '2813', name: 'Accum. Depreciation — Software', classNum: 2, type: 'asset', normalBalance: 'credit', isSystem: true },
  { code: '2844', name: 'Accum. Depreciation — Office & IT', classNum: 2, type: 'asset', normalBalance: 'credit', isSystem: true },
  { code: '2845', name: 'Accum. Depreciation — Vehicles', classNum: 2, type: 'asset', normalBalance: 'credit', isSystem: true },

  // Class 4: Third-Party Accounts
  { code: '401', name: 'Suppliers (Accounts Payable)', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '408', name: 'Suppliers — Accrued Invoices', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '411', name: 'Customers (Accounts Receivable)', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '418', name: 'Customers — Accrued Revenue', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '422', name: 'Staff — Remuneration Due', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '431', name: 'Social Security (CNPS)', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '441', name: 'State — Corporate Income Tax (IS)', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '4431', name: 'VAT / TVA Collected on Sales', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '4452', name: 'VAT / TVA Deductible on Purchases', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '4441', name: 'State — Net VAT Due', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '4472', name: 'Payroll Taxes Withheld (IRPP)', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '471', name: 'Suspense & Clearing Account', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '476', name: 'Prepaid Expenses', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: false },

  // Class 5: Treasury Accounts
  { code: '521', name: 'Bank — Afriland First Bank (XAF)', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '522', name: 'Bank — Société Générale Cameroun', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '523', name: 'Mobile Money Treasury (MTN/Orange)', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '571', name: 'Petty Cash (Caisse)', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '585', name: 'Internal Cash Transfers', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: true },

  // Class 6: Expenses
  { code: '601', name: 'Purchases of Goods', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '604', name: 'Purchases of Studies & Subcontracting', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6051', name: 'Water & Electricity (ENEO/CAMWATER)', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6053', name: 'Fuel & Fleet Energy', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6055', name: 'Office Supplies', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '618', name: 'Freight, Delivery & Logistics Costs', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '622', name: 'Rent & Lease Charges', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '624', name: 'Maintenance & Repairs', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '625', name: 'Insurance Premiums', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '627', name: 'Advertising & Marketing', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '628', name: 'Telecoms, Internet & Cloud Software', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '631', name: 'Bank Charges & Transfer Fees', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '632', name: 'Professional, Legal & Audit Fees', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '638', name: 'Travel, Mission & Hospitality', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '641', name: 'Business Licenses & Local Taxes', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '661', name: 'Salaries & Wages', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '664', name: 'Employer Social Contributions (CNPS)', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '671', name: 'Interest Expense on Loans', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '681', name: 'Depreciation Allowances', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: true },

  // Class 7: Revenues
  { code: '701', name: 'Sales of Goods', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
  { code: '705', name: 'Invoiced Freight & Logistics Services', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
  { code: '706', name: 'Services Rendered & Consulting', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: true },
  { code: '707', name: 'Accessory & Miscellaneous Income', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
  { code: '771', name: 'Interest & Financial Income', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
];

export const JOURNAL_TYPE_LABELS: Record<string, string> = {
  VE: 'VE — Sales Journal',
  AC: 'AC — Purchases Journal',
  BQ: 'BQ — Bank Journal',
  CA: 'CA — Cash Journal',
  OD: 'OD — General / Misc. Journal',
  AN: 'AN — Opening Balances',
};

export function formatMoney(amount: number, currency: CurrencyCode = 'XAF', compact = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const isCfa = currency === 'XAF' || currency === 'XOF';
  const rounded = isCfa ? Math.round(safe) : Number(safe.toFixed(2));
  const absVal = Math.abs(rounded);

  if (compact) {
    if (absVal >= 1_000_000_000) {
      return `${rounded < 0 ? '-' : ''}${(absVal / 1_000_000_000).toFixed(1)}B ${isCfa ? 'FCFA' : currency}`;
    }
    if (absVal >= 1_000_000) {
      return `${rounded < 0 ? '-' : ''}${(absVal / 1_000_000).toFixed(1)}M ${isCfa ? 'FCFA' : currency}`;
    }
    if (absVal >= 10_000) {
      return `${rounded < 0 ? '-' : ''}${Math.round(absVal / 1_000)}k ${isCfa ? 'FCFA' : currency}`;
    }
  }

  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: isCfa ? 0 : 2,
    maximumFractionDigits: isCfa ? 0 : 2,
  })
    .format(absVal)
    .replace(/,/g, isCfa ? ' ' : ',');

  const unit = isCfa ? 'FCFA' : currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : '$';
  if (isCfa) {
    return `${rounded < 0 ? '-' : ''}${formatted} ${unit}`;
  }
  return `${rounded < 0 ? '-' : ''}${unit}${formatted}`;
}

export function roundAmount(value: number, currency: CurrencyCode = 'XAF'): number {
  const isCfa = currency === 'XAF' || currency === 'XOF';
  return isCfa ? Math.round(value) : Math.round(value * 100) / 100;
}

export function todayISO(): string {
  const d = new Date();
  return d.toISOString().slice(0, 10);
}

export function periodFromDate(dateStr: string): string {
  return (dateStr || todayISO()).slice(0, 7);
}

export function addDaysISO(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromDate: string, toDate: string): number {
  const a = new Date(fromDate + 'T00:00:00Z').getTime();
  const b = new Date(toDate + 'T00:00:00Z').getTime();
  return Math.floor((b - a) / (1000 * 60 * 60 * 24));
}

export function resolveInvoiceStatus(
  status: SalesDocStatus,
  dueDate: string,
  total: number,
  amountPaid: number
): SalesDocStatus {
  if (status === 'draft' || status === 'cancelled') return status;
  if (amountPaid >= total && total > 0) return 'paid';
  if (dueDate < todayISO()) return 'overdue';
  if (amountPaid > 0 && amountPaid < total) return 'partially_paid';
  return status === 'overdue' ? 'sent' : status;
}

export function resolveBillStatus(
  status: BillDocStatus,
  dueDate: string,
  total: number,
  amountPaid: number
): BillDocStatus {
  if (status === 'draft' || status === 'cancelled') return status;
  if (amountPaid >= total && total > 0) return 'paid';
  if (dueDate < todayISO()) return 'overdue';
  if (amountPaid > 0 && amountPaid < total) return 'partially_paid';
  return status === 'overdue' ? 'received' : status;
}

export function suggestAccountByRules(
  description: string,
  direction: 'in' | 'out',
  rules: BankRule[],
  standard: AccountingStandard = 'syscohada'
): { accountCode: string; taxApplicable: boolean; matchedRuleName?: string } {
  const lower = description.toLowerCase();
  const codes = standard === 'ifrs_uk'
    ? {
        utilities: '6110', fuel: '6120', telecom: '6210', rent: '6100', salaries: '6400',
        social: '2210', vatNet: '2200', bankFees: '6310', legal: '6320', insurance: '6250',
        freight: '5100', office: '6050', travel: '6350', interestIncome: '4900',
        ar: '1200', freightRev: '4020', defaultRevenue: '4010',
      }
    : {
        utilities: '6051', fuel: '6053', telecom: '628', rent: '622', salaries: '661',
        social: '431', vatNet: '4441', bankFees: '631', legal: '632', insurance: '625',
        freight: '618', office: '6055', travel: '638', interestIncome: '771',
        ar: '411', freightRev: '705', defaultRevenue: '706',
      };

  for (const rule of rules) {
    if (!rule.isActive) continue;
    if (rule.direction !== 'both' && rule.direction !== direction) continue;
    if (rule.pattern && lower.includes(rule.pattern.toLowerCase())) {
      return {
        accountCode: rule.targetAccountCode,
        taxApplicable: rule.taxApplicable,
        matchedRuleName: rule.name,
      };
    }
  }

  // Built-in OHADA & UK/International heuristics
  if (direction === 'out') {
    if (/eneo|camwater|british gas|octopus|edf|thames water|electric|water|utility|utilities/.test(lower)) return { accountCode: codes.utilities, taxApplicable: true };
    if (/total|ola|bp |shell|esso|fuel|diesel|petrol|essence|carburant/.test(lower)) return { accountCode: codes.fuel, taxApplicable: true };
    if (/mtn|orange|camtel|bt |vodafone|ee |sky|google workspace|microsoft|aws|adobe|xero|internet|fibre|telecom|saas|cloud|software/.test(lower)) return { accountCode: codes.telecom, taxApplicable: true };
    if (/rent|loyer|lease|bail|landlord|premises|business rates/.test(lower)) return { accountCode: codes.rent, taxApplicable: true };
    if (/salary|payroll|salaire|paie|wages|net pay/.test(lower)) return { accountCode: codes.salaries, taxApplicable: false };
    if (/cnps|social|paye|nic|pension|national insurance/.test(lower)) return { accountCode: codes.social, taxApplicable: false };
    if (/tax|dgi|hmrc|impot|tva|irpp|vat|corporation tax/.test(lower)) return { accountCode: codes.vatNet, taxApplicable: false };
    if (/bank fee|bank charge|frais|commission|agios|barclays|hsbc|stripe fee|merchant/.test(lower)) return { accountCode: codes.bankFees, taxApplicable: standard !== 'ifrs_uk' };
    if (/audit|legal|lawyer|solicitor|notaire|avocat|comptable|accountant|deloitte|pwc|kpmg/.test(lower)) return { accountCode: codes.legal, taxApplicable: true };
    if (/insur|assuran|axa|aviva|hiscox|zurich/.test(lower)) return { accountCode: codes.insurance, taxApplicable: false };
    if (/freight|port|douane|customs|transport|logistics|courier|dhl|fedex/.test(lower)) return { accountCode: codes.freight, taxApplicable: true };
    if (/office|papeterie|stationery|supply|supplies|amazon/.test(lower)) return { accountCode: codes.office, taxApplicable: true };
    if (/hotel|flight|mission|travel|voyage|train|tfl|uber|rail/.test(lower)) return { accountCode: codes.travel, taxApplicable: false };
    return { accountCode: codes.office, taxApplicable: false };
  }

  if (/interest|interet|dividend/.test(lower)) return { accountCode: codes.interestIncome, taxApplicable: false };
  if (/invoice|facture|client|payment|virement|reglement|bacs|faster payment|chaps|stripe payout/.test(lower)) return { accountCode: codes.ar, taxApplicable: false };
  if (/freight|transport|logistics/.test(lower)) return { accountCode: codes.freightRev, taxApplicable: true };
  return { accountCode: codes.defaultRevenue, taxApplicable: true };
}

export function buildDuplicateHash(date: string, amount: number, description: string): string {
  const norm = `${date}|${Math.round(amount * 100)}|${description.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60)}`;
  let hash = 0;
  for (let i = 0; i < norm.length; i++) {
    hash = ((hash << 5) - hash + norm.charCodeAt(i)) | 0;
  }
  return `dup_${Math.abs(hash).toString(36)}`;
}

export const DEFAULT_CLOSING_TASKS = [
  { category: 'Bank & Cash', title: 'Reconcile all bank & Mobile Money statements (521, 522, 523)' },
  { category: 'Bank & Cash', title: 'Verify petty cash count matches ledger account 571' },
  { category: 'Receivables', title: 'Review overdue customer invoices and aged receivables (411)' },
  { category: 'Payables', title: 'Confirm all supplier bills received for the period are entered (401)' },
  { category: 'Adjustments', title: 'Post monthly depreciation allowances for fixed assets (681 / 28)' },
  { category: 'Adjustments', title: 'Clear suspense & unallocated clearing account 471 to zero' },
  { category: 'Tax & Compliance', title: 'Reconcile collected TVA (4431) vs deductible TVA (4452)' },
  { category: 'Review', title: 'Approve all pending draft journals and review Trial Balance' },
];
