import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parseClaim } from '../src/claims.mjs';
import { printClaims } from '../src/print.mjs';
import { tools } from '../src/tools.mjs';

const cli = fileURLToPath(new URL('../main.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
const readme = (text) => {
  const file = join(mkdtempSync(join(tmpdir(), 'readme-')), 'README.md');
  writeFileSync(file, text);
  return file;
};

test('an MCP client sees every tool and gets readable refusals', async (t) => {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp'] }));
  t.after(() => client.close());
  const listed = await client.listTools();
  assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), Object.keys(tools).sort());
  const refused = await client.callTool({ name: 'check', arguments: { file: readme('# no claims') } });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /no claims found/);
});

test('a line that is no claim fails the run and is shown with its line number', () => {
  const checked = run('check', '--file', readme('# x\n```stellar-claims\nit works great\n```\n'));
  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /INVALID .*README\.md:3 {2}it works great/);
  assert.match(checked.stdout, /0 of 1 claims are true/);
});

test('a README without claims is an error, not a success', () => {
  const checked = run('check', '--file', readme('# x'));
  assert.equal(checked.status, 1);
  assert.match(JSON.parse(checked.stderr).error, /no claims found/);
});

test('the command line explains a bad argument as JSON and exits 1', () => {
  const described = run('describe', '--tx', 'abc');
  assert.equal(described.status, 1);
  assert.match(JSON.parse(described.stderr).error, /tx: expected a transaction hash/);
});

test('an unknown command prints the usage and exits 2', () => {
  const unknown = run('nope');
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /check --file … \[--strict …\]/);
});

test('numbers are whole, and one JavaScript would round has to be written in quotes', () => {
  const claim = (value) => `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC balance() returns ${value}`;
  for (const value of ['9007199254740993', '1.5']) assert.throws(() => parseClaim(claim(value)), /whole, and long ones in quotes/);
  assert.equal(parseClaim(claim('"9007199254740993"')).value, '9007199254740993');
});

test('people see what the ledger says and the last day of short-lived evidence', () => {
  const lines = [];
  printClaims('README.md', { claims: [
    { line: 4, text: 'a', result: 'false', found: 'it returns 300' },
    { line: 5, text: 'b', result: 'true', checkable_until: '2026-12-31' },
  ] }, (line) => lines.push(line));
  assert.deepEqual(lines, [
    'WRONG    README.md:4  a', '         it returns 300',
    'ok       README.md:5  b', '         can be checked until 2026-12-31',
    '1 of 2 claims are true',
  ]);
});
