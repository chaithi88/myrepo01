import { createDelegateApi } from '../../../apps/delegate-web/src/api/client.ts';
const cloudUp = await createDelegateApi('auto', {
  baseUrl: 'http://127.0.0.1:4011',
  schoolId: 'x',
  guardianActorId: 'y',
  presentationTtlMs: 60000,
});
const forced = await createDelegateApi('cloud', {
  baseUrl: 'http://127.0.0.1:4011',
  schoolId: 'x',
  guardianActorId: 'y',
  presentationTtlMs: 60000,
});
const synth = await createDelegateApi('synthetic', {
  baseUrl: 'http://127.0.0.1:4011',
  schoolId: 'x',
  guardianActorId: 'y',
  presentationTtlMs: 60000,
});
const down = await createDelegateApi('auto', {
  baseUrl: 'http://127.0.0.1:3999',
  schoolId: 'x',
  guardianActorId: 'y',
  presentationTtlMs: 60000,
});
console.log(JSON.stringify({
  autoHealthy: { mode: cloudUp.resolvedMode, ctor: cloudUp.api.constructor.name, banner: cloudUp.banner },
  forcedCloud: { mode: forced.resolvedMode, ctor: forced.api.constructor.name },
  synthetic: { mode: synth.resolvedMode, ctor: synth.api.constructor.name, banner: synth.banner },
  autoDown: { mode: down.resolvedMode, ctor: down.api.constructor.name, banner: down.banner },
}, null, 2));
