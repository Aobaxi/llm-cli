# llm-cli

![Language](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)
![CI](https://github.com/Aobaxi/llm-cli/actions/workflows/ci.yml/badge.svg)
![Status](https://img.shields.io/badge/status-active-brightgreen)

给**任何 OpenAI 兼容端点**一个能塞进脚本的批量调用器，外加一本本地账本。

```
node chat.mjs --file ./logs.txt "总结这些日志里最常见的报错"
```

不经过对话界面、不建会话，直接把结果打到 stdout——适合批量分类、翻译、总结、清洗这类「跑完就扔」的活。

## 为什么不用现成的

- 只想调一次 API，不想为一个函数装一套 SDK。
- 想知道「这批活大概花了多少钱」，而不是月底看账单。
- 端点、模型、价格都是变量，写死在代码里就废了。

`chat.mjs` 只依赖 Node 18+ 的 `fetch`，零依赖。配置走 JSON 文件或环境变量，账本是一行一个 JSON。

## 安装

```bash
git clone <repo>
cd llm-cli
npm link          # 可选：拿到 llm-chat / llm-ledger 两个命令
```

不用 `npm link` 就直接 `node chat.mjs ...`。

## 配置

第一次运行前，建一个 `~/.alt-llm.json`：

```json
{
  "baseUrl": "https://api.deepseek.com/v1",
  "apiKey": "sk-...",
  "model": "deepseek-chat",
  "priceIn": 1.0,
  "priceOut": 2.0,
  "ledger": "~/.alt-llm/ledger.jsonl"
}
```

也可以放任意位置，用 `--config ./my-endpoint.json` 或 `ALT_LLM_CONFIG` 指过去。

| 字段 | 作用 | 默认 |
| --- | --- | --- |
| `baseUrl` | 端点根地址（不含 `/chat/completions`） | 必填 |
| `apiKey` | 密钥 | 必填 |
| `model` | 默认模型 | `gpt-4o-mini` |
| `priceIn` / `priceOut` | 元/百万 token，用来估算花费 | `0`（不算） |
| `ledger` | 账本路径 | 配置文件同目录 `ledger.jsonl` |

环境变量优先级更高：`ALT_LLM_BASE_URL`、`ALT_LLM_API_KEY`、`ALT_LLM_MODEL`、`ALT_LLM_PRICE_IN`、`ALT_LLM_PRICE_OUT`、`ALT_LLM_LEDGER`。

## 用法

```bash
# 一句话
node chat.mjs "用一句话解释什么是缓存穿透"

# 带系统提示
node chat.mjs --system "你是资深的 SRE，回答要短。" "这个报错怎么修？"

# 读文件
node chat.mjs --file ./error.log "把重复的报错合并成一条"

# 换模型、限长
node chat.mjs --model gpt-4o-mini --max 1024 "..."

# 批量：每行一个输入
for line in $(cat items.txt); do
  node chat.mjs "把这条归类：$line"
done
```

正文走 stdout，用量和估算花费走 stderr，所以可以直接接管道：

```bash
node chat.mjs "..." > out.txt
```

## 账本

每次调用追加一行到 `ledger.jsonl`：

```json
{"type":"call","ts":"2026-12-01 19:30:00","src":"chat.mjs","model":"deepseek-chat",
 "in":1234,"out":456,"total":1690,"priceIn":1.0,"priceOut":2.0,"cost":0.002146}
```

```bash
node ledger.mjs init 10        # 记初始余额 ¥10
node ledger.mjs balance 8.42   # 记一次真实余额（从服务商后台抄）
node ledger.mjs report         # 汇总：调用数、token、估算花费、剩余、还能用几天
node ledger.mjs calibrate      # 用两次余额快照反推真实单价
```

`calibrate` 假设输出价 = 输入价 × 4（多数模型的常见比例），解出输入价。两次快照之间调用太少会不准，多点再校准。

`report` 的输出：

```
=== llm-cli ledger ===
calls        42  over 3 day(s)
tokens       in 1,234,567  out 89,012
est. spend   ¥0.4567
today        ¥0.0123（8 calls）
balance      ¥8.4200（2026-12-01 19:30:00 snapshot）
remaining    ¥8.2100
per day      ¥0.1522  →  ~53.9 days left at this rate
```

## 注意

- 只支持非流式 `chat/completions`，这是刻意的：批量活不需要逐字吐。
- 价格是**估算**，按你填的单价算，不是服务商账单。
- API key 只从配置/环境变量读，不会写进账本。
- 端点挂了重试靠外层调用方，`chat.mjs` 自己只报错退出。

## License

MIT
