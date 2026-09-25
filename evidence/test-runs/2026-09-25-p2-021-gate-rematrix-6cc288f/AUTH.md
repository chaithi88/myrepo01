# Auth for P2-021 gate re-matrix @ 6cc288f

- `AUTH_MODE=signed-synthetic` (explicit; also repo default)
- **NO** `legacy-user-id`
- Inject suites mint HS256 Bearer via cloud-api `mintSyntheticToken`
- Browser UIs use signed-synthetic demo sign-in against fresh sqljs on `:4010`
