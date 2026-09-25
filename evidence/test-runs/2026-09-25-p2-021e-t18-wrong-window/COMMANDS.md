```bash
cd /workspace/rideguard-wt-backend-p2021e
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/cloud-api
export AUTH_MODE=signed-synthetic
node --import tsx --test services/cloud-api/test/claim-presentation-p2-010.test.ts
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --import tsx --test services/cloud-api/test/parent-apis-p2-020a.test.ts
npm test -w @rideguard/domain
npm test -w @rideguard/cloud-api
npm run typecheck -w @rideguard/cloud-api
```
