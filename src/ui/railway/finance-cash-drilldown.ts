import type { JournalEntry } from '../../domain/models';

export const cashCategories = ['operating', 'investing', 'financing'] as const;
export type CashCategory = (typeof cashCategories)[number];
type CashJournalEntry = { readonly postings: readonly JournalEntry['postings'][number][] };
type CashOutRow<T extends CashJournalEntry> = { entry: T; minor: bigint };

const operating = new Set([
  'energy-inventory', 'route-licence', 'capacity-expense', 'consultant-expense', 'staff',
  'payroll-payable', 'maintenance', 'marketing', 'interest-payable', 'track', 'terminal',
  'crew', 'refund', 'delay',
]);

/** Replay pairs for display only. Expose drill-down only if all cash-out pairs
 * resolve and tie exactly to the authoritative accounting totals. */
export function reconcileCashOutRows<T extends CashJournalEntry>(
  journal: readonly T[],
  totals: readonly { category: CashCategory; cashOutMinor: string }[],
): Record<CashCategory, CashOutRow<T>[]> | null {
  const rows: Record<CashCategory, CashOutRow<T>[]> = { operating: [], investing: [], financing: [] };
  for (const entry of journal) {
    const portions: Record<CashCategory, bigint> = { operating: 0n, investing: 0n, financing: 0n };
    const postings = entry.postings;
    for (let i = 0; i < postings.length; i++) {
      const credit = postings[i];
      if (credit.accountId !== 'cash' || credit.creditMinor === '0') continue;
      const debit = postings[i - 1];
      if (i % 2 !== 1 || !debit || debit.debitMinor !== credit.creditMinor || debit.creditMinor !== '0') return null;
      const account = debit.accountId;
      const category = account === 'train-assets' ? 'investing'
        : account === 'loan-principal' || account === 'dividends-paid' ? 'financing'
        : operating.has(account) ? 'operating' : null;
      if (!category) return null;
      portions[category] += BigInt(credit.creditMinor);
    }
    for (const category of cashCategories) {
      if (portions[category]) rows[category].push({ entry, minor: portions[category] });
    }
  }
  for (const category of cashCategories) {
    const total = totals.find(row => row.category === category);
    if (!total || rows[category].reduce((sum, row) => sum + row.minor, 0n) !== BigInt(total.cashOutMinor)) return null;
  }
  return rows;
}
