// Claims that are almost true, against a ledger that holds one payment and one refusal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkText } from '../src/check.mjs';
import { findClaims, matches, parseClaim } from '../src/claims.mjs';
import { muxedAddress } from '../src/ledger.mjs';

const POT = 'CAPVXQSI54MLROL2H6OMDQABVNH7Z7QUBQZTUWTFA4LE4LDXKV77ERZK';
const TOKEN = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const ANA = 'GDXTAR5W23BNCV3DUFUTDOVMG5PU7QXA7YLQWZYP7UFI4N4DFD6GUDYD';
const BEN = 'GBHMKX7C2BAUQGI57S5GHMSHUMB7BY3ZURM2WDV4OONSNZTPYEZQD4KC';
const PAID = 'a'.repeat(64);
const REFUSED = 'b'.repeat(64);

const ledger = {
  transaction: async (tx) => ({ successful: tx === PAID }),
  callOf: async () => ({ contract: POT, fn: 'take' }),
  movements: async () => [
    { to: ANA, muxedId: '7', asset: 'XLM', amount: 15_000_000n },
    { to: ANA, muxedId: '8', asset: 'XLM', amount: 20_000_000n },
    { to: ANA, muxedId: '', asset: `USD:${BEN}`, amount: 90_000_000n },
    { to: BEN, muxedId: '', asset: 'XLM', amount: 40_000_000n },
    { to: BEN, muxedId: '', asset: `XLM:${ANA}`, amount: 990_000_000n },
  ],
  events: async () => ({ until: '2026-12-31', list: [
    { contract: POT, name: 'taken', value: { amount: '15', parts: ['1', '2'] } },
    { contract: TOKEN, name: 'transfer', value: '15' },
  ] }),
  errors: async () => ({ until: '2026-12-31', list: [{ contract: POT, number: 4, name: 'NotEnough' }] }),
};

const TABLE = {
  true: [
    `tx ${PAID} succeeded`,
    `tx ${REFUSED} failed`,
    `tx ${PAID} calls take on ${POT}`,
    `tx ${PAID} moves 3.5 XLM to ${ANA}`,
    `tx ${PAID} moves 1.5 XLM to ${muxedAddress(ANA, '7')}`,
    `tx ${PAID} moves 4 XLM to ${BEN}`,
    `tx ${PAID} moves 9 USD to ${ANA}`,
    `tx ${PAID} moves 9 USD:${BEN} to ${ANA}`,
    `tx ${PAID} emits taken from ${POT}`,
    `tx ${PAID} emits taken from ${POT} with {"parts": [1, 2]}`,
    `tx ${REFUSED} fails with NotEnough`,
    `tx ${REFUSED} fails with #4`,
  ],
  false: [
    `tx ${PAID} failed`,
    `tx ${REFUSED} succeeded`,
    `tx ${PAID} calls put on ${POT}`,
    `tx ${PAID} calls take on ${TOKEN}`,
    `tx ${PAID} moves 3.4999999 XLM to ${ANA}`,
    `tx ${PAID} moves 2 XLM to ${muxedAddress(ANA, '7')}`,
    `tx ${PAID} moves 103 XLM to ${BEN}`,
    `tx ${PAID} moves 9 USD:${ANA} to ${ANA}`,
    `tx ${REFUSED} moves 4 XLM to ${BEN}`,
    `tx ${PAID} emits transfer from ${POT}`,
    `tx ${PAID} emits taken from ${POT} with {"parts": [1]}`,
    `tx ${PAID} fails with NotEnough`,
    `tx ${REFUSED} fails with NoSuchError`,
    `tx ${REFUSED} fails with #5`,
  ],
};

for (const [expected, claims] of Object.entries(TABLE)) {
  test(`these are ${expected}`, async () => {
    const checked = await checkText(['```stellar-claims', ...claims, '```'].join('\n'), '.', () => ledger);
    assert.deepEqual(checked.map(({ text, result }) => [text, result]), claims.map((text) => [text, expected]));
  });
}

test('a file that cannot be read makes the claim false and says so', async () => {
  const [{ result, found }] = await checkText(`\`\`\`stellar-claims\n${POT} runs no-such-file.wasm\n\`\`\``, '.', () => ledger);
  assert.equal(result, 'false');
  assert.match(found, /cannot read the file .*no-such-file\.wasm/);
});

test('a list is not an object with numbered keys', () => {
  assert.equal(matches(['1'], { 0: '1' }), false);
  assert.equal(matches({ 0: '1' }, ['1']), false);
});

test('an address with a typing error is refused wherever it stands', () => {
  const typo = `${ANA.slice(0, -1)}A`;
  assert.throws(() => parseClaim(`tx ${PAID} moves 1 XLM to ${typo}`), /typing error/);
  assert.throws(() => parseClaim(`tx ${PAID} moves 1 USD:${typo} to ${ANA}`), /typing error/);
});

test('a block for a network the tool does not know is invalid, line by line', () => {
  for (const info of ['stellar-claims futurenet', 'stellar-claims testnet mainnet']) {
    const [{ problem }] = findClaims(`\`\`\`${info}\ntx ${PAID} succeeded\n\`\`\``);
    assert.match(problem, /testnet or mainnet/);
  }
});

test('a shorter fence inside a block does not close it', () => {
  const found = findClaims(`\`\`\`\`stellar-claims\n\`\`\`\ntx ${PAID} succeeded\n\`\`\`\``);
  assert.deepEqual(found.map(({ line, claim }) => [line, claim?.kind]), [[2, undefined], [3, 'succeeded']]);
});
