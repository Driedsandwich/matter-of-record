const MARK = { true: 'ok     ', false: 'WRONG  ', gone: 'GONE   ', expired: 'expired', invalid: 'INVALID', unavailable: 'no data' };

/** The answer of `check` for people: one line per claim, and what the ledger says instead. */
export function printClaims(file, { claims }, print = console.log) {
  for (const { line, text, result, found, checkable_until: until } of claims) {
    print(`${MARK[result]}  ${file}:${line}  ${shorten(text)}`);
    if (found) print(`         ${shorten(found)}`);
    if (until) print(`         can be checked until ${until}`);
  }
  const good = claims.filter(({ result }) => result === 'true').length;
  print(`${good} of ${claims.length} claims are true`);
}

/** Addresses and hashes as their first and last four characters. */
const shorten = (text) => text.replace(/\b([A-Za-z0-9]{4})[A-Za-z0-9]{48,}([A-Za-z0-9]{4})\b/g, '$1…$2');
