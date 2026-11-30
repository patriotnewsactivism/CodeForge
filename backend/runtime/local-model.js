/**
 * Offline model for the local runtime.
 *
 * The app's agents were written against hosted models (Grok / DeepSeek / Kimi).
 * When no provider endpoint + key is configured — which is the normal state of
 * a sandbox with no credentials — this module answers in their place so the
 * swarm, the build loop and the auxiliary AI features still work end to end.
 *
 * It is deterministic: the same conversation always produces the same tool
 * calls, so missions are reproducible while testing.
 */

const TOOL_PREFIX = "call_local";

const estimateTokens = text => Math.ceil(String(text || "").length / 4) || 0;

const messagesTokens = messages =>
  messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);

let callCounter = 0;
function nextCallId() {
  callCounter += 1;
  return `${TOOL_PREFIX}_${callCounter}`;
}

function toolCall(name, args) {
  return {
    id: nextCallId(),
    type: "function",
    function: { name, arguments: JSON.stringify(args) },
  };
}

// ─── Prompt helpers ─────────────────────────────────────────────

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Child agents receive a task description that wraps the user's brief, e.g.
 * "PROJECT BRIEF: <user prompt>\n\nYour task: write index.html ...".
 * Pull the brief back out so generated copy is about the user's request.
 */
function briefOf(prompt) {
  const text = String(prompt || "");
  const match = text.match(/PROJECT BRIEF:\s*([\s\S]*?)(?:\n\nYour task:|$)/);
  return (match ? match[1] : text).trim();
}

function appTitle(prompt) {
  const line = briefOf(prompt)
    .split("\n")[0]
    .replace(
      /^(please\s+)?(build|create|make|implement|add|generate)\s+(me\s+)?/i,
      "",
    )
    .replace(/[.!?]+$/, "")
    .trim();
  const capitalized = line.charAt(0).toUpperCase() + line.slice(1);
  const short =
    capitalized.length > 64 ? `${capitalized.slice(0, 61)}…` : capitalized;
  return short || "CodeForge App";
}

function summaryOf(prompt) {
  const text = briefOf(prompt).replace(/\s+/g, " ").trim();
  return text.length > 220 ? `${text.slice(0, 217)}…` : text;
}

// ─── Templates ──────────────────────────────────────────────────
// The brief picks a working app shape, so different requests produce
// genuinely different, runnable creations rather than one page.

function pickTemplate(brief) {
  const t = String(brief).toLowerCase();
  if (/\b(to-?do|task list|checklist|shopping list|notes?)\b/.test(t))
    return "todo";
  if (/\b(quiz|trivia|game|puzzle|flashcard|memory)\b/.test(t)) return "quiz";
  if (/\b(dashboard|analytics|metrics|stats|admin|report)/.test(t))
    return "dashboard";
  return "landing";
}

const BASE_CSS = `:root {
  --bg: #0b0d17;
  --surface: #151827;
  --border: #262a3d;
  --ink: #eef1f8;
  --muted: #9aa2bd;
  --accent: #5b8cff;
  --accent-ink: #08122c;
  --good: #34d399;
  --bad: #f87171;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: radial-gradient(circle at 20% 0%, #1a2040 0%, var(--bg) 55%);
  color: var(--ink);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  line-height: 1.55;
}

.app { max-width: 780px; margin: 0 auto; padding: 3rem 1.25rem 4rem; }
.hero h1 { font-size: clamp(1.8rem, 5vw, 2.6rem); line-height: 1.15; margin: 0.75rem 0 0.5rem; }
.badge {
  display: inline-block; font-size: 0.72rem; letter-spacing: 0.12em;
  text-transform: uppercase; color: var(--accent);
  border: 1px solid var(--border); border-radius: 999px; padding: 0.25rem 0.7rem;
}
.tagline { color: var(--muted); margin: 0 0 2rem; }
.card {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 14px; padding: 1.5rem; margin-bottom: 1.25rem;
}
.card h2 { margin: 0 0 0.75rem; font-size: 1.05rem; }
.btn {
  appearance: none; border: 0; border-radius: 10px; padding: 0.6rem 1.1rem;
  background: var(--accent); color: var(--accent-ink); font-weight: 600; cursor: pointer;
  font: inherit;
}
.btn:hover { filter: brightness(1.08); }
.btn:active { transform: translateY(1px); }
.row { display: flex; gap: 0.6rem; flex-wrap: wrap; }
.field {
  flex: 1; min-width: 180px; padding: 0.6rem 0.75rem; border-radius: 10px;
  border: 1px solid var(--border); background: #0e1120; color: var(--ink); font: inherit;
}
.field:focus { outline: 2px solid var(--accent); outline-offset: 1px; }
.items, .features, .choices { list-style: none; padding: 0; margin: 1rem 0 0; }
.items li, .features li { border-top: 1px solid var(--border); padding: 0.5rem 0; color: var(--muted); }
.items li:first-child, .features li:first-child { border-top: 0; }
.output { margin: 1rem 0 0; color: var(--accent); font-variant-numeric: tabular-nums; }
`;

