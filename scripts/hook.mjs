#!/usr/bin/env node
// Claude Code の UserPromptSubmit hook。前回の返答を check.mjs で点検し、指摘を文脈に足す。
// 点検に失敗しても入力は止めない。終了コード 2 はユーザーの入力を消すので、決して返さない。
import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { checkText, isJapanese, isMainModule, summarize } from './check.mjs';

const TAIL = 4 << 20; // 長いセッションでも transcript の末尾 4MB だけ読む

const textOf = (c) =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : '';

/** transcript（JSONL）から、最後のアシスタント返答の本文を取り出す */
export function lastAssistantText(path) {
  const fd = openSync(path, 'r');
  let chunk;
  let start;
  try {
    const size = fstatSync(fd).size;
    start = Math.max(0, size - TAIL);
    chunk = Buffer.alloc(size - start);
    readSync(fd, chunk, 0, chunk.length, start);
  } finally {
    closeSync(fd);
  }
  const lines = chunk.toString('utf8').split('\n');
  if (start > 0) lines.shift(); // 途中から読んだ先頭行は壊れている
  const texts = [];
  let id = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    let e;
    try {
      e = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const m = e.message;
    const reply = e.type === 'assistant' && !e.isSidechain && m && m.model !== '<synthetic>';
    const t = reply ? textOf(m.content) : '';
    if (id === null) {
      if (!t) continue;
      texts.unshift(t);
      id = m.id ?? '';
      if (!id) break;
    } else if (reply && m.id === id) {
      if (t) texts.unshift(t); // 1つの返答が複数行に分かれて記録されることがある
    } else break;
  }
  return texts.join('\n');
}

/** hook の入力（JSON文字列）から、文脈に足す文を作る。足すものがなければ空文字 */
export function hookContext(input) {
  const { transcript_path } = JSON.parse(input || '{}');
  const text = transcript_path ? lastAssistantText(transcript_path) : '';
  const found = text && isJapanese(text) ? checkText(text) : [];
  if (!found.length) return '';
  return [
    '[ja-plain-writing] 前回の返答を機械チェックした結果。ユーザーが文体を指定していれば、そちらを優先する。',
    summarize(found),
    '今回の返答は ja-plain-writing スキルの規則で直して書く。',
  ].join('\n');
}

if (isMainModule(import.meta.url)) {
  try {
    const additionalContext = hookContext(readFileSync(0, 'utf8'));
    if (additionalContext) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }));
    }
  } catch {
    // 点検できなくても、ユーザーの入力はそのまま通す
  }
}
