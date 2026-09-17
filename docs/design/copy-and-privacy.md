# Copy, privacy, and synthetic data

## Synthetic / fictional data only

- Prototypes, screenshots, demos, and design docs use **fictional** schools, students, vehicles, and staff.
- Do not paste real student records, credentials, private keys, or QR secrets into prompts, commits, screenshots, logs, or public demos (AGENTS.md).
- Label sample content “Fictional — synthetic demo data” where screenshots leave the private workspace.

## Minimize student data exposure

From specs/07–10:

- Do **not** put student names in browser titles, public analytics, or unauthenticated notifications.
- Indoor displays: called students + safe staging instructions + connection freshness; **avoid** full-school public photo grids.
- Classroom cards: permitted name/photo, grade/class, pickup method, staging status, request age, sibling indicator, concise hold reason — **avoid** unrelated family phones, vehicle ownership data, sensitive restriction narratives.
- ParentView: broad arrival/pickup status only for authorized children; no schoolwide queue or other families’ vehicles.
- Delegate web: minimize displayed student information until approved access step; no ad/analytics scripts on token-bearing pages.
- Mask sensitive restriction details from staff who only need “release blocked”.

## Suggested status copy (neutral)

| State | Example chip text |
|-------|-------------------|
| Normal | Connected · Live |
| Stale | Data may be out of date · Refresh |
| Error | Couldn’t complete · Retry |
| Denied | Not authorized · See policy |
| Offline | Offline · Waiting to reconnect |
| Loading | Updating… |

Do not invent school policy text; use placeholders pending school-owner approval (D06/D08).
