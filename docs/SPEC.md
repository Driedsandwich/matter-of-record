# Specification

A README about a Stellar project makes statements about the ledger: this contract runs our code, this transaction was refused, this call paid 153 XLM. The tool checks such statements against the network, and says how long each one can still be checked.

## Claims

Claims are written in a fenced code block whose info string is `stellar-claims`, optionally followed by `testnet` (the default) or `mainnet`. The block stays visible to people who read the README. One claim per line; empty lines and lines that start with `#` are ignored.

| Claim | True when |
|---|---|
| `C… runs <file or hash>` | the contract's code hash equals the SHA-256 of the file (path relative to the README) or the 64 hex digits; for a contract that takes its code from a tag of another contract, the hash that tag names now |
| `C… <function>(<args>) returns <value>` | simulating the call now returns a matching value |
| `tx <hash> succeeded` / `tx <hash> failed` | the network recorded that outcome |
| `tx <hash> calls <function> on C…` | the transaction's own call is that function of that contract |
| `tx <hash> moves <amount> <asset> to <address>` | its asset movements to that address add up to that amount; asset is `XLM` (the native one only), `CODE:ISSUER`, or `CODE` for every issuer of that code |
| `tx <hash> emits <name> from C… [with <value>]` | the contract emitted an event whose first topic is that name and whose data matches |
| `tx <hash> fails with <error>` | it failed, and a contract raised that error: a name from the contract's interface or `#<number>` |

`<args>` are JSON values separated by commas, typed by the contract's own interface. `<value>` is JSON. An object matches if every key it names matches, so a claim can leave fields out. A number and a string with the same digits match; nothing else is coerced. Numbers are whole, as they are in contracts. Integers beyond 2^53 have to be written in quotes, because JSON readers round them.

## Results

- `true`, `false` (with what the network says instead). A call that the contract refuses, or a function it does not have, makes a `returns` claim false.
- `gone`: the network has no such transaction, or no live contract at that address. Testnet is reset from time to time, and a reset removes both. A contract whose lifetime nobody extended is archived, and is reported in the same way until somebody restores it.
- `expired`: the transaction exists, but the evidence for this kind of claim is no longer served.
- `invalid`: the line is not a claim, or an address in it has a typing error. It is never skipped silently.
- `unavailable`: the network did not answer. It is never reported as true or false. The list for people prints it as `no data`.

`check` exits 0 if every claim is true or expired, 1 if any is false, gone or invalid, 2 if any is unavailable and none is wrong. With `strict`, expired counts as wrong. A file without a claims block is an error, not a success.

## How long a claim can be checked

- Lasting: `runs`, `returns`, `succeeded`, `failed`, `calls`, `moves`. They read the current state or Horizon's history.
- Short-lived: `emits` and `fails with`. Horizon does not serve events or contract errors. An RPC server does, for as long as it keeps transactions: seven days on the public ones. The tool reads the window from the server and reports the last day for each claim.

## Commands

- `check --file README.md [--strict true] [--json]`
- `describe --tx <hash> [--network testnet|mainnet]`: the claims that are true of a transaction, ready to paste, with the short-lived ones marked and their last day.
- Both are also tools of the MCP server. `check` prints a list for people, or JSON with `--json`. Neither signs, sends or needs a key.

## Limits

- It checks what is written in the block, not the prose around it.
- `returns` is about now. A contract whose state moves on will turn the claim false; that is the point, but pick values that are meant to stay.
- `moves` sees payments, new accounts and every movement of XLM or a classic asset, also inside contract calls. It does not see tokens that are contracts of their own; use `emits … transfer` for those.
- `CODE` without an issuer does not say whose asset it is. Anyone can issue one with the same code.
- It trusts the Horizon and RPC servers it asks.
- `succeeded` says the ledger records the transaction as carried out, not that it was useful.