const TEMPLATE_CSS = {
  todo: `.items li { display: flex; align-items: center; gap: 0.6rem; color: var(--ink); }
.items li.done { color: var(--muted); text-decoration: line-through; }
.items button { background: none; border: 0; color: var(--bad); cursor: pointer; font-size: 0.85rem; }`,
  quiz: `.choices { display: grid; gap: 0.6rem; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
.choices button { text-align: left; background: #0e1120; color: var(--ink); border: 1px solid var(--border); }
.choices button:hover { border-color: var(--accent); }
.choices button.correct { border-color: var(--good); color: var(--good); }
.choices button.wrong { border-color: var(--bad); color: var(--bad); }`,
  dashboard: `.stats { display: grid; gap: 0.75rem; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); margin-bottom: 1rem; }
.stat { background: #0e1120; border: 1px solid var(--border); border-radius: 12px; padding: 0.9rem; }
.stat strong { display: block; font-size: 1.6rem; font-variant-numeric: tabular-nums; }
.stat span { color: var(--muted); font-size: 0.8rem; }
table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
th, td { text-align: left; padding: 0.5rem 0; border-top: 1px solid var(--border); }
th { color: var(--muted); font-weight: 600; }`,
  landing: ``,
};

function templateMarkup(template, title, tagline) {
  const head = `<header class="hero">
      <span class="badge">Built by the agent swarm</span>
      <h1>${title}</h1>
      <p class="tagline">${tagline}</p>
    </header>`;

  if (template === "todo") {
    return `${head}
    <section class="card">
      <h2>Items</h2>
      <div class="row">
        <input id="new-item" class="field" placeholder="What needs doing?" />
        <button id="add" class="btn" type="button">Add</button>
      </div>
      <ul id="items" class="items"></ul>
      <p id="output" class="output">Nothing yet.</p>
    </section>`;
  }

  if (template === "quiz") {
    return `${head}
    <section class="card">
      <h2 id="question">Loading…</h2>
      <div id="choices" class="choices"></div>
      <p id="output" class="output">Score: 0 / 0</p>
    </section>`;
  }

  if (template === "dashboard") {
    return `${head}
    <section class="card">
      <h2>Overview</h2>
      <div id="stats" class="stats"></div>
      <table>
        <thead><tr><th>Item</th><th>Value</th></tr></thead>
        <tbody id="rows"></tbody>
      </table>
      <p id="output" class="output">Ready.</p>
    </section>`;
  }

  return `${head}
    <section class="card">
      <h2>Try it</h2>
      <p>Each click records an interaction, so you can see the page is live.</p>
      <button id="action" class="btn" type="button">Add an item</button>
      <ul id="items" class="items"></ul>
      <p id="output" class="output">Ready.</p>
    </section>
    <section class="card">
      <h2>What was generated</h2>
      <ul id="features" class="features"></ul>
    </section>`;
}

