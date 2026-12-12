# Q1 relabel (labels only; no semantics changed) — P2-131a9 §16.2 :554-559

## docs/acceptance/P2-131q-PLAN.md
| line | old | new | why |
|---|---|---|---|
| 3 | `cancel/discard + Q1/Q2 follow-up` | `cancel/discard + P2-131-Q1/Q2 follow-up` | Dec 3 disposition questions |
| 5 | `plus later Q1/Q2/Q3 approval (t529s2288, 7:47 PM CT)` | `plus later P2-131-Q1/Q2/Q3 approval ...` | t529s2288 disposition approval |
| 131 | `### Q131q-BLK-OLDQ — old Q1/Q2/Q4` | `### Q131q-BLK-OLDQ — old P2-076-Q1/Q2/Q4` | "old" = P2-076 questions (§16.2 :559) |
| 134 | `Old Q1/Q2/Q4 remain listed as untouched` | `Old P2-076-Q1/Q2/Q4 remain listed as untouched` | same |
| 134 | `(Q1/Q2/Q3 were later approved in §9` | `(P2-131-Q1/Q2/Q3 were later approved in §9` | §9 disposition approvals |
| 180 | `P2-131a_…md:289-294 Q1;` | `P2-131a_…md:289-294 P2-131-Q1;` | design §9 disposition Q1 |
| 226 | `old Q1/Q2/Q4 — no guessed expected behaviour` | `old P2-076-Q1/Q2/Q4 — ...` | same as 131 |

## tests/acceptance/p2-131q/cases.ts
| line | old | new |
|---|---|---|
| 52 | `P2-131a_…md:289-294 Q1;` | `P2-131a_…md:289-294 P2-131-Q1;` |
| 163 | `criterion: "old Q1/Q2/Q4 —` | `criterion: "old P2-076-Q1/Q2/Q4 —` |
| 163 | `blockedId: "old Q1/Q2/Q4"` | `blockedId: "old P2-076-Q1/Q2/Q4"` |
| 163 | `blockedQuestion: "Old Q1/Q2/Q4 remain` | `blockedQuestion: "Old P2-076-Q1/Q2/Q4 remain` |
| 163 | `(Q1/Q2/Q3 were later approved in §9` | `(P2-131-Q1/Q2/Q3 were later approved in §9` |

`tests/acceptance/p2-131q/README.md`: no Q1 reference.
Case id `Q131q-BLK-OLDQ` is an identifier, not a label, and is unchanged.
