# Matter of Record

**For people who write "deployed on testnet, here is the transaction" in a README, and for the reviewer who reads it three weeks later.** Put what you say about the Stellar ledger into a visible block in your README. One command holds each line against the ledger and tells you which lines no longer hold, what the ledger says instead, and on which day the evidence for a line runs out.

![The README says fee 0%. The ledger says fee 3%. Nobody touched the README; the contract changed.](docs/card.png)

Two README lines that went wrong in the demo. The admin replaced the contract’s code, and nobody touched the README. `pot.wasm` is the compiled contract the README names, and `fee_bps` is the fee in hundredths of a percent:

```
WRONG    .demo/README.md:6  CC6P…OMAR runs ../artifacts/pot.wasm
         it runs 5370…d9fb
WRONG    .demo/README.md:7  CC6P…OMAR fee_bps() returns 0
         it returns 300
```

`CC6P…OMAR` is the contract. `5370…d9fb` is the fingerprint (SHA-256) of the code it runs now, and it is not the fingerprint of `pot.wasm`.

## How to run

You need Node 22.12 or newer. No wallet, no Rust, no keys: the demo makes throwaway testnet accounts.

```sh
git clone https://github.com/Driedsandwich/matter-of-record.git
cd matter-of-record
npm ci
npm run demo
```

It takes about a minute. It deploys a small contract, takes money out of it once, is refused the second time, writes a README about both and finds all eight claims true. Then the contract's code is replaced, and the same check fails on exactly the two lines that stopped being true. It prints a link for every transaction. At the end it tests its own story in five lines of `PASS` or `FAIL`, for example that nothing but the code and the fee was reported as wrong, and it exits with an error if any line says `FAIL`.

This README is checked too:

```sh
npm run check -- --file README.md
```