const TEMPLATE_JS = {
  todo: `// Generated by the CodeForge agent swarm — todo list.
const input = document.getElementById("new-item");
const add = document.getElementById("add");
const list = document.getElementById("items");
const output = document.getElementById("output");

let items = [];

function addItem(text) {
  const value = String(text || "").trim();
  if (!value) return items;
  items = items.concat({ id: Date.now() + items.length, text: value, done: false });
  return items;
}

function toggleItem(list, id) {
  return list.map((item) => (item.id === id ? { ...item, done: !item.done } : item));
}

function removeItem(list, id) {
  return list.filter((item) => item.id !== id);
}

function summary(list) {
  const left = list.filter((item) => !item.done).length;
  if (list.length === 0) return "Nothing yet.";
  return left === 0 ? "All done!" : left + " of " + list.length + " left";
}

function render() {
  if (!list) return;
  list.innerHTML = items
    .map(
      (item) =>
        '<li class="' + (item.done ? "done" : "") + '" data-id="' + item.id + '">' +
        '<span class="toggle" style="cursor:pointer">' + (item.done ? "✓" : "○") + "</span>" +
        "<span>" + item.text.replace(/</g, "&lt;") + "</span>" +
        '<button class="remove" type="button">remove</button></li>'
    )
    .join("");
  output.textContent = summary(items);
  localStorage.setItem("todo-items", JSON.stringify(items));
}

try {
  items = JSON.parse(localStorage.getItem("todo-items") || "[]");
} catch (error) {
  items = [];
}

add?.addEventListener("click", () => {
  addItem(input.value);
  input.value = "";
  render();
});

input?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    addItem(input.value);
    input.value = "";
    render();
  }
});

list?.addEventListener("click", (event) => {
  const row = event.target.closest("li");
  if (!row) return;
  const id = Number(row.dataset.id);
  if (event.target.classList.contains("remove")) items = removeItem(items, id);
  else items = toggleItem(items, id);
  render();
});

render();
`,
  quiz: `// Generated by the CodeForge agent swarm — quiz.
const QUESTIONS = [
  { q: "Which hook stores local component state?", a: ["useState", "useFetch", "useRouter"], correct: 0 },
  { q: "What does CSS grid-template-columns control?", a: ["Column sizing", "Font weight", "Z-index"], correct: 0 },
  { q: "Which HTTP status means 'not found'?", a: ["200", "404", "500"], correct: 1 },
];

const questionEl = document.getElementById("question");
const choicesEl = document.getElementById("choices");
const output = document.getElementById("output");

let index = 0;
let score = 0;

function scoreLabel(score, answered) {
  return "Score: " + score + " / " + answered;
}

function render() {
  const current = QUESTIONS[index];
  if (!current) {
    questionEl.textContent = "Finished — " + scoreLabel(score, QUESTIONS.length);
    choicesEl.innerHTML = "";
    return;
  }
  questionEl.textContent = current.q;
  choicesEl.innerHTML = current.a
    .map((answer, i) => '<button class="btn" type="button" data-index="' + i + '">' + answer + "</button>")
    .join("");
  output.textContent = scoreLabel(score, index);
}

choicesEl?.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const choice = Number(button.dataset.index);
  const current = QUESTIONS[index];
  if (choice === current.correct) {
    score += 1;
    button.classList.add("correct");
  } else {
    button.classList.add("wrong");
    const right = choicesEl.querySelector('[data-index="' + current.correct + '"]');
    right?.classList.add("correct");
  }
  index += 1;
  setTimeout(render, 550);
});

render();
`,
  dashboard: `// Generated by the CodeForge agent swarm — dashboard.
const SAMPLE = [
  { label: "Signups", value: 128 },
  { label: "Active users", value: 74 },
  { label: "Revenue", value: 4120 },
  { label: "Churn", value: 3 },
];

const statsEl = document.getElementById("stats");
const rowsEl = document.getElementById("rows");
const output = document.getElementById("output");

function total(rows) {
  return rows.reduce((sum, row) => sum + row.value, 0);
}

function formatValue(value) {
  return value >= 1000 ? "$" + value.toLocaleString() : String(value);
}

function render(rows) {
  if (!statsEl) return;
  statsEl.innerHTML = rows
    .map((row) => '<div class="stat"><strong>' + formatValue(row.value) + "</strong><span>" + row.label + "</span></div>")
    .join("");
  rowsEl.innerHTML = rows
    .map((row) => "<tr><td>" + row.label + "</td><td>" + formatValue(row.value) + "</td></tr>")
    .join("");
  output.textContent = "Total across " + rows.length + " metrics: " + total(rows);
}

render(SAMPLE);
`,
  landing: `// Generated by the CodeForge agent swarm.
const FEATURES = [
  "Static index.html rendered straight from the project files",
  "Stylesheet injected into the live preview",
  "Vanilla JS wiring with no dependencies",
  "Interactive state that survives re-renders",
];

const items = document.getElementById("items");
const output = document.getElementById("output");
const action = document.getElementById("action");
const features = document.getElementById("features");

let count = 0;

function label(count) {
  return count === 0 ? "Ready." : count + " item" + (count === 1 ? "" : "s") + " added.";
}

function render() {
  if (items) {
    items.innerHTML = Array.from({ length: count }, (_, i) => "<li>Item " + (i + 1) + "</li>").join("");
  }
  if (output) output.textContent = label(count);
}

if (features) {
  features.innerHTML = FEATURES.map((f) => "<li>" + f + "</li>").join("");
}

action?.addEventListener("click", () => {
  count += 1;
  render();
});

render();
`,
};

