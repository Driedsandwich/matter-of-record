// A README that is true, until the admin of its contract replaces the code. All on testnet, with throwaway accounts.
import { mkdir, writeFile } from 'node:fs/promises';
import { printClaims } from './print.mjs';
import { XLM, address, bytes, deliver, deploy, invoke, newFundedAccount, prepare, send, units, upload } from './throwaway.mjs';
import { tools } from './tools.mjs';

const EXPLORER = 'https://stellar.expert/explorer/testnet';
const README = '.demo/README.md';

export async function runDemo({ log = console.log } = {}) {
  const note = (label, { hash }) => log(`  ${label.padEnd(30)} ${EXPLORER}/tx/${hash}`);

  log('1. A shared pot of 10 XLM. Taking money out is free, and nobody can take more than there is');
  const { admin, pot, taken, refused } = await openPot(note);

  log('\n2. What can the README say about the last two transactions? `describe` lists it');
  const [first, second] = [await tools.describe.run({ tx: taken.hash }), await tools.describe.run({ tx: refused.hash })];
  log(JSON.stringify([first, second], null, 2).replace(/^/gm, '  '));

  log(`\n3. The README goes into ${README}, and \`check\` holds it against the ledger`);
  await mkdir('.demo', { recursive: true });
  await writeFile(README, readme(pot, first, second));
  const before = await tools.check.run({ file: README });
  printClaims(README, before, (line) => log(`  ${line}`));

  log('\n4. The admin replaces the code of the pot. The README has not changed');
  note('replace the code', await send(admin, invoke(pot, 'upgrade', bytes(await upload(admin, 'pot_with_fee')))));
  const after = await tools.check.run({ file: README });
  printClaims(README, after, (line) => log(`  ${line}`));

  log('\n5. Checks');
  const results = ({ claims }) => claims.map(({ result }) => result);
  const wrong = after.claims.filter(({ result }) => result !== 'true');
  const checks = {
    'every claim was true before the change': before.ok && results(before).every((result) => result === 'true'),
    'the check fails after it, with exit code 1': !after.ok && after.exit_code === 1,
    'it names the code and the fee, and nothing else': wrong.map(({ text }) => text.split(' ')[1]).join() === 'runs,fee_bps()',
    'it says what the fee is now': wrong[1]?.found === 'it returns 300',
    'only the reason for the refusal is short-lived': before.claims.filter((claim) => claim.checkable_until).map(({ text }) => text).join()
      === `tx ${refused.hash} fails with NotEnough`,
  };
  for (const [name, ok] of Object.entries(checks)) log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
  log(`\nTry it yourself: change a number in ${README}, then run\n  npm run check -- --file ${README}`);
  return Object.values(checks).every(Boolean);
}

/** A pot of 10 XLM from which Ana took 6 and Ben, who wanted 6 as well, got nothing. */
export async function openPot(note) {
  const [admin, ana, ben] = await Promise.all([1, 2, 3].map(newFundedAccount));
  const deployed = await deploy(admin, await upload(admin, 'pot'), [address(admin.publicKey()), address(XLM)]);
  const pot = deployed.value;
  note('deploy the pot', deployed);
  note('put in 10 XLM', await send(admin, invoke(pot, 'put', address(admin.publicKey()), units(100_000_000n))));
  // Both are prepared while the pot is full. That is how Ben's reaches the ledger at all.
  const [forAna, forBen] = await Promise.all([ana, ben].map((who) => (
    prepare(who, invoke(pot, 'take', address(who.publicKey()), units(60_000_000n))))));
  const taken = await deliver(forAna);
  note('Ana takes 6 XLM', taken);
  const refused = await deliver(forBen);
  note('Ben wants 6 as well: refused', refused);
  return { admin, pot, taken, refused };
}

const readme = (pot, taken, refused) => `# The pot

Taking money out is free. Nobody can take more than there is.

\`\`\`stellar-claims
${pot} runs ../artifacts/pot.wasm
${pot} fee_bps() returns 0
${[...taken.lasting, ...refused.lasting, ...refused.short_lived].join('\n')}
\`\`\`
`;
