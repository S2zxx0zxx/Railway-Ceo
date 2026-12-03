/** Bound to a private company recipe; never reinterpret an existing save. */
export const PRIVATE_LONG_SAVE='private-long-save-v1' as const;
export const PRIVATE_LONG_SAVE_BOUNDS=Object.freeze({
 maxReceipts:8192, maxFleetHistory:50000,
 save:{maxJournalEntries:512,maxBytes:64000000},
});
