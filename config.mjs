// Shared by chat.mjs and ledger.mjs so snapshots always follow the calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function expand(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

export function configArgument(value) {
  if (!value || value.startsWith('--')) {
    console.error('--config requires a file path');
    process.exit(2);
  }
  return value;
}

export function loadConfig(explicit) {
  const requested = explicit || process.env.ALT_LLM_CONFIG;
  const file = requested ? expand(requested) : path.join(os.homedir(), '.alt-llm.json');
  let cfg = {};
  let dir = path.join(os.homedir(), '.alt-llm');
  if (requested || fs.existsSync(file)) {
    try {
      cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error();
    } catch {
      // Parser messages can include secrets from the configuration.
      console.error('cannot read JSON config: ' + file);
      process.exit(2);
    }
    dir = path.dirname(file);
  }
  const ledger = process.env.ALT_LLM_LEDGER || cfg.ledger || path.join(dir, 'ledger.jsonl');
  if (typeof ledger !== 'string' || !ledger.trim()) {
    console.error('invalid ledger path in ' + file);
    process.exit(2);
  }
  return { cfg, ledgerPath: expand(ledger) };
}
