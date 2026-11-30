# Upgrade inventory

This file tracks the feature upgrades that were added to CodeForge and how far each one actually goes. It replaces the earlier step-by-step wiring instructions, which are now stale: the components described there are already mounted in the IDE.

**Status legend**

| Status | Meaning |
| --- | --- |
| **Working** | UI, backend, and data path all exist and are exercised |
| **Partial** | Real path, but depends on an external key/service or covers only part of the promise |
| **Prototype** | UI ships with hardcoded content; it generates prompts rather than calling a dedicated service |
| **Scaffold** | Records state or simulates a flow; no real external effect |
| **Unwired** | Component exists but nothing renders it |
| **Broken** | Calls a backend function that does not exist |

## Original upgrade list

| # | Upgrade | Where | Status | Notes |
| --- | --- | --- | --- | --- |
| 1 | Real terminal | `ide/RealTerminal.tsx`, `terminal.ts`, `runtime/local-shell.js` | Working | E2B cloud sandbox when `E2B_API_KEY` is set; otherwise runs in `/tmp/codeforge-sandbox/<project>` |
| 2 | Screenshot → code | `ide/ScreenshotToCode.tsx`, `vision.ts` | Partial | Needs `OPENAI_API_KEY` or Azure vision; without it the action returns a configuration error |
| 3 | Shareable preview | `ide/ShareablePreview.tsx`, `previews.ts`, `http.ts` | Partial | Backend serves `/preview/<token>` with expiry, password hash field, and a view counter; the UI copies a `preview.codeforge.dev` URL that is not hosted |
| 4 | Mobile builder | `ide/MobileBuilder.tsx` + mobile tabs in `IDEPage` | Partial | Responsive IDE shell and reduced builder; not a separate native app |
| 5 | One-click templates | `ide/OneClickTemplates.tsx`, `ide/TemplateMarketplace.tsx` | Prototype | Templates are hardcoded strings; no template backend or versioning |
| 6 | Agent memory + adaptive prompts | `engine.getRelevantMemories`, `ide/AllUpgrades…` (`AdaptivePromptLibrary`), `intelligence.ts` | Working | Memories are persisted per project and injected into the agent prompt |
| 7 | Rollback timeline | `ide/AllUpgrades…` (`RollbackTimeline`) | Broken | Calls `projects.rollbackToMission` and `projects.createSnapshot`, which are not implemented; `projectSnapshots` has no writer |
| 8 | Agent personality | `ide/AllUpgrades…` (`AgentPersonality`), `engine.setUserPersonality` | Working | Stored per user, read by the engine on each mission; also cached in `localStorage` |
| 9 | Ecosystem publish | `ide/AllUpgrades…` (`EcosystemPublish`), `projects.recordEcosystemPublish` | Scaffold | Writes an `ecosystemPublishes` row; does not publish to any other app |
| 10 | Memory injection into prompts | `engine.getRelevantMemories` | Working | Top memories are added to the system prompt |

## IDE productivity

