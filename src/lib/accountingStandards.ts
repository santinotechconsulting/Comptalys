import type {
  Account,
  AccountingStandard,
  CurrencyCode,
  JournalCode,
} from '../types/accounting';
import { DEFAULT_SYSCOHADA_ACCOUNTS, type SyscohadaAccountSeed } from './syscohada';

export interface StandardAccountCodes {
  ar: string;
  ap: string;
  vatOut: string;
  vatIn: string;
  vatNet: string;
  bank: string;
  bank2: string;
  mobileMoney: string;
  cash: string;
  transfer: string;
  suspense: string;
  defaultRevenue: string;
  defaultExpense: string;
  defaultFixedAsset: string;
  defaultAccumDepr: string;
  deprExpense: string;
  netProfit: string;
  netLoss: string;
  utilities: string;
  fuel: string;
  telecom: string;
  rent: string;
  salaries: string;
  social: string;
  bankFees: string;
  legal: string;
  insurance: string;
  freight: string;
  office: string;
  travel: string;
  interestIncome: string;
  freightRev: string;
  salesGoods: string;
}

export interface AccountingStandardProfile {
  id: AccountingStandard;
  name: string;
  shortName: string;
  description: string;
  defaultCurrency: CurrencyCode;
  defaultVatRate: number;
  defaultCountry: string;
  defaultCity: string;
  taxLabel: string;
  taxAuthority: string;
  regIdLabel: string;
  tradeRegLabel: string;
  invoiceTitle: string;
  quoteTitle: string;
  creditNoteTitle: string;
  invoicePrefix: string;
  quotePrefix: string;
  creditPrefix: string;
  billPrefix: string;
  assetsTitle: string;
  liabilitiesTitle: string;
  pnlTitle: string;
  journalLabels: Record<JournalCode, string>;
  legalForms: string[];
  countries: string[];
  accounts: SyscohadaAccountSeed[];
  closingTasks: Array<{ category: string; title: string }>;
  codes: StandardAccountCodes;
}

