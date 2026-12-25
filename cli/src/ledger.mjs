// Reading the ledger. Nothing here signs or sends.
import {
  Account, Address, Contract, MuxedAccount, Networks, StrKey, TransactionBuilder, contract, rpc, scValToNative,
} from '@stellar/stellar-sdk';
import { plain, toStroops } from './claims.mjs';

const NETWORKS = {
  testnet: {
    passphrase: Networks.TESTNET,
    rpcUrl: process.env.STELLAR_TESTNET_RPC_URL ?? 'https://soroban-testnet.stellar.org',
    horizonUrl: 'https://horizon-testnet.stellar.org',
  },
  mainnet: {
    passphrase: Networks.PUBLIC,
    rpcUrl: process.env.STELLAR_MAINNET_RPC_URL ?? 'https://mainnet.sorobanrpc.com',
    horizonUrl: 'https://horizon.stellar.org',
  },
};

/** The network has no such contract or transaction. */
export class Gone extends Error {}
/** The claim asks for something that cannot be: no such function, or the contract refuses the call. */
export class Impossible extends Error {}
/** The transaction is there, but the server no longer keeps its events and contract errors. */
export class Expired extends Error {}

/** One network, asked at most once for each thing. Open a new one for every run. */
export function openLedger(name) {
  const { passphrase, rpcUrl, horizonUrl } = NETWORKS[name];
  const server = new rpc.Server(rpcUrl);
  const asked = new Map();
  const once = (key, ask) => asked.get(key) ?? asked.set(key, ask()).get(key);

  const horizon = (path) => once(path, async () => {
    const response = await fetch(horizonUrl + path, { signal: AbortSignal.timeout(20_000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
    return response.json();
  });

  const transaction = async (hash) => (
    await horizon(`/transactions/${hash}`) ?? fail(Gone, `${name} has no such transaction`));

  const codeHash = (id) => once(`code ${id}`, async () => {
    const { entries } = await server.getLedgerEntries(new Contract(id).getFootprint());
    if (!entries.length) fail(Gone, `${name} has no live contract there`);
    const { executable } = entries[0].val.value.val.value;
    if (executable.type === 'contractExecutableStellarAsset') return null;
    if (executable.type === 'contractExecutableWasm') return Buffer.from(executable.value.value).toString('hex');
    return Buffer.from(await server.getExternalRefWasmHash(executable.externalRef)).toString('hex');
  });

  const client = (id) => once(`client ${id}`, async () => {
    await codeHash(id);
    return contract.Client.from({ contractId: id, rpcUrl, networkPassphrase: passphrase });
  });

  /** What only an RPC server keeps, and only for a while: events and contract errors. */
  const shortLived = (hash) => once(`events ${hash}`, async () => {
    const record = await transaction(hash);
    const kept = await server.getTransaction(hash);
    const until = lastDay(record, Number(kept.latestLedgerCloseTime) - Number(kept.oldestLedgerCloseTime));
    if (kept.status === 'NOT_FOUND') fail(Expired, `its events were kept until about ${until}`);
    return { ...kept, until };
  });

  return {
    transaction,
    codeHash,

    async read(id, fn, args) {
      const target = await client(id);
      let inputs;
      try {
        inputs = target.spec.getFunc(fn).inputs.map((input) => String(input.name));
      } catch {
        fail(Impossible, `the contract has no function ${fn}`);
      }
      if (inputs.length !== args.length) fail(Impossible, `${fn} takes ${inputs.length ? inputs.join(', ') : 'no values'}`);
      const named = Object.fromEntries(inputs.map((input, index) => [input, args[index]]));
      try {
        target.spec.funcArgsToScVals(fn, named);
      } catch (error) {
        fail(Impossible, `${fn} cannot take these values: ${error.message}`);
      }
      const call = await target[fn](named);
      const refused = call.simulation?.error?.match(/Error\((\w+), #?(\w+)\)/);
      if (refused) {
        const [, source, code] = refused;
        fail(Impossible, `the call is refused: ${(source === 'Contract' && errorName(target, Number(code))) || refused[0]}`);
      }
      const { result } = call;
      return plain(result?.unwrap ? result.unwrap() : result);
    },

    /** The contract call the transaction itself makes, or null for any other transaction. */
    async callOf(hash) {
      const { envelope_xdr: envelope } = await transaction(hash);
      const outer = TransactionBuilder.fromXDR(envelope, passphrase);
      const [operation] = (outer.innerTransaction ?? outer).operations;
      const invoked = operation.type === 'invokeHostFunction' && operation.func.value;
      if (!invoked?.functionName) return null;
      return { contract: Address.fromScAddress(invoked.contractAddress).toString(), fn: String(invoked.functionName) };
    },

    /** Every payment of a transaction, and every movement of a classic asset that its contract calls caused. */
    async movements(hash) {
      await transaction(hash);
      const page = await horizon(`/transactions/${hash}/operations?limit=200`);
      return page._embedded.records.flatMap((operation) => {
        if (operation.type === 'create_account') return [{ to: operation.account, amount: operation.starting_balance, asset_type: 'native' }];
        return /payment/.test(operation.type) ? [operation] : operation.asset_balance_changes ?? [];
      }).filter(({ to, amount }) => to && amount).map((move) => ({
        to: move.to,
        muxedId: String(move.to_muxed_id ?? move.destination_muxed_id ?? ''),
        asset: move.asset_type === 'native' ? 'XLM' : `${move.asset_code}:${move.asset_issuer}`,
        amount: toStroops(move.amount),
      }));
    },

    async events(hash) {
      const { events, until } = await shortLived(hash);
      const list = (events?.contractEventsXdr ?? []).flat().map((event) => ({
        contract: StrKey.encodeContract(event.contractId.value),
        name: String(plain(scValToNative(event.body.value.topics[0]))),
        value: plain(scValToNative(event.body.value.data)),
      }));
      return { list, until };
    },

    /** Contract errors a failed transaction raised, each as its number and its name in the contract's interface. */
    async errors(hash) {
      const { diagnosticEventsXdr = [], until } = await shortLived(hash);
      const list = [];
      for (const { event } of diagnosticEventsXdr) {
        const [kind, error] = event.body.value.topics;
        const isError = event.contractId && kind.type === 'scvSymbol' && scValToNative(kind) === 'error';
        if (!isError || error?.value?.type !== 'sceContract') continue;
        const number = error.value.contractCode;
        const id = StrKey.encodeContract(event.contractId.value);
        if (!list.some((seen) => seen.number === number && seen.contract === id)) {
          list.push({ contract: id, number, name: errorName(await client(id), number) });
        }
      }
      return { list, until };
    },
  };
}

const errorName = ({ spec }, number) => (
  spec.errorCases().find(({ value }) => value === number)?.name.toString() ?? null);

function lastDay(record, seconds) {
  return new Date(Date.parse(record.created_at) + seconds * 1000).toISOString().slice(0, 10);
}

function fail(Kind, message) {
  throw new Kind(message);
}

/** The account a payment lands on, and the client id behind a muxed address. */
export function destination(address) {
  if (!address.startsWith('M')) return { to: address, muxedId: '' };
  const muxed = MuxedAccount.fromAddress(address, '0');
  return { to: muxed.baseAccount().accountId(), muxedId: muxed.id() };
}

export const muxedAddress = (account, id) => new MuxedAccount(new Account(account, '0'), id).accountId();
