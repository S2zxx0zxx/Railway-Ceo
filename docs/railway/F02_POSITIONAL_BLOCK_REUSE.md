# Reuse unchanged authenticated array blocks after real edits

Canonical full-block evidence may carry through a proven edit of an internal immutable array. A replacement retains nonoverlapping blocks; an insert or delete retains only complete preceding blocks, since later entries can shift. Edited data is always rehashed. No external hint or identity is accepted.

This is used on actual sorted movement, dispatch receipt and settlement arrays, demand and revenue close records, and append-only operations events. The exact byte grammar, ordering, allocation, event budgets and release time limit do not change. Cold reconstruction and mutations across block boundaries are covered. A changed lifetime artifact schema also records the unchanged hard limit and whole test time. The release index cannot treat a partial terminal progress log, guest emulator result, or duplicate historical/owner F number as evidence of closure.
