#!/usr/bin/env bash
mkdir -p .claude/context
node -e '
  const fs = require("fs");
  const input = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  const ts = new Date().toISOString();
  const agent = input.agent_type || input.subagent_type || input.agent_id || "subagent";
  const usage = input.usage || input.token_usage;
  const tokens = usage ? ` (tokens: ${JSON.stringify(usage)})` : "";
  fs.appendFileSync(".claude/context/TOOLS_USED.md", `| ${ts} | SubagentStop | **Agent: ${agent} (done)**${tokens} | - |\n`);
'
