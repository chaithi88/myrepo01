# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - button "Open Next.js Dev Tools" [ref=e7] [cursor=pointer]:
    - img [ref=e8] [cursor=pointer]
  - alert [ref=e11]
  - main [ref=e12]:
    - heading "TeacherView sign-in" [level=1] [ref=e13]
    - paragraph [ref=e14]: Synthetic actor select — mints a signed synthetic HS256 JWT (LOCAL DEMO; matches cloud-api AUTH_MODE=signed-synthetic) + X-School-Id. Never sends raw app_user id as Bearer. School mode is server-pinned on the dismissal session; staff cannot toggle it here.
    - status [ref=e15]:
      - text: Connected to cloud-api
      - generic [ref=e16]: · last sync 3:32:50 PM
    - generic [ref=e17]:
      - heading "Signed in as Oak Classroom Staff" [level=2] [ref=e18]
      - paragraph [ref=e19]: "Oakridge Elementary (synthetic) · roles: classroom_staff"
      - status "Enhanced Security Mode" [ref=e20]:
        - generic [ref=e21]: ◆
        - text: Enhanced Security Mode
      - generic [ref=e22]:
        - generic [ref=e23]:
          - text: Active dismissal session
          - generic [ref=e24]: (created by RCC / API seed)
        - generic [ref=e25]:
          - combobox "Active dismissal session (created by RCC / API seed)" [ref=e26]:
            - option "Select session…"
            - option "2026-10-09T05:00:00.000Z · ENHANCED_SECURITY · active · bbbb2222…" [selected]
          - button "Refresh" [ref=e27] [cursor=pointer]
      - generic [ref=e28]:
        - button "Open classroom workspace" [ref=e29] [cursor=pointer]
        - button "Sign out" [ref=e30] [cursor=pointer]
```