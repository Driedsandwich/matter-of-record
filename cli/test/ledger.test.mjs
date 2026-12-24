// Reading the ledger, with answers testnet gave on 24 December 2026 (see tape/).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { tools } from '../src/tools.mjs';
import { EXAMPLES, playTape } from './tape/tape.mjs';

await playTape();
const { claims } = await tools.check.run({ file: fileURLToPath(EXAMPLES) });
const answers = (part) => claims.filter(({ text }) => text.includes(part)).map(({ result, found }) => found ?? result);
const TAKEN = 'e3c50572a803e5bc0f9b3856ab41302dc3d88baa4271eab1320e9ad04743b8b8';
const REFUSED = '3731165626666fa315b317b22147ff493d223fc94b048853df2cc22f5cab82ef';

test('the claims of the README are true', () => {
  assert.deepEqual(claims.slice(0, 8).map(({ result }) => result), Array(8).fill('true'));
});

test('events are compared by what they say', () => {
  assert.deepEqual(answers('emits taken'), ['true', 'taken says {"amount":"60000000","left":"40000000"}']);
});

test('a failure is known by the name and by the number of its error', () => {
  assert.deepEqual(answers(`${REFUSED} fails`), ['true', 'true', 'it fails with NotEnough (#1)']);
  assert.deepEqual(answers(`${TAKEN} fails`), ['it succeeded']);
});

test('a call that cannot be made says why', () => {
  assert.deepEqual(answers('returns').slice(1), [
    'the call is refused: NotEnough',
    'the contract has no function no_such_function',
    'fee_bps takes no values',
    'take cannot take these values: Unsupported address type: not an address',
  ]);
});

test('money is seen in payments, new accounts, exchanges and behind shared accounts', () => {
  assert.deepEqual(answers(' moves '), ['true', 'true', 'true', 'true']);
});

test('a transaction without a contract call and a contract without code of its own', () => {
  assert.deepEqual(answers('effecbf13d572b953c8a91086f5d2546705465ded159f45bdc16962fbe8d6468 calls'), ['it calls no contract']);
  assert.deepEqual(answers('CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC runs'), ['it is the built-in contract of an asset']);
});

test('evidence older than the window is expired, while the transaction still counts', () => {
  const old = claims.filter(({ text }) => /^tx (3d4a6099|97dd60b1)/.test(text));
  assert.deepEqual(old.map(({ result }) => result), ['true', 'expired', 'expired']);
  assert.equal(old[1].found, 'its events were kept until about 2026-12-20');
});

test('nothing there is gone, not unavailable', () => {
  assert.deepEqual(claims.slice(-2).map(({ result }) => result), ['gone', 'gone']);
});

test('only short-lived evidence carries a last day', () => {
  assert.ok(claims.every(({ text, checkable_until: until }) => !until || (/ emits | fails /.test(text) && until === '2026-12-31')));
  assert.equal(claims.filter(({ checkable_until: until }) => until).length, 5);
});

test('describe separates what lasts from what does not', async () => {
  const taken = await tools.describe.run({ tx: TAKEN });
  assert.deepEqual(taken.lasting.map((claim) => claim.split(' ')[2]), ['succeeded', 'calls', 'moves']);
  assert.deepEqual(taken.short_lived.map((claim) => claim.split(' ').slice(2, 4).join(' ')), ['emits transfer', 'emits taken']);
  assert.equal(taken.short_lived_until, '2026-12-31');
  const refused = await tools.describe.run({ tx: REFUSED });
  assert.deepEqual(refused.short_lived, [`tx ${REFUSED} fails with NotEnough`]);
  const shared = await tools.describe.run({ tx: '5435ec5c83385465124b2592adbaf6c7477e0c663956b632d827684168114b96' });
  assert.match(shared.lasting.at(-1), /moves 153 XLM to MBHMKX7C2BAUQGI57S5GHMSHUMB7BY3ZURM2WDV4OONSNZTPYEZQCAAAAAAAAAAD5EOBK$/);
  const old = await tools.describe.run({ tx: '97dd60b15723fcac9fc5535574a7ebb04318acaf8ade6c6b382d62483b52a61e' });
  assert.deepEqual([old.short_lived, old.note], [[], 'its events were kept until about 2026-12-20']);
});
