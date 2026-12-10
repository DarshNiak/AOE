// Message transports. The game only needs "send to one / send to all" and
// join/leave notifications, so multiplayer works over any of these.

export interface Transport {
  selfId: string;
  send(msg: unknown, to?: string): void;
  onMessage(cb: (msg: any, from: string) => void): void;
  onJoin(cb: (id: string) => void): void;
  onLeave(cb: (id: string) => void): void;
  close(): void;
}

const APP_ID = 'realm-of-clans-rts-v1';

/** Peer-to-peer WebRTC via Trystero. Signalling goes through public Nostr relays, so no server of our own is needed. */
export async function trysteroTransport(code: string): Promise<Transport> {
  const { joinRoom } = await import('trystero');
  const room = joinRoom({
    appId: APP_ID,
    rtcConfig: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }] },
  }, 'room-' + code);
  const act = room.makeAction<any>('m');
  const self = await room.getSelf();
  const msgCbs: ((m: any, f: string) => void)[] = [];
  const joinCbs: ((id: string) => void)[] = [];
  const leaveCbs: ((id: string) => void)[] = [];
  act.onMessage((data: any, ctx: any) => { for (const cb of msgCbs) cb(data, ctx.peerId); });
  room.onPeerJoin((ctx: any) => { for (const cb of joinCbs) cb(ctx.peerId); });
  room.onPeerLeave((ctx: any) => { for (const cb of leaveCbs) cb(ctx.peerId); });
  return {
    selfId: self.peerId,
    send(msg, to) { act.send(msg as any, to ? { target: to } : undefined).catch(() => { /* peer gone */ }); },
    onMessage(cb) { msgCbs.push(cb); },
    onJoin(cb) { joinCbs.push(cb); },
    onLeave(cb) { leaveCbs.push(cb); },
    close() { room.leave().catch(() => {}); },
  };
}

/** Same-browser transport (several tabs). Used for local testing and LAN-style play on one machine. */
export function localTransport(code: string): Transport {
  const ch = new BroadcastChannel('roc-' + code);
  const selfId = 'L' + Math.random().toString(36).slice(2, 10);
  const known = new Set<string>();
  const msgCbs: ((m: any, f: string) => void)[] = [];
  const joinCbs: ((id: string) => void)[] = [];
  const leaveCbs: ((id: string) => void)[] = [];
  const post = (o: any) => ch.postMessage({ ...o, from: selfId });
  const meet = (id: string) => { if (!known.has(id)) { known.add(id); for (const cb of joinCbs) cb(id); } };
  ch.onmessage = (ev) => {
    const d = ev.data;
    if (!d || d.from === selfId) return;
    if (d.k === 'hi') { meet(d.from); post({ k: 'hi-ack', to: d.from }); return; }
    if (d.k === 'hi-ack') { if (d.to === selfId) meet(d.from); return; }
    if (d.k === 'bye') { if (known.delete(d.from)) for (const cb of leaveCbs) cb(d.from); return; }
    if (d.k === 'msg' && (!d.to || d.to === selfId)) { meet(d.from); for (const cb of msgCbs) cb(d.msg, d.from); }
  };
  const bye = () => post({ k: 'bye' });
  window.addEventListener('beforeunload', bye);
  setTimeout(() => post({ k: 'hi' }), 50);
  return {
    selfId,
    send(msg, to) { post({ k: 'msg', msg, to }); },
    onMessage(cb) { msgCbs.push(cb); },
    onJoin(cb) { joinCbs.push(cb); },
    onLeave(cb) { leaveCbs.push(cb); },
    close() { bye(); window.removeEventListener('beforeunload', bye); setTimeout(() => ch.close(), 50); },
  };
}

export function makeCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  let s = '';
  const r = crypto.getRandomValues(new Uint8Array(6));
  for (const b of r) s += A[b % A.length];
  return s;
}
export function normCode(c: string): string { return c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
