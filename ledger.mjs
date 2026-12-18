#!/usr/bin/env node
// Local ledger for chat.mjs. Tracks estimated spend, real balance snapshots,
// and can back out the real price from two balance readings.
//
// Usage:
//   node ledger.mjs report            # summary
//   node ledger.mjs init 10           # starting balance (CNY)
//   node ledger.mjs balance 8.42      # record a real balance snapshot
//   node ledger.mjs calibrate         # infer real prices from two snapshots
//
//   node ledger.mjs --config ./my-endpoint.json report
import fs from 'node:fs';
import path from 'node:path';

import { configArgument, loadConfig } from './config.mjs';

const args = [];
let configPath;
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--config') configPath = configArgument(process.argv[++i]);
  else args.push(process.argv[i]);
}
const [cmd, arg] = args;
const { ledgerPath: LEDGER } = loadConfig(configPath);
const TZ = process.env.ALT_LLM_TZ || 'Asia/Shanghai';
const money = n => '¥' + n.toFixed(4);
const num = n => n.toLocaleString('en-US');
const now = () => new Date().toLocaleString('sv-SE', { timeZone: TZ });
const day = s => (s || '').slice(0, 10);

function readAll() {
  let text;
  try {
    text = fs.readFileSync(LEDGER, 'utf8');
  } catch (err) {
    console.error('cannot read ledger ' + LEDGER + ' (' + err.code + ')');
    process.exit(1);
  }
  const rows = [];
  for (const [i, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (typeof row?.type !== 'string') throw new Error();
      rows.push(row);
    } catch {
      console.error('invalid ledger entry at ' + LEDGER + ':' + (i + 1));
      process.exit(1);
    }
  }
  if (!rows.length) {
    console.error('empty ledger: ' + LEDGER);
    process.exit(1);
  }
  return rows;
}
function append(o) {
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  fs.appendFileSync(LEDGER, JSON.stringify(o) + '\n');
}

if (cmd === 'init') {
  const v = Number(arg);
  if (!isFinite(v)) { console.error('usage: node ledger.mjs init 10'); process.exit(2); }
  append({ type: 'init', ts: now(), value: v });
  console.log(`[ok] starting balance ${money(v)}`);
  process.exit(0);
}
if (cmd === 'balance') {
  const v = Number(arg);
  if (!isFinite(v)) { console.error('usage: node ledger.mjs balance 8.42'); process.exit(2); }
  append({ type: 'balance', ts: now(), value: v });
  console.log(`[ok] balance snapshot ${money(v)} @ ${now()}`);
  process.exit(0);
}

const rows = readAll();
const calls = rows.filter(r => r.type === 'call');
const inits = rows.filter(r => r.type === 'init');
const bals = rows.filter(r => r.type === 'balance');
const initVal = inits.length ? inits[inits.length - 1].value : 10;
const lastBal = bals.length ? bals[bals.length - 1] : null;

const totalIn = calls.reduce((s, r) => s + (r.in || 0), 0);
const totalOut = calls.reduce((s, r) => s + (r.out || 0), 0);
const totalCost = calls.reduce((s, r) => s + (r.cost || 0), 0);
const todayKey = day(now());
const todayCalls = calls.filter(r => day(r.ts) === todayKey);
const todayCost = todayCalls.reduce((s, r) => s + (r.cost || 0), 0);
const days = new Set(calls.map(r => day(r.ts))).size || 0;

if (cmd === 'calibrate') {
  if (bals.length < 2) { console.log('need at least two balance snapshots'); process.exit(0); }
  const a = bals[bals.length - 2], b = bals[bals.length - 1];
  const between = rows.slice(rows.indexOf(a) + 1, rows.indexOf(b)).filter(r => r.type === 'call');
  const din = between.reduce((s, r) => s + (r.in || 0), 0);
  const dout = between.reduce((s, r) => s + (r.out || 0), 0);
  const spent = a.value - b.value;
  if (spent <= 0) { console.log('balance did not drop in this window'); process.exit(0); }
  if (din + dout === 0) { console.log('no calls recorded in this window'); process.exit(0); }
  // assume output price = 4x input price, solve for input
  const pIn = spent / (din + dout * 4) * 1e6;
  console.log(`window ${a.ts} -> ${b.ts}`);
  console.log(`spent ${money(spent)}, in=${num(din)} out=${num(dout)}`);
  console.log(`inferred (out = 4x in): input ~ ${pIn.toFixed(4)} /M, output ~ ${(pIn * 4).toFixed(4)} /M`);
  process.exit(0);
}

let base, remaining;
if (lastBal) {
  base = lastBal.value;
  const after = rows.slice(rows.indexOf(lastBal) + 1).filter(r => r.type === 'call');
  remaining = base - after.reduce((s, r) => s + (r.cost || 0), 0);
} else {
  base = initVal;
  remaining = base - totalCost;
}
const perDay = days ? totalCost / days : 0;
const eta = perDay > 0 ? remaining / perDay : Infinity;

console.log('=== llm-cli ledger ===');
console.log(`calls        ${calls.length}  over ${days} day(s)`);
console.log(`tokens       in ${num(totalIn)}  out ${num(totalOut)}`);
console.log(`est. spend   ${money(totalCost)}`);
console.log(`today        ${money(todayCost)}（${todayCalls.length} calls）`);
console.log(`balance      ${lastBal ? money(base) + '（' + lastBal.ts + ' snapshot）' : money(initVal) + '（initial）'}`);
console.log(`remaining    ${money(remaining)}`);
if (perDay > 0) {
  console.log(`per day      ${money(perDay)}  →  ~${eta.toFixed(1)} days left at this rate`);
} else {
  console.log(calls.length ? 'no estimated spend — check token prices' : 'no calls yet — run chat.mjs a few times');
}
