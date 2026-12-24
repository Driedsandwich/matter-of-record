// Real answers of testnet, recorded once, so that the reading of the ledger can be tested without it.
// Record them again with `node cli/test/tape/tape.mjs`.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Networks, TransactionBuilder } from '@stellar/stellar-sdk';

const FILE = new URL('./answers.json', import.meta.url);
export const EXAMPLES = new URL('./examples.md', import.meta.url);

/** The same question has the same key, although a simulated transaction carries the time it was built. */
async function keyOf(request) {
  const body = await request.clone().text();
  if (!body) return request.url;
  const { method, params } = JSON.parse(body);
  if (method !== 'simulateTransaction') return `${method} ${JSON.stringify(params)}`;
  const [operation] = TransactionBuilder.fromXDR(params.transaction, Networks.TESTNET).operations;
  return `${method} ${JSON.stringify(operation.func.toXdr('base64'))}`;
}

/** Answer every question from the tape. A question that is not on it is an error. */
export async function playTape() {
  const tape = JSON.parse(await readFile(FILE, 'utf8'));
  globalThis.fetch = async (input, init) => {
    const key = await keyOf(new Request(input, init));
    if (!tape[key]) throw new Error(`not on the tape: ${key}`);
    return Response.json(tape[key].body, { status: tape[key].status });
  };
}

async function record() {
  const { tools } = await import('../../src/tools.mjs');
  const network = globalThis.fetch;
  const tape = {};
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const key = await keyOf(request);
    const response = await network(request);
    tape[key] = { status: response.status, body: await response.clone().json() };
    return response;
  };
  const file = fileURLToPath(EXAMPLES);
  const { claims } = await tools.check.run({ file });
  for (const { claim, result, found } of claims.map((entry) => ({ claim: entry.text, ...entry }))) console.log(result, claim, found ?? '');
  for (const { tx } of claims.flatMap(({ text, result }) => (result === 'gone' ? [] : text.match(/^tx (?<tx>\S+)/)?.groups ?? []))) await tools.describe.run({ tx });
  await writeFile(FILE, `${JSON.stringify(tape, null, 1)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await record();
