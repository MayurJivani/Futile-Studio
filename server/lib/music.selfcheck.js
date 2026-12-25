// node server/lib/music.selfcheck.js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/* a shelf with one real album: a one-second silent WAV and a cover */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'futile-music-'));
fs.mkdirSync(path.join(dir, 'Real Album'));
const pcm = Buffer.alloc(8000);
const wav = Buffer.alloc(44);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + pcm.length, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(8000, 28);
wav.writeUInt16LE(1, 32);
wav.writeUInt16LE(8, 34);
wav.write('data', 36);
wav.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(path.join(dir, 'Real Album', '01 Silence.wav'), Buffer.concat([wav, pcm]));
fs.writeFileSync(path.join(dir, 'Real Album', 'cover.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
process.env.MUSIC_DIR = dir;
process.env.STUDIO_DATA_DIR = path.join(dir, '.data');

const { default: express } = await import('express');
const { default: music, thumbSize, parseRange } = await import('../routes/music.js');

/* thumbnails only at the sizes the pages ask for */
assert.equal(thumbSize('400'), 400);
assert.equal(thumbSize(800), 800);
assert.equal(thumbSize('100000'), 0, 'a huge size falls back to the original');
assert.equal(thumbSize('-5'), 0);
assert.equal(thumbSize(undefined), 0);

/* byte ranges */
assert.deepEqual(parseRange('bytes=0-99', 1000), [0, 99]);
assert.deepEqual(parseRange('bytes=900-', 1000), [900, 999]);
assert.deepEqual(parseRange('bytes=-100', 1000), [900, 999], 'a suffix range is the end of the file');
assert.deepEqual(parseRange('bytes=-5000', 1000), [0, 999], 'a suffix longer than the file is all of it');
assert.deepEqual(parseRange('bytes=0-5000', 1000), [0, 999]);
assert.equal(parseRange('bytes=1000-', 1000), false, 'past the end is unsatisfiable');
assert.equal(parseRange('bytes=-0', 1000), false);
assert.equal(parseRange('bytes=50-10', 1000), false);
assert.equal(parseRange(undefined, 1000), null);
assert.equal(parseRange('bytes=-', 1000), null);
assert.equal(parseRange('items=0-1', 1000), null);

/* covers: only albums on the shelf, so a stranger cannot make the server search iTunes */
const app = express();
app.use('/api/music', music);
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}/api/music`;
try {
	assert.equal((await fetch(`${base}/cover?album=Nope`)).status, 404, 'unknown album refused');
	assert.equal((await fetch(`${base}/cover?album=..%2F..%2Fetc`)).status, 404, 'a path out of the shelf refused');
	const real = await fetch(`${base}/cover?album=Real%20Album`);
	assert.equal(real.status, 200, 'a real album has its cover');
	assert.equal(real.headers.get('content-type'), 'image/jpeg');
	assert.ok(!JSON.stringify(await (await fetch(base)).json()).includes(dir), 'the catalog does not reveal where the files live');
} finally {
	server.close();
	fs.rmSync(dir, { recursive: true, force: true });
}
console.log('music selfcheck: ok');
