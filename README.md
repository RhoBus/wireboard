<p align="center">
  <img src="icon.svg" alt="WireBoard icon" width="480" height="128">
</p>

<h1 align="center">WireBoard</h1>

<p align="center">
  <strong>A node canvas for your codebase.</strong><br>
  See one class and its neighborhood, watch Claude work on it live, and keep your token budget untouched.
</p>

<p align="center">
  <a href="https://github.com/rhobus/wireboard/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/rhobus/wireboard/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/rhobus/wireboard/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/rhobus/wireboard?display_name=tag&sort=semver"></a>
  <a href="https://github.com/rhobus/wireboard/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/rhobus/wireboard/total"></a>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/github/license/rhobus/wireboard"></a>
  <a href="https://github.com/rhobus/wireboard/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/rhobus/wireboard"></a>
  <br>
  <img alt="Node 18+" src="https://img.shields.io/badge/node-%E2%89%A5%2018-339933?logo=node.js&logoColor=white">
  <img alt="Claude Code plugin" src="https://img.shields.io/badge/Claude%20Code-plugin-D97757">
  <img alt="MCP server" src="https://img.shields.io/badge/MCP-server-7C3AED">
  <img alt="Live tracking costs 0 tokens" src="https://img.shields.io/badge/live%20tracking-0%20tokens-4ade80">
  <img alt="Parsing with tree-sitter" src="https://img.shields.io/badge/parsing-tree--sitter-38bdf8">
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen"></a>
</p>

WireBoard is a node canvas in the spirit of Unreal Engine Blueprints. It shows **one class and its neighborhood at a time** (an ego-graph), lights up whatever file Claude is reading or editing **without spending a single token**, and lets you talk to your Claude Code sessions without leaving the map.

<p align="center">
  <img src="assets/wireboard.svg" alt="WireBoard banner" width="100%">
</p>

