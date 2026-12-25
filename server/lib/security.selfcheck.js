/* Rate limits count per visitor, not per proxy hop. Run: node lib/security.selfcheck.js */
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'production';
const { keyGenerator, requireCsrf } = await import('./security.js');

const viaTunnel = (cf) => ({ ip: '127.0.0.1', socket: { remoteAddress: '127.0.0.1' }, headers: { 'cf-connecting-ip': cf, 'x-forwarded-for': '127.0.0.1' } });
assert.notEqual(keyGenerator(viaTunnel('203.0.113.1')), keyGenerator(viaTunnel('203.0.113.2')), 'two visitors, two buckets');
assert.equal(keyGenerator(viaTunnel('203.0.113.1')), '203.0.113.1');

/* CSRF: only the session's own token passes; missing, short, long and empty all refuse. */
function csrf(header, sessionToken) {
	let passed = false;
	let status = 0;
	const req = { get: () => header, session: sessionToken === undefined ? {} : { csrfToken: sessionToken } };
	const res = { status: (s) => ((status = s), { json: () => {} }) };
	requireCsrf(req, res, () => (passed = true));
	return passed ? 'pass' : status;
}
const tok = 'a'.repeat(64);
assert.equal(csrf(tok, tok), 'pass', 'matching token passes');
assert.equal(csrf('b'.repeat(64), tok), 403, 'wrong token refused');
assert.equal(csrf(tok.slice(1), tok), 403, 'shorter token refused');
assert.equal(csrf(`${tok}a`, tok), 403, 'longer token refused');
assert.equal(csrf(undefined, tok), 403, 'missing header refused');
assert.equal(csrf('', ''), 403, 'empty session token never matches');
assert.equal(csrf(tok, undefined), 403, 'no session token refused');
console.log('security selfcheck ok');
