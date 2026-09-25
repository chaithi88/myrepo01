# Teacher Enhanced E2E selectors (stable roles / copy)

| Target | Selector |
|--------|----------|
| Shell | `main.app-shell` |
| Actor Enhanced verifier | `getByRole('button', { name: /Oak Enhanced Verifier/i })` |
| Actor pickup_staff | `getByRole('button', { name: /Oak RCC Operator \/ Pickup Staff/i })` |
| ModeBadge | `getByRole('status', { name: /Enhanced Security Mode/i })` |
| Enhanced panel | `getByRole('region', { name: /Enhanced verifier panel/i })` |
| Validate (electronic) | `getByRole('button', { name: /Validate QR \(does not consume\)/i })` |
| Continue physical | `getByRole('button', { name: /Continue to physical handoff confirm/i })` (disabled pre-consume) |
| Handoff card | `getByRole('button', { name: /Authorize \+ confirm handoff\|Confirm physical handoff/i })` |
| Dialog | `getByRole('dialog')` + heading `Confirm physical handoff` |
| Separation copy | text `Physical handoff is separate from consume` |
| Session | `#sess-p` option containing `ENHANCED_SECURITY` |
| URL | Prefer `http://localhost:3002` (not 127.0.0.1) |

Source UI: `ModeBadge`, `HandoffConfirmDialog`, `EnhancedVerifierPanel`, `actors.ts`, `pickup/page.tsx`.
