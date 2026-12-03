#!/usr/bin/env node
// 日本語の文章を機械的に点検する。依存パッケージなし（Node.js 18 以上）。
//   node check.mjs [ファイル...]    ファイルを省くと標準入力を読む
// 指摘があれば終了コード 1 を返す。規則の説明は ../SKILL.md と ../references/llm-tone.md
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SOFT_MAX = 40; // 一文の目安（字）。超えたら切れないか見直す
export const HARD_MAX = 60; // 超えたら必ず切る
export const MAX_TEN = 2; // 一文の読点の上限

// [種類, 正規表現, 直し方]
export const PATTERNS = [
  ['書き出しの評価', /(素晴らしい|鋭い|良い|いい|的確な|興味深い)(ご)?(質問|指摘|視点|着眼点)|おっしゃる(通り|とおり)|ご指摘の(通り|とおり)|なるほど/, '評価を削り、答えから書く'],
  ['予告・前置き', /結論から(言う|いう|申し上げる)と|端的に(言う|いう|言え)|一言で(言う|いう|言え)|(正直|率直)に(言う|いう|言え|申し上げ)|(について|を)(説明|解説|紹介|整理)(します|いたします|していきます)/, '前置きを削り、本題から書く'],
  ['締めの定型句', /いかがでしたか|お役に立て(れば|たら)|お気軽に|他に(何か)?(ご質問|質問|気になる|お困り)/, '最後の情報で終える'],
  ['重要性の宣言', /重要なのは|(が|は)(鍵|カギ)(と|に)な|鍵を握|ここが(ポイント|肝|キモ)/, '何がなぜ重要かを書く'],
  ['対比の枠組み', /単なる[^。]{0,20}ではな/, '言いたい側だけを書く'],
  ['ぼかし', /と言え(る|ます)(でしょう)?|(では|じゃ)ないでしょうか|と思われ(る|ます)|かもしれ(ない|ません)/, '言い切るか、未確認の点を書く'],
  ['誇張', /完璧(です|でした|な|に)|過言ではな|革命的|画期的|ゲームチェンジャー|魔法のよう|解き放|次世代の|パラダイムシフト|シームレス|唯一無二/, '数と固有名詞で書く'],
  ['抽象語', /本質(的|は)|包括的|多角的/, '具体的な中身を書く'],
  ['呼びかけ', /しましょう(?!か)/, '「〜する」「〜してください」にする'],
  ['冗長', /ことができ|ことが可能|させていただ|したいと思い|という形(で|に)|を行(う|い|っ|わ|え|お)/, '短い言い方にする'],
  ['二重否定', /ないわけでは|なくはな|ないとは限ら|ないこともな|ないことはな|なくもな/, '肯定で書く'],
  ['記号', /[—―]|[!！]|(?![©®™])\p{Extended_Pictographic}/u, 'ダッシュ・感嘆符・絵文字を外す'],
];

const JA = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
const HALF = /[\x21-\x7e｡-ﾟ]/;
const QUOTED = /「[^」]*」|『[^』]*』/g; // 引用は言葉の「言及」なので、言い回しの照合から外す
const BRACKETED = /「[^」]*」|『[^』]*』|（[^）]*）|\([^)]*\)/g; // 括弧内の読点は文の読点として数えない

/** 一文の字数。半角は0.5字と数え、空白と文末の句点類は数えない */
export function charLen(s) {
  let n = 0;
  for (const ch of s.replace(/\s/g, '').replace(/[。．.！？!?]+$/, '')) n += HALF.test(ch) ? 0.5 : 1;
  return n;
}