const TEMPLATE_TESTS = {
  todo: `const assert = require("node:assert");

function addItem(list, text) {
  return String(text || "").trim() ? list.concat({ text: String(text).trim(), done: false }) : list;
}

function summary(list) {
  const left = list.filter((item) => !item.done).length;
  if (list.length === 0) return "Nothing yet.";
  return left === 0 ? "All done!" : left + " of " + list.length + " left";
}

assert.strictEqual(addItem([], "  ").length, 0);
assert.strictEqual(addItem([], "milk").length, 1);
assert.strictEqual(summary([]), "Nothing yet.");
assert.strictEqual(summary([{ done: true }]), "All done!");
assert.strictEqual(summary([{ done: false }, { done: true }]), "1 of 2 left");

console.log("app tests passed");
`,
  quiz: `const assert = require("node:assert");

function scoreLabel(score, answered) {
  return "Score: " + score + " / " + answered;
}

assert.strictEqual(scoreLabel(0, 0), "Score: 0 / 0");
assert.strictEqual(scoreLabel(2, 3), "Score: 2 / 3");
assert.strictEqual(scoreLabel(3, 3), "Score: 3 / 3");

console.log("app tests passed");
`,
  dashboard: `const assert = require("node:assert");

function total(rows) {
  return rows.reduce((sum, row) => sum + row.value, 0);
}

function formatValue(value) {
  return value >= 1000 ? "$" + value.toLocaleString() : String(value);
}

assert.strictEqual(total([]), 0);
assert.strictEqual(total([{ value: 2 }, { value: 3 }]), 5);
assert.strictEqual(formatValue(42), "42");
assert.strictEqual(formatValue(1200), "$1,200");

console.log("app tests passed");
`,
  landing: `const assert = require("node:assert");

function label(count) {
  return count === 0 ? "Ready." : count + " item" + (count === 1 ? "" : "s") + " added.";
}

assert.strictEqual(label(0), "Ready.");
assert.strictEqual(label(1), "1 item added.");
assert.strictEqual(label(3), "3 items added.");

console.log("app tests passed");
`,
};

function indexHtml(prompt) {
  const title = escapeHtml(appTitle(prompt));
  const template = pickTemplate(briefOf(prompt));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
</head>
<body>
  <main class="app">
    ${templateMarkup(template, title, escapeHtml(summaryOf(prompt)))}
  </main>
</body>
</html>
`;
}

function stylesCss(prompt) {
  const template = pickTemplate(briefOf(prompt));
  return `${BASE_CSS}\n${TEMPLATE_CSS[template]}\n`;
}

function appJs(prompt) {
  return TEMPLATE_JS[pickTemplate(briefOf(prompt))];
}

function testsJs(prompt) {
  return TEMPLATE_TESTS[pickTemplate(briefOf(prompt))];
}

function readme(prompt) {
  const title = appTitle(prompt);
  return `# ${title}

Generated by the CodeForge agent swarm inside the sandbox.

## What the prompt asked for

${summaryOf(prompt)}

## Files

| File | Purpose |
| --- | --- |
| \`index.html\` | Page markup and content |
| \`styles.css\` | Theme, layout and components |
| \`app.js\` | Interactive behaviour |
| \`tests/app.test.js\` | Plain-assertion tests |

## Running it

The IDE preview injects the stylesheet and script into \`index.html\`, so there is
no build step. To run the tests, open the terminal and run
\`node tests/app.test.js\`.
`;
}

