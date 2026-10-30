# P2-118s dump compare f5a52e12 (base) vs ff0554ab (target)

- roleGates: IDENTICAL
- roleConsts: IDENTICAL
- errorClass: DIFFERENT
- liveHighImpactDisabled: IDENTICAL
- nonConflict409 added: ['ALREADY_CONSUMED'], removed: []
- errorClass base: {'ALREADY_CONSUMED 409': 'conflict', 'OFFLINE 0': 'offline', 'VERSION_CONFLICT 409': 'conflict', 'ROLE_DENIED 403': 'denied'}
- errorClass target: {'ALREADY_CONSUMED 409': 'refusal', 'OFFLINE 0': 'offline', 'VERSION_CONFLICT 409': 'conflict', 'ROLE_DENIED 403': 'denied'}
- ALREADY_CONSUMED copy base: None; target: 'Already released today. This student already has a release on this school date.'

## Role gates (target; identical to base)

| role | canResolveExceptions | canSeeRestrictionDetail | canAssignRoles |
|---|---|---|---|
| school_admin | False | True | True |
| rcc_operator | False | False | False |
| classroom_staff | False | False | False |
| pickup_staff | False | False | False |
| enhanced_verifier | False | False | False |
| exception_operator | True | True | False |
| guardian | False | False | False |

## BatchCard per-row buttons: every differing cell (base -> target)

| highImpactDisabled | state | block | Advance | Hold | Retain | label |
|---|---|---|---|---|---|---|
| False | not_requested | none | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | not_requested | already_consumed | enabled -> **DISABLED [tooltip=refusal]** | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | not_requested | visit_disassociated_refusal | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | not_requested | visit_read_disassociated | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_requested | none | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_requested | already_consumed | enabled -> **DISABLED [tooltip=refusal]** | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_requested | visit_disassociated_refusal | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_requested | visit_read_disassociated | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_acknowledged | none | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_acknowledged | already_consumed | enabled -> **DISABLED [tooltip=refusal]** | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_acknowledged | visit_disassociated_refusal | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | staging_acknowledged | visit_read_disassociated | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | ready_for_pickup | none | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | ready_for_pickup | already_consumed | DISABLED -> **DISABLED [tooltip=refusal]** | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | ready_for_pickup | visit_disassociated_refusal | DISABLED | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | ready_for_pickup | visit_read_disassociated | DISABLED | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | release_authorized | none | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | release_authorized | already_consumed | enabled -> **DISABLED [tooltip=refusal]** | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | release_authorized | visit_disassociated_refusal | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | release_authorized | visit_read_disassociated | enabled | enabled | enabled | 44444444 -> **Riley Synthetic** |
| False | held | none | absent | DISABLED | enabled | 44444444 -> **Riley Synthetic** |
| False | held | already_consumed | absent | DISABLED | enabled | 44444444 -> **Riley Synthetic** |
| False | held | visit_disassociated_refusal | absent | DISABLED | enabled | 44444444 -> **Riley Synthetic** |
| False | held | visit_read_disassociated | absent | DISABLED | enabled | 44444444 -> **Riley Synthetic** |
| False | handed_over | none | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | handed_over | already_consumed | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | handed_over | visit_disassociated_refusal | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | handed_over | visit_read_disassociated | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | dismissed_other_method | none | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | dismissed_other_method | already_consumed | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | dismissed_other_method | visit_disassociated_refusal | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | dismissed_other_method | visit_read_disassociated | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | absent | none | enabled | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | absent | already_consumed | enabled -> **DISABLED [tooltip=refusal]** | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | absent | visit_disassociated_refusal | enabled | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| False | absent | visit_read_disassociated | enabled | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | not_requested | none | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | not_requested | already_consumed | DISABLED -> **DISABLED [tooltip=refusal]** | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | not_requested | visit_disassociated_refusal | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | not_requested | visit_read_disassociated | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_requested | none | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_requested | already_consumed | DISABLED -> **DISABLED [tooltip=refusal]** | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_requested | visit_disassociated_refusal | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_requested | visit_read_disassociated | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_acknowledged | none | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_acknowledged | already_consumed | DISABLED -> **DISABLED [tooltip=refusal]** | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_acknowledged | visit_disassociated_refusal | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | staging_acknowledged | visit_read_disassociated | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | ready_for_pickup | none | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | ready_for_pickup | already_consumed | DISABLED -> **DISABLED [tooltip=refusal]** | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | ready_for_pickup | visit_disassociated_refusal | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | ready_for_pickup | visit_read_disassociated | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | release_authorized | none | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | release_authorized | already_consumed | DISABLED -> **DISABLED [tooltip=refusal]** | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | release_authorized | visit_disassociated_refusal | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | release_authorized | visit_read_disassociated | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | held | none | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | held | already_consumed | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | held | visit_disassociated_refusal | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | held | visit_read_disassociated | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | handed_over | none | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | handed_over | already_consumed | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | handed_over | visit_disassociated_refusal | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | handed_over | visit_read_disassociated | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | dismissed_other_method | none | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | dismissed_other_method | already_consumed | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | dismissed_other_method | visit_disassociated_refusal | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | dismissed_other_method | visit_read_disassociated | absent | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | absent | none | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | absent | already_consumed | DISABLED -> **DISABLED [tooltip=refusal]** | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | absent | visit_disassociated_refusal | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |
| True | absent | visit_read_disassociated | DISABLED | DISABLED | DISABLED | 44444444 -> **Riley Synthetic** |

