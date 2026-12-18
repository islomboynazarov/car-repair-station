#!/usr/bin/env bash
mkdir -p .claude/context
node -e '
  const fs = require("fs");
  const ts = new Date().toISOString();
  fs.appendFileSync(".claude/context/TOOLS_USED.md", `\n**Task finished** — ${ts}\n---\n`);
'