By [RhoBus](https://github.com/rhobus) · Apache-2.0

- **Passive mode (0 tokens):** a local, lazy tree-sitter parser + file watcher builds the graph; Claude Code `PostToolUse` hooks ping a local endpoint so the canvas shows `Agent Editing` / `Active Focus` live. None of it passes through the model's context.
- **Active mode (on demand):** an MCP server with exactly three tools and a 22-line skill.
- **Claude Sessions drawer:** resume sessions from `~/.claude/projects/`, send prompts, watch tool calls light up nodes.
- **IDE bridge:** double-click a node to open the file at the class line in IntelliJ / Android Studio / VS Code / Cursor.

> Honest accounting: tracking, parsing, hooks and rendering cost 0 tokens. The three MCP tool definitions add a small fixed context cost while the plugin is enabled; the skill body only loads when you ask for an architectural explanation. Prompts you send from the Sessions drawer are normal Claude usage.

## Installation

### Requirements

| | |
|---|---|
| **Node.js ≥ 18** | runs the local server (`node --version`) |
| **A browser** | the canvas is a local web page |
| **Claude Code** or **Claude Desktop** | optional: only needed for the plugin / extension; the standalone mode needs neither |
| **Git** | optional: powers "Recently changed in Git" on the start screen |
| **IDE command-line launcher** | optional: for double-click-to-open (`code`, `cursor`, `idea`, `studio`) |

Nothing is compiled on your machine: the server, the tree-sitter grammars and the UI ship prebuilt.

### Option A: Claude Code plugin (recommended)

```text
/plugin marketplace add rhobus/wireboard
/plugin install wireboard@wireboard
```

Restart Claude Code if it asks you to, then say *"open the WireBoard canvas"*. Hooks are registered automatically, so from then on every file Claude reads or edits lights up on the canvas.

```text
/plugin marketplace update wireboard      # pick up new versions
/plugin uninstall wireboard@wireboard
```

The marketplace tracks the default branch, which always contains a freshly built `dist/`. Tagged releases (below) are for pinned and offline installs.

### Option B: Claude Desktop extension

1. Download `wireboard-<version>.dxt` from the [latest release](https://github.com/rhobus/wireboard/releases/latest).
2. Open it with Claude Desktop (or drag it into *Settings → Extensions*).
3. Choose the project folder to analyze.

Hooks are a Claude Code feature, so live focus from hooks is not available in Claude Desktop. Search, the canvas and the three MCP tools work.

### Option C: Pinned or offline plugin bundle

Download `wireboard-<version>-plugin.zip` from a [release](https://github.com/rhobus/wireboard/releases), unzip it to a folder, then:

```text
/plugin marketplace add /path/to/that/folder
/plugin install wireboard@wireboard
```

### Option D: Standalone (no Claude required)

```bash
# from a release: wireboard-<version>-standalone.zip, or from a clone
git clone https://github.com/rhobus/wireboard && cd wireboard
node dist/server.mjs /path/to/your/project --open
```

### Verify what you downloaded

Every release publishes `SHA256SUMS.txt` and a signed build-provenance attestation:

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
gh attestation verify wireboard-<version>.dxt --repo rhobus/wireboard
```

The release workflow also refuses to publish unless the committed `dist/` is byte-identical to a clean build of the tagged source.

### First run

1. Open the canvas (ask Claude, or visit the URL the server prints; default <http://127.0.0.1:4317>).
2. Search for a class, or pick one of the recently changed files. Nothing is parsed until you do.
3. Double-click a node to open it in your IDE; open **Claude Sessions** to chat from the map.
4. Optional: add a [`wireboard.config.json`](#wireboardconfigjson-optional-at-the-analyzed-repo-root) to tune roles, ignores and extensions.

### Troubleshooting

| Symptom | Fix |
|---|---|
| Canvas stuck on "Connecting…" | The server picks the next free port if `4317` is busy; the active port is in `~/.wireboard/runtime.json`. Check `curl http://127.0.0.1:4317/api/health`. |
| Nothing lights up while Claude works | The plugin must be enabled in Claude Code (hooks come with it). Hooks find the right port through `~/.wireboard/runtime.json`. |
| "No supported IDE detected" | Set `WIREBOARD_IDE` (`idea`, `studio`, `code`, `cursor`) and make sure the IDE's command-line launcher is on `PATH`. |
| Start screen shows no recent files | The project is not a Git repository or nothing changed recently. Use the search box. |
| Sessions drawer: "Claude CLI not found" | Install Claude Code or set `WIREBOARD_CLAUDE_BIN`. |
| A language is not parsed precisely | Unlisted extensions use the generic fallback; add them under `extensions` in `wireboard.config.json`. |

## What you see

**Start screen.** WireBoard never draws the whole project. With nothing focused it shows a search box and the 5 most recently changed files in Git that contain classes. Pick one, or edit a file with Claude, and the canvas shows its **ego-graph**: **Upstream Depth 1** and **Downstream Depth 2** by default (both adjustable). **Home** returns to the start screen.

**Orientation (Blender style).** Data flows left to right: providers on the left, consumers on the right. *Downstream* = what a node depends on (to its left); *Upstream* = what depends on it (to its right). Every boundary ends in a cable fading into `… N more`; click it to expand that side.

**One input port per dependency.** Each constructor parameter, struct field or injected property that resolves to another node is a row with its own input handle (`in-<name>`), e.g. `userRepo: IUserRepository`. Cables leave from a single output on the right (`out-source`) and land on the exact port they satisfy, so cables never pile up on one point. Contracts (`implements`, `extends`, `provides`) enter the header pin.

**Methods are collapsed.** Cards show `▶ N methods`; clicking loads the signatures on demand (they are never sent with the graph) and the card re-flows in the layout. Data types such as `User` only appear as text inside those signatures.

**What is a node.** Interfaces, implementations, data sources, use cases, services, DI modules, and UI screens / entry points. Several declarations in one file are separate nodes with their exact line. Excluded on purpose:

- passive data types with no behavior and no calls into the project (DTO, entity, model, `UiState`, enum, data class, struct of fields);
- test files, `node_modules`, `build`, `dist`, `.gradle`, `.git` and similar, plus anything in your `ignore` globs;
- external library/SDK types: only declarations found in your project can become nodes.

UI is never discarded: `*Screen`/`*View`/`*Page`/`*Activity`/`*Fragment`, JSX/TSX components, Vue/Svelte components, SwiftUI `View`s and top-level `@Composable` functions are nodes.

**DI wiring is off by default.** `DI_MODULE` nodes and their purple cables stay hidden; turn on **Show DI Wiring** to see them. Choosing a DI module as the focus turns it on automatically.

### Roles come from topology and behavior, not file names

| Color | Role | Decided by |
|---|---|---|
| 🔵 | `INTERFACE` | interface / trait / protocol / abstract class, or any type other units implement or extend |
| 🟠 | `DATASOURCE` | the file imports external I/O: HTTP clients, SQL drivers, ORMs, `fs`, Firebase, cloud SDKs… (any file name) |
| 🟣 | `DI_MODULE` | explicit bindings (`@Module`, `@Provides`, `@Binds`, Koin/`module {}` DSLs) or a *composition root*: instantiates ≥ 3 distinct concrete project classes and wires them |
| 🟥 `#F43F5E` | `UI_SCREEN` / `ENTRYPOINT` | nobody in the project imports it, and it exposes a visual component (UI) or a controller / route / `main` (entry point). Its constructor/function parameters become `uses` / `observes` cables to ViewModels, UseCases, Services |
| 🟢 | `IMPLEMENTATION` | implements or extends a project contract |
| 🟡 | `USE_CASE` / `SERVICE` | logic that orchestrates contracts (ViewModel, Controller, Presenter, Bloc, use cases…). Reusable child UI components that something imports fall here |
| ⚪ / cyan | `EXTERNAL_SERVICE` / `WEBHOOK` | drawn by the agent |

Re-exports (`index.ts`, `mod.rs`, `__init__.py`) are transparent, Kotlin `expect`/`actual` pairs link as contract/implementation, and Go interfaces are matched structurally. Override any decision in `wireboard.config.json`.

| Cable | Style |
|---|---|
| `implements`, `extends` | green, dashed |
| `provides` | purple, dashed |
| `injects` | purple, solid |
| `uses` | orange, solid |
| `observes` (UI → ViewModel/Bloc/Store) | rose, solid |
| `calls` | yellow, solid |
| agent flows | cyan, solid |

| Action | How |
|---|---|
| Pan | Middle mouse drag, or `Space` + left drag; wheel scrolls |
| Zoom | `Ctrl`/`⌘` + wheel, pinch, or the zoom panel (bottom right) |
| Focus another class | Search box + `Enter`, or the start screen |
| Show methods | `▶ N methods` at the bottom of a card |
| Open in IDE | Double-click a node |
| Export | **Export animated SVG** (styles and `@keyframes` embedded; methods stay collapsed) |

## Languages

| Adapter | Languages |
|---|---|
| tree-sitter AST (grammar `.wasm` loaded on first use of that language) | TypeScript, JavaScript, TSX/JSX, Vue and Svelte `<script>`, Python, Java, Kotlin (incl. Compose, Koin), Go, Rust, C#, Swift, PHP |
| `GenericFallbackAdapter` (no grammar needed) | everything else: Ruby, Scala, Dart, Lua, C/C++, Objective-C, Elixir, Zig, Haskell, OCaml, Julia, Groovy, plus any extension you list in the config |

The fallback works from import lines and symbol references (declaration keywords, supertypes, capitalized identifiers). It is less precise than an AST adapter and has no input ports. If an AST adapter throws on a file, that file silently falls back to it.

## Lazy index (`Lazy Index: X/Y files parsed`)

- **Startup lists file paths only.** Nothing is read or parsed.
- A file is parsed (AST) the first time it is **searched and picked**, **focused by a hook**, or **pulled in by an ego-graph expansion**. The result is cached in memory and invalidated only when chokidar reports a change to *that* file (files never parsed are ignored by the watcher).
- The first search or focus also builds a **symbol index**: a text-level scan (declaration names and capitalized identifiers, no AST) of every file. It is what makes search by class name and the "who depends on this?" side possible without parsing the project. It reads file contents once, in chunks, and shows amber in the chip while it runs.
- The chip in the top bar is green when idle and amber while parsing on demand; hover for symbol-index state and heap size.

## `wireboard.config.json` (optional, at the analyzed repo root)

```json
{
  "extensions": [".kts", ".tf"],
  "ignore": ["**/generated/**", "**/*.pb.go"],
  "roles": {
    "**/gateways/**": "DATASOURCE",
    "PaymentFacade": "SERVICE"
  },
  "ioImports": ["^@acme/storage", "^com\\.acme\\.http"],
  "entrypoints": ["src/cli/**"],
  "diThreshold": 3
}
```

| Key | Meaning |
|---|---|
| `extensions` | extra extensions. An array uses the generic adapter; an object maps `".ext": "<adapter id>"` (`typescript`, `python`, `kotlin`, … or `generic`) |
| `ignore` | globs (relative paths) excluded from listing and watching |
| `roles` | glob on the relative path, or an exact unit name, mapped to a role (`INTERFACE`, `IMPLEMENTATION`, `DATASOURCE`, `DI_MODULE`, `USE_CASE`, `SERVICE`, `UI_SCREEN`, `ENTRYPOINT`) |
| `ioImports` | extra regexes that mark an import as external I/O |
| `entrypoints` | globs forced to `ENTRYPOINT` |
| `diThreshold` | distinct concrete classes a unit must instantiate to count as a composition root (default 3) |

Editing the file re-lists the project automatically.

## Claude Sessions

**Claude Sessions** (top bar) opens a right-hand drawer:

- lists recent sessions of the current project from `~/.claude/projects/` (a green dot means active in the last 90 s);
- shows the history of the selected session, and **live activity from sessions running in a terminal** (the transcript file is tailed while the canvas is open);
- sends prompts by running `claude -p --resume <sessionId> --output-format stream-json --verbose` in your project folder. Two deliberate deviations from the bare command: `--verbose` is required by the CLI for `stream-json`, and the prompt is written to **stdin** rather than argv, so quoting and length limits cannot break it;
- streams Claude's text and tool calls into the drawer, and every `Read` / `Edit` / `Write` highlights the matching node. Clicking a file chip centers the canvas on it.

Things to know: headless mode cannot ask for permission, so edits are blocked unless you choose **Auto-accept file edits**. Sending from the drawer while the same session is open in a terminal can interleave turns. Set `WIREBOARD_SESSIONS=0` to disable the feature; `WIREBOARD_CLAUDE_BIN` points to a custom `claude` binary.

## Lifecycle, ports and `~/.wireboard/`

- The server lives and dies with the MCP connection: on `stdin` close/end, `SIGINT` or `SIGTERM` it closes WebSockets, the HTTP server and any running `claude` child, then exits with code 0, so reconnecting `/mcp` never finds an orphan.
- `GET /api/health` identifies a WireBoard instance (`app`, `root`, `pid`, `port`).
- At startup, if a healthy instance already serves **the same project** on the default port (or the port in `runtime.json`), this process runs in **proxy mode** and forwards MCP calls to it instead of failing with `EADDRINUSE`. If the port is held by another project's WireBoard, a dead process, or anything else, it takes the next free port.
- `~/.wireboard/runtime.json` maps each project root to its `port`/`pid`. `scripts/notify-hook.js` reads it (matching the hook's `cwd`) so hooks always reach the right port.

## Configuration

| Env var | Default | Meaning |
|---|---|---|
| `WIREBOARD_ROOT` | `$CLAUDE_PROJECT_DIR` or cwd | Project to scan |
| `WIREBOARD_PORT` | `4317` | Preferred port (fallback: next free) |
| `WIREBOARD_IDE` | auto | Force `idea`, `studio`, `code` or `cursor` |
| `WIREBOARD_SESSIONS` | on | `0` disables the Sessions drawer API |
| `WIREBOARD_CLAUDE_BIN` | `claude` | Claude CLI to run |

JetBrains IDEs need their command-line launcher on `PATH` (*Tools → Create Command-line Launcher*).

## Architecture

```text
Claude Code ──PostToolUse hook──► scripts/notify-hook.js ──(port from ~/.wireboard/runtime.json)──┐
Claude Code ◄──stdio MCP──► server/index.ts  (or proxy → running instance)                        ▼
                              ├─ parser/   tree-sitter adapters + generic fallback ─► graph.ts   Express + WebSocket ──► web-ui (React Flow)
                              ├─ project.ts lazy index · symbols.ts · chokidar · git.ts  ▲
                              ├─ sessions.ts  claude -p stream-json · transcript tail ──┘
                              └─ ide-bridge.ts  /api/open-file ◄── double-click
```

Security: the server binds to `127.0.0.1`, rejects non-loopback `Host`/`Origin` headers (DNS rebinding / CSRF), requires an `x-wireboard` header for the endpoints that run Claude, only opens files inside the project root, and never puts user text on a command line or shell.

## Development

```bash
npm ci
npm run dev                      # server on examples/demo + Vite on :5173
npm run typecheck
npm run build                    # builds dist/ (server bundle, grammars, UI)
node scripts/smoke-test.mjs      # boots the compiled bundle and checks lazy startup, search, MCP, hook, shutdown
```

### Contributing

Pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md); a PR template loads automatically.

**Do not commit `dist/`.** The plugin is installed straight from this repository with no install step, so `dist/` is tracked, but it is generated: after every merge to `main` the **Build dist** workflow rebuilds it and commits it back. A PR that edits `dist/` is rejected by CI, because compiled output cannot be reviewed against the source and this code runs on users' machines. (Maintainers can bypass with the `dist-ok` label.)

### Releasing (maintainers)

```bash
node scripts/bump-version.mjs 0.4.0     # keeps package.json, plugin.json, marketplace.json, manifest.json and the server in sync
git commit -am "release: v0.4.0" && git push
# wait for the "Build dist" workflow on main to finish
git tag v0.4.0 && git push origin v0.4.0
```

The **Release** workflow then checks that every version string matches the tag, rebuilds from a clean `npm ci` and requires the result to be byte-identical to the committed `dist/`, runs the smoke test, and publishes a GitHub Release with the plugin bundle, the `.dxt`, a standalone zip, `SHA256SUMS.txt` and signed build-provenance attestations.

## Known limits

- Roles are heuristics. A reusable UI component that is imported by something is a `SERVICE` (yellow), not `UI_SCREEN`: only roots become coral.
- `… N more` counts come from the text-level symbol index and can include files that turn out to hold only data types.
- Type resolution is by simple name, then imports (including re-exports) and folder; duplicate names across unrelated folders can pick the wrong one.
- The fallback adapter has no input ports; Vue/Svelte components expose children as references, not ports.
- Swift `extension`s, Rust macros and C# partial classes are not merged.
- `dist/grammars` is ~19 MB (11 grammars), committed so the plugin needs no install; only the grammars of languages you actually open are loaded.
- Dragged node positions are kept until **Reset layout** or until you change the focus.

Contributions welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