export const DEFAULT_IFRS_UK_ACCOUNTS: SyscohadaAccountSeed[] = [
  // Equity & Long-Term Liabilities (logical group 1)
  { code: '3000', name: 'Ordinary Share Capital', classNum: 1, type: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '3100', name: 'Retained Earnings', classNum: 1, type: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '3200', name: 'Current Year Profit / (Loss)', classNum: 1, type: 'equity', normalBalance: 'credit', isSystem: true },
  { code: '2500', name: 'Long-Term Bank Loans', classNum: 1, type: 'liability', normalBalance: 'credit', isSystem: false },

  // Non-Current / Fixed Assets (logical group 2)
  { code: '1500', name: 'Intangible Assets & Software', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '1510', name: 'Property, Plant & Equipment', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '1520', name: 'Office Furniture & IT Equipment', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '1530', name: 'Motor Vehicles', classNum: 2, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '1501', name: 'Accum. Depreciation — Software', classNum: 2, type: 'asset', normalBalance: 'credit', isSystem: true },
  { code: '1521', name: 'Accum. Depreciation — Office & IT', classNum: 2, type: 'asset', normalBalance: 'credit', isSystem: true },
  { code: '1531', name: 'Accum. Depreciation — Vehicles', classNum: 2, type: 'asset', normalBalance: 'credit', isSystem: true },

  // Current Assets & Current Liabilities (logical group 4)
  { code: '1200', name: 'Trade Debtors (Accounts Receivable)', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1210', name: 'Accrued Income', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '1300', name: 'Prepayments & Deposits', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '2100', name: 'Trade Creditors (Accounts Payable)', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2110', name: 'Accruals & Deferred Expenses', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '2200', name: 'VAT Control Account (HMRC)', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2201', name: 'Output VAT (Sales)', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: true },
  { code: '2202', name: 'Input VAT (Purchases)', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '2210', name: 'PAYE & National Insurance Payable', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '2220', name: 'Net Wages Payable', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '2230', name: 'Corporation Tax Provision', classNum: 4, type: 'liability', normalBalance: 'credit', isSystem: false },
  { code: '9999', name: 'Suspense & Mispostings Account', classNum: 4, type: 'asset', normalBalance: 'debit', isSystem: true },

  // Cash & Bank Treasury (logical group 5)
  { code: '1010', name: 'Barclays Business Current Account', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1020', name: 'HSBC Reserve / Deposit Account', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '1030', name: 'Stripe / Payment Clearing', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: false },
  { code: '1050', name: 'Petty Cash', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: true },
  { code: '1090', name: 'Inter-Account Transfers', classNum: 5, type: 'asset', normalBalance: 'debit', isSystem: true },

  // Cost of Sales & Operating Expenses (logical group 6)
  { code: '5000', name: 'Cost of Goods Sold / Purchases', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '5100', name: 'Direct Freight & Subcontractors', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6050', name: 'Office Supplies & General Admin', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6100', name: 'Rent, Rates & Premises Costs', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6110', name: 'Light, Heat & Water Utilities', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6120', name: 'Motor & Fuel Expenses', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6200', name: 'Repairs & Maintenance', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6210', name: 'Telephone, Internet & Software', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6250', name: 'Business Insurance', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6270', name: 'Marketing & Advertising', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6310', name: 'Bank Charges & Merchant Fees', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6320', name: 'Accountancy, Audit & Legal Fees', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6350', name: 'Travel & Subsistence', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6400', name: 'Staff Salaries & Wages', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6410', name: 'Employer NIC & Pension Costs', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6700', name: 'Loan Interest Paid', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: false },
  { code: '6800', name: 'Depreciation Charge', classNum: 6, type: 'expense', normalBalance: 'debit', isSystem: true },

  // Revenue / Income (logical group 7)
  { code: '4000', name: 'Sales of Goods', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
  { code: '4010', name: 'Consulting & Services Revenue', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: true },
  { code: '4020', name: 'Logistics & Contract Income', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
  { code: '4050', name: 'Other Operating Income', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
  { code: '4900', name: 'Bank Interest Received', classNum: 7, type: 'revenue', normalBalance: 'credit', isSystem: false },
];

export const INTERNATIONAL_COUNTRIES = [
  'United Kingdom',
  'United States',
  'Canada',
  'Ireland',
  'Nigeria',
  'Ghana',
  'Kenya',
  'South Africa',
  'Germany',
  'France',
  'United Arab Emirates',
  'Singapore',
  'Australia',
  'Cameroon',
];

export const OHADA_COUNTRIES_LIST = [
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

export const ACCOUNTING_STANDARDS: Record<AccountingStandard, AccountingStandardProfile> = {
  syscohada: {
    id: 'syscohada',
    name: 'OHADA / SYSCOHADA',
    shortName: 'SYSCOHADA',
    description: 'Classes 1–8 chart of accounts, TVA (19.25% default), NIU/RCCM, and Bilan/Compte de Résultat for Cameroon & OHADA states.',
    defaultCurrency: 'XAF',
    defaultVatRate: 19.25,
    defaultCountry: 'Cameroon',
    defaultCity: 'Douala',
    taxLabel: 'TVA',
    taxAuthority: 'DGI',
    regIdLabel: 'Taxpayer ID (NIU)',
    tradeRegLabel: 'Trade Register (RCCM)',
    invoiceTitle: 'Invoice / Facture',
    quoteTitle: 'Quotation / Devis',
    creditNoteTitle: 'Credit Note / Avoir',
    invoicePrefix: 'FAC',
    quotePrefix: 'DEV',
    creditPrefix: 'AVO',
    billPrefix: 'FRN',
    assetsTitle: 'Assets (Actif)',
    liabilitiesTitle: 'Equity & Liabilities (Passif)',
    pnlTitle: 'Profit and Loss (Compte de Résultat)',
    journalLabels: {
      VE: 'VE — Sales Journal',
      AC: 'AC — Purchases Journal',
      BQ: 'BQ — Bank Journal',
      CA: 'CA — Cash Journal',
      OD: 'OD — General / Misc. Journal',
      AN: 'AN — Opening Balances',
    },
    legalForms: ['SARL', 'SA', 'SAS', 'SNC', 'ETS', 'NGO'],
    countries: OHADA_COUNTRIES_LIST,
    accounts: DEFAULT_SYSCOHADA_ACCOUNTS,
    closingTasks: [
      { category: 'Bank & Cash', title: 'Reconcile all bank & Mobile Money statements (521, 522, 523)' },
      { category: 'Bank & Cash', title: 'Verify petty cash count matches ledger account 571' },
      { category: 'Receivables', title: 'Review overdue customer invoices and aged receivables (411)' },
      { category: 'Payables', title: 'Confirm all supplier bills received for the period are entered (401)' },
      { category: 'Adjustments', title: 'Post monthly depreciation allowances for fixed assets (681 / 28)' },
      { category: 'Adjustments', title: 'Clear suspense & unallocated clearing account 471 to zero' },
      { category: 'Tax & Compliance', title: 'Reconcile collected TVA (4431) vs deductible TVA (4452)' },
      { category: 'Review', title: 'Approve all pending draft journals and review Trial Balance' },
    ],
    codes: {
      ar: '411',
      ap: '401',
      vatOut: '4431',
      vatIn: '4452',
      vatNet: '4441',
      bank: '521',
      bank2: '522',
      mobileMoney: '523',
      cash: '571',
      transfer: '585',
      suspense: '471',
      defaultRevenue: '706',
      defaultExpense: '6055',
      defaultFixedAsset: '244',
      defaultAccumDepr: '2844',
      deprExpense: '681',
      netProfit: '120',
      netLoss: '129',
      utilities: '6051',
      fuel: '6053',
      telecom: '628',
      rent: '622',
      salaries: '661',
      social: '431',
      bankFees: '631',
      legal: '632',
      insurance: '625',
      freight: '618',
      office: '6055',
      travel: '638',
      interestIncome: '771',
      freightRev: '705',
      salesGoods: '701',
    },
  },
  ifrs_uk: {
    id: 'ifrs_uk',
    name: 'British / International (IFRS & UK GAAP)',
    shortName: 'IFRS / UK',
    description: '4-digit standard nominal ledger (1000–6999), UK VAT (20% default), HMRC/PAYE terminology, and Balance Sheet / Income Statement.',
    defaultCurrency: 'GBP',
    defaultVatRate: 20,
    defaultCountry: 'United Kingdom',
    defaultCity: 'London',
    taxLabel: 'VAT',
    taxAuthority: 'HMRC',
    regIdLabel: 'Company Reg. No.',
    tradeRegLabel: 'VAT Reg. No. / UTR',
    invoiceTitle: 'Tax Invoice',
    quoteTitle: 'Sales Estimate',
    creditNoteTitle: 'Credit Note',
    invoicePrefix: 'INV',
    quotePrefix: 'EST',
    creditPrefix: 'CN',
    billPrefix: 'BILL',
    assetsTitle: 'Assets',
    liabilitiesTitle: 'Equity & Liabilities',
    pnlTitle: 'Income Statement (Profit & Loss)',
    journalLabels: {
      VE: 'SJ — Sales Journal',
      AC: 'PJ — Purchases Journal',
      BQ: 'BJ — Bank Journal',
      CA: 'CJ — Cashbook Journal',
      OD: 'GJ — General Journal',
      AN: 'OB — Opening Balances',
    },
    legalForms: ['Ltd', 'PLC', 'LLP', 'Sole Trader', 'Inc.', 'LLC', 'Charity'],
    countries: INTERNATIONAL_COUNTRIES,
    accounts: DEFAULT_IFRS_UK_ACCOUNTS,
    closingTasks: [
      { category: 'Bank & Cash', title: 'Reconcile bank and payment clearing accounts (1010, 1020, 1030)' },
      { category: 'Bank & Cash', title: 'Confirm petty cash float agrees with nominal 1050' },
      { category: 'Receivables', title: 'Review overdue trade debtors and aged receivables (1200)' },
      { category: 'Payables', title: 'Confirm all supplier bills and accruals are posted (2100 / 2110)' },
      { category: 'Adjustments', title: 'Run monthly straight-line depreciation charge (6800 / 1521)' },
      { category: 'Adjustments', title: 'Clear Suspense nominal account 9999 to zero' },
      { category: 'Tax & Compliance', title: 'Reconcile Output VAT (2201) vs Input VAT (2202) for HMRC return' },
      { category: 'Review', title: 'Approve draft general journals and review Trial Balance' },
    ],
    codes: {
      ar: '1200',
      ap: '2100',
      vatOut: '2201',
      vatIn: '2202',
      vatNet: '2200',
      bank: '1010',
      bank2: '1020',
      mobileMoney: '1030',
      cash: '1050',
      transfer: '1090',
      suspense: '9999',
      defaultRevenue: '4010',
      defaultExpense: '6050',
      defaultFixedAsset: '1520',
      defaultAccumDepr: '1521',
      deprExpense: '6800',
      netProfit: '3200',
      netLoss: '3200',
      utilities: '6110',
      fuel: '6120',
      telecom: '6210',
      rent: '6100',
      salaries: '6400',
      social: '2210',
      bankFees: '6310',
      legal: '6320',
      insurance: '6250',
      freight: '5100',
      office: '6050',
      travel: '6350',
      interestIncome: '4900',
      freightRev: '4020',
      salesGoods: '4000',
    },
  },
};

export function getStandardProfile(standard?: AccountingStandard): AccountingStandardProfile {
  return ACCOUNTING_STANDARDS[standard === 'ifrs_uk' ? 'ifrs_uk' : 'syscohada'];
}

export function isContraFixedAsset(acc: Pick<Account, 'code' | 'type' | 'normalBalance'>, standard?: AccountingStandard): boolean {
  if (standard === 'ifrs_uk') {
    return acc.type === 'asset' && acc.normalBalance === 'credit';
  }
  return acc.code.startsWith('28') || (acc.type === 'asset' && acc.normalBalance === 'credit');
}
