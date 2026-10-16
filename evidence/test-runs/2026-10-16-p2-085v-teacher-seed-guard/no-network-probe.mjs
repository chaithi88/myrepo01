// P2-085v evidence probe: any outbound TCP/fetch attempt is logged and blocked.
// Unix-socket IPC (tsx loader -> parent, {path}) is allowed; it is not network.
import net from 'node:net';
const orig = net.Socket.prototype.connect;
globalThis.fetch = (u) => { console.error(`NETWORK CALL ATTEMPTED: fetch ${String(u)}`); process.exit(99); };
net.Socket.prototype.connect = function (...a) {
  const o = Array.isArray(a[0]) ? a[0][0] : a[0];
  const isTcp = typeof o === 'number' || (o && typeof o === 'object' && 'port' in o);
  if (isTcp) { console.error(`NETWORK CALL ATTEMPTED: tcp ${JSON.stringify(o)}`); process.exit(99); }
  return orig.apply(this, a);
};
console.error('[no-network-probe] armed (fetch + TCP trapped)');
