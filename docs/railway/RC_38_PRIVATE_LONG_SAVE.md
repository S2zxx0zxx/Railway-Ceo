# RC-38: versioned long-save and recovery capacity
New private companies use a distinct hashed recipe with an 8,192 terminal
receipt bound, 50,000 fleet evidence rows, 512-row journal checkpoint
cadence, and a 64 MB authenticated payload bound. A nonempty tail also
advertises a checkpoint at 75% of the size bound. Existing recipes keep their
original configuration and storage validation. No evidence is deleted or
accepted without existing digest, CAS, or journal checks.
Both TS configurations and 27 focused tests passed for old and new recipe
construction, worker rebuild and reopen. A separately runnable 5,001
synthetic actual terminal workload is included; local acceptance remains
pending until it completes. This is not a production 5,001-trip history
or an unlimited save claim. Old saves cannot silently move to the new
recipe and preserve their original receipts.
