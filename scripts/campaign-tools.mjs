// Helpers for the campaign-designer skill (.claude/skills/campaign-designer). Pure functions plus a small CLI:
//   node scripts/campaign-tools.mjs prompt0 <system> <campaign-dir> [players]   writes notebooklm/prompt-0.txt
//     (the group kit's "a group of N players" gets the number of players)
//   node scripts/campaign-tools.mjs check <entries.txt> [more.txt…]   the campaign check, as Build campaign runs it
//   node scripts/campaign-tools.mjs verify <answer.txt> [more.txt…]   problems in a saved NotebookLM answer
import fs from "node:fs";
import path from "node:path";
import { parseBundle } from "../module/scripts/import/parser.mjs";
import { campaignCheck, fixPrompt } from "../module/scripts/import/check.mjs";

// NotebookLM's chat configuration holds 10,000 characters.
export const PROMPT_LIMIT = 10000;

// Each system's prompt kit, where Prompt 0 lives.
export const KITS = {
  cpred: "docs/notebooklm/cyberpunk-red-prompts.md",
  "cpred-group": "docs/notebooklm/cyberpunk-red-group-prompts.md"
};

/** The code block under "## Prompt 0" in a prompt kit, or null. */
export function extractPrompt0(kit) {
  const text = kit.replace(/\r\n/g, "\n");
  const start = text.indexOf("## Prompt 0");
  if (start === -1) return null;
  const open = text.indexOf("```\n", start);
  if (open === -1) return null;
  const close = text.indexOf("\n```", open + 4);
  return close === -1 ? null : text.slice(open + 4, close);
}

/** Prompt 0 with the group kit's "a group of N players" filled in (unchanged without a number). */
export function fillPlayers(prompt, players) {
  const n = Number(players);
  return Number.isInteger(n) && n > 0 ? prompt.replace(/\ba group of N players\b/g, `a group of ${n} players`) : prompt;
}

/**
 * Problems in one saved NotebookLM answer, to catch before the next query: text outside the entries
 * (NotebookLM sometimes adds chatter such as "Let's test this in Python…"), code fences or triple
 * quotes, entries squashed onto one line, unmatched ##ENTRY / ##END, names given twice, and the
 * parser's warnings. Lines that are only citation numbers are ignored.
 * @param {string} text
 * @returns {string[]}
 */
export function answerProblems(text) {
  const problems = [];
  const raw = String(text ?? "").replace(/\r\n/g, "\n");
  const opens = (raw.match(/^##ENTRY\s*$/gm) ?? []).length;
  const ends = (raw.match(/^##END\s*$/gm) ?? []).length;
  if (opens !== ends) problems.push(`${opens} ##ENTRY lines but ${ends} ##END lines`);
  if (/^##ENTRY[ \t]+\S/m.test(raw)) problems.push("an entry is squashed onto one line (##ENTRY followed by text on the same line)");
  if (/^##END\S/m.test(raw)) problems.push("text right after ##END on the same line");
  if (/```|"""/.test(raw)) problems.push("code fences or triple quotes in the answer");
  // Anything between one entry's ##END and the next ##ENTRY.
  const outside = raw.split(/^##ENTRY\s*$[\s\S]*?^##END\s*$/gm).join("\n").split("\n")
    .map(l => l.trim()).filter(l => l && !/^\d+(\s*,\s*\d+)*$/.test(l));
  if (outside.length) problems.push(`text outside the entries: "${outside[0].slice(0, 80)}"${outside.length > 1 ? ` (and ${outside.length - 1} more lines)` : ""}`);
  const { entries, warnings } = parseBundle(raw);
  const seen = new Map();
  for (const e of entries) seen.set(e.name, (seen.get(e.name) ?? 0) + 1);
  for (const [name, n] of seen) if (n > 1) problems.push(`"${name}" is given ${n} times`);
  problems.push(...warnings);
  return problems;
}

/** The parse warnings and campaign check for entries in the toolkit's ##ENTRY format. */
export function report(raw) {
  const { entries, warnings } = parseBundle(raw);
  const issues = campaignCheck(entries);
  const counts = {};
  for (const entry of entries) counts[entry.type] = (counts[entry.type] ?? 0) + 1;
  return { entries: entries.length, counts, warnings, issues, fix: fixPrompt(issues) };
}

function main(args) {
  const [command, ...rest] = args;
  if (command === "prompt0") {
    const [system, dir, players] = rest;
    if (!KITS[system] || !dir) throw new Error(`usage: prompt0 <${Object.keys(KITS).join("|")}> <campaign-dir> [players]`);
    const kit = extractPrompt0(fs.readFileSync(KITS[system], "utf8"));
    if (!kit) throw new Error(`${KITS[system]} has no Prompt 0 code block`);
    const prompt = fillPlayers(kit, players);
    if (/a group of N players/.test(prompt)) console.log("Give the number of players to fill in \"a group of N players\".");
    if (prompt.length > PROMPT_LIMIT) throw new Error(`Prompt 0 is ${prompt.length} characters; NotebookLM takes ${PROMPT_LIMIT}`);
    const out = path.join(dir, "notebooklm", "prompt-0.txt");
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, prompt);
    console.log(`${out}: ${prompt.length} of ${PROMPT_LIMIT} characters`);
  } else if (command === "verify" && rest.length) {
    let bad = 0;
    for (const file of rest) {
      const problems = answerProblems(fs.readFileSync(file, "utf8"));
      console.log(`${file}: ${problems.length ? problems.join("; ") : "clean"}`);
      if (problems.length) bad++;
    }
    process.exitCode = bad ? 1 : 0;
  } else if (command === "check" && rest.length) {
    const result = report(rest.map(file => fs.readFileSync(file, "utf8")).join("\n\n"));
    console.log(`${result.entries} entries: ${Object.entries(result.counts).map(([type, n]) => `${n} ${type}`).join(", ") || "none"}`);
    for (const warning of result.warnings) console.log(`warning: ${warning}`);
    for (const issue of result.issues) console.log(`gap: ${issue.entry ? `${issue.entry}: ` : ""}${issue.problem}`);
    if (!result.warnings.length && !result.issues.length) console.log("No gaps.");
    process.exitCode = result.issues.length || result.warnings.length ? 1 : 0;
  } else {
    throw new Error("usage: prompt0 <system> <campaign-dir> [players] | check <entries.txt…> | verify <answer.txt…>");
  }
}

if (import.meta.url === new URL(process.argv[1], "file:///").href || process.argv[1]?.endsWith("campaign-tools.mjs")) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
