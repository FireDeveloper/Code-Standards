#!/usr/bin/env node
// code-standards - build every text that is assembled from the `## Card` sections.
//
// A rule is written once, in the `## Card` of the reference that owns it.
// This script assembles those cards into the texts an agent actually carries, so the short version lives next to the long one and cannot drift from it:
//
//   hooks/core-rules.txt               the always-on block printed at session start   from every `## Card: always`
//   skills/code-standards/SKILL.md     what the main agent loads                      from SKILL.template.md, the cards and the example
//   skills/code-standards/roles/*.md   what a subagent loads                          from the card list of each role
//
//   node tools/build-role-cards.js                 # regenerate, and print each file's size
//   node tools/build-role-cards.js --check         # exit 1 if a generated file is stale or over its size budget (CI)
//   node tools/build-role-cards.js --root <dir>    # work on another checkout (tests)
//
// To change a generated file, edit the reference's card or the template - never the output.

const fs = require("fs");
const path = require("path");

const SKILL_DIR = path.join("skills", "code-standards");

// Cards kept outside skills/code-standards/references: a skill of its own holds its card in its SKILL.md.
const EXTRA_CARD_FILES = {
  docs: path.join("skills", "docs-site", "SKILL.md"),
  ci: path.join("skills", "ci-pipelines", "SKILL.md"),
};

// The always-on cards, in the order they are printed.
const ALWAYS = ["structure:always", "comments:always", "documentation:always", "formatting:always", "project-structure:always", "git-workflow:always"];

// Heading each card is shown under in a role card.
const TITLES = {
  "comments": "Comments",
  "comments:prose": "Wording",
  "documentation": "Doc comments",
  "documentation:c": "Doc comments in C and C++",
  "naming": "Naming",
  "naming:c": "Naming in C and C++",
  "structure": "Structure",
  "structure:c": "File structure in C and C++",
  "formatting": "Formatting",
  "formatting:c": "Formatting C and C++",
  "foldering": "Foldering",
  "project-structure": "Project tiers",
  "docs": "Documentation sites",
  "ci": "CI pipelines",
  "subagents": "Fanning out",
  "subagents:explorer": "Searching",
};

// Which cards each role carries, and which always-on lines open its card.
const ROLES = {
  implementer: {
    blurb: "Writing or editing code.",
    always: ALWAYS,
    cards: ["comments", "comments:prose", "documentation", "naming", "structure", "formatting", "documentation:c", "naming:c", "structure:c", "formatting:c", "project-structure"],
    //? Most editing agents are handed existing files; the placement rules are a read away for the one that creates something.
    note: "Before creating a file, a module or a folder, read `references/foldering.md`.",
  },
  reviewer: {
    blurb: "Reviewing code against the standard.",
    always: ALWAYS,
    cards: ["comments", "comments:prose", "documentation", "naming", "structure", "documentation:c", "naming:c", "structure:c", "project-structure"],
  },
  docs: {
    blurb: "Writing or building a documentation site.",
    always: ["formatting:always", "project-structure:always", "git-workflow:always"],
    cards: ["docs", "comments:prose"],
  },
  ci: {
    blurb: "Writing or changing a pipeline.",
    always: ["comments:always", "formatting:always", "git-workflow:always"],
    cards: ["ci"],
  },
  orchestrator: {
    blurb: "Planning a fan-out: which agents, carrying what, reporting how.",
    //? The one doing the spawning needs the fan-out rules, not the authoring ones - it is not editing code itself.
    always: ["git-workflow:always"],
    cards: ["subagents"],
  },
  explorer: {
    blurb: "Read-only search and location.",
    //? A read-only agent edits nothing, so the authoring lines would be dead weight on every step of its loop.
    always: ["git-workflow:always"],
    cards: ["subagents:explorer"],
  },
};

// Largest size, in characters, each generated text may reach.
// A text over its budget fails --check: what an agent carries on every step is not allowed to grow unnoticed.
const BUDGETS = {
  core: 1600,
  skill: 15000,
  role: 10000,
};

//& Card extraction