Differing rows: 72 of 72
Rows where Hold or Retain changed: 0

## Target full matrix, highImpactDisabled=false

| state | block | Advance | Hold | Retain |
|---|---|---|---|---|
| not_requested | none | enabled | enabled | enabled |
| not_requested | already_consumed | DISABLED [tooltip=refusal] | enabled | enabled |
| not_requested | visit_disassociated_refusal | enabled | enabled | enabled |
| not_requested | visit_read_disassociated | enabled | enabled | enabled |
| staging_requested | none | enabled | enabled | enabled |
| staging_requested | already_consumed | DISABLED [tooltip=refusal] | enabled | enabled |
| staging_requested | visit_disassociated_refusal | enabled | enabled | enabled |
| staging_requested | visit_read_disassociated | enabled | enabled | enabled |
| staging_acknowledged | none | enabled | enabled | enabled |
| staging_acknowledged | already_consumed | DISABLED [tooltip=refusal] | enabled | enabled |
| staging_acknowledged | visit_disassociated_refusal | enabled | enabled | enabled |
| staging_acknowledged | visit_read_disassociated | enabled | enabled | enabled |
| ready_for_pickup | none | enabled | enabled | enabled |
| ready_for_pickup | already_consumed | DISABLED [tooltip=refusal] | enabled | enabled |
| ready_for_pickup | visit_disassociated_refusal | DISABLED | enabled | enabled |
| ready_for_pickup | visit_read_disassociated | DISABLED | enabled | enabled |
| release_authorized | none | enabled | enabled | enabled |
| release_authorized | already_consumed | DISABLED [tooltip=refusal] | enabled | enabled |
| release_authorized | visit_disassociated_refusal | enabled | enabled | enabled |
| release_authorized | visit_read_disassociated | enabled | enabled | enabled |
| held | none | absent | DISABLED | enabled |
| held | already_consumed | absent | DISABLED | enabled |
| held | visit_disassociated_refusal | absent | DISABLED | enabled |
| held | visit_read_disassociated | absent | DISABLED | enabled |
| handed_over | none | absent | DISABLED | DISABLED |
| handed_over | already_consumed | absent | DISABLED | DISABLED |
| handed_over | visit_disassociated_refusal | absent | DISABLED | DISABLED |
| handed_over | visit_read_disassociated | absent | DISABLED | DISABLED |
| dismissed_other_method | none | absent | DISABLED | DISABLED |
| dismissed_other_method | already_consumed | absent | DISABLED | DISABLED |
| dismissed_other_method | visit_disassociated_refusal | absent | DISABLED | DISABLED |
| dismissed_other_method | visit_read_disassociated | absent | DISABLED | DISABLED |
| absent | none | enabled | DISABLED | DISABLED |
| absent | already_consumed | DISABLED [tooltip=refusal] | DISABLED | DISABLED |
| absent | visit_disassociated_refusal | enabled | DISABLED | DISABLED |
| absent | visit_read_disassociated | enabled | DISABLED | DISABLED |

## Button-only differences (label ignored)

- advance: 12 changed cells: hid=False not_requested/already_consumed: enabled -> DISABLED [tooltip=refusal]; hid=False staging_requested/already_consumed: enabled -> DISABLED [tooltip=refusal]; hid=False staging_acknowledged/already_consumed: enabled -> DISABLED [tooltip=refusal]; hid=False ready_for_pickup/already_consumed: DISABLED -> DISABLED [tooltip=refusal]; hid=False release_authorized/already_consumed: enabled -> DISABLED [tooltip=refusal]; hid=False absent/already_consumed: enabled -> DISABLED [tooltip=refusal]; hid=True not_requested/already_consumed: DISABLED -> DISABLED [tooltip=refusal]; hid=True staging_requested/already_consumed: DISABLED -> DISABLED [tooltip=refusal]; hid=True staging_acknowledged/already_consumed: DISABLED -> DISABLED [tooltip=refusal]; hid=True ready_for_pickup/already_consumed: DISABLED -> DISABLED [tooltip=refusal]; hid=True release_authorized/already_consumed: DISABLED -> DISABLED [tooltip=refusal]; hid=True absent/already_consumed: DISABLED -> DISABLED [tooltip=refusal]
- hold: 0 changed cells
- retain: 0 changed cells
- blockShown: 0 changed cells
- row label for student id 44444444-4444-4444-8444-444444444405: {('44444444', 'Riley Synthetic')} (base falls back to 8-char id prefix)
