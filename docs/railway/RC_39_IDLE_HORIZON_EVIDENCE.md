# RC-39: scope-correct lifecycle evidence

The private hundred-seed lifecycle test used to call each settled first leg a profitable trip without reading the profit ledger. It now counts verified settlements under that name, and its name records the actual coverage: 100 two-trip runs per difficulty, of which every tenth advances to days 30 and 90. This test does not infer profitability.

The separate starter-v2 idle-company test verifies actual authoritative time at 1, 7, 30, 90 and 365 days for one deterministic Easy and one Realism trace. At each checkpoint it checks cash (nonnegative and nonincreasing), no fabricated debt/revenue, one starting asset, payroll obligations, aggregate equality of assets and liabilities plus equity, and balanced journals. It reopens an exact verified snapshot after each checkpoint. It also checks the recorded distress state and unpaid wages by day 90 rather than crediting an idle company with fresh cash. Optional `RAILWAY_RC39_EVIDENCE=1` enables the measured JSON checkpoint log when console capture is enabled.

This closes an evidence defect and adds a full-year **idle** boundary only. It does not finalize any numerical policy, prove balance for active companies, replace regional/large-fleet scenarios, or imply the 10,000-train option ran. Runtime gameplay and saves are unchanged.