/** Picks the files an agent should write for its task description. */
function planFiles(prompt) {
  const p = String(prompt || "");
  if (/readme|documentation|project structure|architecture/i.test(p)) {
    return [
      { path: "README.md", content: readme(prompt), language: "markdown" },
    ];
  }
  if (/index\.html|markup|html/i.test(p)) {
    return [
      { path: "index.html", content: indexHtml(prompt), language: "html" },
    ];
  }
  if (/styles\.css|stylesheet|css/i.test(p)) {
    return [
      { path: "styles.css", content: stylesCss(prompt), language: "css" },
    ];
  }
  if (/app\.js|script|logic|behavio/i.test(p)) {
    return [{ path: "app.js", content: appJs(prompt), language: "javascript" }];
  }
  if (/test/i.test(p)) {
    return [
      {
        path: "tests/app.test.js",
        content: testsJs(prompt),
        language: "javascript",
      },
    ];
  }
  return [
    { path: "index.html", content: indexHtml(prompt), language: "html" },
    { path: "styles.css", content: stylesCss(prompt), language: "css" },
    { path: "app.js", content: appJs(prompt), language: "javascript" },
  ];
}

// ─── Tool-calling completion (agent loop) ───────────────────────

export function localToolCompletion({ messages, tools }) {
  const toolNames = new Set(
    (tools || []).map(t => t?.function?.name).filter(Boolean),
  );
  const assistantTurns = messages.filter(m => m.role === "assistant").length;
  const userMessage =
    [...messages].reverse().find(m => m.role === "user")?.content || "";
  const toolResults = messages.filter(m => m.role === "tool");
  const createdCount = toolResults.filter(m =>
    String(m.content || "").startsWith("Created file:"),
  ).length;

  const finish = (toolCalls, content = null) => ({
    content,
    toolCalls,
    inputTokens: messagesTokens(messages),
    outputTokens:
      toolCalls.length * 60 + (content ? estimateTokens(content) : 0),
    finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
  });

  const taskDone = toolResults.some(m =>
    String(m.content || "").startsWith("Task completed"),
  );
  if (taskDone || assistantTurns > 0) {
    if (toolNames.has("complete_task")) {
      return finish([
        toolCall("complete_task", {
          summary: `Finished locally: wrote ${createdCount} file(s).`,
          files_created: createdCount,
          files_modified: 0,
        }),
      ]);
    }
    return finish([], `Finished locally: wrote ${createdCount} file(s).`);
  }

  // Orchestrator: fan the work out across a small agent swarm.
  if (toolNames.has("spawn_agent")) {
    const brief = `PROJECT BRIEF: ${briefOf(userMessage)}`;
    const swarm = [
      {
        role: "architect",
        title: "Project structure",
        description: `${brief}\n\nYour task: write README.md documenting the file layout and how to run it.`,
        model: "deepseek-v3.2",
      },
      {
        role: "coder",
        title: "Build index.html",
        description: `${brief}\n\nYour task: write index.html with a hero header, an interactive section with a button and a features list.`,
        model: "deepseek-v3.2",
      },
      {
        role: "coder",
        title: "Build styles.css",
        description: `${brief}\n\nYour task: write styles.css with a dark theme, responsive cards, buttons and lists.`,
        model: "kimi-k2.6",
      },
      {
        role: "coder",
        title: "Build app.js",
        description: `${brief}\n\nYour task: write app.js rendering the features list and wiring the interactive button with plain JavaScript.`,
        model: "kimi-k2.6",
      },
      {
        role: "tester",
        title: "Add tests",
        description: `${brief}\n\nYour task: write tests/app.test.js with plain node assertions covering the rendering helpers.`,
        model: "kimi-k2.6",
      },
    ];

    const calls = swarm.map(child => toolCall("spawn_agent", child));
    if (toolNames.has("send_message")) {
      calls.push(
        toolCall("send_message", {
          type: "context",
          content: `Swarm plan: ${swarm.map(c => `${c.title} (${c.role})`).join(", ")}.`,
        }),
      );
    }
    return finish(calls);
  }

  // Worker agent: write the files its task describes.
  const calls = planFiles(userMessage).map(file =>
    toolCall("create_file", file),
  );
  return finish(calls);
}

