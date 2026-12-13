// 実行: node --test scripts/check.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { charLen, checkText } from './check.mjs';

const kinds = (t) => checkText(t).map((f) => f.kind);

test('文の長さは半角を0.5字で数え、目安と上限で分けて拾う', () => {
  assert.equal(charLen('abcd。'), 2);
  assert.deepEqual(kinds('今日は晴れです。'), []);
  assert.deepEqual(kinds('あ'.repeat(41) + '。'), ['やや長い文']);
  assert.deepEqual(kinds('あ'.repeat(61) + '。'), ['長い文']);
});

test('frontmatter・コードブロック・表・見出しの長さは数えず、かぎ括弧内の句点では切らない', () => {
  const long = 'あ'.repeat(80);
  assert.deepEqual(kinds(`---\ndescription: ${long}\n---\n\`\`\`\n${long}\n\`\`\`\n| ${long} |\n# ${long}`), []);
  assert.deepEqual(kinds('彼は「行きます。帰ります。」と言った。'), []);
});

test('LLM口調・冗長表現・読点の多用を拾い、コードの中は見ない', () => {
  const k = kinds('素晴らしい質問ですね！確認することができます。');
  for (const x of ['書き出しの評価', '記号', '冗長', '相づち']) assert.ok(k.includes(x), x);
  assert.deepEqual(kinds('今日、私は、駅で、友人に会った。'), ['読点が多い']);
  assert.deepEqual(kinds('`foo!` を実行する。'), []);
});

test('かぎ括弧で引用した言い回しと、括弧内の読点は数えない', () => {
  assert.deepEqual(kinds('「〜と言えるでしょう」「完璧です！」は使わない。'), []);
  assert.deepEqual(kinds('彼は「あ、い、う、え」と言った（例: A、B、C）。'), []);
});

test('hook は前回の返答の指摘を additionalContext で返し、英語の返答には何も返さない', () => {
  const hook = fileURLToPath(new URL('./hook.mjs', import.meta.url));
  const transcript = join(tmpdir(), 'ja-plain-writing-test.jsonl');
  const run = (text) => {
    const entry = (type, content) => JSON.stringify({ type, message: { id: 'm1', role: type, content } });
    writeFileSync(transcript, `${entry('user', '質問')}\n${entry('assistant', [{ type: 'text', text }])}\n`);
    const r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ transcript_path: transcript }), encoding: 'utf8' });
    assert.equal(r.status, 0);
    return r.stdout;
  };
  try {
    const ctx = JSON.parse(run('おっしゃる通りです。' + 'あ'.repeat(70) + '。')).hookSpecificOutput.additionalContext;
    assert.match(ctx, /長い文/);
    assert.match(ctx, /おっしゃる通り/);
    assert.equal(run('This is an English answer! ' + 'Long text. '.repeat(10)), '');
  } finally {
    rmSync(transcript, { force: true });
  }
});
