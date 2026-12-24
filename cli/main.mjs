#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { runDemo } from './src/demo.mjs';
import { serve } from './src/mcp.mjs';
import { printClaims } from './src/print.mjs';
import { explain, tools } from './src/tools.mjs';

const { name: product, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const [command, ...rest] = process.argv.slice(2);

if (command === 'demo') {
  process.exitCode = (await runDemo()) ? 0 : 1;
} else if (command === 'mcp') {
  await serve(product, version);
} else if (Object.hasOwn(tools, command ?? '')) {
  await runTool(command, tools[command]);
} else {
  console.error(usage());
  process.exitCode = 2;
}

async function runTool(name, tool) {
  try {
    const flags = Object.fromEntries(Object.keys(tool.input).map((flag) => [flag, { type: 'string' }]));
    const { values: { json, ...values } } = parseArgs({ args: rest, options: { ...flags, json: { type: 'boolean' } } });
    const answer = await tool.run(z.object(tool.input).parse(values));
    if (name === 'check' && !json) printClaims(values.file, answer);
    else console.log(JSON.stringify(answer, null, 2));
    process.exitCode = answer.exit_code ?? 0;
  } catch (error) {
    console.error(JSON.stringify({ error: explain(error) }));
    process.exitCode = 1;
  }
}

function usage() {
  const lines = Object.entries(tools).map(([name, tool]) => {
    const flags = Object.entries(tool.input).map(([flag, type]) => (type.isOptional() ? `[--${flag} …]` : `--${flag} …`));
    return `  ${product} ${name} ${flags.join(' ')}\n      ${tool.description}`;
  });
  return ['usage:', `  ${product} demo\n      Break a true README on testnet and watch the check turn red.`,
    `  ${product} mcp\n      Serve the commands below to an AI agent over stdio.`, ...lines,
    '  Add --json to check for JSON instead of a list.'].join('\n');
}