| Feature | Where | Status | Notes |
| --- | --- | --- | --- |
| Voice input | `ide/VoiceInput.tsx`, `ide/VoiceToApp.tsx` | Working | Web Speech API; browser support varies |
| One-click deploy | `ide/DeployPanel.tsx` | Partial | ZIP export works; GitHub Pages needs manual enablement; Netlify/Vercel are ZIP handoffs |
| Collaboration mode | `ide/CollabHub.tsx`, `collabMessages.ts` | Scaffold | Presence list and project chat; no multiplayer editing |
| GitHub sync | `ide/GitPanel.tsx`, `ide/BranchManager.tsx`, `github.ts` | Partial | List repos, import files, commit a file, create branches and pull requests with a user token; no pull or webhooks |
| Cost dashboard | `ide/CostDashboard.tsx`, `costEntries.ts` | Working | Per-project and global cost/token views |
| Command palette | `ide/CommandPalette.tsx` | Working | `Ctrl/Cmd+K` navigation and AI actions |
| Keyboard shortcuts | `ide/KeyboardShortcuts.tsx` | Working | Shortcut reference and bindings |
| Environment manager | `ide/EnvManager.tsx` | Partial | Stores variables as a `.env` project file in plain text; not a secret manager |
| Workspace search | `ide/SearchPanel.tsx` | Working | Regex, case sensitivity, replace |
| AI code review | `ide/AIReviewPanel.tsx`, `ide/CodeCritic.tsx` | Partial | Prompt-driven review; no diff-aware engine |
| Natural-language tests | `ide/TestGenerator.tsx` | Partial | Generates test code through the chat/agent, does not execute it |
| Performance / a11y / SEO analysis | `ide/PerfMonitor.tsx`, `ide/PerformanceProfiler.tsx` | Partial | Static heuristics over project files plus AI suggestions |
| API tester | `ide/APITester.tsx` | Working | Client-side `fetch`; subject to browser CORS rules |
| Dependency scanner | `ide/DependencyScanner.tsx` | Partial | Parses `package.json`; size/security estimates are heuristic |
| Theme engine | `ide/ThemeEngine.tsx`, `ide/ThemeSelector.tsx` | Working | IDE themes applied with CSS variables |
| Snippet manager | `ide/SnippetManager.tsx` | Prototype | Ships with built-in snippets; user snippets are local |
| Prompt library / marketplace | `ide/PromptLibrary.tsx`, `ide/PromptMarketplace.tsx` | Prototype | Curated hardcoded prompts; no marketplace backend |
| Activity log / notifications | `ide/ActivityLog.tsx`, `ide/NotificationCenter.tsx` | Working | Reads mission/tool activity; notifications are in-app only |

## Agent intelligence

| Feature | Where | Status | Notes |
| --- | --- | --- | --- |
| Agent debate | `ide/AgentDebatePanel.tsx`, `debate.ts` | Partial | The panel visualizes `agentMessages`; `debate.runDebate` is implemented but not invoked from the UI |
| Forensic analysis | `forensic.ts` | Partial | `forensic.analyzeError` is implemented and stores reports; no UI calls it yet |
| Prompt evolution | `promptEvolver.ts` | Working | Invoked from chat (prompt enhancement plus a scheduled retrospective); no-ops without a model |
| Canary deploy | `canaryDeploy.ts` | Scaffold | Tracks stages and can probe a target URL, but is not connected to a deploy pipeline |
| Agent trainer | `ide/AgentTrainer.tsx` | Partial | Surfaces past agent runs; personality changes persist, training data does not |
| Mission replay | `ide/MissionReplay.tsx` | Working | Replays persisted thoughts and tool calls |
| Context window | `ide/ContextWindow.tsx` | Working | Shows the files/context the agent is working with |
| Architecture advisor | `ide/ArchitectureAdvisor.tsx` | Partial | Prompt-driven analysis of the project |

## Not wired

These components exist in `src/components/ide/` but are not rendered anywhere:

| Component | Intended feature |
| --- | --- |
| `DiffViewer.tsx` | Side-by-side diffs |
| `InlineComplete.tsx` | Copilot-style ghost-text autocomplete |
| `OutlineView.tsx` | Symbol outline for the current file |
| `SplitEditor.tsx` | Multiple editors side by side |

Wiring them is UI work; each needs the corresponding state and actions in `IDEPage`.

## What still needs real backend work

1. **Rollback/snapshots** — implement `projects.createSnapshot` and `projects.rollbackToMission`, and write `projectSnapshots`.
2. **Template and prompt marketplace** — add tables, publishing, and install flows instead of hardcoded arrays.
3. **Collaboration** — real-time presence and multiplayer editing (the current hub is chat-only).
4. **Canary deploy** — connect stages to an actual hosting API.
5. **Ecosystem publish** — define what a cross-app publish means before keeping the button.
6. **Agent execution tools** — `run_command`, install, build, and test, backed by a real sandbox.

See the roadmap in [README.md](./README.md#roadmap) for the recommended order.
