---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Node.js のスクリプトで `require is not defined in ES module scope` というエラーが出ます。package.json に "type": "module" を足したのが原因っぽいんですが、どう直すのが一番いいですか？既存のコードは require だらけです。
