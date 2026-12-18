import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

test('multiple events logged in one second keep their append order', t => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-'))
  t.after(() => rmSync(root, {recursive:true, force:true}))
  const ledger = join(root, 'fixture.jsonl')
  const script = fileURLToPath(new URL('./ledger.mjs', import.meta.url))
  const run = cmd => execFileSync(process.execPath,[script,cmd],{
    env:{...process.env, HOME:root, USERPROFILE:root, ALT_LLM_CONFIG:'', ALT_LLM_LEDGER:ledger}, encoding:'utf8',windowsHide:true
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

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-'))
  t.after(() => rmSync(home, {recursive:true, force:true}))
  const env = {...process.env, HOME:home, USERPROFILE:home}
  for (const key of Object.keys(env)) {
    if (/^ALT_LLM_/i.test(key)) delete env[key]
  }
  env.ALT_LLM_BASE_URL = 'https://fixture.invalid/v1'
  env.ALT_LLM_API_KEY = 'fixture-only'
  const stub = join(home, 'stub.cjs')
  writeFileSync(stub, `
    globalThis.fetch = async () => ({
      ok:true,
      text:async () => JSON.stringify({
        model:'test', choices:[{message:{content:'answer'}}],
        usage:{prompt_tokens:17,completion_tokens:2,total_tokens:19}
      })
    })
  `)
  const run = (cmd, ...args) => spawnSync(process.execPath, [
    '--require', stub, fileURLToPath(new URL(cmd, import.meta.url)), ...args
  ], {cwd:home, env, windowsHide:true, encoding:'utf8'})
  const ledger = (...args) => run('./ledger.mjs', ...args)
  const check = (path, ...args) => {
    const chat = run('./chat.mjs', ...args, 'hello')
    assert.equal(chat.status, 0, chat.stderr)
    assert.equal(chat.stdout.trim(), 'answer')
    const report = ledger(...args, 'report')
    assert.equal(report.status, 0, report.stderr)
    assert.match(report.stdout, /tokens\s+in 17\s+out 2/)
    assert.doesNotMatch(report.stdout, /no calls yet/)
    const balance = ledger('balance', '8', ...args)
    assert.equal(balance.status, 0, balance.stderr)
    const entries = readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse)
    assert.deepEqual(entries.map(row => row.type), ['call', 'balance'])
  }
  return {home, env, check, ledger}
}

test('chat and ledger share the default, config sibling, and explicit paths', t => {
  const {home, env, check} = fixture(t)
  check(join(home, '.alt-llm', 'ledger.jsonl'))
  writeFileSync(join(home, '.alt-llm.json'), '{}')
  check(join(home, 'ledger.jsonl'))
  env.ALT_LLM_CONFIG = '~/alternative.json'
  writeFileSync(join(home, 'alternative.json'), '{"ledger":"~/alternative.jsonl"}')
  check(join(home, 'alternative.jsonl'))
  mkdirSync(join(home, 'custom'))
  writeFileSync(join(home, 'custom', 'config.json'), '{}')
  check(join(home, 'custom', 'ledger.jsonl'), '--config', './custom/config.json')
  env.ALT_LLM_LEDGER = '~/override.jsonl'
  check(join(home, 'override.jsonl'), '--config', './custom/config.json')
})

test('missing configuration or unreadable ledger cannot look like zero usage', t => {
  const {home, ledger} = fixture(t)
  for (const args of [['--config'], ['--config','missing.json','report'], ['report']]) {
    const result = ledger(...args)
    assert.notEqual(result.status, 0)
    assert.doesNotMatch(result.stdout, /calls\s+0/)
    assert.ok(result.stderr.trim())
  }
  writeFileSync(join(home, '.alt-llm.json'), '{"ledger":"broken.jsonl"}')
  writeFileSync(join(home, 'broken.jsonl'), '{bad json}\n')
  const broken = ledger('report')
  assert.notEqual(broken.status, 0)
  assert.match(broken.stderr, /broken\.jsonl.*1/)
  writeFileSync(join(home, 'broken.jsonl'), '')
  assert.notEqual(ledger('report').status, 0)
  writeFileSync(join(home, '.alt-llm.json'), '{"apiKey":"fixture-only",}')
  const configError = ledger('report')
  assert.equal(configError.status, 2)
  assert.doesNotMatch(configError.stderr, /fixture-only/)
})
