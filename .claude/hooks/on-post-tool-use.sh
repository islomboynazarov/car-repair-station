#!/usr/bin/env bash
mkdir -p .claude/context
node -e '
  const fs = require("fs");
  const input = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  const ts = new Date().toISOString();
  const tool = input.tool_name || "Unknown";
  const ti = input.tool_input || {};
  const target = (ti.file_path || ti.command || ti.subagent_type || ti.skill || ti.pattern || "-").toString().replace(/\|/g, "\\|").slice(0, 90);

  let rules = "-";
  if (tool === "Write" || tool === "Edit") {
    const fp = ti.file_path || "";
    const matched = [];
    if (fp.includes("backend/src/") && !fp.endsWith(".test.ts")) matched.push("backend-code.md");
    if (fp.endsWith(".test.ts") || fp.endsWith(".test.tsx") || fp.includes("/tests/")) matched.push("testing.md");
    if (fp.includes("frontend/src/")) matched.push("frontend-ui.md");
    if (fp.includes("backend/prisma/") || fp.endsWith("package.json") || fp.includes("tsconfig")) matched.push("config-and-schema.md");
    rules = matched.length ? matched.join(", ") : "CLAUDE.md (global)";
  }

  fs.appendFileSync(".claude/context/TOOLS_USED.md", `| ${ts} | ${tool} | \`${target}\` | ${rules} |\n`);
'
