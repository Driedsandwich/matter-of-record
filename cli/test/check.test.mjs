import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { checkText, verdict } from '../src/check.mjs'
import { Gone, Expired, Impossible } from '../src/ledger.mjs'

const CONTRACT = 'CAPVXQSI54MLROL2H6OMDQABVNH7Z7QUBQZTUWTFA4LE4LDXKV77ERZK'
const OTHER_CONTRACT = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC'
const ACCOUNT = 'GDXTAR5W23BNCV3DUFUTDOVMG5PU7QXA7YLQWZYP7UFI4N4DFD6GUDYD'
const TX = 'a'.repeat(64)
const OUTCOME = `tx ${TX} succeeded`
const UNTIL = '2026-12-31'

function block(line, network = '') {
  const info = network ? `stellar-claims ${network}` : 'stellar-claims'
  return ['```' + info, line, '```'].join('\n')
}

function fakeLedger(overrides = {}) {
  return {
    async transaction() { return { successful: true } },
    async codeHash() { return null },
    async read() { throw new Impossible() },
    async callOf() { return null },
    async movements() { return [] },
    async events() { return { list: [], until: UNTIL } },
    async errors() { return { list: [], until: UNTIL } },
    ...overrides,
  }
}

async function checkClaim(line, overrides, folder = '.') {
  const rows = await checkText(block(line), folder, () => fakeLedger(overrides))
  assert.equal(rows.length, 1)
  return rows[0]
}

function resultRows(...statuses) {
  return statuses.map(result => ({ line: 1, text: OUTCOME, network: 'testnet', result }))
}

test('Uses the network named by each block', async () => {
  const ledgers = {
    testnet: fakeLedger(),
    mainnet: fakeLedger({
      async transaction() { return { successful: false } },
    }),
  }
  const markdown = [block(OUTCOME), block(OUTCOME, 'mainnet')].join('\n\n')
  const rows = await checkText(markdown, '.', network => ledgers[network])

  assert.deepEqual(rows.map(({ network, result }) => ({ network, result })), [
    { network: 'testnet', result: 'true' },
    { network: 'mainnet', result: 'false' },
  ])
})

test('Hashes a code file relative to the README folder', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'stellar-claims-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const source = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
  await writeFile(join(folder, 'contract.wasm'), source)

  const hash = createHash('sha256').update(source).digest('hex')
  const row = await checkClaim(`${CONTRACT} runs contract.wasm`, {
    async codeHash(contract) { return contract === CONTRACT ? hash : null },
  }, folder)

  assert.equal(row.result, 'true')
})

test('Reports the ledger hash on a code mismatch', async () => {
  const actual = 'b'.repeat(64)
  const row = await checkClaim(`${CONTRACT} runs ${'c'.repeat(64)}`, {
    async codeHash() { return actual },
  })

  assert.equal(row.result, 'false')
  const reported = JSON.stringify(row.found) ?? ''
  assert.ok(reported.toLowerCase().includes(actual))
})

test('Reports a missing transaction as gone', async () => {
  const row = await checkClaim(OUTCOME, {
    async transaction() { throw new Gone() },
  })

  assert.equal(row.result, 'gone')
})

test('Reports unserved event evidence as expired', async () => {
  const row = await checkClaim(`tx ${TX} emits paid from ${CONTRACT}`, {
    async events() { throw new Expired() },
  })

  assert.equal(row.result, 'expired')
})

test('Reports an unanswered lookup as unavailable', async () => {
  const row = await checkClaim(OUTCOME, {
    async transaction() { throw new Error('No network response') },
  })

  assert.equal(row.result, 'unavailable')
})

test('Reports the server window for a matching event', async () => {
  const row = await checkClaim(`tx ${TX} emits paid from ${CONTRACT} with {"amount":42}`, {
    async events() {
      return {
        list: [{ contract: CONTRACT, name: 'paid', value: { amount: '42' } }],
        until: UNTIL,
      }
    },
  })

  assert.equal(row.result, 'true')
  assert.equal(row.checkable_until, UNTIL)
})

test('Matches a numbered error on a failed transaction', async () => {
  const row = await checkClaim(`tx ${TX} fails with #42`, {
    async transaction() { return { successful: false } },
    async errors() {
      return { list: [{ contract: CONTRACT, number: 42, name: null }], until: UNTIL }
    },
  })

  assert.equal(row.result, 'true')
})

test('Adds movements in units of one ten-millionth', async () => {
  const row = await checkClaim(`tx ${TX} moves 0.3000001 XLM to ${ACCOUNT}`, {
    async movements() {
      return [
        { to: ACCOUNT, muxedId: '', asset: 'XLM', amount: 1_000_000n },
        { to: ACCOUNT, muxedId: '', asset: 'XLM', amount: 2_000_001n },
      ]
    },
  })

  assert.equal(row.result, 'true')
})

test('Rejects a call on a different contract', async () => {
  const row = await checkClaim(`tx ${TX} calls transfer on ${CONTRACT}`, {
    async callOf() { return { contract: OTHER_CONTRACT, fn: 'transfer' } },
  })

  assert.equal(row.result, 'false')
})

test('Checks a return claim with the specified arguments', async () => {
  const row = await checkClaim(`${CONTRACT} balance("reserve", 7) returns 42`, {
    async read(contract, fn, args) {
      if (contract === CONTRACT && fn === 'balance' && args[0] === 'reserve' &&
          args[1] === 7 && args.length === 2) {
        return '42'
      }
      throw new Impossible()
    },
  })

  assert.equal(row.result, 'true')
})

test('Exits zero when claims are true or expired', () => {
  assert.deepEqual(verdict(resultRows('true', 'expired'), false), {
    ok: true, exitCode: 0,
  })
})

test('Exits one for each wrong result', () => {
  for (const wrong of ['false', 'gone', 'invalid']) {
    assert.deepEqual(verdict(resultRows(wrong), false), { ok: false, exitCode: 1 }, wrong)
  }
})

test('Gives wrong results priority over unavailable results', () => {
  for (const wrong of ['false', 'gone', 'invalid']) {
    assert.deepEqual(verdict(resultRows('unavailable', wrong), false), {
      ok: false, exitCode: 1,
    }, wrong)
  }
})

test('Exits two when only unavailable results prevent success', () => {
  assert.deepEqual(verdict(resultRows('true', 'unavailable', 'expired'), false), {
    ok: false, exitCode: 2,
  })
})

test('Treats expired claims as wrong in strict mode', () => {
  assert.deepEqual(verdict(resultRows('expired'), true), { ok: false, exitCode: 1 })
})

test('Rejects a document without a claims block', async () => {
  let rows
  try {
    rows = await checkText(`# Project\n\n${OUTCOME}\n`, '.', () => fakeLedger())
  } catch {
    return
  }

  const result = verdict(rows, false)
  assert.equal(result.ok, false)
  assert.notEqual(result.exitCode, 0)
})
