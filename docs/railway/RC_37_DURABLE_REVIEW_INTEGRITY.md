# RC-37: consistent durable request authority
Preview, execute and reconciliation validate the same canonical input size
and committed request identity. An archived conflicting request cannot
preview as available; a matching committed request is read back, never
offered for another mutation. The exact existing cursor and atomic write
authority remain unchanged.
Both TypeScript configurations and 22 focused tests passed. Actual Chromium
IndexedDB checks verified rejected archived and oversized previews leave
the authenticated head unchanged, then passed cross-tab race, transaction
rollback, same-head recovery, and terminal replay. The suite also exercises
50,001 synthetic authenticated request journal rows; those are not 50,001
simulated gameplay actions.
