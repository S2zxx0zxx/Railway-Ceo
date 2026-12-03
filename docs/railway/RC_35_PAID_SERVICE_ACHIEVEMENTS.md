# RC-35: paid passenger and freight achievements
New private scenarios add distinct paid passenger and freight achievements
with noncash points. Evidence is a fully settled commercial service with
positive paid passenger revenue after refunds or positive cargo revenue.
Projection and historical claim enforcement independently compute the same
counts, excluding cancelled, incomplete and relocation paths. Claims use the
existing durable policy-bound reward transaction and are not retrofitted to
old recipes. The checklist presents the evidence in its existing layout.
Both TS configurations and 67 focused tests pass, including early denial,
actual passenger completion, no cash issuance, replay and duplicate denial.