These are its claims. They are about a second copy of the demo contract, whose code is not replaced. The refusal in the last line happened on 24 December 2026, and the public servers keep the reason for a failure for seven days, so from January 2027 that line is reported as [`expired`](#evidence-has-a-last-day).

```stellar-claims testnet
CBUTHXUZNWAHG43LYOI7226PEK675GJGIMXAEVVRPPWH3CU2BLIQD6P2 runs artifacts/pot.wasm
CBUTHXUZNWAHG43LYOI7226PEK675GJGIMXAEVVRPPWH3CU2BLIQD6P2 fee_bps() returns 0
tx e3c50572a803e5bc0f9b3856ab41302dc3d88baa4271eab1320e9ad04743b8b8 succeeded
tx e3c50572a803e5bc0f9b3856ab41302dc3d88baa4271eab1320e9ad04743b8b8 calls take on CBUTHXUZNWAHG43LYOI7226PEK675GJGIMXAEVVRPPWH3CU2BLIQD6P2
tx e3c50572a803e5bc0f9b3856ab41302dc3d88baa4271eab1320e9ad04743b8b8 moves 6 XLM to GDKEPLEQK6NJV3XKPKQSHBFPXWSUUZPOF3EYBKZOWU242DHMM6JIDWOS
tx 3731165626666fa315b317b22147ff493d223fc94b048853df2cc22f5cab82ef failed
tx 3731165626666fa315b317b22147ff493d223fc94b048853df2cc22f5cab82ef calls take on CBUTHXUZNWAHG43LYOI7226PEK675GJGIMXAEVVRPPWH3CU2BLIQD6P2
tx 3731165626666fa315b317b22147ff493d223fc94b048853df2cc22f5cab82ef fails with NotEnough
```

It works on projects that know nothing of it, too. [examples/sameshare.md](examples/sameshare.md) makes seven claims about a different contract, a fund that paid out less than it had committed to: the code it runs, its own record of the short payout, who was paid how much, and one line whose evidence runs out in January 2027.

```sh
npm run check -- --file examples/sameshare.md
```

## Claims

~~~markdown
```stellar-claims testnet
C… runs artifacts/window.wasm
C… window(0) returns {"short": true, "filled": 3000000000}
tx 5435… moves 153 XLM to G…
tx e09d… fails with NotEnough
```
~~~

Addresses and hashes are shortened here; a real claim needs them in full. A block is a code block that starts with `stellar-claims` and the name of the network. It holds one claim per line, in one of seven forms: `runs`, `returns`, `succeeded` or `failed`, `calls`, `moves`, `emits` and `fails with`. [docs/SPEC.md](docs/SPEC.md) says exactly when each is true. You do not have to write them by hand: give `describe` a transaction and it prints the claims that are true of it. For mainnet, add `--network mainnet`.

```sh
node cli/main.mjs describe --tx <hash>
```

## Evidence has a last day

The public servers of the network do not keep everything for the same time:

| What a README says | Where it is looked up | How long |
|---|---|---|
| which code runs, what a call returns now | the contract itself | as long as the contract is there |
| succeeded or failed, which function was called, what was paid | Horizon | as long as Horizon keeps history |
| which event was emitted, **why** a transaction failed | an RPC server, which answers for the current state and the last few days | **seven days** on the public servers |

So "this call was refused with `NotEnough`" can be proven to a reader this week and not next month. `check` prints the last day next to each such line, and `describe` lists the lasting claims first, so that you can choose a line your readers will still be able to check.

Testnet itself is cleared from time to time. The [reset of 14 August 2025](https://stellar.org/blog/developers/protocol-23-upgrade-guide) removed every account, asset and contract, and with them whatever a README had pointed to.

## In CI

```yaml
on:
  push:
  schedule: [{ cron: "0 6 * * 1" }]
jobs:
  readme:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: Driedsandwich/matter-of-record@main
```

This repository runs it on itself ([readme.yml](.github/workflows/readme.yml)). The weekly run is the useful one, because the ledger can make a README wrong without a single commit to it. A claim that turns false, or a network reset that removes the contract, fails the job. A server that does not answer is `unavailable`, printed as `no data`; it is never counted as true, and it fails the job as well. A line that is only `expired` does not, unless you set the input `strict` to `"true"`.

## For AI agents

`check` (give it a file) and `describe` (give it a transaction hash) are also tools over the Model Context Protocol. Add this to the MCP settings of your agent. If the agent does not start in this folder, write the full path to `cli/main.mjs`:

```json
{ "mcpServers": { "matter-of-record": { "command": "node", "args": ["cli/main.mjs", "mcp"] } } }
```

An agent that writes a README can `describe` its transactions instead of recalling them, and an agent that reads one can `check` it. No tool signs, sends or takes a key.

## Close to this

[PROOF](https://github.com/annatchijova/proof) checks one payment claim and seals the evidence. [waveforge-stellar](https://www.npmjs.com/package/waveforge-stellar) checks that the contract ids in a README, and the code behind them, are live and not about to be archived. [soroban-verify-action](https://github.com/Samebytes/soroban-verify-action) rebuilds a contract in CI and compares it with the deployed one. [claims-check](https://github.com/cosmichackerx/claims-check) compares the README sentences you list with files, git tags and the output of commands. Matter of Record reads several kinds of claims in one block, about what a contract is now and about what a transaction did. It can check them again every week, and it gives the last day for each one whose evidence runs out.

## What it does not do

- It checks the lines in the block, not the prose around them.
- `succeeded` means that the ledger records the transaction as carried out, not that it was any use.
- It believes the Horizon and RPC servers it asks. You can point it at your own RPC server with `STELLAR_TESTNET_RPC_URL` or `STELLAR_MAINNET_RPC_URL`.
- Whether a contract's source code builds to its wasm is a different question. `runs` compares the wasm file in your repository with the code on the ledger.

## Tests

```sh
npm test                  # 55 tests: reading and judging claims, command line, agent interface; no network
npm run test:testnet      # checks this README, then the same claims with one detail changed in each
npm run build:contracts   # rebuilds artifacts/*.wasm; needs Rust and Stellar CLI 30
```

## Layout

```
cli/               the checker, the demo and the agent server
contracts/pot      the demo contract, and the version its admin swaps in (Rust, Soroban)
artifacts/         the built demo contract
action.yml         the GitHub Action
examples/          the same kind of claims about another project
docs/SPEC.md       the claims, the results and the known limits
```

MIT licence. The demo contract is built with [soroban-sdk](https://github.com/stellar/rs-soroban-sdk) (Apache-2.0, text in `artifacts/LICENSE-APACHE-2.0`).
