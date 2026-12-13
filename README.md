# ja-plain-writing

日本語の文章を短く平易に書くための、Claude Code 用スキルです。LLM特有の口調（いわゆるClaude語・AI構文）も抑えます。

## 中身

| ファイル | 役割 |
|---|---|
| `SKILL.md` | 文・語・構成の規則と、送る前の点検手順 |
| `references/llm-tone.md` | LLM口調の言い回しと直し方 |
| `references/sources.md` | 規則の出典 |
| `scripts/check.mjs` | 文の長さ・読点・LLM口調を点検するスクリプト（依存パッケージなし） |
| `scripts/hook.mjs` | 前回の返答を毎ターン点検する hook |

## 主な規則

- 一文は40字以内が目安です。60字を超えたら必ず切ります。
- 一文一義です。述語は一文に一つ、多くても二つまでにします。
- 最初の文で答えます。理由と詳細は後に書きます。
- 削っても意味が変わらない語は削ります。分かっていることは言い切ります。
- 褒め言葉・予告・締めの定型句・誇張語は書きません。
- ダッシュ・感嘆符・絵文字・太字のラベルは使いません。

規則は、公用文の指針と文章術の本を元にしました。機械の点検は、textlint のルールを参考にしました。出典は [references/sources.md](references/sources.md) にあります。

## 導入

Node.js 18 以上が必要です。

```sh
git clone https://github.com/hal-mat/ja-plain-writing ~/.claude/skills/ja-plain-writing
```

Claude Code は、日本語の文章を書くときにこのスキルを読み込みます。

## 毎回の返答で使う

スキルは、Claude が必要と判断したときだけ読み込まれます。毎回の返答に効かせるには、次の二つを設定します。

### 1. CLAUDE.md に指示を足す

`~/.claude/CLAUDE.md` に次の行を足します。

```markdown
- 日本語で書く返答と文書は、ja-plain-writing スキルを読み込んで従う。ユーザーが文体を指定したら、そちらを優先する。
```

### 2. hook を足す

`~/.claude/settings.json` に次の設定を足します。

```json
{
  "hooks": {
    "UserPromptSubmit": [
      {
        "hooks": [
          { "type": "command", "command": "node ~/.claude/skills/ja-plain-writing/scripts/hook.mjs", "timeout": 10 }
        ]
      }
    ]
  }
}
```

hook は、ユーザーが入力を送るたびに前回の返答を点検します。指摘があれば、Claude が返答を書く前の文脈に足します。指摘は次のような形です。

```text
[ja-plain-writing] 前回の返答を機械チェックした結果。ユーザーが文体を指定していれば、そちらを優先する。
- 冗長 2件: 「を行う」「ことができ」
- やや長い文（40字超）1件。最長は60字「設定ファイルを修正し、テストを実行したところ、す…」
- 読点が多い 1件: 「読点3個」
- 書き出しの評価 1件: 「素晴らしい質問」
- 記号 1件: 「！」
- 相づち 1件: 「文末の「ね」」
今回の返答は ja-plain-writing スキルの規則で直して書く。
```

指摘は次の返答から効きます。Stop hook で返答を差し戻す方式は採りませんでした。同じ返答が二度表示されるためです。

Windows で `node` が PATH にない場合は、絶対パスで書きます。

```json
"command": "\"C:/Program Files/nodejs/node.exe\" \"C:/Users/<ユーザー名>/.claude/skills/ja-plain-writing/scripts/hook.mjs\""
```

## 文書を点検する

```sh
node ~/.claude/skills/ja-plain-writing/scripts/check.mjs sample.md
```

`sample.md` が次の2行なら、

```text
設定ファイルを修正し、テストを実行したところ、すべて通過したため、本番環境へのデプロイを行うことが可能な状態になりました。
素晴らしい質問ですね！確認することができます。
```

出力は次のとおりです。指摘があると終了コード 1 を返すので、CI でも使えます。

```text
sample.md:1: [冗長] を行う「設定ファイルを修正し、テストを実行したところ、す…」
sample.md:1: [やや長い文] 60字「設定ファイルを修正し、テストを実行したところ、す…」
sample.md:1: [読点が多い] 読点3個「設定ファイルを修正し、テストを実行したところ、す…」
sample.md:2: [書き出しの評価] 素晴らしい質問「素晴らしい質問ですね！確認することができます。」
sample.md:2: [冗長] ことができ「素晴らしい質問ですね！確認することができます。」
sample.md:2: [記号] ！「素晴らしい質問ですね！確認することができます。」
sample.md:2: [相づち] 文末の「ね」「素晴らしい質問ですね！」
指摘 7件
```

基準の字数と読点の数は、`scripts/check.mjs` の先頭で変えられます。

## テスト

```sh
node --test scripts/check.test.mjs
```

`evals/` には、skill-creator で使ったテストケースが3件あります。スキルの有無で返答を比べます。

## 限界

- 機械の点検は、文の長さ・読点の数・決まった言い回しだけを見ます。文の構造や内容の正しさは見ません。
- 指摘は目安です。固有名詞・引用・コードは、指摘されても直さなくて構いません。
- hook の指摘は、次の返答から効きます。

## ライセンス

MIT