// ─── Plain-text completion (chat, debate, forensic, suggestions) ─

function localSuggestions(files) {
  const list = Array.isArray(files) ? files : [];
  const first = list[0]?.path || "index.html";
  return JSON.stringify([
    {
      title: "Add input validation",
      description:
        "Guard the interactive form against empty and oversized values.",
      category: "fix",
      priority: "high",
      prompt: `Add input validation to ${first} and the matching script, with inline error messages.`,
    },
    {
      title: "Persist state between reloads",
      description:
        "Store the user's items in localStorage so a refresh keeps them.",
      category: "feature",
      priority: "medium",
      prompt: `Persist the app state in localStorage in app.js and restore it on load.`,
    },
    {
      title: "Improve keyboard accessibility",
      description: "Add focus styles, aria labels and a skip link.",
      category: "style",
      priority: "medium",
      prompt: `Improve accessibility in index.html: focus-visible styles, aria-labels and a skip link.`,
    },
    {
      title: "Split the stylesheet into tokens",
      description: "Move the palette into CSS custom properties for theming.",
      category: "style",
      priority: "low",
      prompt: `Refactor styles.css to use design tokens as CSS custom properties.`,
    },
    {
      title: "Add a smoke test",
      description: "Cover the main render path with a small assertion test.",
      category: "feature",
      priority: "low",
      prompt: `Add tests/app.test.js covering the render helpers in app.js.`,
    },
  ]);
}

export function localText({ system = "", user = "" } = {}) {
  // Callers put the role in the system message and the task in the user
  // message (or vice versa), so match against both.
  const s = `${system}\n${user}`;

  if (/moderator/i.test(s) && /verdict/i.test(s)) {
    return JSON.stringify({
      verdict: "REFINE",
      reasoning:
        "The change is worth doing, but it should land with a test and a rollback path before it is applied automatically.",
      confidence: 0.72,
      refinements: [
        "Add a regression test for the changed behaviour",
        "Keep the previous behaviour behind a single, revertible commit",
      ],
    });
  }

  // The opponent's prompt quotes the proponent, so exclude it here.
  if (/proponent/i.test(s) && !/opponent/i.test(s)) {
    return "This change removes duplicated code and makes the failure path explicit, which shortens debugging time and keeps the surface area small. The risk is contained because the change is local and covered by the existing preview.";
  }

  if (/opponent/i.test(s)) {
    return "The main risk is that the refactor touches shared code without a test that pins the current behaviour, so a subtle regression could ship unnoticed. It also adds a second code path to maintain unless the old one is deleted.";
  }

  if (/rootCause/i.test(s)) {
    return JSON.stringify({
      rootCause:
        "The generated script references an element that is not present in the markup, so the handler throws on load.",
      confidence: 0.66,
      affectedFiles: ["app.js", "index.html"],
      category: "runtime_error",
      severity: "medium",
      traceBack: [
        "app.js: querySelector returned null",
        "addEventListener called on null",
      ],
      suggestedCommands: ["node tests/app.test.js"],
      preventionTips: [
        "Guard optional DOM lookups before wiring listeners",
        "Assert the expected markup in a smoke test",
      ],
    });
  }

  if (/wins/i.test(s) && /keyLearning/i.test(s)) {
    return JSON.stringify({
      wins: [
        "Agents created the files in parallel",
        "Build finished without errors",
      ],
      issues: ["Generated files were written in a single pass"],
      keyLearning:
        "Naming the exact target file in each sub-task keeps the swarm from colliding.",
      patterns: ["One file per agent", "Tester runs after the coders"],
      avoidNext: ["Vague sub-task descriptions"],
    });
  }

  if (/json array of suggestions/i.test(s)) {
    return localSuggestions([]);
  }

  const ask = String(user).replace(/\s+/g, " ").trim();
  return `Local sandbox model: no hosted model key is configured, so this reply is generated on-device. I can still run the agent swarm — ask me to build something (for example "build a todo app with localStorage") and the agents will write the files. You asked: "${ask.slice(0, 200)}"`;
}

export const isLocalMode = (endpoint, apiKey) => !endpoint || !apiKey;
