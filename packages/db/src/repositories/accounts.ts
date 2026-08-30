/** Partner accounts, staff membership and payout methods. */

import type { Account, AccountMember, MemberRole, PayoutMethod } from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId } from '@vrbo/shared/ids';
import { buildInsert, buildUpdate, db as defaultDb, decode, decodeAll, type Db } from '../client.ts';
import { accountCodec, accountMemberCodec, payoutMethodCodec } from '../codecs.ts';

export function findAccountById(id: string, db: Db = defaultDb()): Account | undefined {
  return decode<Account>(db.get('SELECT * FROM accounts WHERE id = ?', [id]), accountCodec);
}

export function listAccounts(
  opts: { status?: string; limit?: number; offset?: number } = {},
  db: Db = defaultDb(),
): Account[] {
  const where = opts.status ? 'WHERE status = ?' : '';
  const params: (string | number)[] = opts.status ? [opts.status] : [];
  params.push(opts.limit ?? 50, opts.offset ?? 0);
  return decodeAll<Account>(
    db.all(`SELECT * FROM accounts ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, params),
    accountCodec,
  );
}

export type NewAccount = {
  displayName: string;
  legalName?: string | null;
  type?: Account['type'];
  currency?: string;
  commissionPct?: number;
};

export function createAccount(input: NewAccount, ownerId: string, db: Db = defaultDb()): Account {
  const ts = nowISO();
  const id = newId('account');
  return db.tx(() => {
    const row = {
      id,
      displayName: input.displayName,
      legalName: input.legalName ?? null,
      type: input.type ?? 'individual',
      currency: input.currency ?? 'USD',
      onboardingStatus: 'in_progress',
      onboardingStep: 'account_type',
      payoutMethodId: null,
      taxIdLast4: null,
      supportEmail: null,
      supportPhone: null,
      commissionPct: input.commissionPct ?? 5,
      status: 'pending',
      createdAt: ts,
      updatedAt: ts,
    };
    const ins = buildInsert('accounts', row, accountCodec);
    db.run(ins.sql, ins.params);
    // The creator is always the owner; without this the account is orphaned.
    addMember(id, ownerId, 'owner', [], db);
    return findAccountById(id, db)!;
  });
}

export function updateAccount(id: string, patch: Partial<Account>, db: Db = defaultDb()): Account | undefined {
  const built = buildUpdate('accounts', id, { ...patch, updatedAt: nowISO() }, accountCodec);
  if (built) db.run(built.sql, built.params);
  return findAccountById(id, db);
}

// --- Membership ------------------------------------------------------------

export function addMember(
  accountId: string,
  userId: string,
  role: MemberRole,
  propertyIds: string[] = [],
  db: Db = defaultDb(),
): AccountMember {
  const ts = nowISO();
  const row = {
    id: newId('member'),
    accountId,
    userId,
    role,
    propertyIds,
    invitedAt: ts,
    acceptedAt: ts,
    createdAt: ts,
    updatedAt: ts,
  };
  const { sql, params } = buildInsert('account_members', row, accountMemberCodec, { orReplace: true });
  db.run(sql, params);
  return row as AccountMember;
}

export function listMembers(accountId: string, db: Db = defaultDb()): AccountMember[] {
  return decodeAll<AccountMember>(
    db.all('SELECT * FROM account_members WHERE account_id = ? ORDER BY created_at', [accountId]),
    accountMemberCodec,
  );
}

/** Every account a user can act on, with the role they hold on each. */
export function listMembershipsForUser(userId: string, db: Db = defaultDb()): AccountMember[] {
  return decodeAll<AccountMember>(
    db.all('SELECT * FROM account_members WHERE user_id = ?', [userId]),
    accountMemberCodec,
  );
}

export function findMembership(
  accountId: string,
  userId: string,
  db: Db = defaultDb(),
): AccountMember | undefined {
  return decode<AccountMember>(
    db.get('SELECT * FROM account_members WHERE account_id = ? AND user_id = ?', [accountId, userId]),
    accountMemberCodec,
  );
}

export function updateMember(
  id: string,
  patch: Partial<AccountMember>,
  db: Db = defaultDb(),
): void {
  const built = buildUpdate('account_members', id, { ...patch, updatedAt: nowISO() }, accountMemberCodec);
  if (built) db.run(built.sql, built.params);
}

export function removeMember(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM account_members WHERE id = ?', [id]);
}

/**
 * Capability check used by every partner-side route.
 * `propertyIds: []` on a membership means "all properties on this account".
 */
export function memberCanAccessProperty(member: AccountMember, propertyId: string): boolean {
  return member.propertyIds.length === 0 || member.propertyIds.includes(propertyId);
}

/** Coarse write permission by role — the dashboard hides what this denies. */
export function memberCanWrite(member: AccountMember): boolean {
  return member.role === 'owner' || member.role === 'manager' || member.role === 'coordinator';
}

export function memberCanManageFinances(member: AccountMember): boolean {
  return member.role === 'owner' || member.role === 'accountant';
}

// --- Payout methods --------------------------------------------------------

export function listPayoutMethods(accountId: string, db: Db = defaultDb()): PayoutMethod[] {
  return decodeAll<PayoutMethod>(
    db.all('SELECT * FROM payout_methods WHERE account_id = ? ORDER BY is_default DESC, created_at', [accountId]),
    payoutMethodCodec,
  );
}

export function findPayoutMethod(id: string, db: Db = defaultDb()): PayoutMethod | undefined {
  return decode<PayoutMethod>(db.get('SELECT * FROM payout_methods WHERE id = ?', [id]), payoutMethodCodec);
}

export type NewPayoutMethod = {
  accountId: string;
  type: PayoutMethod['type'];
  last4: string;
  accountHolder: string;
  bankName?: string | null;
  country?: string;
  currency?: string;
  isDefault?: boolean;
};

export function createPayoutMethod(input: NewPayoutMethod, db: Db = defaultDb()): PayoutMethod {
  const ts = nowISO();
  const id = newId('payoutMethod');
  return db.tx(() => {
    if (input.isDefault) {
      db.run('UPDATE payout_methods SET is_default = 0 WHERE account_id = ?', [input.accountId]);
    }
    const row = {
      id,
      accountId: input.accountId,
      type: input.type,
      currency: input.currency ?? 'USD',
      last4: input.last4,
      bankName: input.bankName ?? null,
      accountHolder: input.accountHolder,
      country: input.country ?? 'US',
      isDefault: input.isDefault ?? false,
      // Verification is asynchronous in reality; demo methods verify instantly.
      verifiedAt: ts,
      createdAt: ts,
      updatedAt: ts,
    };
    const { sql, params } = buildInsert('payout_methods', row, payoutMethodCodec);
    db.run(sql, params);
    if (input.isDefault) {
      db.run('UPDATE accounts SET payout_method_id = ?, updated_at = ? WHERE id = ?', [id, ts, input.accountId]);
    }
    return findPayoutMethod(id, db)!;
  });
}

export function deletePayoutMethod(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM payout_methods WHERE id = ?', [id]);
}
