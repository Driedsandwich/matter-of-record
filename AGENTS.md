# Working in this repository

- Demo: `npm ci && npm run demo` (testnet, about a minute, no keys needed).
- Fast checks: `npm test`, `npm run test:testnet`, then `npm run test:contracts` (run it from this folder, so the pinned Rust version applies).
- `docs/SPEC.md` is the source of truth. Change it first, then the tests, then the code.
- `cli/src/claims.mjs` reads claims and never touches the network. `cli/src/ledger.mjs` is the only file that asks it. `cli/src/check.mjs` compares the two.
- "The network did not answer" and "the network says no" are different results. Never turn the first into the second, and never report either as true.
- `cli/src/tools.mjs` is the only list of commands. The command line and the MCP server both read it.
- No command signs or takes a secret key. Only the demo sends transactions, with throwaway testnet keys (`cli/src/throwaway.mjs`).
