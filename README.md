# llm-cli

命令行调大模型，顺手记一本账。

```bash
node chat.mjs --file ./logs.txt "总结这些日志里最常见的报错"
```

不经过对话界面，不建会话，结果直接打到 stdout。批量分类、翻译、总结、洗数据这种跑完就扔的活最合适。

任何 OpenAI 兼容的端点都能用，换个 `baseUrl` 就换一家。

## 为什么不用 SDK

只想调一次接口，不想为一个函数装一整套依赖。

想知道这批活大概花了多少，而不是月底看账单才发现。

端点和模型三天两头换，写死在代码里迟早要重写。

所以 `chat.mjs` 只用 Node 18 自带的 `fetch`，零依赖。配置放一个 JSON，账本就是一行一条的 jsonl。

## 装

```bash
git clone https://github.com/Aobaxi/llm-cli.git
cd llm-cli
npm link          # 可选，装完能直接用 llm-chat / llm-ledger
```

不想 `npm link` 就 `node chat.mjs ...`，一样跑。

## 配

第一次跑之前建个 `~/.alt-llm.json`：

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

两个命令共用 `config.mjs`，按 `--config`、`ALT_LLM_CONFIG`、`~/.alt-llm.json` 的顺序选择配置。显式指定的文件缺失或无法解析时会报错。

| 字段 | 作用 | 默认 |
| --- | --- | --- |
| `baseUrl` | 端点根地址，不带 `/chat/completions` | 必填 |
| `apiKey` | 密钥 | 必填 |
| `model` | 默认模型 | `gpt-4o-mini` |
| `priceIn` / `priceOut` | 元 / 百万 token，用来估花费 | `0`，也就是不算 |
| `ledger` | 账本路径 | 和配置文件同目录的 `ledger.jsonl` |

环境变量优先于配置文件：`ALT_LLM_BASE_URL`、`ALT_LLM_API_KEY`、`ALT_LLM_MODEL`、`ALT_LLM_PRICE_IN`、`ALT_LLM_PRICE_OUT`、`ALT_LLM_LEDGER`。

## 用

```bash
node chat.mjs "用一句话解释什么是缓存穿透"
node chat.mjs --system "你是资深 SRE，回答要短。" "这个报错怎么修？"
node chat.mjs --file ./error.log "把重复的报错合并成一条"
node chat.mjs --model gpt-4o-mini --max 1024 "..."
```

正文走 stdout，用量和估算花费走 stderr，所以能直接接管道：

```bash
node chat.mjs "..." > out.txt
```

批量就套个循环，一行一个输入：

```bash
while read -r line; do
  node chat.mjs "把这条归类：$line"
done < items.txt
```

## 账本

两个命令按同样的规则定位账本。优先使用 `ALT_LLM_LEDGER`，再用配置中的 `ledger`，都没设置时使用配置文件同目录的 `ledger.jsonl`。只用环境变量且没有配置文件时，沿用 `~/.alt-llm/ledger.jsonl`。路径支持 `~/`，相对路径以当前工作目录为准。

```bash
node chat.mjs --config ./project/config.json "hello"
node ledger.mjs --config ./project/config.json report
```

旧版的余额快照可能单独保存在 `~/.alt-llm/ledger.jsonl`。可用 `ALT_LLM_LEDGER` 指定旧文件查看，程序不会自动合并两份账本。读取账本时，文件缺失、为空或 JSON 行损坏都会报错并以非零状态退出。

接口返回用量时，`chat.mjs` 向账本追加一行。

```json
{"type":"call","ts":"2026-12-01 19:30:00","src":"chat.mjs","model":"deepseek-chat",
 "in":1234,"out":456,"total":1690,"priceIn":1.0,"priceOut":2.0,"cost":0.002146}
```

```bash
node ledger.mjs init 10       # 记初始余额 ¥10
node ledger.mjs balance 8.42  # 记一次真实余额，从服务商后台抄
node ledger.mjs report        # 调用数、token、估算花费、剩余、还能撑几天
node ledger.mjs calibrate     # 用两次余额快照反推真实单价
```

`report` 长这样：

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

`calibrate` 假设输出价是输入价的 4 倍（多数模型差不多这个比例），反解输入价。两次快照之间调用太少会不准，攒多点再校。

## 账本顺序与复测

快照和调用按写入顺序分段。同一秒内先记余额再调用，后面的调用仍会从余额里扣除。`node --test test.mjs` 用模拟返回值和临时账本核对路径、余额、校准结果及文件读取错误，无需联网。

## 使用范围

只支持非流式的 `chat/completions`，故意的，批量活不需要逐字吐。

价格是估算，按你填的单价算，不是服务商账单。

API key 只从配置或环境变量读，不写进账本。

端点挂了重试交给外层，`chat.mjs` 自己报个错就退出。

## License

MIT
