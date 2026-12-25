// Finding claims in Markdown and reading them. No network.
import { StrKey } from '@stellar/stellar-sdk';

const CONTRACT = '(C[A-Z2-7]{55})';
const HASH = '([0-9a-f]{64})';
const NAME = '([A-Za-z_][A-Za-z0-9_]*)';
const AMOUNT = '([0-9]+(?:\\.[0-9]{1,7})?)';
const ASSET = '(XLM|[A-Za-z0-9]{1,12}(?::G[A-Z2-7]{55})?)';
const ADDRESS = '([GC][A-Z2-7]{55}|M[A-Z2-7]{68})';

const FORMS = [
  [`${CONTRACT} runs (\\S+)`, (contract, code) => ({ kind: 'runs', contract, code })],
  [`${CONTRACT} ${NAME}\\((.*)\\) returns (.+)`, (contract, fn, args, value) => (
    { kind: 'returns', contract, fn, args: parseJson(`[${args}]`), value: parseJson(value) })],
  [`tx ${HASH} (succeeded|failed)`, (tx, outcome) => ({ kind: outcome, tx })],
  [`tx ${HASH} calls ${NAME} on ${CONTRACT}`, (tx, fn, contract) => ({ kind: 'calls', tx, fn, contract })],
  [`tx ${HASH} moves ${AMOUNT} ${ASSET} to ${ADDRESS}`, (tx, amount, asset, to) => ({ kind: 'moves', tx, amount, asset, to })],
  [`tx ${HASH} emits ${NAME} from ${CONTRACT}(?: with (.+))?`, (tx, event, contract, value) => (
    { kind: 'emits', tx, event, contract, ...(value && { value: parseJson(value) }) })],
  [`tx ${HASH} fails with (#[0-9]+|[A-Za-z_][A-Za-z0-9_]*)`, (tx, error) => ({ kind: 'fails with', tx, error })],
].map(([pattern, build]) => [new RegExp(`^${pattern}$`), build]);

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** Every line of every `stellar-claims` block, as `{ line, text, network, claim }` or `{ …, problem }`. */
export function findClaims(markdown) {
  const found = [];
  let fence = null;
  markdown.split(/\r?\n/).forEach((raw, index) => {
    const mark = raw.match(FENCE);
    if (!fence) {
      if (mark) fence = { mark: mark[1], ...blockOf(mark[2].trim()) };
      return;
    }
    if (mark && mark[1].startsWith(fence.mark) && !mark[2].trim()) {
      fence = null;
      return;
    }
    const text = raw.trim();
    if (!fence.claims || !text || text.startsWith('#')) return;
    found.push({ line: index + 1, text, network: fence.network, ...read(text, fence.problem) });
  });
  return found;
}

function blockOf(info) {
  const [language, network = 'testnet', ...extra] = info.split(/\s+/);
  if (language !== 'stellar-claims') return { claims: false };
  const known = ['testnet', 'mainnet'].includes(network) && !extra.length;
  return { claims: true, network, ...(!known && { problem: 'the block must say testnet or mainnet' }) };
}

function read(text, problem) {
  if (problem) return { problem };
  try {
    return { claim: parseClaim(text) };
  } catch (error) {
    return { problem: error.message };
  }
}

export function parseClaim(text) {
  for (const [form, build] of FORMS) {
    const match = text.match(form);
    if (!match) continue;
    let claim;
    try {
      claim = build(...match.slice(1));
    } catch (error) {
      throw new Error(error instanceof SyntaxError ? 'the values are not valid JSON' : error.message);
    }
    const issuer = claim.asset?.split(':')[1];
    for (const id of [claim.contract, claim.to, issuer]) if (id && !isAddress(id)) throw new Error(`${id} has a typing error in it`);
    return claim;
  }
  throw new Error('not a claim this tool knows');
}

/** JSON whose numbers mean exactly what is written. JavaScript would round the long ones. */
const parseJson = (text) => JSON.parse(text, (key, value) => {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('numbers have to be whole, and long ones in quotes');
  return value;
});

const isAddress = (id) => (
  { C: StrKey.isValidContract, G: StrKey.isValidEd25519PublicKey, M: StrKey.isValidMed25519PublicKey }[id[0]](id));

/** Does what the network says contain what the claim says? Objects may leave keys out; digits match whatever their type. */
export function matches(claimed, actual) {
  if (isNumeric(claimed) && isNumeric(actual)) return String(claimed) === String(actual);
  if (claimed === null || typeof claimed !== 'object') return claimed === actual;
  if (actual === null || typeof actual !== 'object' || Array.isArray(claimed) !== Array.isArray(actual)) return false;
  if (Array.isArray(claimed) && claimed.length !== actual.length) return false;
  return Object.keys(claimed).every((key) => Object.hasOwn(actual, key) && matches(claimed[key], actual[key]));
}

const isNumeric = (value) => ['number', 'bigint', 'string'].includes(typeof value) && /^-?[0-9]+$/.test(String(value));

/** Contract values as JSON: big integers and bytes become strings. */
export function plain(value) {
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array) return Buffer.from(value).toString('hex');
  if (value instanceof Map) return Object.fromEntries([...value].map(([key, item]) => [String(key), plain(item)]));
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
  return value ?? null;
}

const STROOPS = 10_000_000n;

export function toStroops(amount) {
  const [whole, fraction = ''] = String(amount).split('.');
  return BigInt(whole) * STROOPS + BigInt(fraction.padEnd(7, '0'));
}

export function fromStroops(units) {
  const fraction = String(units % STROOPS).padStart(7, '0').replace(/0+$/, '');
  return `${units / STROOPS}${fraction && `.${fraction}`}`;
}