/** 括弧とインラインコードの外にある 。！？ で文を切る */
export function splitSentences(line) {
  const out = [];
  let buf = '';
  let depth = 0;
  let code = false;
  for (const ch of line) {
    buf += ch;
    if (ch === '`') code = !code;
    else if (code) continue;
    else if ('「『（(【'.includes(ch)) depth++;
    else if ('」』）)】'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (!depth && '。！？!?'.includes(ch)) {
      out.push(buf);
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf);
  return out;
}

const stripInline = (s) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // リンクは表示文字だけ残す
    .replace(/https?:\/\/[^\s)）]+/g, 'URL')
    .replace(/\*\*|__/g, '');

/** 地の文の行を返す。frontmatter・コードブロック・表は除き、見出しには印を付ける */
function* proseLines(text) {
  const lines = text.split(/\r?\n/);
  let i = 0;
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) i = end + 1;
  }
  let fence = null;
  for (; i < lines.length; i++) {
    const raw = lines[i];
    const m = raw.match(/^\s*(`{3,}|~{3,})/);
    if (m) {
      if (!fence) fence = m[1][0];
      else if (m[1][0] === fence) fence = null;
      continue;
    }
    if (fence || /^\s*\|/.test(raw)) continue;
    const heading = /^\s*#{1,6}\s/.test(raw);
    const body = raw
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
    yield { no: i + 1, raw, body: stripInline(body), heading };
  }
}

const excerpt = (s) => {
  const t = [...s.replace(/\s+/g, ' ').trim()];
  return t.length > 24 ? t.slice(0, 24).join('') + '…' : t.join('');
};

/** 指摘の配列 [{ line, kind, detail, excerpt }] を返す */
export function checkText(text) {
  const found = [];
  const add = (line, kind, detail, s) => found.push({ line, kind, detail, excerpt: excerpt(s) });
  let bold = 0;
  for (const { no, raw, body, heading } of proseLines(text)) {
    bold += (raw.match(/\*\*[^*\n]+?\*\*/g) || []).length;
    if (/^\s*(?:[-*+]|\d+[.)])\s+\*\*[^*\n]+\*\*\s*[:：—–-]/.test(raw)) add(no, '太字ラベル', '項目の頭の太字と区切り', body);
    if (/(ます|です|ください|でした|ました|ません|する|した)\s*[:：]\s*$/.test(raw)) add(no, 'コロン止め', '文末のコロン', body);
    const used = body.replace(/`[^`]*`/g, '').replace(QUOTED, '');
    for (const [kind, re] of PATTERNS) {
      const m = used.match(re);
      if (m) add(no, kind, m[0], body);
    }
    if (heading) continue;
    for (const s of splitSentences(body)) {
      const plain = s.replace(/`([^`]*)`/g, '$1');
      if (!JA.test(plain)) continue;
      const len = charLen(plain);
      if (len > HARD_MAX) add(no, '長い文', `${len}字`, plain);
      else if (len > SOFT_MAX) add(no, 'やや長い文', `${len}字`, plain);
      const ten = (s.replace(/`[^`]*`/g, '').replace(BRACKETED, '').match(/[、，]/g) || []).length;
      if (ten > MAX_TEN) add(no, '読点が多い', `読点${ten}個`, plain);
      if (/(です|ます|でした|ました)ね[。！？!?]*\s*$/.test(plain)) add(no, '相づち', '文末の「ね」', plain);
    }
  }
  if (bold >= 4) add(0, '太字の多用', `${bold}箇所`, '');
  return found;
}

/** コードを除いた本文が主に日本語か（hook が英語の返答を素通りさせるため） */
export function isJapanese(text) {
  const t = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  const ja = (t.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gu) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  return ja >= 20 && ja * 2 >= latin;
}

/** 指摘を種類ごとに1行へまとめる（hook 用） */
export function summarize(found) {
  const by = new Map();
  for (const f of found) by.set(f.kind, [...(by.get(f.kind) ?? []), f]);
  return [...by]
    .map(([kind, fs]) => {
      if (kind.endsWith('長い文')) {
        const top = fs.reduce((a, b) => (parseFloat(b.detail) > parseFloat(a.detail) ? b : a));
        const limit = kind === '長い文' ? HARD_MAX : SOFT_MAX;
        return `- ${kind}（${limit}字超）${fs.length}件。最長は${top.detail}「${top.excerpt}」`;
      }
      const ex = [...new Set(fs.map((f) => f.detail))].slice(0, 4).map((d) => `「${d}」`).join('');
      return `- ${kind} ${fs.length}件: ${ex}`;
    })
    .join('\n');
}

/** このファイルが直接実行されたか（シンボリックリンク経由の起動も含む） */
export const isMainModule = (url) =>
  Boolean(process.argv[1]) && realpathSync(process.argv[1]).toLowerCase() === fileURLToPath(url).toLowerCase();

if (isMainModule(import.meta.url)) {
  const files = process.argv.slice(2);
  const inputs = files.length ? files.map((f) => [f, readFileSync(f, 'utf8')]) : [['<stdin>', readFileSync(0, 'utf8')]];
  let total = 0;
  for (const [name, text] of inputs) {
    for (const f of checkText(text)) {
      total++;
      console.log(`${name}:${f.line}: [${f.kind}] ${f.detail}${f.excerpt ? `「${f.excerpt}」` : ''}`);
    }
  }
  console.log(total ? `指摘 ${total}件` : '指摘なし');
  process.exitCode = total ? 1 : 0;
}
