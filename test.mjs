import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

test('multiple events logged in one second keep their append order', t => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-'))
  t.after(() => rmSync(root, {recursive:true, force:true}))
  const ledger = join(root, 'fixture.jsonl')
  const script = fileURLToPath(new URL('./ledger.mjs', import.meta.url))
  const run = cmd => execFileSync(process.execPath,[script,cmd],{
    env:{...process.env, ALT_LLM_LEDGER:ledger}, encoding:'utf8',windowsHide:true
  })
  const entries = [
    {type:'balance',value:10}, {type:'call',in:1000000,out:0,cost:1},
    {type:'balance',value:9}, {type:'call',in:100,out:10,cost:.15}
  ]
  writeFileSync(ledger, entries.map(entry => JSON.stringify({
    ts:'2026-01-20 09:01:01', ...entry
  })).join('\n')+'\n')
  assert.match(run('calibrate'), /input ~ 1\.0000/)
  assert.match(run('report'), /remaining\s+¥8\.8500/)
})
