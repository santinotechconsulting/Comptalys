import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db, handleFirestoreError, makeId, OperationType } from './firebase';
import {
  DEFAULT_CLOSING_TASKS,
  DEFAULT_SYSCOHADA_ACCOUNTS,
  buildDuplicateHash,
  periodFromDate,
} from './syscohada';
import type { Company } from '../types/accounting';

/**
 * Seeds a complete, realistic Cameroon SYSCOHADA demonstration company
 * ("Wouri Logistics SARL", Douala) strictly upon explicit user action.
 */
export async function createSeededCameroonCompany(): Promise<Company> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Must be signed in to create a company.');

  const year = new Date().getFullYear();
  const companyId = makeId('comp');
  const vatRate = 19.25; // Cameroon TVA 17.5% + CAC 10%

  const companyPayload = {
    ownerId: uid,
    name: 'Wouri Logistics SARL',
    legalForm: 'SARL',
    taxId: 'M081912749502G',
    tradeRegister: 'RC/DLA/2021/B/4182',
    country: 'Cameroon',
    city: 'Douala',
    address: 'Immeuble Akwa Palace, Boulevard de la Liberté, BP 4219',
    accountingStandard: 'syscohada' as const,
    currency: 'XAF' as const,
    fiscalYear: year,
    vatRate,
    email: 'finance@wourilogistics.cm',
    phone: '+237 233 42 18 90',
    closedThroughDate: `${year}-03-31`,
    seeded: true,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'companies', companyId), {
    ...companyPayload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 1. SYSCOHADA Accounts with realistic opening balances
  const openingMap: Record<string, number> = {
    '101': 25_000_000,
    '111': 4_500_000,
    '121': 11_200_000,
    '162': 12_000_000,
    '244': 6_800_000,
    '245': 28_500_000,
    '2844': 1_700_000,
    '2845': 6_400_000,
    '521': 21_450_000,
    '522': 2_650_000,
    '523': 840_000,
    '571': 560_000,
  };

  for (const acc of DEFAULT_SYSCOHADA_ACCOUNTS) {
    batch.set(doc(db, 'companies', companyId, 'accounts', `acc_${acc.code}`), {
      ownerId: uid,
      code: acc.code,
      name: acc.name,
      classNum: acc.classNum,
      type: acc.type,
      normalBalance: acc.normalBalance,
      isSystem: acc.isSystem,
      isActive: true,
      openingBalance: openingMap[acc.code] ?? 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 2. Contacts (Customers & Suppliers in Cameroon)
  const contacts = [
    { id: 'ct_bocom', kind: 'customer', name: 'Bocom Petroleum SA', taxId: 'M049211883210A', email: 'ap@bocom.cm', phone: '+237 233 39 10 12', city: 'Douala', paymentTermsDays: 30 },
    { id: 'ct_sabc', kind: 'customer', name: 'Brasseries du Cameroun (SABC)', taxId: 'M015200001920B', email: 'comptabilite@sabc.cm', phone: '+237 233 42 91 00', city: 'Douala', paymentTermsDays: 45 },
    { id: 'ct_mtn', kind: 'customer', name: 'MTN Cameroon Enterprise', taxId: 'M019900014422C', email: 'vendors@mtn.cm', phone: '+237 679 00 88 00', city: 'Douala', paymentTermsDays: 30 },
    { id: 'ct_cimencam', kind: 'customer', name: 'Cimencam SA', taxId: 'M016300009941D', email: 'finance@cimencam.cm', phone: '+237 233 37 18 40', city: 'Bonabéri', paymentTermsDays: 30 },
    { id: 'ct_eneo', kind: 'supplier', name: 'ENEO Cameroon SA', taxId: 'M017400003112E', email: 'facturation@eneo.cm', phone: '+237 233 42 33 11', city: 'Douala', paymentTermsDays: 15 },
    { id: 'ct_total', kind: 'supplier', name: 'TotalEnergies Marketing Cameroun', taxId: 'M018100002845F', email: 'cards@totalenergies.cm', phone: '+237 233 43 09 20', city: 'Douala', paymentTermsDays: 30 },
    { id: 'ct_orange', kind: 'supplier', name: 'Orange Cameroun SA', taxId: 'M019900018812G', email: 'entreprise@orange.cm', phone: '+237 699 00 10 00', city: 'Douala', paymentTermsDays: 15 },
    { id: 'ct_akwa', kind: 'supplier', name: 'SCI Akwa Immobilière', taxId: 'M020911450012H', email: 'gestion@sciakwa.cm', phone: '+237 233 42 77 10', city: 'Douala', paymentTermsDays: 10 },
  ];
  for (const c of contacts) {
    batch.set(doc(db, 'companies', companyId, 'contacts', c.id), {
      ownerId: uid,
      ...c,
      address: `${c.city}, Cameroon`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Helper to stage a balanced journal entry
  const addJ = (
    id: string,
    ref: string,
    date: string,
    journalCode: 'VE' | 'AC' | 'BQ' | 'CA' | 'OD',
    description: string,
    status: 'posted' | 'pending_approval' | 'draft',
    sourceType: 'invoice' | 'bill' | 'receipt' | 'payment' | 'manual' | 'depreciation',
    lines: Array<{ accountCode: string; accountName: string; debit: number; credit: number; memo?: string }>,
    sourceId = ''
  ) => {
    const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
    const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
    batch.set(doc(db, 'companies', companyId, 'journals', id), {
      ownerId: uid,
      reference: ref,
      date,
      period: periodFromDate(date),
      journalCode,
      description,
      status,
      sourceType,
      sourceId,
      totalDebit,
      totalCredit,
      lines,
      reversalOf: '',
      createdBy: auth.currentUser?.displayName || 'Betrand Nk',
      approvedBy: status === 'posted' ? 'Controller' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  // 3. Sales Invoices & Corresponding Double-Entry Journals
  const invs = [
    { id: 'inv_1001', number: `FAC-${year}-001`, custId: 'ct_bocom', cust: 'Bocom Petroleum SA', issue: `${year}-01-14`, due: `${year}-02-13`, status: 'paid', sub: 8_200_000, paidRatio: 1, code: '705', desc: 'Douala–Yaoundé fuel corridor freight services (Jan)' },
    { id: 'inv_1002', number: `FAC-${year}-002`, custId: 'ct_sabc', cust: 'Brasseries du Cameroun (SABC)', issue: `${year}-02-10`, due: `${year}-03-27`, status: 'paid', sub: 11_400_000, paidRatio: 1, code: '705', desc: 'Port clearing & regional beverage distribution (Feb)' },
    { id: 'inv_1003', number: `FAC-${year}-003`, custId: 'ct_mtn', cust: 'MTN Cameroon Enterprise', issue: `${year}-03-18`, due: `${year}-04-17`, status: 'partially_paid', sub: 6_500_000, paidRatio: 0.5, code: '706', desc: 'Telecom tower hardware logistics & warehousing' },
    { id: 'inv_1004', number: `FAC-${year}-004`, custId: 'ct_cimencam', cust: 'Cimencam SA', issue: `${year}-04-05`, due: `${year}-05-05`, status: 'overdue', sub: 5_400_000, paidRatio: 0, code: '705', desc: 'Bulk cement haulage — Bonabéri to Kribi' },
    { id: 'inv_1005', number: `FAC-${year}-005`, custId: 'ct_bocom', cust: 'Bocom Petroleum SA', issue: `${year}-05-12`, due: `${year}-06-11`, status: 'sent', sub: 9_600_000, paidRatio: 0, code: '705', desc: 'Q2 dedicated fleet retainer & customs brokerage' },
    { id: 'inv_1006', number: `FAC-${year}-006`, custId: 'ct_sabc', cust: 'Brasseries du Cameroun (SABC)', issue: `${year}-06-20`, due: `${year}-08-04`, status: 'draft', sub: 7_250_000, paidRatio: 0, code: '705', desc: 'Draft proposal — Northern region distribution' },
  ];

  for (const inv of invs) {
    const tax = Math.round(inv.sub * (vatRate / 100));
    const total = inv.sub + tax;
    const paid = Math.round(total * inv.paidRatio);
    batch.set(doc(db, 'companies', companyId, 'invoices', inv.id), {
      ownerId: uid,
      docType: 'invoice',
      number: inv.number,
      customerId: inv.custId,
      customerName: inv.cust,
      issueDate: inv.issue,
      dueDate: inv.due,
      status: inv.status,
      subtotal: inv.sub,
      taxRate: vatRate,
      taxAmount: tax,
      total,
      amountPaid: paid,
      currency: 'XAF',
      notes: 'Payment by bank transfer to Afriland First Bank Douala or Mobile Money.',
      recurringFreq: inv.id === 'inv_1005' ? 'monthly' : 'none',
      templateStyle: 'executive',
      journalId: inv.status !== 'draft' ? `j_${inv.id}` : '',
      items: [{ description: inv.desc, accountCode: inv.code, quantity: 1, unitPrice: inv.sub, amount: inv.sub }],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (inv.status !== 'draft') {
      addJ(`j_${inv.id}`, `VE-${inv.number}`, inv.issue, 'VE', `Sales Invoice ${inv.number} — ${inv.cust}`, 'posted', 'invoice', [
        { accountCode: '411', accountName: 'Customers (Accounts Receivable)', debit: total, credit: 0, memo: inv.number },
        { accountCode: inv.code, accountName: inv.code === '705' ? 'Invoiced Freight & Logistics Services' : 'Services Rendered & Consulting', debit: 0, credit: inv.sub, memo: inv.number },
        { accountCode: '4431', accountName: 'VAT / TVA Collected on Sales', debit: 0, credit: tax, memo: 'TVA 19.25%' },
      ], inv.id);
    }

    if (paid > 0) {
      addJ(`j_rcpt_${inv.id}`, `BQ-${inv.number}`, inv.due < `${year}-06-01` ? inv.due : inv.issue, 'BQ', `Customer Receipt — ${inv.cust}`, 'posted', 'receipt', [
        { accountCode: '521', accountName: 'Bank — Afriland First Bank (XAF)', debit: paid, credit: 0, memo: 'Bank transfer' },
        { accountCode: '411', accountName: 'Customers (Accounts Receivable)', debit: 0, credit: paid, memo: inv.number },
      ], inv.id);
    }
  }

  // 4. Supplier Bills & Double-Entry Journals
  const bills = [
    { id: 'bil_201', num: `FRN-${year}-011`, supId: 'ct_total', sup: 'TotalEnergies Marketing Cameroun', issue: `${year}-01-20`, due: `${year}-02-19`, status: 'paid', sub: 4_100_000, paidRatio: 1, code: '6053', desc: 'Fleet diesel card settlement — January', attach: 'total_jan_invoice.pdf' },
    { id: 'bil_202', num: `FRN-${year}-022`, supId: 'ct_akwa', sup: 'SCI Akwa Immobilière', issue: `${year}-02-01`, due: `${year}-02-11`, status: 'paid', sub: 1_850_000, paidRatio: 1, code: '622', desc: 'Head office lease — Akwa Palace (Q1)', attach: 'rent_q1_receipt.pdf' },
    { id: 'bil_203', num: `FRN-${year}-033`, supId: 'ct_eneo', sup: 'ENEO Cameroon SA', issue: `${year}-03-10`, due: `${year}-03-25`, status: 'paid', sub: 640_000, paidRatio: 1, code: '6051', desc: 'Warehouse & HQ electricity consumption', attach: 'eneo_mar.pdf' },
    { id: 'bil_204', num: `FRN-${year}-044`, supId: 'ct_orange', sup: 'Orange Cameroun SA', issue: `${year}-04-12`, due: `${year}-04-27`, status: 'overdue', sub: 420_000, paidRatio: 0, code: '628', desc: 'Fiber internet & corporate mobile fleet', attach: '' },
    { id: 'bil_205', num: `FRN-${year}-055`, supId: 'ct_total', sup: 'TotalEnergies Marketing Cameroun', issue: `${year}-05-18`, due: `${year}-06-17`, status: 'received', sub: 4_850_000, paidRatio: 0, code: '6053', desc: 'Fleet diesel supply — May', attach: 'total_may_stmt.pdf' },
  ];

  for (const b of bills) {
    const tax = Math.round(b.sub * (vatRate / 100));
    const total = b.sub + tax;
    const paid = Math.round(total * b.paidRatio);
    batch.set(doc(db, 'companies', companyId, 'bills', b.id), {
      ownerId: uid,
      docType: 'bill',
      number: b.num,
      supplierId: b.supId,
      supplierName: b.sup,
      issueDate: b.issue,
      dueDate: b.due,
      status: b.status,
      subtotal: b.sub,
      taxRate: vatRate,
      taxAmount: tax,
      total,
      amountPaid: paid,
      currency: 'XAF',
      notes: 'Verified under SYSCOHADA purchasing policy.',
      attachmentName: b.attach,
      recurringFreq: b.id === 'bil_202' ? 'quarterly' : 'none',
      journalId: `j_${b.id}`,
      items: [{ description: b.desc, accountCode: b.code, quantity: 1, unitPrice: b.sub, amount: b.sub }],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    addJ(`j_${b.id}`, `AC-${b.num}`, b.issue, 'AC', `Supplier Bill ${b.num} — ${b.sup}`, 'posted', 'bill', [
      { accountCode: b.code, accountName: b.desc.slice(0, 40), debit: b.sub, credit: 0, memo: b.num },
      { accountCode: '4452', accountName: 'VAT / TVA Deductible on Purchases', debit: tax, credit: 0, memo: 'TVA 19.25%' },
      { accountCode: '401', accountName: 'Suppliers (Accounts Payable)', debit: 0, credit: total, memo: b.sup },
    ], b.id);

    if (paid > 0) {
      addJ(`j_pay_${b.id}`, `PAY-${b.num}`, b.due, 'BQ', `Supplier Payment — ${b.sup}`, 'posted', 'payment', [
        { accountCode: '401', accountName: 'Suppliers (Accounts Payable)', debit: paid, credit: 0, memo: b.num },
        { accountCode: '521', accountName: 'Bank — Afriland First Bank (XAF)', debit: 0, credit: paid, memo: 'Wire transfer' },
      ], b.id);
    }
  }

  // Monthly Payroll & CNPS + Depreciation & 1 pending approval journal + 1 small suspense line
  addJ('j_payroll_q1', `OD-${year}-PAY01`, `${year}-03-31`, 'OD', 'Q1 Staff Salaries & Employer CNPS Contributions', 'posted', 'manual', [
    { accountCode: '661', accountName: 'Salaries & Wages', debit: 8_400_000, credit: 0, memo: 'Gross salaries Q1' },
    { accountCode: '664', accountName: 'Employer Social Contributions (CNPS)', debit: 1_260_000, credit: 0, memo: 'CNPS 15%' },
    { accountCode: '521', accountName: 'Bank — Afriland First Bank (XAF)', debit: 0, credit: 7_350_000, memo: 'Net salaries paid' },
    { accountCode: '431', accountName: 'Social Security (CNPS)', debit: 0, credit: 1_550_000, memo: 'CNPS payable' },
    { accountCode: '4472', accountName: 'Payroll Taxes Withheld (IRPP)', debit: 0, credit: 760_000, memo: 'IRPP & CAC' },
  ]);

  addJ('j_suspense_01', `BQ-${year}-UNID`, `${year}-05-24`, 'BQ', 'Unidentified incoming deposit — awaiting remittance advice', 'posted', 'manual', [
    { accountCode: '521', accountName: 'Bank — Afriland First Bank (XAF)', debit: 450_000, credit: 0, memo: 'Ref AFB-88241' },
    { accountCode: '471', accountName: 'Suspense & Clearing Account', debit: 0, credit: 450_000, memo: 'To allocate' },
  ]);

  addJ('j_pending_audit', `OD-${year}-ADJ01`, `${year}-05-30`, 'OD', 'Audit & Tax Advisory Accrual (Draft for Controller Review)', 'pending_approval', 'manual', [
    { accountCode: '632', accountName: 'Professional, Legal & Audit Fees', debit: 1_200_000, credit: 0, memo: 'Mid-year review' },
    { accountCode: '408', accountName: 'Suppliers — Accrued Invoices', debit: 0, credit: 1_200_000, memo: 'Accrual' },
  ]);

  // 5. Bank Transactions (Afriland First Bank 521)
  const bankTxs = [
    { id: 'btx_1', date: `${year}-02-13`, desc: 'VIREMENT BOCOM PETROLEUM FAC-001', ref: 'AFB-10293', amt: 9_778_500, status: 'reconciled', sug: '411' },
    { id: 'btx_2', date: `${year}-02-19`, desc: 'PAIEMENT TOTALENERGIES FLEET CARD', ref: 'AFB-10412', amt: -4_889_250, status: 'reconciled', sug: '401' },
    { id: 'btx_3', date: `${year}-05-26`, desc: 'ENEO CAMEROON ELECTRICITY BILL HQ', ref: 'AFB-20911', amt: -315_000, status: 'unreconciled', sug: '6051' },
    { id: 'btx_4', date: `${year}-05-27`, desc: 'FRAIS TENUE COMPTE ET COMMISSIONS AFB', ref: 'AFB-20940', amt: -48_500, status: 'unreconciled', sug: '631' },
    { id: 'btx_5', date: `${year}-05-29`, desc: 'TOTALENERGIES STATION BONABERI DIESEL', ref: 'AFB-21004', amt: -680_000, status: 'unreconciled', sug: '6053' },
    { id: 'btx_6', date: `${year}-05-30`, desc: 'VIREMENT CLIENT MTN CAMEROON PARTIAL', ref: 'AFB-21055', amt: 3_875_625, status: 'matched', sug: '411' },
  ];
  for (const t of bankTxs) {
    batch.set(doc(db, 'companies', companyId, 'bankTransactions', t.id), {
      ownerId: uid,
      bankAccountCode: '521',
      date: t.date,
      description: t.desc,
      reference: t.ref,
      amount: t.amt,
      status: t.status,
      suggestedAccountCode: t.sug,
      matchedJournalId: t.status === 'reconciled' ? 'j_rcpt_inv_1001' : '',
      duplicateHash: buildDuplicateHash(t.date, t.amt, t.desc),
      statementBatch: `AFB-${year}-05`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 6. Bank Rules
  const rules = [
    { id: 'rul_eneo', name: 'ENEO Electricity Utilities', pattern: 'ENEO', targetAccountCode: '6051', taxApplicable: true, direction: 'out' },
    { id: 'rul_fuel', name: 'TotalEnergies / OLA Fleet Fuel', pattern: 'TOTALENERGIES', targetAccountCode: '6053', taxApplicable: true, direction: 'out' },
    { id: 'rul_bank', name: 'Bank Charges & Maintenance', pattern: 'FRAIS TENUE', targetAccountCode: '631', taxApplicable: true, direction: 'out' },
    { id: 'rul_orange', name: 'Orange / MTN Telecoms', pattern: 'ORANGE', targetAccountCode: '628', taxApplicable: true, direction: 'out' },
  ];
  for (const r of rules) {
    batch.set(doc(db, 'companies', companyId, 'bankRules', r.id), {
      ownerId: uid,
      ...r,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 7. Fixed Assets Register
  const assets = [
    { id: 'ast_truck1', code: 'VEH-001', name: 'Mercedes Actros Freight Truck #1', accountCode: '245', accumDeprAccountCode: '2845', deprExpenseAccountCode: '681', acquisitionDate: `${year - 2}-01-15`, cost: 28_500_000, residualValue: 3_500_000, usefulLifeYears: 5, accumulatedDepreciation: 6_400_000 },
    { id: 'ast_it1', code: 'IT-001', name: 'Dell Server & Akwa Office Workstations', accountCode: '244', accumDeprAccountCode: '2844', deprExpenseAccountCode: '681', acquisitionDate: `${year - 1}-03-01`, cost: 6_800_000, residualValue: 0, usefulLifeYears: 4, accumulatedDepreciation: 1_700_000 },
  ];
  for (const a of assets) {
    batch.set(doc(db, 'companies', companyId, 'fixedAssets', a.id), {
      ownerId: uid,
      ...a,
      method: 'straight_line',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 8. Annual Budgets
  const budgets = [
    { id: `bud_${year}_705`, accountCode: '705', accountName: 'Invoiced Freight & Logistics Services', annualAmount: 85_000_000 },
    { id: `bud_${year}_706`, accountCode: '706', accountName: 'Services Rendered & Consulting', annualAmount: 18_000_000 },
    { id: `bud_${year}_6053`, accountCode: '6053', accountName: 'Fuel & Fleet Energy', annualAmount: 24_000_000 },
    { id: `bud_${year}_661`, accountCode: '661', accountName: 'Salaries & Wages', annualAmount: 36_000_000 },
    { id: `bud_${year}_622`, accountCode: '622', accountName: 'Rent & Lease Charges', annualAmount: 7_400_000 },
  ];
  for (const b of budgets) {
    batch.set(doc(db, 'companies', companyId, 'budgets', b.id), {
      ownerId: uid,
      fiscalYear: year,
      ...b,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 9. Period-end Closing Checklist
  const currentPeriod = `${year}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  DEFAULT_CLOSING_TASKS.forEach((task, idx) => {
    batch.set(doc(db, 'companies', companyId, 'closingTasks', `task_${idx + 1}`), {
      ownerId: uid,
      period: currentPeriod,
      title: task.title,
      category: task.category,
      completed: idx < 2,
      note: idx === 0 ? 'Q1 statements signed off' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    return { id: companyId, ...companyPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}`);
  }
}

/**
 * Seeds a complete, realistic British / International (IFRS & UK GAAP) demonstration company
 * ("Thames Advisory Ltd", London) strictly upon explicit user action.
 */
export async function createSeededUkCompany(): Promise<Company> {
  const { getStandardProfile } = await import('./accountingStandards');
  const profile = getStandardProfile('ifrs_uk');
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Must be signed in to create a company.');

  const year = new Date().getFullYear();
  const companyId = makeId('comp');
  const vatRate = 20;

  const companyPayload = {
    ownerId: uid,
    name: 'Thames Advisory Ltd',
    legalForm: 'Ltd',
    taxId: '12489302',
    tradeRegister: 'GB 349 8821 44',
    country: 'United Kingdom',
    city: 'London',
    address: '14 Bishopsgate, Liverpool Street, London EC2N 4BQ',
    accountingStandard: 'ifrs_uk' as const,
    currency: 'GBP' as const,
    fiscalYear: year,
    vatRate,
    email: 'accounts@thamesadvisory.co.uk',
    phone: '+44 20 7946 0821',
    closedThroughDate: `${year}-03-31`,
    seeded: true,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'companies', companyId), {
    ...companyPayload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Balanced opening balances: Assets = 45,000 + 8,500 + 1,250 + 650 + 18,400 + 24,000 = 97,800
  // Contra depr: 4,600 + 6,000 = 10,600 => Net Assets = 87,200
  // Equity & LT Liab: 30,000 + 37,200 + 20,000 = 87,200
  const openingMap: Record<string, number> = {
    '3000': 30_000,
    '3100': 37_200,
    '2500': 20_000,
    '1520': 18_400,
    '1530': 24_000,
    '1521': 4_600,
    '1531': 6_000,
    '1010': 45_000,
    '1020': 8_500,
    '1030': 1_250,
    '1050': 650,
  };

  for (const acc of profile.accounts) {
    batch.set(doc(db, 'companies', companyId, 'accounts', `acc_${acc.code}`), {
      ownerId: uid,
      code: acc.code,
      name: acc.name,
      classNum: acc.classNum,
      type: acc.type,
      normalBalance: acc.normalBalance,
      isSystem: acc.isSystem,
      isActive: true,
      openingBalance: openingMap[acc.code] ?? 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const contacts = [
    { id: 'ct_canary', kind: 'customer', name: 'Canary Wharf Properties PLC', taxId: 'GB 118 4420 91', email: 'ap@cwprop.co.uk', phone: '+44 20 7418 2000', city: 'London', paymentTermsDays: 30 },
    { id: 'ct_meridian', kind: 'customer', name: 'Meridian Healthcare Group Ltd', taxId: 'GB 209 3311 08', email: 'finance@meridianhealth.co.uk', phone: '+44 161 555 0192', city: 'Manchester', paymentTermsDays: 30 },
    { id: 'ct_albion', kind: 'customer', name: 'Albion Capital Partners LLP', taxId: 'GB 442 8891 12', email: 'invoices@albioncap.co.uk', phone: '+44 20 7946 0300', city: 'London', paymentTermsDays: 14 },
    { id: 'ct_britishgas', kind: 'supplier', name: 'British Gas Business', taxId: 'GB 684 9667 62', email: 'billing@britishgas.co.uk', phone: '+44 333 202 9802', city: 'Windsor', paymentTermsDays: 15 },
    { id: 'ct_aws', kind: 'supplier', name: 'Amazon Web Services EMEA', taxId: 'GB 727 2558 21', email: 'billing@aws.amazon.com', phone: '+44 20 3949 0000', city: 'London', paymentTermsDays: 30 },
    { id: 'ct_wework', kind: 'supplier', name: 'Bishopsgate Workspace Ltd', taxId: 'GB 882 1044 19', email: 'ar@bishopsgatews.co.uk', phone: '+44 20 3800 1200', city: 'London', paymentTermsDays: 10 },
    { id: 'ct_deloitte', kind: 'supplier', name: 'Grant & Holloway Chartered Accountants', taxId: 'GB 554 9002 31', email: 'fees@grantholloway.co.uk', phone: '+44 20 7946 0410', city: 'London', paymentTermsDays: 30 },
  ];
  for (const c of contacts) {
    batch.set(doc(db, 'companies', companyId, 'contacts', c.id), {
      ownerId: uid,
      ...c,
      address: `${c.city}, United Kingdom`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const addJ = (
    id: string,
    ref: string,
    date: string,
    journalCode: 'VE' | 'AC' | 'BQ' | 'CA' | 'OD',
    description: string,
    status: 'posted' | 'pending_approval' | 'draft',
    sourceType: 'invoice' | 'bill' | 'receipt' | 'payment' | 'manual',
    lines: Array<{ accountCode: string; accountName: string; debit: number; credit: number; memo?: string }>,
    sourceId = ''
  ) => {
    const totalDebit = Math.round(lines.reduce((s, l) => s + l.debit, 0) * 100) / 100;
    const totalCredit = Math.round(lines.reduce((s, l) => s + l.credit, 0) * 100) / 100;
    batch.set(doc(db, 'companies', companyId, 'journals', id), {
      ownerId: uid,
      reference: ref,
      date,
      period: periodFromDate(date),
      journalCode,
      description,
      status,
      sourceType,
      sourceId,
      totalDebit,
      totalCredit,
      lines,
      reversalOf: '',
      createdBy: auth.currentUser?.displayName || 'Finance Lead',
      approvedBy: status === 'posted' ? 'Controller' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  const invs = [
    { id: 'inv_u1', number: `INV-${year}-001`, custId: 'ct_canary', cust: 'Canary Wharf Properties PLC', issue: `${year}-01-12`, due: `${year}-02-11`, status: 'paid', sub: 18_500, paidRatio: 1, code: '4010', desc: 'Strategic financial transformation advisory (Jan)' },
    { id: 'inv_u2', number: `INV-${year}-002`, custId: 'ct_meridian', cust: 'Meridian Healthcare Group Ltd', issue: `${year}-02-18`, due: `${year}-03-20`, status: 'paid', sub: 14_200, paidRatio: 1, code: '4010', desc: 'IFRS 16 lease accounting review & model build' },
    { id: 'inv_u3', number: `INV-${year}-003`, custId: 'ct_albion', cust: 'Albion Capital Partners LLP', issue: `${year}-03-25`, due: `${year}-04-08`, status: 'partially_paid', sub: 11_000, paidRatio: 0.5, code: '4010', desc: 'Due diligence support & board reporting pack' },
    { id: 'inv_u4', number: `INV-${year}-004`, custId: 'ct_meridian', cust: 'Meridian Healthcare Group Ltd', issue: `${year}-04-10`, due: `${year}-05-10`, status: 'overdue', sub: 7_800, paidRatio: 0, code: '4020', desc: 'Regional clinic financial integration retainer' },
    { id: 'inv_u5', number: `INV-${year}-005`, custId: 'ct_canary', cust: 'Canary Wharf Properties PLC', issue: `${year}-05-14`, due: `${year}-06-13`, status: 'sent', sub: 12_600, paidRatio: 0, code: '4010', desc: 'Q2 FP&A advisory & treasury forecasting' },
  ];

  for (const inv of invs) {
    const tax = Math.round(inv.sub * (vatRate / 100) * 100) / 100;
    const total = Math.round((inv.sub + tax) * 100) / 100;
    const paid = Math.round(total * inv.paidRatio * 100) / 100;
    batch.set(doc(db, 'companies', companyId, 'invoices', inv.id), {
      ownerId: uid,
      docType: 'invoice',
      number: inv.number,
      customerId: inv.custId,
      customerName: inv.cust,
      issueDate: inv.issue,
      dueDate: inv.due,
      status: inv.status,
      subtotal: inv.sub,
      taxRate: vatRate,
      taxAmount: tax,
      total,
      amountPaid: paid,
      currency: 'GBP',
      notes: 'Payment via BACS / Faster Payments to Barclays Sort Code 20-00-00.',
      recurringFreq: inv.id === 'inv_u5' ? 'monthly' : 'none',
      templateStyle: 'executive',
      journalId: `j_${inv.id}`,
      items: [{ description: inv.desc, accountCode: inv.code, quantity: 1, unitPrice: inv.sub, amount: inv.sub }],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    addJ(`j_${inv.id}`, `SJ-${inv.number}`, inv.issue, 'VE', `Sales Invoice ${inv.number} — ${inv.cust}`, 'posted', 'invoice', [
      { accountCode: '1200', accountName: 'Trade Debtors (Accounts Receivable)', debit: total, credit: 0, memo: inv.number },
      { accountCode: inv.code, accountName: inv.code === '4020' ? 'Logistics & Contract Income' : 'Consulting & Services Revenue', debit: 0, credit: inv.sub, memo: inv.number },
      { accountCode: '2201', accountName: 'Output VAT (Sales)', debit: 0, credit: tax, memo: 'VAT 20%' },
    ], inv.id);

    if (paid > 0) {
      addJ(`j_rcpt_${inv.id}`, `BJ-${inv.number}`, inv.due, 'BQ', `Customer Receipt — ${inv.cust}`, 'posted', 'receipt', [
        { accountCode: '1010', accountName: 'Barclays Business Current Account', debit: paid, credit: 0, memo: 'Faster Payment' },
        { accountCode: '1200', accountName: 'Trade Debtors (Accounts Receivable)', debit: 0, credit: paid, memo: inv.number },
      ], inv.id);
    }
  }

  const bills = [
    { id: 'bil_u1', num: `BILL-${year}-001`, supId: 'ct_wework', sup: 'Bishopsgate Workspace Ltd', issue: `${year}-01-05`, due: `${year}-01-15`, status: 'paid', sub: 4_800, paidRatio: 1, code: '6100', desc: 'Serviced office licence — Q1 Bishopsgate', attach: 'bishopsgate_q1.pdf' },
    { id: 'bil_u2', num: `BILL-${year}-002`, supId: 'ct_aws', sup: 'Amazon Web Services EMEA', issue: `${year}-02-02`, due: `${year}-03-04`, status: 'paid', sub: 1_250, paidRatio: 1, code: '6210', desc: 'Cloud infrastructure & data warehouse hosting', attach: 'aws_feb.pdf' },
    { id: 'bil_u3', num: `BILL-${year}-003`, supId: 'ct_britishgas', sup: 'British Gas Business', issue: `${year}-03-11`, due: `${year}-03-26`, status: 'paid', sub: 640, paidRatio: 1, code: '6110', desc: 'Office electricity supply — Q1', attach: 'bg_q1.pdf' },
    { id: 'bil_u4', num: `BILL-${year}-004`, supId: 'ct_deloitte', sup: 'Grant & Holloway Chartered Accountants', issue: `${year}-04-15`, due: `${year}-05-15`, status: 'overdue', sub: 2_200, paidRatio: 0, code: '6320', desc: 'Annual statutory accounts & CT600 filing', attach: '' },
    { id: 'bil_u5', num: `BILL-${year}-005`, supId: 'ct_wework', sup: 'Bishopsgate Workspace Ltd', issue: `${year}-05-01`, due: `${year}-06-10`, status: 'received', sub: 4_800, paidRatio: 0, code: '6100', desc: 'Serviced office licence — Q2 Bishopsgate', attach: 'bishopsgate_q2.pdf' },
  ];

  for (const b of bills) {
    const tax = Math.round(b.sub * (vatRate / 100) * 100) / 100;
    const total = Math.round((b.sub + tax) * 100) / 100;
    const paid = Math.round(total * b.paidRatio * 100) / 100;
    batch.set(doc(db, 'companies', companyId, 'bills', b.id), {
      ownerId: uid,
      docType: 'bill',
      number: b.num,
      supplierId: b.supId,
      supplierName: b.sup,
      issueDate: b.issue,
      dueDate: b.due,
      status: b.status,
      subtotal: b.sub,
      taxRate: vatRate,
      taxAmount: tax,
      total,
      amountPaid: paid,
      currency: 'GBP',
      notes: 'Approved per UK expenditure policy.',
      attachmentName: b.attach,
      recurringFreq: b.id === 'bil_u1' ? 'quarterly' : 'none',
      journalId: `j_${b.id}`,
      items: [{ description: b.desc, accountCode: b.code, quantity: 1, unitPrice: b.sub, amount: b.sub }],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    addJ(`j_${b.id}`, `PJ-${b.num}`, b.issue, 'AC', `Supplier Bill ${b.num} — ${b.sup}`, 'posted', 'bill', [
      { accountCode: b.code, accountName: b.desc.slice(0, 40), debit: b.sub, credit: 0, memo: b.num },
      { accountCode: '2202', accountName: 'Input VAT (Purchases)', debit: tax, credit: 0, memo: 'VAT 20%' },
      { accountCode: '2100', accountName: 'Trade Creditors (Accounts Payable)', debit: 0, credit: total, memo: b.sup },
    ], b.id);

    if (paid > 0) {
      addJ(`j_pay_${b.id}`, `PAY-${b.num}`, b.due, 'BQ', `Supplier Payment — ${b.sup}`, 'posted', 'payment', [
        { accountCode: '2100', accountName: 'Trade Creditors (Accounts Payable)', debit: paid, credit: 0, memo: b.num },
        { accountCode: '1010', accountName: 'Barclays Business Current Account', debit: 0, credit: paid, memo: 'BACS' },
      ], b.id);
    }
  }

  addJ('j_uk_payroll', `GJ-${year}-PAY01`, `${year}-03-31`, 'OD', 'Q1 UK Payroll, Employer NIC & HMRC PAYE', 'posted', 'manual', [
    { accountCode: '6400', accountName: 'Staff Salaries & Wages', debit: 16_000, credit: 0, memo: 'Gross salaries' },
    { accountCode: '6410', accountName: 'Employer NIC & Pension Costs', debit: 2_100, credit: 0, memo: 'Employer NIC & auto-enrol' },
    { accountCode: '1010', accountName: 'Barclays Business Current Account', debit: 0, credit: 13_400, memo: 'Net pay' },
    { accountCode: '2210', accountName: 'PAYE & National Insurance Payable', debit: 0, credit: 4_700, memo: 'HMRC PAYE due' },
  ]);

  addJ('j_uk_suspense', `BJ-${year}-UNID`, `${year}-05-24`, 'BQ', 'Unallocated deposit — awaiting remittance advice', 'posted', 'manual', [
    { accountCode: '1010', accountName: 'Barclays Business Current Account', debit: 950, credit: 0, memo: 'Ref BACS-77102' },
    { accountCode: '9999', accountName: 'Suspense & Mispostings Account', debit: 0, credit: 950, memo: 'To allocate' },
  ]);

  addJ('j_uk_pending', `GJ-${year}-ACC01`, `${year}-05-30`, 'OD', 'Audit Fee Accrual (Draft for Partner Sign-off)', 'pending_approval', 'manual', [
    { accountCode: '6320', accountName: 'Accountancy, Audit & Legal Fees', debit: 1_500, credit: 0, memo: 'Mid-year accrual' },
    { accountCode: '2110', accountName: 'Accruals & Deferred Expenses', debit: 0, credit: 1_500, memo: 'Accrual' },
  ]);

  const bankTxs = [
    { id: 'btx_u1', date: `${year}-02-11`, desc: 'BACS CANARY WHARF PROP INV-001', ref: 'BAR-10021', amt: 22_200, status: 'reconciled', sug: '1200' },
    { id: 'btx_u2', date: `${year}-03-04`, desc: 'DD AMAZON WEB SERVICES EMEA', ref: 'BAR-10190', amt: -1_500, status: 'reconciled', sug: '2100' },
    { id: 'btx_u3', date: `${year}-05-26`, desc: 'DD BRITISH GAS BUSINESS ELECTRIC', ref: 'BAR-20811', amt: -295.5, status: 'unreconciled', sug: '6110' },
    { id: 'btx_u4', date: `${year}-05-27`, desc: 'BARCLAYS BUSINESS ACCOUNT FEE', ref: 'BAR-20840', amt: -18.5, status: 'unreconciled', sug: '6310' },
    { id: 'btx_u5', date: `${year}-05-29`, desc: 'TFL LONDON BUSINESS TRAVEL', ref: 'BAR-20904', amt: -142.8, status: 'unreconciled', sug: '6350' },
    { id: 'btx_u6', date: `${year}-05-30`, desc: 'FP ALBION CAPITAL PARTIAL INV-003', ref: 'BAR-20955', amt: 6_600, status: 'matched', sug: '1200' },
  ];
  for (const t of bankTxs) {
    batch.set(doc(db, 'companies', companyId, 'bankTransactions', t.id), {
      ownerId: uid,
      bankAccountCode: '1010',
      date: t.date,
      description: t.desc,
      reference: t.ref,
      amount: t.amt,
      status: t.status,
      suggestedAccountCode: t.sug,
      matchedJournalId: t.status === 'reconciled' ? 'j_rcpt_inv_u1' : '',
      duplicateHash: buildDuplicateHash(t.date, t.amt, t.desc),
      statementBatch: `BAR-${year}-05`,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const rules = [
    { id: 'rul_bg', name: 'British Gas Utilities', pattern: 'BRITISH GAS', targetAccountCode: '6110', taxApplicable: true, direction: 'out' },
    { id: 'rul_aws', name: 'AWS Cloud Infrastructure', pattern: 'AMAZON WEB SERVICES', targetAccountCode: '6210', taxApplicable: true, direction: 'out' },
    { id: 'rul_bar', name: 'Barclays Bank Charges', pattern: 'ACCOUNT FEE', targetAccountCode: '6310', taxApplicable: false, direction: 'out' },
    { id: 'rul_tfl', name: 'TfL Rail & Travel', pattern: 'TFL', targetAccountCode: '6350', taxApplicable: false, direction: 'out' },
  ];
  for (const r of rules) {
    batch.set(doc(db, 'companies', companyId, 'bankRules', r.id), {
      ownerId: uid,
      ...r,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const assets = [
    { id: 'ast_u1', code: 'IT-UK1', name: 'MacBook Pro Fleet & Studio Monitors', accountCode: '1520', accumDeprAccountCode: '1521', deprExpenseAccountCode: '6800', acquisitionDate: `${year - 1}-02-01`, cost: 18_400, residualValue: 0, usefulLifeYears: 4, accumulatedDepreciation: 4_600 },
    { id: 'ast_u2', code: 'VEH-UK1', name: 'Electric Company Pool Vehicle (EV)', accountCode: '1530', accumDeprAccountCode: '1531', deprExpenseAccountCode: '6800', acquisitionDate: `${year - 1}-01-15`, cost: 24_000, residualValue: 6_000, usefulLifeYears: 3, accumulatedDepreciation: 6_000 },
  ];
  for (const a of assets) {
    batch.set(doc(db, 'companies', companyId, 'fixedAssets', a.id), {
      ownerId: uid,
      ...a,
      method: 'straight_line',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const budgets = [
    { id: `bud_${year}_4010`, accountCode: '4010', accountName: 'Consulting & Services Revenue', annualAmount: 140_000 },
    { id: `bud_${year}_6400`, accountCode: '6400', accountName: 'Staff Salaries & Wages', annualAmount: 64_000 },
    { id: `bud_${year}_6100`, accountCode: '6100', accountName: 'Rent, Rates & Premises Costs', annualAmount: 19_200 },
    { id: `bud_${year}_6210`, accountCode: '6210', accountName: 'Telephone, Internet & Software', annualAmount: 6_500 },
  ];
  for (const b of budgets) {
    batch.set(doc(db, 'companies', companyId, 'budgets', b.id), {
      ownerId: uid,
      fiscalYear: year,
      ...b,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const currentPeriod = `${year}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  profile.closingTasks.forEach((task, idx) => {
    batch.set(doc(db, 'companies', companyId, 'closingTasks', `task_${idx + 1}`), {
      ownerId: uid,
      period: currentPeriod,
      title: task.title,
      category: task.category,
      completed: idx < 2,
      note: idx === 0 ? 'Barclays Q1 statement signed off' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    return { id: companyId, ...companyPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}`);
  }
}
