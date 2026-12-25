// A contract can take its code from a tag that another contract keeps. `runs` follows the tag.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Address, StrKey, xdr } from '@stellar/stellar-sdk';
import { openLedger } from '../src/ledger.mjs';

const [BORROWER, OWNER] = [1, 2].map((digit) => StrKey.encodeContract(Buffer.alloc(32, digit)));
const CODE = 'ab'.repeat(32);

/** What the network keeps under one key of a contract. */
const stored = (contract, key, val) => xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
  ext: xdr.ExtensionPoint.v0(),
  contract: new Address(contract).toScAddress(),
  key,
  durability: xdr.ContractDataDurability.persistent,
  val,
})).toXdr('base64');

test('the code of a contract that points at another contract is the code the tag names', async () => {
  const pointer = new xdr.ContractExecutableExternalRef({ executableOwner: new Address(OWNER).toScAddress(), tag: 'v1' });
  const answers = [
    stored(BORROWER, xdr.ScVal.scvLedgerKeyContractInstance(), xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({
      executable: xdr.ContractExecutable.contractExecutableExternalRef(pointer), storage: null,
    }))),
    stored(OWNER, xdr.ScVal.scvExecutableTag('v1'), xdr.ScVal.scvBytes(Buffer.from(CODE, 'hex'))),
  ];
  const asked = [];
  globalThis.fetch = async (input, init) => {
    const { id, params } = await new Request(input, init).json();
    asked.push(params.keys[0]);
    const entry = { key: params.keys[0], xdr: answers[asked.length - 1], lastModifiedLedgerSeq: 1 };
    return Response.json({ jsonrpc: '2.0', id, result: { entries: [entry], latestLedger: 2 } });
  };
  assert.equal(await openLedger('testnet').codeHash(BORROWER), CODE);
  assert.equal(asked.length, 2);
  assert.notEqual(asked[0], asked[1]);
});
