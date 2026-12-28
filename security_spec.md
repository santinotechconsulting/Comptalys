# Security Specification — Comptalys SYSCOHADA Accounting

## 1. Data Invariants
- **Tenant Isolation**: Every document in `/companies/{companyId}` and its subcollections (`accounts`, `contacts`, `journals`, `invoices`, `bills`, `bankTransactions`, `bankRules`, `fixedAssets`, `budgets`, `closingTasks`, `savedReports`) strictly belongs to `company.ownerId == request.auth.uid`.
- **Verified Identity**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
- **PII Isolation**: `/users/{userId}` and `/companies/{companyId}` are strictly restricted to the owning user (`uid == request.auth.uid`). No blanket signed-in reads exist anywhere.
- **Immutability**: `ownerId` and `createdAt` cannot change after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
- **Double-Entry Balance**: Journal entries must carry `2 <= lines.size() <= 30`, `totalDebit >= 0`, `totalCredit >= 0`, and `totalDebit == totalCredit`.
- **Terminal State Protection**: Posted journals cannot be edited back to draft or silently overwritten; only status transitions to `reversed` are permitted (corrections use reversal + new journal).
- **Strict Keys & Types**: Every entity enforces `hasAll(required)` and `hasOnly(allowed)` on create, `affectedKeys().hasOnly(actionKeys)` on update, and `.size()` limits on every string/list.

## 2. The "Dirty Dozen" Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated read of `/companies/comp1/journals/j1`.
2. Authenticated user reading `/users/otherUid` (PII leak attempt).
3. Creating `/companies/comp1` with `ownerId: "victimUid"` (identity spoofing).
4. Creating `/companies/comp1` with ghost field `{ isAdmin: true }` (shadow field injection).
5. Creating `/companies/comp1` with `createdAt` forged to a client timestamp instead of `request.time`.
6. Listing `/companies` without `where('ownerId', '==', auth.uid)` (blanket query scrape).
7. Creating `/companies/comp1/journals/j_unbalanced` where `totalDebit: 100000, totalCredit: 90000`.
8. Updating a `posted` journal's `totalDebit` or `lines` directly (tampering with posted accounting record).
9. Injecting a 2,000-character document ID `/companies/long_id_poison...` (ID poisoning).
10. Updating `/companies/comp1/invoices/inv1` with a ghost field `taxExemptOverride: true`.
11. Creating a `bankTransactions` line under a company owned by another user.
12. Deleting or rewriting `/users/uid` with `email_verified: false`.

## 3. Master Gate Evaluation Order
1. Authentication (`isSignedIn()` / `isVerified()`)
2. Static validation (`isValidId()` + `isValid[Entity]()`) — zero DB reads
3. Relational validation (`isCompanyOwner(companyId)`) — single `get()` read on parent company
