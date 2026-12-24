// The commands. The command line and the MCP server both read this list.
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { checkText, describe, verdict } from './check.mjs';
import { openLedger } from './ledger.mjs';

/** Answers are shared within one run of a command and never between runs: the ledger moves on. */
function freshLedgers() {
  const open = new Map();
  return (network) => open.get(network) ?? open.set(network, openLedger(network)).get(network);
}

export const tools = {
  check: {
    description: 'Hold every claim in the stellar-claims blocks of a Markdown file against the ledger. Says what the network answers where a claim is wrong, and until when short-lived evidence can be checked.',
    input: {
      file: z.string().describe('Path of the Markdown file, for example README.md'),
      strict: z.enum(['true', 'false']).optional().describe('true: evidence that is no longer served counts as wrong'),
    },
    async run({ file, strict }) {
      const claims = await checkText(await readFile(file, 'utf8'), dirname(resolve(file)), freshLedgers());
      const { ok, exitCode } = verdict(claims, strict === 'true');
      return { ok, exit_code: exitCode, claims };
    },
  },
  describe: {
    description: 'The claims that are true of a transaction, ready to paste into a stellar-claims block. Lasting ones first; the others can be checked only until the date given.',
    input: {
      tx: z.string().regex(/^[0-9a-f]{64}$/, 'expected a transaction hash of 64 hex digits'),
      network: z.enum(['testnet', 'mainnet']).optional(),
    },
    run: ({ tx, network = 'testnet' }) => describe(tx, openLedger(network)),
  },
};

export const explain = (error) => (
  error instanceof z.ZodError ? error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join('; ') : error.message.split('\n')[0]);