// Every `## Card` / `## Card: <name>` section in one file, keyed by name ("" for the unnamed card).
function cardsIn(file) {
  const text = fs.readFileSync(file, "utf8");
  const found = new Map();
  const heading = /^## Card(?::\s*([A-Za-z0-9_-]+))?\s*$/gm;
  let m;
  while ((m = heading.exec(text)) !== null) {
    const name = m[1] || "";
    const rest = text.slice(m.index + m[0].length);
    const next = rest.search(/^## /m);
    found.set(name, (next === -1 ? rest : rest.slice(0, next)).trim());
  }
  return found;
}

// Every card in the repository, keyed `<reference>` or `<reference>:<card name>`, with the file it came from.
function loadAllCards(root) {
  const byKey = new Map();
  const add = (key, file, shownAs) => {
    for (const [name, body] of cardsIn(file)) byKey.set(name ? key + ":" + name : key, { body, source: shownAs });
  };
  const refDir = path.join(root, SKILL_DIR, "references");
  for (const entry of fs.readdirSync(refDir).sort()) {
    if (entry.endsWith(".md")) add(entry.replace(/\.md$/, ""), path.join(refDir, entry), "references/" + entry);
  }
  for (const [key, rel] of Object.entries(EXTRA_CARD_FILES)) add(key, path.join(root, rel), rel.replace(/\\/g, "/"));
  return byKey;
}

function card(all, key) {
  const found = all.get(key);
  if (!found) throw new Error("no such card: " + key);
  return found;
}

//& Rendering

// The always-on block: a heading line, the `always` cards, and where to find the rest.
function renderCore(all) {
  return [
    "CODE STANDARDS (every project, every language; where a language comments with #, read # for //):",
    ...ALWAYS.map((key) => card(all, key).body),
    "Load the `code-standards` skill before writing or reviewing code. A lint reports what an edit broke.",
    "",
  ].join("\n");
}

// SKILL.md: the template with each marker replaced by the card or example it names.
function renderSkill(all, root) {
  const template = fs.readFileSync(path.join(root, SKILL_DIR, "SKILL.template.md"), "utf8");
  const frontmatterEnd = template.indexOf("\n---\n", 4) + 5;
  const notice = "\n<!-- GENERATED by tools/build-role-cards.js from SKILL.template.md and the `## Card` sections - do not edit. -->\n";
  const body = template
    .slice(frontmatterEnd)
    .replace(/^<!-- card: ([\w:-]+) -->$/gm, (_m, key) => card(all, key).body)
    .replace(/^<!-- example: (\S+)(?: from "([^"]+)")? -->$/gm, (_m, rel, from) => "```c\n" + example(path.join(root, SKILL_DIR, rel), from) + "\n```");
  const leftover = body.match(/^<!-- (card|example):.*$/m);
  if (leftover) throw new Error("unreadable marker in SKILL.template.md: " + leftover[0]);
  return template.slice(0, frontmatterEnd) + notice + body;
}

// An example file, whole, or from the first line that starts with `from` through the next line that is a lone `}`.
function example(file, from) {
  const lines = fs.readFileSync(file, "utf8").trimEnd().split(/\r?\n/);
  if (!from) return lines.join("\n");
  const start = lines.findIndex((l) => l.startsWith(from));
  const end = lines.findIndex((l, i) => i > start && l === "}");
  if (start === -1 || end === -1) throw new Error("example not found in " + path.basename(file) + ": " + from);
  return lines.slice(start, end + 1).join("\n");
}

function renderRole(all, role) {
  const spec = ROLES[role];
  const parts = [
    "<!-- GENERATED by tools/build-role-cards.js - do not edit.",
    "     Change the `## Card` section of the reference instead. -->",
    "",
    "# Role card: " + role,
    "",
    spec.blurb + " These are the rules to apply; the reasoning and the examples stay in the files named below.",
    "",
    "## Always",
    "",
    ...spec.always.map((key) => card(all, key).body),
  ];
  const sources = new Set();
  for (const key of spec.cards) {
    const found = card(all, key);
    sources.add(found.source);
    parts.push("", "## " + (TITLES[key] || key), "", found.body);
  }
  if (spec.note) parts.push("", spec.note);
  parts.push(
    "",
    "---",
    "",
    "Full rules, when the work reaches them: " + [...sources].map((s) => "`" + s + "`").join(", ") + ".",
    "Open one only when the task spans that topic - the card is what you carry.",
    ""
  );
  return parts.join("\n");
}

// Every generated file: { rel, text, budget }.
function outputs(root) {
  const all = loadAllCards(root);
  return [
    { rel: path.join("hooks", "core-rules.txt"), text: renderCore(all), budget: BUDGETS.core },
    { rel: path.join(SKILL_DIR, "SKILL.md"), text: renderSkill(all, root), budget: BUDGETS.skill },
    ...Object.keys(ROLES).map((role) => ({ rel: path.join(SKILL_DIR, "roles", role + ".md"), text: renderRole(all, role), budget: BUDGETS.role })),
  ];
}

//& Entry point

function main(argv) {
  const check = argv.includes("--check");
  const rootArg = argv.indexOf("--root");
  const root = rootArg === -1 ? path.join(__dirname, "..") : path.resolve(argv[rootArg + 1]);

  const problems = [];
  for (const { rel, text, budget } of outputs(root)) {
    const target = path.join(root, rel);
    if (text.length > budget) problems.push(rel + " is " + text.length + " characters, over its budget of " + budget);
    if (check) {
      let current = null;
      try {
        current = fs.readFileSync(target, "utf8");
      } catch (_e) {
        current = null;
      }
      if (current !== text) problems.push(rel + " is stale");
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
    process.stdout.write(rel.replace(/\\/g, "/").padEnd(48) + String(text.length).padStart(6) + " characters  (~" + Math.round(text.length / 4) + " tokens, budget " + budget + ")\n");
  }

  if (problems.length) {
    process.stderr.write(problems.join("\n") + "\n" + (check ? "Run: node tools/build-role-cards.js\n" : "Shorten the card, or raise the budget on purpose.\n"));
    process.exitCode = 1;
    return;
  }
  if (check) process.stdout.write("Generated files are up to date and within budget.\n");
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { outputs, cardsIn, BUDGETS };
