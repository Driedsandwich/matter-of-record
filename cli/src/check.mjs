// Holding a claim against the ledger.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { findClaims, fromStroops, matches, toStroops } from './claims.mjs';
import { Expired, Gone, Impossible, destination, muxedAddress } from './ledger.mjs';

const WRONG = ['false', 'gone', 'invalid'];

/** Check every claim in a Markdown text. `folder` is where the files it names are. */
export async function checkText(markdown, folder, ledgerOf) {
  const found = findClaims(markdown);
  if (!found.length) throw new Error('no claims found: write them in a code block that starts with ```stellar-claims');
  return Promise.all(found.map(async ({ claim, problem, ...where }) => ({
    ...where,
    ...(claim ? await checkClaim(claim, ledgerOf(where.network), folder) : { result: 'invalid', found: problem }),
  })));
}

export function verdict(results, strict = false) {
  const count = (names) => results.filter(({ result }) => names.includes(result)).length;
  if (count(strict ? [...WRONG, 'expired'] : WRONG)) return { ok: false, exitCode: 1 };
  return count(['unavailable']) ? { ok: false, exitCode: 2 } : { ok: true, exitCode: 0 };
}

export async function checkClaim(claim, ledger, folder) {
  try {
    const { ok, says, until } = await JUDGES[claim.kind](claim, ledger, folder);
    return { result: ok ? 'true' : 'false', ...(!ok && { found: says }), ...(until && { checkable_until: until }) };
  } catch (error) {
    if (error instanceof Gone) return { result: 'gone', found: error.message };
    if (error instanceof Expired) return { result: 'expired', found: error.message };
    if (error instanceof Impossible) return { result: 'false', found: error.message };
    return { result: 'unavailable', found: error.message.split('\n')[0] };
  }
}

const outcome = (expected) => async ({ tx }, ledger) => {
  const { successful } = await ledger.transaction(tx);
  return { ok: successful === expected, says: successful ? 'it succeeded' : 'it failed' };
};

const JUDGES = {
  async runs({ contract, code }, ledger, folder) {
    const claimed = /^[0-9a-f]{64}$/.test(code) ? code : await fileHash(resolve(folder, code));
    const actual = await ledger.codeHash(contract);
    return { ok: actual === claimed, says: actual ? `it runs ${actual}` : 'it is the built-in contract of an asset' };
  },

  async returns({ contract, fn, args, value }, ledger) {
    const actual = await ledger.read(contract, fn, args);
    return { ok: matches(value, actual), says: `it returns ${JSON.stringify(actual)}` };
  },

  succeeded: outcome(true),
  failed: outcome(false),

  async calls({ tx, fn, contract }, ledger) {
    const call = await ledger.callOf(tx);
    return { ok: call?.fn === fn && call.contract === contract, says: call ? `it calls ${call.fn} on ${call.contract}` : 'it calls no contract' };
  },

  async moves({ tx, amount, asset, to }, ledger) {
    const wanted = destination(to);
    const { successful } = await ledger.transaction(tx);
    const moved = !successful ? 0n : (await ledger.movements(tx))
      .filter((move) => move.to === wanted.to && (!wanted.muxedId || move.muxedId === wanted.muxedId))
      .filter((move) => move.asset === asset || (asset !== 'XLM' && move.asset.split(':')[0] === asset))
      .reduce((sum, move) => sum + move.amount, 0n);
    return { ok: moved === toStroops(amount), says: `it moves ${fromStroops(moved)} ${asset} to that address` };
  },

  async emits({ tx, event, contract, value }, ledger) {
    const { list, until } = await ledger.events(tx);
    const named = list.filter((entry) => entry.contract === contract && entry.name === event);
    return {
      ok: named.some((entry) => value === undefined || matches(value, entry.value)),
      says: named.length ? `${event} says ${named.map((entry) => JSON.stringify(entry.value)).join(', ')}` : `that contract emitted no ${event}`,
      until,
    };
  },

  async 'fails with'({ tx, error }, ledger) {
    const { successful } = await ledger.transaction(tx);
    if (successful) return { ok: false, says: 'it succeeded' };
    const { list, until } = await ledger.errors(tx);
    const names = list.map(({ name, number }) => (name ? `${name} (#${number})` : `#${number}`));
    return {
      ok: list.some(({ name, number }) => error === name || error === `#${number}`),
      says: names.length ? `it fails with ${names.join(', ')}` : 'no contract raised an error',
      until,
    };
  },
};

async function fileHash(path) {
  let bytes;
  try {
    bytes = await readFile(path);
  } catch {
    throw new Impossible(`cannot read the file ${path}`);
  }
  return createHash('sha256').update(bytes).digest('hex');
}

/** The claims that are true of one transaction, ready to paste. */
export async function describe(tx, ledger) {
  const { successful } = await ledger.transaction(tx);
  const call = await ledger.callOf(tx);
  const lasting = [`tx ${tx} ${successful ? 'succeeded' : 'failed'}`];
  if (call) lasting.push(`tx ${tx} calls ${call.fn} on ${call.contract}`);
  if (successful) {
    const totals = new Map();
    for (const { to, muxedId, asset, amount } of await ledger.movements(tx)) {
      const key = `${asset} to ${muxedId ? muxedAddress(to, muxedId) : to}`;
      totals.set(key, (totals.get(key) ?? 0n) + amount);
    }
    for (const [key, amount] of totals) lasting.push(`tx ${tx} moves ${fromStroops(amount)} ${key}`);
  }
  try {
    const { list, until } = successful ? await ledger.events(tx) : await ledger.errors(tx);
    const short = list.map((entry) => (successful
      ? `tx ${tx} emits ${entry.name} from ${entry.contract} with ${JSON.stringify(entry.value)}`
      : `tx ${tx} fails with ${entry.name ?? `#${entry.number}`}`));
    return { lasting, short_lived: short, short_lived_until: until };
  } catch (error) {
    if (!(error instanceof Expired)) throw error;
    return { lasting, short_lived: [], note: error.message };
  }
}
