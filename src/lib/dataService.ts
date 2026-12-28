import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, makeId, OperationType } from './firebase';
import type {
  Account,
  AccountingStandard,
  BankRule,
  BankTransaction,
  Budget,
  ClosingTask,
  Company,
  CompanyDataset,
  Contact,
  CurrencyCode,
  FixedAsset,
  InterfaceMode,
  JournalEntry,
  JournalLine,
  SalesDocument,
  SavedReport,
  SupplierBill,
  UserProfile,
} from '../types/accounting';
import { periodFromDate, roundAmount } from './syscohada';
import { getStandardProfile } from './accountingStandards';

function uidOrThrow(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('User must be signed in.');
  return uid;
}

export async function loadOrCreateUserProfile(usernameOverride?: string): Promise<UserProfile> {
  const user = auth.currentUser;
  if (!user) throw new Error('No authenticated user');
  const path = `users/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const derivedUsername = (
      usernameOverride ||
      user.email?.split('@')[0] ||
      user.displayName?.toLowerCase().replace(/[^a-z0-9._-]/g, '') ||
      'user'
    ).slice(0, 64);
    const profile: UserProfile = {
      uid: user.uid,
      email: (user.email || `${derivedUsername}@users.comptalys.app`).slice(0, 200),
      displayName: (user.displayName || derivedUsername || 'Accountant').slice(0, 120),
      username: derivedUsername,
      preferredMode: 'simple',
    };
    await setDoc(doc(db, 'users', user.uid), {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferences(
  updates: Partial<Pick<UserProfile, 'preferredMode' | 'activeCompanyId' | 'displayName'>>
): Promise<void> {
  const uid = uidOrThrow();
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listCompanies(): Promise<Company[]> {
  const uid = uidOrThrow();
  const path = 'companies';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Company, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCompany(
  input: Omit<Company, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<Company> {
  const uid = uidOrThrow();
  const id = makeId('comp');
  const path = `companies/${id}`;
  const standard: AccountingStandard = input.accountingStandard === 'ifrs_uk' ? 'ifrs_uk' : 'syscohada';
  const profile = getStandardProfile(standard);
  try {
    const payload = {
      ownerId: uid,
      name: input.name.trim().slice(0, 160),
      legalForm: (input.legalForm || profile.legalForms[0]).slice(0, 40),
      taxId: (input.taxId || '').slice(0, 64),
      tradeRegister: (input.tradeRegister || '').slice(0, 80),
      country: (input.country || profile.defaultCountry).slice(0, 80),
      city: (input.city || '').slice(0, 80),
      address: (input.address || '').slice(0, 240),
      accountingStandard: standard,
      currency: input.currency,
      fiscalYear: Math.round(input.fiscalYear),
      vatRate: Number(input.vatRate),
      email: (input.email || '').slice(0, 160),
      phone: (input.phone || '').slice(0, 48),
      closedThroughDate: input.closedThroughDate || '',
      seeded: Boolean(input.seeded),
    };
    const batch = writeBatch(db);
    batch.set(doc(db, 'companies', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    // Create default Chart of Accounts for selected standard
    for (const acc of profile.accounts) {
      const accId = `acc_${acc.code}`;
      batch.set(doc(db, 'companies', id, 'accounts', accId), {
        ownerId: uid,
        code: acc.code,
        name: acc.name,
        classNum: acc.classNum,
        type: acc.type,
        normalBalance: acc.normalBalance,
        isSystem: acc.isSystem,
        isActive: true,
        openingBalance: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    // Create default closing checklist tasks for current period
    const period = `${input.fiscalYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    profile.closingTasks.forEach((task, idx) => {
      batch.set(doc(db, 'companies', id, 'closingTasks', `task_${idx + 1}`), {
        ownerId: uid,
        period,
        title: task.title,
        category: task.category,
        completed: false,
        note: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCompany(
  companyId: string,
  updates: Partial<Omit<Company, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `companies/${companyId}`;
  try {
    await updateDoc(doc(db, 'companies', companyId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function fetchSub<T>(companyId: string, sub: string, maxRows = 300): Promise<T[]> {
  const uid = uidOrThrow();
  const path = `companies/${companyId}/${sub}`;
  try {
    const q = query(collection(db, 'companies', companyId, sub), where('ownerId', '==', uid), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) } as T));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadCompanyDataset(companyId: string): Promise<CompanyDataset> {
  const [
    accounts,
    contacts,
    journals,
    invoices,
    bills,
    bankTransactions,
    bankRules,
    fixedAssets,
    budgets,
    closingTasks,
    savedReports,
  ] = await Promise.all([
    fetchSub<Account>(companyId, 'accounts', 200),
    fetchSub<Contact>(companyId, 'contacts', 200),
    fetchSub<JournalEntry>(companyId, 'journals', 400),
    fetchSub<SalesDocument>(companyId, 'invoices', 300),
    fetchSub<SupplierBill>(companyId, 'bills', 300),
    fetchSub<BankTransaction>(companyId, 'bankTransactions', 400),
    fetchSub<BankRule>(companyId, 'bankRules', 100),
    fetchSub<FixedAsset>(companyId, 'fixedAssets', 100),
    fetchSub<Budget>(companyId, 'budgets', 100),
    fetchSub<ClosingTask>(companyId, 'closingTasks', 100),
    fetchSub<SavedReport>(companyId, 'savedReports', 100),
  ]);

  return {
    accounts: accounts.sort((a, b) => a.code.localeCompare(b.code)),
    contacts: contacts.sort((a, b) => a.name.localeCompare(b.name)),
    journals: journals.sort((a, b) => b.date.localeCompare(a.date) || b.reference.localeCompare(a.reference)),
    invoices: invoices.sort((a, b) => b.issueDate.localeCompare(a.issueDate)),
    bills: bills.sort((a, b) => b.issueDate.localeCompare(a.issueDate)),
    bankTransactions: bankTransactions.sort((a, b) => b.date.localeCompare(a.date)),
    bankRules,
    fixedAssets: fixedAssets.sort((a, b) => a.code.localeCompare(b.code)),
    budgets,
    closingTasks,
    savedReports,
  };
}

// ---------- Accounts ----------
export async function saveAccount(
  companyId: string,
  account: Omit<Account, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<Account> {
  const uid = uidOrThrow();
  const id = `acc_${account.code.replace(/[^0-9A-Za-z]/g, '')}`;
  const path = `companies/${companyId}/accounts/${id}`;
  try {
    const payload = {
      ownerId: uid,
      code: account.code.trim().replace(/[^0-9A-Za-z]/g, '').slice(0, 20),
      name: account.name.trim().slice(0, 160),
      classNum: account.classNum,
      type: account.type,
      normalBalance: account.normalBalance,
      isSystem: account.isSystem,
      isActive: account.isActive,
      openingBalance: Number(account.openingBalance) || 0,
    };
    await setDoc(doc(db, 'companies', companyId, 'accounts', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAccount(
  companyId: string,
  accountId: string,
  updates: Partial<Pick<Account, 'name' | 'isActive' | 'openingBalance'>>
): Promise<void> {
  const path = `companies/${companyId}/accounts/${accountId}`;
  try {
    await updateDoc(doc(db, 'companies', companyId, 'accounts', accountId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Contacts ----------
export async function createContact(
  companyId: string,
  input: Omit<Contact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<Contact> {
  const uid = uidOrThrow();
  const id = makeId('ct');
  const path = `companies/${companyId}/contacts/${id}`;
  try {
    const payload = {
      ownerId: uid,
      kind: input.kind,
      name: input.name.trim().slice(0, 160),
      taxId: (input.taxId || '').slice(0, 64),
      email: (input.email || '').slice(0, 160),
      phone: (input.phone || '').slice(0, 48),
      city: (input.city || '').slice(0, 80),
      address: (input.address || '').slice(0, 240),
      paymentTermsDays: Math.max(0, Math.min(365, Math.round(input.paymentTermsDays || 30))),
    };
    await setDoc(doc(db, 'companies', companyId, 'contacts', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteContact(companyId: string, contactId: string): Promise<void> {
  const path = `companies/${companyId}/contacts/${contactId}`;
  try {
    await deleteDoc(doc(db, 'companies', companyId, 'contacts', contactId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Journals ----------
export function buildBalancedJournalPayload(
  uid: string,
  input: {
    reference: string;
    date: string;
    journalCode: JournalEntry['journalCode'];
    description: string;
    status: JournalEntry['status'];
    sourceType: JournalEntry['sourceType'];
    sourceId?: string;
    reversalOf?: string;
    lines: JournalLine[];
  },
  currency: CurrencyCode = 'XAF'
) {
  const normalizedLines = input.lines
    .filter((l) => (Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0)
    .slice(0, 30)
    .map((l) => ({
      accountCode: String(l.accountCode).slice(0, 20),
      accountName: String(l.accountName).slice(0, 160),
      debit: roundAmount(Math.max(0, Number(l.debit) || 0), currency),
      credit: roundAmount(Math.max(0, Number(l.credit) || 0), currency),
      memo: String(l.memo || '').slice(0, 160),
    }));

  const totalDebit = roundAmount(normalizedLines.reduce((s, l) => s + l.debit, 0), currency);
  const totalCredit = roundAmount(normalizedLines.reduce((s, l) => s + l.credit, 0), currency);

  if (normalizedLines.length < 2) {
    throw new Error('A journal entry requires at least 2 lines.');
  }
  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new Error(`Journal entry is out of balance (Debit: ${totalDebit}, Credit: ${totalCredit}).`);
  }

  return {
    ownerId: uid,
    reference: input.reference.slice(0, 48),
    date: input.date.slice(0, 20),
    period: periodFromDate(input.date),
    journalCode: input.journalCode,
    description: input.description.trim().slice(0, 320),
    status: input.status,
    sourceType: input.sourceType,
    sourceId: (input.sourceId || '').slice(0, 128),
    totalDebit,
    totalCredit,
    lines: normalizedLines,
    reversalOf: (input.reversalOf || '').slice(0, 128),
    createdBy: (auth.currentUser?.displayName || auth.currentUser?.email || 'Accountant').slice(0, 120),
    approvedBy: input.status === 'posted' ? (auth.currentUser?.displayName || 'Authorized User').slice(0, 120) : '',
  };
}

export async function createJournal(
  companyId: string,
  input: Parameters<typeof buildBalancedJournalPayload>[1],
  currency: CurrencyCode = 'XAF'
): Promise<JournalEntry> {
  const uid = uidOrThrow();
  const id = makeId('jrn');
  const path = `companies/${companyId}/journals/${id}`;
  const payload = buildBalancedJournalPayload(uid, input, currency);
  try {
    await setDoc(doc(db, 'companies', companyId, 'journals', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function approveAndPostJournal(companyId: string, journalId: string): Promise<void> {
  const path = `companies/${companyId}/journals/${journalId}`;
  try {
    await updateDoc(doc(db, 'companies', companyId, 'journals', journalId), {
      status: 'posted',
      approvedBy: (auth.currentUser?.displayName || auth.currentUser?.email || 'Controller').slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reversePostedJournal(
  companyId: string,
  original: JournalEntry,
  reversalDate: string,
  currency: CurrencyCode = 'XAF'
): Promise<JournalEntry> {
  const uid = uidOrThrow();
  const revId = makeId('jrn');
  const path = `companies/${companyId}/journals/${revId}`;
  const revLines: JournalLine[] = original.lines.map((l) => ({
    accountCode: l.accountCode,
    accountName: l.accountName,
    debit: l.credit,
    credit: l.debit,
    memo: `Reversal of ${original.reference}`,
  }));
  const payload = buildBalancedJournalPayload(
    uid,
    {
      reference: `REV-${original.reference}`.slice(0, 48),
      date: reversalDate,
      journalCode: original.journalCode,
      description: `Reversal: ${original.description}`.slice(0, 320),
      status: 'posted',
      sourceType: 'reversal',
      sourceId: original.id,
      reversalOf: original.id,
      lines: revLines,
    },
    currency
  );
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'companies', companyId, 'journals', original.id), {
      status: 'reversed',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', companyId, 'journals', revId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { id: revId, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDraftJournal(companyId: string, journalId: string): Promise<void> {
  const path = `companies/${companyId}/journals/${journalId}`;
  try {
    await deleteDoc(doc(db, 'companies', companyId, 'journals', journalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Sales Documents (Invoices, Quotes, Credit Notes) ----------
export async function createSalesDocumentWithJournal(
  companyId: string,
  docInput: Omit<SalesDocument, 'id' | 'ownerId' | 'journalId' | 'createdAt' | 'updatedAt'>,
  accounts: Account[],
  postJournal: boolean,
  standard?: AccountingStandard
): Promise<{ invoice: SalesDocument; journal?: JournalEntry }> {
  const uid = uidOrThrow();
  const profile = getStandardProfile(standard);
  const invId = makeId('inv');
  const path = `companies/${companyId}/invoices/${invId}`;
  const accMap = new Map(accounts.map((a) => [a.code, a.name]));

  let journalId = '';
  let createdJournal: JournalEntry | undefined;

  const batch = writeBatch(db);

  if (postJournal && docInput.docType !== 'quote' && docInput.total > 0) {
    const jId = makeId('jrn');
    journalId = jId;
    const isCreditNote = docInput.docType === 'credit_note';

    const revByCode = new Map<string, number>();
    for (const item of docInput.items) {
      const code = item.accountCode || profile.codes.defaultRevenue;
      revByCode.set(code, (revByCode.get(code) ?? 0) + item.amount);
    }

    const lines: JournalLine[] = [];
    // Receivable line
    lines.push({
      accountCode: profile.codes.ar,
      accountName: accMap.get(profile.codes.ar) || 'Accounts Receivable',
      debit: isCreditNote ? 0 : docInput.total,
      credit: isCreditNote ? docInput.total : 0,
      memo: `${docInput.number} — ${docInput.customerName}`,
    });
    // Revenue lines
    for (const [code, amt] of revByCode.entries()) {
      lines.push({
        accountCode: code,
        accountName: accMap.get(code) || 'Revenue',
        debit: isCreditNote ? amt : 0,
        credit: isCreditNote ? 0 : amt,
        memo: docInput.number,
      });
    }
    // Tax line
    if (docInput.taxAmount > 0) {
      lines.push({
        accountCode: profile.codes.vatOut,
        accountName: accMap.get(profile.codes.vatOut) || `${profile.taxLabel} Collected`,
        debit: isCreditNote ? docInput.taxAmount : 0,
        credit: isCreditNote ? 0 : docInput.taxAmount,
        memo: `${profile.taxLabel} ${docInput.taxRate}%`,
      });
    }

    const jPayload = buildBalancedJournalPayload(
      uid,
      {
        reference: `VE-${docInput.number}`.slice(0, 48),
        date: docInput.issueDate,
        journalCode: 'VE',
        description: `${isCreditNote ? 'Credit Note' : 'Sales Invoice'} ${docInput.number} — ${docInput.customerName}`,
        status: 'posted',
        sourceType: 'invoice',
        sourceId: invId,
        lines,
      },
      docInput.currency
    );

    batch.set(doc(db, 'companies', companyId, 'journals', jId), {
      ...jPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createdJournal = { id: jId, ...jPayload };
  }

  const invPayload = {
    ownerId: uid,
    docType: docInput.docType,
    number: docInput.number.slice(0, 48),
    customerId: docInput.customerId.slice(0, 128),
    customerName: docInput.customerName.slice(0, 160),
    issueDate: docInput.issueDate.slice(0, 20),
    dueDate: docInput.dueDate.slice(0, 20),
    status: docInput.status,
    subtotal: docInput.subtotal,
    taxRate: docInput.taxRate,
    taxAmount: docInput.taxAmount,
    total: docInput.total,
    amountPaid: docInput.amountPaid,
    currency: docInput.currency,
    notes: (docInput.notes || '').slice(0, 600),
    recurringFreq: docInput.recurringFreq || 'none',
    templateStyle: docInput.templateStyle || 'executive',
    journalId,
    items: docInput.items.slice(0, 30),
  };

  batch.set(doc(db, 'companies', companyId, 'invoices', invId), {
    ...invPayload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { invoice: { id: invId, ...invPayload }, journal: createdJournal };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordInvoicePayment(
  companyId: string,
  invoice: SalesDocument,
  amount: number,
  date: string,
  bankAccountCode: string,
  accounts: Account[],
  paymentMethod: string,
  standard?: AccountingStandard
): Promise<JournalEntry> {
  const uid = uidOrThrow();
  const profile = getStandardProfile(standard);
  const accMap = new Map(accounts.map((a) => [a.code, a.name]));
  const jId = makeId('jrn');
  const nextPaid = roundAmount(Math.min(invoice.total, invoice.amountPaid + amount), invoice.currency);
  const nextStatus = nextPaid >= invoice.total ? 'paid' : 'partially_paid';

  const jPayload = buildBalancedJournalPayload(
    uid,
    {
      reference: `RCPT-${invoice.number}-${Date.now().toString(36).slice(-3)}`.slice(0, 48),
      date,
      journalCode: bankAccountCode === profile.codes.cash ? 'CA' : 'BQ',
      description: `Receipt (${paymentMethod}) for ${invoice.number} — ${invoice.customerName}`,
      status: 'posted',
      sourceType: 'receipt',
      sourceId: invoice.id,
      lines: [
        {
          accountCode: bankAccountCode,
          accountName: accMap.get(bankAccountCode) || 'Treasury Account',
          debit: amount,
          credit: 0,
          memo: paymentMethod,
        },
        {
          accountCode: profile.codes.ar,
          accountName: accMap.get(profile.codes.ar) || 'Accounts Receivable',
          debit: 0,
          credit: amount,
          memo: invoice.number,
        },
      ],
    },
    invoice.currency
  );

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'companies', companyId, 'invoices', invoice.id), {
      amountPaid: nextPaid,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', companyId, 'journals', jId), {
      ...jPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { id: jId, ...jPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/invoices/${invoice.id}`);
  }
}

export async function updateInvoiceStatus(
  companyId: string,
  invoiceId: string,
  status: SalesDocument['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'companies', companyId, 'invoices', invoiceId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `companies/${companyId}/invoices/${invoiceId}`);
  }
}

// ---------- Supplier Bills ----------
export async function createBillWithJournal(
  companyId: string,
  billInput: Omit<SupplierBill, 'id' | 'ownerId' | 'journalId' | 'createdAt' | 'updatedAt'>,
  accounts: Account[],
  postJournal: boolean,
  standard?: AccountingStandard
): Promise<{ bill: SupplierBill; journal?: JournalEntry }> {
  const uid = uidOrThrow();
  const profile = getStandardProfile(standard);
  const billId = makeId('bil');
  const path = `companies/${companyId}/bills/${billId}`;
  const accMap = new Map(accounts.map((a) => [a.code, a.name]));
  const batch = writeBatch(db);
  let journalId = '';
  let createdJournal: JournalEntry | undefined;

  if (postJournal && billInput.total > 0) {
    const jId = makeId('jrn');
    journalId = jId;
    const isCreditNote = billInput.docType === 'credit_note';

    const expByCode = new Map<string, number>();
    for (const item of billInput.items) {
      const code = item.accountCode || profile.codes.defaultExpense;
      expByCode.set(code, (expByCode.get(code) ?? 0) + item.amount);
    }

    const lines: JournalLine[] = [];
    for (const [code, amt] of expByCode.entries()) {
      lines.push({
        accountCode: code,
        accountName: accMap.get(code) || 'Expense',
        debit: isCreditNote ? 0 : amt,
        credit: isCreditNote ? amt : 0,
        memo: billInput.number,
      });
    }
    if (billInput.taxAmount > 0) {
      lines.push({
        accountCode: profile.codes.vatIn,
        accountName: accMap.get(profile.codes.vatIn) || `${profile.taxLabel} Deductible`,
        debit: isCreditNote ? 0 : billInput.taxAmount,
        credit: isCreditNote ? billInput.taxAmount : 0,
        memo: `${profile.taxLabel} ${billInput.taxRate}%`,
      });
    }
    lines.push({
      accountCode: profile.codes.ap,
      accountName: accMap.get(profile.codes.ap) || 'Accounts Payable',
      debit: isCreditNote ? billInput.total : 0,
      credit: isCreditNote ? 0 : billInput.total,
      memo: `${billInput.number} — ${billInput.supplierName}`,
    });

    const jPayload = buildBalancedJournalPayload(
      uid,
      {
        reference: `AC-${billInput.number}`.slice(0, 48),
        date: billInput.issueDate,
        journalCode: 'AC',
        description: `${isCreditNote ? 'Supplier Credit Note' : 'Supplier Bill'} ${billInput.number} — ${billInput.supplierName}`,
        status: 'posted',
        sourceType: 'bill',
        sourceId: billId,
        lines,
      },
      billInput.currency
    );

    batch.set(doc(db, 'companies', companyId, 'journals', jId), {
      ...jPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createdJournal = { id: jId, ...jPayload };
  }

  const billPayload = {
    ownerId: uid,
    docType: billInput.docType,
    number: billInput.number.slice(0, 48),
    supplierId: billInput.supplierId.slice(0, 128),
    supplierName: billInput.supplierName.slice(0, 160),
    issueDate: billInput.issueDate.slice(0, 20),
    dueDate: billInput.dueDate.slice(0, 20),
    status: billInput.status,
    subtotal: billInput.subtotal,
    taxRate: billInput.taxRate,
    taxAmount: billInput.taxAmount,
    total: billInput.total,
    amountPaid: billInput.amountPaid,
    currency: billInput.currency,
    notes: (billInput.notes || '').slice(0, 600),
    attachmentName: (billInput.attachmentName || '').slice(0, 200),
    recurringFreq: billInput.recurringFreq || 'none',
    journalId,
    items: billInput.items.slice(0, 30),
  };

  batch.set(doc(db, 'companies', companyId, 'bills', billId), {
    ...billPayload,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { bill: { id: billId, ...billPayload }, journal: createdJournal };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function recordBillPayment(
  companyId: string,
  bill: SupplierBill,
  amount: number,
  date: string,
  bankAccountCode: string,
  accounts: Account[],
  paymentMethod: string,
  standard?: AccountingStandard
): Promise<JournalEntry> {
  const uid = uidOrThrow();
  const profile = getStandardProfile(standard);
  const accMap = new Map(accounts.map((a) => [a.code, a.name]));
  const jId = makeId('jrn');
  const nextPaid = roundAmount(Math.min(bill.total, bill.amountPaid + amount), bill.currency);
  const nextStatus = nextPaid >= bill.total ? 'paid' : 'partially_paid';

  const jPayload = buildBalancedJournalPayload(
    uid,
    {
      reference: `PAY-${bill.number}-${Date.now().toString(36).slice(-3)}`.slice(0, 48),
      date,
      journalCode: bankAccountCode === profile.codes.cash ? 'CA' : 'BQ',
      description: `Payment (${paymentMethod}) for ${bill.number} — ${bill.supplierName}`,
      status: 'posted',
      sourceType: 'payment',
      sourceId: bill.id,
      lines: [
        {
          accountCode: profile.codes.ap,
          accountName: accMap.get(profile.codes.ap) || 'Accounts Payable',
          debit: amount,
          credit: 0,
          memo: bill.number,
        },
        {
          accountCode: bankAccountCode,
          accountName: accMap.get(bankAccountCode) || 'Treasury Account',
          debit: 0,
          credit: amount,
          memo: paymentMethod,
        },
      ],
    },
    bill.currency
  );

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'companies', companyId, 'bills', bill.id), {
      amountPaid: nextPaid,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', companyId, 'journals', jId), {
      ...jPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { id: jId, ...jPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/bills/${bill.id}`);
  }
}

// ---------- Bank Transactions & Rules ----------
export async function importBankTransactions(
  companyId: string,
  rows: Array<Omit<BankTransaction, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<BankTransaction[]> {
  const uid = uidOrThrow();
  const created: BankTransaction[] = [];
  const chunkSize = 40;
  try {
    for (let i = 0; i < rows.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const r of rows.slice(i, i + chunkSize)) {
        const id = makeId('btx');
        const payload = {
          ownerId: uid,
          bankAccountCode: r.bankAccountCode.slice(0, 20),
          date: r.date.slice(0, 20),
          description: r.description.slice(0, 320),
          reference: (r.reference || '').slice(0, 80),
          amount: Number(r.amount),
          status: r.status,
          suggestedAccountCode: (r.suggestedAccountCode || '').slice(0, 20),
          matchedJournalId: (r.matchedJournalId || '').slice(0, 128),
          duplicateHash: (r.duplicateHash || '').slice(0, 128),
          statementBatch: (r.statementBatch || '').slice(0, 80),
        };
        batch.set(doc(db, 'companies', companyId, 'bankTransactions', id), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        created.push({ id, ...payload });
      }
      await batch.commit();
    }
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `companies/${companyId}/bankTransactions`);
  }
}

export async function reconcileBankTxWithJournal(
  companyId: string,
  tx: BankTransaction,
  counterAccountCode: string,
  accounts: Account[],
  taxRate: number,
  applyTax: boolean,
  currency: CurrencyCode,
  standard?: AccountingStandard
): Promise<JournalEntry> {
  const uid = uidOrThrow();
  const profile = getStandardProfile(standard);
  const accMap = new Map(accounts.map((a) => [a.code, a.name]));
  const jId = makeId('jrn');
  const absAmt = roundAmount(Math.abs(tx.amount), currency);
  const isInflow = tx.amount >= 0;

  let baseAmt = absAmt;
  let taxAmt = 0;
  if (applyTax && taxRate > 0) {
    baseAmt = roundAmount(absAmt / (1 + taxRate / 100), currency);
    taxAmt = roundAmount(absAmt - baseAmt, currency);
  }

  const lines: JournalLine[] = [];
  if (isInflow) {
    lines.push({
      accountCode: tx.bankAccountCode,
      accountName: accMap.get(tx.bankAccountCode) || 'Bank',
      debit: absAmt,
      credit: 0,
      memo: tx.reference || tx.description.slice(0, 40),
    });
    lines.push({
      accountCode: counterAccountCode,
      accountName: accMap.get(counterAccountCode) || 'Revenue / Receipt',
      debit: 0,
      credit: baseAmt,
      memo: tx.description.slice(0, 60),
    });
    if (taxAmt > 0) {
      lines.push({
        accountCode: profile.codes.vatOut,
        accountName: accMap.get(profile.codes.vatOut) || `${profile.taxLabel} Collected`,
        debit: 0,
        credit: taxAmt,
        memo: `${profile.taxLabel} ${taxRate}%`,
      });
    }
  } else {
    lines.push({
      accountCode: counterAccountCode,
      accountName: accMap.get(counterAccountCode) || 'Expense / Payment',
      debit: baseAmt,
      credit: 0,
      memo: tx.description.slice(0, 60),
    });
    if (taxAmt > 0) {
      lines.push({
        accountCode: profile.codes.vatIn,
        accountName: accMap.get(profile.codes.vatIn) || `${profile.taxLabel} Deductible`,
        debit: taxAmt,
        credit: 0,
        memo: `${profile.taxLabel} ${taxRate}%`,
      });
    }
    lines.push({
      accountCode: tx.bankAccountCode,
      accountName: accMap.get(tx.bankAccountCode) || 'Bank',
      debit: 0,
      credit: absAmt,
      memo: tx.reference || tx.description.slice(0, 40),
    });
  }

  const jPayload = buildBalancedJournalPayload(
    uid,
    {
      reference: `BQ-${Date.now().toString(36).slice(-5).toUpperCase()}`,
      date: tx.date,
      journalCode: tx.bankAccountCode === profile.codes.cash ? 'CA' : 'BQ',
      description: `Reconciled: ${tx.description}`,
      status: 'posted',
      sourceType: 'bank_tx',
      sourceId: tx.id,
      lines,
    },
    currency
  );

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'companies', companyId, 'journals', jId), {
      ...jPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'companies', companyId, 'bankTransactions', tx.id), {
      status: 'reconciled',
      suggestedAccountCode: counterAccountCode,
      matchedJournalId: jId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { id: jId, ...jPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/bankTransactions/${tx.id}`);
  }
}

export async function confirmMatchBankTx(
  companyId: string,
  txId: string,
  journalId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'companies', companyId, 'bankTransactions', txId), {
      status: 'reconciled',
      matchedJournalId: journalId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `companies/${companyId}/bankTransactions/${txId}`);
  }
}

export async function saveBankRule(
  companyId: string,
  rule: Omit<BankRule, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<BankRule> {
  const uid = uidOrThrow();
  const id = makeId('rul');
  const payload = {
    ownerId: uid,
    name: rule.name.slice(0, 120),
    pattern: rule.pattern.slice(0, 120),
    targetAccountCode: rule.targetAccountCode.slice(0, 20),
    taxApplicable: Boolean(rule.taxApplicable),
    direction: rule.direction,
    isActive: Boolean(rule.isActive),
  };
  try {
    await setDoc(doc(db, 'companies', companyId, 'bankRules', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `companies/${companyId}/bankRules/${id}`);
  }
}

export async function deleteBankRule(companyId: string, ruleId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'companies', companyId, 'bankRules', ruleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `companies/${companyId}/bankRules/${ruleId}`);
  }
}

// ---------- Fixed Assets ----------
export async function saveFixedAsset(
  companyId: string,
  asset: Omit<FixedAsset, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<FixedAsset> {
  const uid = uidOrThrow();
  const id = makeId('ast');
  const payload = {
    ownerId: uid,
    code: asset.code.slice(0, 40),
    name: asset.name.slice(0, 160),
    accountCode: asset.accountCode.slice(0, 20),
    accumDeprAccountCode: asset.accumDeprAccountCode.slice(0, 20),
    deprExpenseAccountCode: asset.deprExpenseAccountCode.slice(0, 20),
    acquisitionDate: asset.acquisitionDate.slice(0, 20),
    cost: Number(asset.cost),
    residualValue: Number(asset.residualValue),
    usefulLifeYears: Math.max(1, Math.round(asset.usefulLifeYears)),
    accumulatedDepreciation: Number(asset.accumulatedDepreciation),
    method: 'straight_line' as const,
  };
  try {
    await setDoc(doc(db, 'companies', companyId, 'fixedAssets', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `companies/${companyId}/fixedAssets/${id}`);
  }
}

export async function postDepreciationRun(
  companyId: string,
  asset: FixedAsset,
  amount: number,
  date: string,
  accounts: Account[],
  currency: CurrencyCode
): Promise<JournalEntry> {
  const uid = uidOrThrow();
  const accMap = new Map(accounts.map((a) => [a.code, a.name]));
  const jId = makeId('jrn');
  const nextAccum = roundAmount(
    Math.min(asset.cost - asset.residualValue, asset.accumulatedDepreciation + amount),
    currency
  );
  const actualAmt = roundAmount(nextAccum - asset.accumulatedDepreciation, currency);
  if (actualAmt <= 0) throw new Error('Asset is already fully depreciated.');

  const jPayload = buildBalancedJournalPayload(
    uid,
    {
      reference: `DEP-${asset.code}-${date.slice(0, 7)}`.slice(0, 48),
      date,
      journalCode: 'OD',
      description: `Depreciation allowance — ${asset.name} (${asset.code})`,
      status: 'posted',
      sourceType: 'depreciation',
      sourceId: asset.id,
      lines: [
        {
          accountCode: asset.deprExpenseAccountCode,
          accountName: accMap.get(asset.deprExpenseAccountCode) || 'Depreciation Allowances',
          debit: actualAmt,
          credit: 0,
          memo: asset.code,
        },
        {
          accountCode: asset.accumDeprAccountCode,
          accountName: accMap.get(asset.accumDeprAccountCode) || 'Accumulated Depreciation',
          debit: 0,
          credit: actualAmt,
          memo: asset.code,
        },
      ],
    },
    currency
  );

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'companies', companyId, 'fixedAssets', asset.id), {
      accumulatedDepreciation: nextAccum,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'companies', companyId, 'journals', jId), {
      ...jPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { id: jId, ...jPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/fixedAssets/${asset.id}`);
  }
}

// ---------- Budgets, Closing Tasks & Saved Reports ----------
export async function saveBudget(
  companyId: string,
  input: Omit<Budget, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<Budget> {
  const uid = uidOrThrow();
  const id = `bud_${input.fiscalYear}_${input.accountCode}`;
  const payload = {
    ownerId: uid,
    fiscalYear: Math.round(input.fiscalYear),
    accountCode: input.accountCode.slice(0, 20),
    accountName: input.accountName.slice(0, 160),
    annualAmount: Math.max(0, Number(input.annualAmount)),
  };
  try {
    await setDoc(doc(db, 'companies', companyId, 'budgets', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/budgets/${id}`);
  }
}

export async function toggleClosingTask(
  companyId: string,
  taskId: string,
  completed: boolean,
  note?: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'companies', companyId, 'closingTasks', taskId), {
      completed,
      ...(note !== undefined ? { note: note.slice(0, 320) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `companies/${companyId}/closingTasks/${taskId}`);
  }
}

export async function saveReportConfig(
  companyId: string,
  input: Omit<SavedReport, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<SavedReport> {
  const uid = uidOrThrow();
  const id = makeId('rpt');
  const payload = {
    ownerId: uid,
    name: input.name.slice(0, 120),
    reportKey: input.reportKey.slice(0, 60),
    dateFrom: input.dateFrom.slice(0, 20),
    dateTo: input.dateTo.slice(0, 20),
    comparePrior: Boolean(input.comparePrior),
  };
  try {
    await setDoc(doc(db, 'companies', companyId, 'savedReports', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `companies/${companyId}/savedReports/${id}`);
  }
}

export async function deleteSavedReport(companyId: string, reportId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'companies', companyId, 'savedReports', reportId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `companies/${companyId}/savedReports/${reportId}`);
  }
}

export type { InterfaceMode };
