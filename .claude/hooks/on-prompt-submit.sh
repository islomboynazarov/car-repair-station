#!/usr/bin/env bash
mkdir -p .claude/context
node -e '
  const fs = require("fs");
  const input = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  const ts = new Date().toISOString();
  const prompt = (input.prompt || "").replace(/\n/g, " ").slice(0, 140);
  const block = `\n## Task start — ${ts}\n- **Prompt:** ${prompt}\n\n| Timestamp | Tool | Target / Details | Matched Rules |\n| :--- | :--- | :--- | :--- |\n`;
  fs.appendFileSync(".claude/context/TOOLS_USED.md", block);
'
