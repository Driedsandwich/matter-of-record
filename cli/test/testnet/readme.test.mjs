// Reads the finished example on testnet; run with `npm run test:testnet`.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findClaims } from '../../src/claims.mjs';
import { tools } from '../../src/tools.mjs';

const file = fileURLToPath(new URL('../../../README.md', import.meta.url));
const claims = findClaims(await readFile(file, 'utf8')).map(({ text }) => text);
const [runs, fee, , calls, moves, , , fails] = claims;
const [, taken] = calls.split(' ');
const [, refused] = fails.split(' ');

async function check(lines) {
  const folder = await mkdtemp(join(tmpdir(), 'readme-'));
  await writeFile(join(folder, 'README.md'), ['```stellar-claims', ...lines, '```'].join('\n'));
  return (await tools.check.run({ file: join(folder, 'README.md') })).claims;
}

test('the README of this repository is true, apart from evidence past its last day', async () => {
  const { ok, claims: checked } = await tools.check.run({ file });
  assert.equal(ok, true, JSON.stringify(checked));
  assert.ok(checked.slice(0, -1).every(({ result }) => result === 'true'));
});

test('the example about another project holds, apart from evidence past its last day', async () => {
  const example = fileURLToPath(new URL('../../../examples/sameshare.md', import.meta.url));
  const { ok, claims: checked } = await tools.check.run({ file: example });
  assert.equal(ok, true, JSON.stringify(checked));
  assert.equal(checked.length, 7);
  assert.ok(checked.slice(0, -1).every(({ result }) => result === 'true'));
});

test('each claim turns false when one detail is changed', async () => {
  const checked = await check([
    `${runs.split(' ')[0]} runs ${'0'.repeat(64)}`,
    fee.replace('returns 0', 'returns 1'),
    `tx ${taken} failed`,
    calls.replace('calls take', 'calls put'),
    moves.replace('moves 6 ', 'moves 6.0000001 '),
    `tx ${refused} succeeded`,
    `tx ${taken} fails with NotEnough`,
    `${runs.split(' ')[0]} no_such_function() returns 0`,
  ]);
  assert.deepEqual(checked.map(({ result }) => result), Array(8).fill('false'));
  assert.match(checked[4].found, /^it moves 6 XLM/);
});

test('a transaction the network does not have is gone', async () => {
  const [{ result }] = await check([`tx ${'0'.repeat(63)}1 succeeded`]);
  assert.equal(result, 'gone');
});

test('describe gives back the lasting claims of the README', async () => {
  const { lasting } = await tools.describe.run({ tx: taken });
  assert.deepEqual(lasting, claims.slice(2, 5));
});
