import assert from 'node:assert/strict'
import test from 'node:test'
import { findClaims, parseClaim, matches } from '../src/claims.mjs'

const CONTRACT = 'CAPVXQSI54MLROL2H6OMDQABVNH7Z7QUBQZTUWTFA4LE4LDXKV77ERZK'
const HASH = 'a'.repeat(64)
const OUTCOME = `tx ${HASH} succeeded`

test('Ignores claims outside fenced blocks', () => {
  assert.deepEqual(findClaims(`# Ledger\n\n${OUTCOME}\n`), [])
})

test('Ignores lookalike fence info strings', () => {
  const markdown = [
    '```stellar-claims-extra',
    OUTCOME,
    '```',
    '',
    '```text stellar-claims',
    OUTCOME,
    '```',
  ].join('\n')

  assert.deepEqual(findClaims(markdown), [])
})

test('Ignores a claims fence inside a longer ordinary fence', () => {
  const markdown = [
    '````text',
    '```stellar-claims mainnet',
    OUTCOME,
    '```',
    '````',
  ].join('\n')

  assert.deepEqual(findClaims(markdown), [])
})

test('Keeps file line numbers across ignored lines', () => {
  const markdown = [
    '# Project',
    '',
    '```stellar-claims',
    '# A comment',
    '',
    OUTCOME,
    '```',
  ].join('\n')

  const claims = findClaims(markdown)
  assert.deepEqual(claims.map(({ line, text }) => ({ line, text })), [
    { line: 6, text: OUTCOME },
  ])
})

test('Reports nonclaims inside the block', () => {
  const line = `tx ${HASH} will succeed`
  const claims = findClaims(['```stellar-claims', line, '```'].join('\n'))

  assert.deepEqual(claims.map(entry => entry.text), [line])
  assert.ok(Object.hasOwn(claims[0], 'problem'))
})

test('Parses comma separated JSON arguments', () => {
  const claim = parseClaim(
    `${CONTRACT} lookup("a,b", {"tags":[1,2]}, true) returns {"count":2}`,
  )
  const { kind, contract, fn, args, value } = claim

  assert.deepEqual({ kind, contract, fn, args, value }, {
    kind: 'returns',
    contract: CONTRACT,
    fn: 'lookup',
    args: ['a,b', { tags: [1, 2] }, true],
    value: { count: 2 },
  })
})

test('Rejects a missing return value', () => {
  assert.throws(() => parseClaim(`${CONTRACT} balance() returns`), Error)
})

test('Rejects trailing words in an outcome claim', () => {
  assert.throws(() => parseClaim(`${OUTCOME} yesterday`), Error)
})

test('Rejects a contract with a bad checksum', () => {
  const badContract = CONTRACT.replace(/RZK$/, 'RAK')
  assert.throws(() => parseClaim(`${badContract} runs ${HASH}`), Error)
})

test('Matches numbers and strings with the same digits', () => {
  assert.equal(matches(42, '42'), true)
  assert.equal(matches('42', 42), true)
  assert.equal(matches('9007199254740993', '9007199254740993'), true)
  assert.equal(matches('9007199254740993', '9007199254740992'), false)
})

test('Rejects other type coercions', () => {
  assert.equal(matches(true, 'true'), false)
  assert.equal(matches(0, null), false)
})

test('Allows extra fields in the actual object', () => {
  assert.equal(matches(
    { position: { amount: 42 } },
    { position: { amount: '42', asset: 'XLM' }, open: true },
  ), true)
})

test('Rejects an actual object missing a claimed field', () => {
  assert.equal(matches(
    { position: { amount: 42, asset: 'XLM' } },
    { position: { amount: 42 } },
  ), false)
})
