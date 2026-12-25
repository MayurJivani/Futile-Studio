// node server/lib/presence.selfcheck.js
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { clientIp, attachPresence } from './presence.js';

const loop = { remoteAddress: '127.0.0.1' };
/* what reaches the API on Jinx: Caddy has rewritten X-Forwarded-For to loopback */
const viaTunnel = (cf) => ({ socket: loop, headers: { 'cf-connecting-ip': cf, 'x-forwarded-for': '127.0.0.1' } });

assert.equal(clientIp(viaTunnel('203.0.113.7'), true), '203.0.113.7', 'Cloudflare names the visitor');
assert.notEqual(clientIp(viaTunnel('203.0.113.7'), true), clientIp(viaTunnel('198.51.100.2'), true), 'two visitors stay two');
assert.equal(clientIp({ socket: loop, headers: { 'x-forwarded-for': '6.6.6.6, 198.51.100.2' } }, true), '198.51.100.2', 'other proxies: last hop');
assert.equal(clientIp(viaTunnel('203.0.113.7'), false), '127.0.0.1', 'headers ignored unless behind the proxy');
assert.equal(clientIp({ socket: {}, headers: {} }, true), 'unknown');

/* A real relay. Every socket comes from 127.0.0.1, so they all share one address's caps. */
const server = createServer();
let issued = 0;
const KNOWN = 'k'.repeat(32);
const visitors = {
	nameOf: (t) => (t === KNOWN ? 'Known Otter' : ''),
	claim: (t) => (t === KNOWN ? { token: t, name: 'Known Otter' } : { token: `t${++issued}`, name: `Name ${issued}` }),
};
const wss = attachPresence(server, { visitors });
server.listen(0);
await once(server, 'listening');
const url = `ws://127.0.0.1:${server.address().port}/ws/presence`;

/** Opens a socket; resolves 'open', or the close reason if the relay refuses it. */
function connect() {
	const ws = new WebSocket(url);
	return new Promise((resolve) => {
		ws.on('open', () => setTimeout(() => resolve(ws.readyState === ws.OPEN ? { ws, state: 'open' } : { ws, state: ws.reason }), 50));
		ws.on('close', (code, reason) => ((ws.reason = String(reason)), resolve({ ws, state: String(reason) })));
	});
}

const six = [];
for (let i = 0; i < 6; i++) six.push(await connect());
assert.ok(six.every((s) => s.state === 'open'), 'six tabs from one address are fine');
assert.equal((await connect()).state, 'too many', 'a seventh is refused');

/* a socket that errors and then closes must be counted out once, not twice */
const victim = [...wss.clients][0];
victim.emit('error', new Error('boom'));
victim.terminate();
await new Promise((r) => setTimeout(r, 100));
assert.equal((await connect()).state, 'open', 'its place is free again');
assert.equal((await connect()).state, 'too many', 'but only its place: the cap still holds');

/* a script looping hellos runs out of new names for the minute, but is never refused the relay,
   and a returning visitor on the same address keeps their name */
for (const s of six) s.ws.close();
await new Promise((r) => setTimeout(r, 100));
async function hello(token) {
	const { ws } = await connect();
	ws.send(JSON.stringify({ t: 'hello', room: '/', token }));
	const [raw] = await once(ws, 'message');
	ws.close();
	await once(ws, 'close');
	return JSON.parse(raw);
}
const named = [];
for (let i = 0; i < 32; i++) named.push((await hello()).name);
assert.equal(named.filter(Boolean).length, 30, 'thirty new names a minute from one address');
assert.equal(named[31], undefined, 'then a newcomer is welcomed without one');
assert.equal((await hello(KNOWN)).name, 'Known Otter', 'a returning visitor still gets their name');
assert.equal(issued, 30, 'no visitor rows past the budget');

for (const c of wss.clients) c.terminate();
server.close();
console.log('presence: 13 checks passed');
process.exit(0);
