#!/usr/bin/env node
// Minimal CLI for any OpenAI-compatible chat endpoint.
// Built for batch/background work: call the API directly, print the answer to
// stdout, log usage to a local ledger, stay out of your agent conversation.
//
// Usage:
//   node chat.mjs "prompt"
//   node chat.mjs --system "You are ..." "prompt"
//   node chat.mjs --file ./input.txt "summarize this file"
//   node chat.mjs --model gpt-4o-mini --max 2048 "prompt"
//   node chat.mjs --config ./my-endpoint.json "prompt"
//
// Config (first found wins):
//   --config <path>  >  $ALT_LLM_CONFIG  >  ~/.alt-llm.json
//
// { "baseUrl": "https://api.example.com/v1",
//   "apiKey": "sk-...",
//   "model": "gpt-4o-mini",
//   "priceIn": 0.18, "priceOut": 0.72,
//   "ledger": "~/.alt-llm/ledger.jsonl" }
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function expand(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function loadConfig(explicit) {
  const candidates = [explicit, process.env.ALT_LLM_CONFIG,
    path.join(os.homedir(), '.alt-llm.json')].filter(Boolean).map(expand);
  for (const c of candidates) {
    if (fs.existsSync(c)) return { cfg: JSON.parse(fs.readFileSync(c, 'utf8')), file: c };
  }
  return { cfg: {}, file: null };
}

const argv = process.argv.slice(2);
let configPath = null, model = null, system = null, file = null, maxTok = null;
const parts = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--config') configPath = argv[++i];
  else if (a === '--model') model = argv[++i];
  else if (a === '--system') system = argv[++i];
  else if (a === '--file') file = argv[++i];
  else if (a === '--max') maxTok = Number(argv[++i]);
  else if (a === '--help' || a === '-h') {
    console.log('usage: node chat.mjs [--config f] [--model m] [--system s] [--file f] [--max n] "prompt"');
    process.exit(0);
  }
  else parts.push(a);
}

const { cfg, file: cfgFile } = loadConfig(configPath);
const baseUrl = (process.env.ALT_LLM_BASE_URL || cfg.baseUrl || '').replace(/\/+$/, '');
const apiKey = process.env.ALT_LLM_API_KEY || cfg.apiKey || '';
model = model || process.env.ALT_LLM_MODEL || cfg.model || 'gpt-4o-mini';
const priceIn = Number(process.env.ALT_LLM_PRICE_IN ?? cfg.priceIn ?? 0);
const priceOut = Number(process.env.ALT_LLM_PRICE_OUT ?? cfg.priceOut ?? 0);
const ledgerPath = expand(process.env.ALT_LLM_LEDGER || cfg.ledger ||
  (cfgFile ? path.join(path.dirname(cfgFile), 'ledger.jsonl') : path.join(os.homedir(), '.alt-llm', 'ledger.jsonl')));

if (!baseUrl) { console.error('missing baseUrl: set it in the config file or ALT_LLM_BASE_URL'); process.exit(2); }
if (!apiKey) { console.error('missing apiKey: set it in the config file or ALT_LLM_API_KEY'); process.exit(2); }

if (file) parts.unshift(fs.readFileSync(expand(file), 'utf8'));
const prompt = parts.join(' ').trim();
if (!prompt) { console.error('empty prompt'); process.exit(2); }

const messages = [];
if (system) messages.push({ role: 'system', content: system });
messages.push({ role: 'user', content: prompt });

const res = await fetch(baseUrl + '/chat/completions', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
  body: JSON.stringify({ model, messages, stream: false, max_tokens: maxTok || 4096 })
});
const text = await res.text();
if (!res.ok) { console.error(`HTTP ${res.status}: ${text.slice(0, 600)}`); process.exit(1); }
let data;
try { data = JSON.parse(text); } catch { console.error('bad json: ' + text.slice(0, 600)); process.exit(1); }

const msg = data.choices?.[0]?.message ?? {};
process.stdout.write((msg.content ?? '') + '\n');

if (data.usage) {
  const u = data.usage;
  const cost = (u.prompt_tokens / 1e6) * priceIn + (u.completion_tokens / 1e6) * priceOut;
  console.error(`[usage] model=${data.model} in=${u.prompt_tokens} out=${u.completion_tokens} total=${u.total_tokens} est=${cost.toFixed(5)}`);
  try {
    const ts = new Date().toLocaleString('sv-SE', { timeZone: process.env.ALT_LLM_TZ || 'Asia/Shanghai' });
    fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
    fs.appendFileSync(ledgerPath, JSON.stringify({
      type: 'call', ts, src: 'chat.mjs', model: data.model,
      in: u.prompt_tokens, out: u.completion_tokens, total: u.total_tokens,
      priceIn, priceOut, cost
    }) + '\n');
  } catch (e) { console.error('[ledger] write failed: ' + e.message); }
}
