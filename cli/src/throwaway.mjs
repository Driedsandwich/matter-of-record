// Sending transactions on testnet. Only the demo uses this, with keys it makes and forgets.
import { readFile } from 'node:fs/promises';
import { Address, Asset, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative } from '@stellar/stellar-sdk';

const server = new rpc.Server('https://soroban-testnet.stellar.org');
export const XLM = Asset.native().contractId(Networks.TESTNET);
export const address = (id) => new Address(id).toScVal();
export const units = (value) => nativeToScVal(value, { type: 'i128' });
export const bytes = (value) => nativeToScVal(Buffer.from(value));

export async function newFundedAccount() {
  const keypair = Keypair.random();
  await server.fundAddress(keypair.publicKey());
  return keypair;
}

/** Simulated and signed, but not sent yet. */
export async function prepare(keypair, operation) {
  const built = new TransactionBuilder(await server.getAccount(keypair.publicKey()), { fee: '10000000', networkPassphrase: Networks.TESTNET })
    .addOperation(operation).setTimeout(120).build();
  const ready = await server.prepareTransaction(built);
  ready.sign(keypair);
  return ready;
}

/** Send and wait. A transaction that fails on the ledger is returned, not thrown. */
export async function deliver(ready) {
  const { hash } = await server.sendTransaction(ready);
  const { status, returnValue } = await server.pollTransaction(hash, { attempts: 30 });
  return { hash, ok: status === 'SUCCESS', value: returnValue && scValToNative(returnValue) };
}

export async function send(keypair, operation) {
  const sent = await deliver(await prepare(keypair, operation));
  if (!sent.ok) throw new Error(`transaction ${sent.hash} failed`);
  return sent;
}

export const invoke = (id, name, ...args) => Operation.invokeContractFunction({ contract: id, function: name, args });

/** Upload one of the built contracts; returns its code hash. */
export async function upload(keypair, name) {
  const wasm = await readFile(new URL(`../../artifacts/${name}.wasm`, import.meta.url));
  return (await send(keypair, Operation.uploadContractWasm({ wasm }))).value;
}

export async function deploy(keypair, wasmHash, args) {
  return send(keypair, Operation.createCustomContract({ address: Address.fromString(keypair.publicKey()), wasmHash, constructorArgs: args }));
}
