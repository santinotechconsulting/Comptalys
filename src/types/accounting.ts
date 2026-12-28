export type CurrencyCode = 'XAF' | 'XOF' | 'GBP' | 'EUR' | 'USD';
export type AccountingStandard = 'syscohada' | 'ifrs_uk';
export type InterfaceMode = 'simple' | 'professional';
export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';
export type NormalBalance = 'debit' | 'credit';
export type JournalCode = 'OD' | 'VE' | 'AC' | 'BQ' | 'CA' | 'AN';
export type JournalStatus = 'draft' | 'pending_approval' | 'posted' | 'reversed';
export type JournalSourceType =
  | 'manual'
  | 'invoice'
  | 'bill'
  | 'payment'
  | 'receipt'
  | 'bank_tx'
  | 'transfer'
  | 'depreciation'
  | 'opening'
  | 'closing'
  | 'reversal';

export type SalesDocType = 'invoice' | 'quote' | 'credit_note';
export type SalesDocStatus = 'draft' | 'sent' | 'partially_paid' | 'paid' | 'overdue' | 'cancelled';
export type BillDocType = 'bill' | 'credit_note';
export type BillDocStatus = 'draft' | 'received' | 'partially_paid' | 'paid' | 'overdue' | 'cancelled';
export type RecurringFreq = 'none' | 'monthly' | 'quarterly' | 'annual';
export type InvoiceTemplateStyle = 'executive' | 'classic' | 'minimal';
export type BankTxStatus = 'unreconciled' | 'matched' | 'reconciled';
export type RuleDirection = 'in' | 'out' | 'both';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  preferredMode: InterfaceMode;
  activeCompanyId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Company {
  id: string;
  ownerId: string;
  name: string;
  legalForm: string;
  accountingStandard?: AccountingStandard;
  taxId?: string;
  tradeRegister?: string;
  country: string;
  city?: string;
  address?: string;
  currency: CurrencyCode;
  fiscalYear: number;
  vatRate: number;
  email?: string;
  phone?: string;
  closedThroughDate?: string;
  seeded?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Account {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  classNum: number;
  type: AccountType;
  normalBalance: NormalBalance;
  isSystem: boolean;
  isActive: boolean;
  openingBalance: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Contact {
  id: string;
  ownerId: string;
  kind: 'customer' | 'supplier' | 'both';
  name: string;
  taxId?: string;
  email?: string;
  phone?: string;
  city?: string;
  address?: string;
  paymentTermsDays: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JournalLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  memo?: string;
}

export interface JournalEntry {
  id: string;
  ownerId: string;
  reference: string;
  date: string;
  period: string;
  journalCode: JournalCode;
  description: string;
  status: JournalStatus;
  sourceType: JournalSourceType;
  sourceId?: string;
  totalDebit: number;
  totalCredit: number;
  lines: JournalLine[];
  reversalOf?: string;
  createdBy?: string;
  approvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DocItem {
  description: string;
  accountCode: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface SalesDocument {
  id: string;
  ownerId: string;
  docType: SalesDocType;
  number: string;
  customerId: string;
  customerName: string;
  issueDate: string;
  dueDate: string;
  status: SalesDocStatus;
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  amountPaid: number;
  currency: CurrencyCode;
  notes?: string;
  recurringFreq?: RecurringFreq;
  templateStyle?: InvoiceTemplateStyle;
  journalId?: string;
  items: DocItem[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupplierBill {
  id: string;
  ownerId: string;
  docType: BillDocType;
  number: string;
  supplierId: string;
  supplierName: string;
  issueDate: string;
  dueDate: string;
  status: BillDocStatus;
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  amountPaid: number;
  currency: CurrencyCode;
  notes?: string;
  attachmentName?: string;
  recurringFreq?: RecurringFreq;
  journalId?: string;
  items: DocItem[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BankTransaction {
  id: string;
  ownerId: string;
  bankAccountCode: string;
  date: string;
  description: string;
  reference?: string;
  amount: number; // positive inflow, negative outflow
  status: BankTxStatus;
  suggestedAccountCode?: string;
  matchedJournalId?: string;
  duplicateHash?: string;
  statementBatch?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BankRule {
  id: string;
  ownerId: string;
  name: string;
  pattern: string;
  targetAccountCode: string;
  taxApplicable: boolean;
  direction: RuleDirection;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FixedAsset {
  id: string;
  ownerId: string;
  code: string;
  name: string;
  accountCode: string;
  accumDeprAccountCode: string;
  deprExpenseAccountCode: string;
  acquisitionDate: string;
  cost: number;
  residualValue: number;
  usefulLifeYears: number;
  accumulatedDepreciation: number;
  method: 'straight_line';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Budget {
  id: string;
  ownerId: string;
  fiscalYear: number;
  accountCode: string;
  accountName: string;
  annualAmount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClosingTask {
  id: string;
  ownerId: string;
  period: string;
  title: string;
  category: string;
  completed: boolean;
  note?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedReport {
  id: string;
  ownerId: string;
  name: string;
  reportKey: string;
  dateFrom: string;
  dateTo: string;
  comparePrior: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CompanyDataset {
  accounts: Account[];
  contacts: Contact[];
  journals: JournalEntry[];
  invoices: SalesDocument[];
  bills: SupplierBill[];
  bankTransactions: BankTransaction[];
  bankRules: BankRule[];
  fixedAssets: FixedAsset[];
  budgets: Budget[];
  closingTasks: ClosingTask[];
  savedReports: SavedReport[];
}

export type AppRoute =
  | 'dashboard'
  | 'bookkeeping'
  | 'sales'
  | 'purchases'
  | 'banking'
  | 'accountant'
  | 'reports'
  | 'contacts'
  | 'assistant'
  | 'settings';

export type DashboardWidgetId =
  | 'kpis'
  | 'performance_chart'
  | 'cashflow_chart'
  | 'receivables_payables'
  | 'recent_transactions'
  | 'upcoming_obligations'
  | 'tax_reconcile';

export interface NotificationItem {
  id: string;
  kind: 'overdue_invoice' | 'overdue_bill' | 'unreconciled' | 'approval' | 'suspense';
  title: string;
  detail: string;
  route: AppRoute;
  severity: 'danger' | 'warning' | 'info';
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}
