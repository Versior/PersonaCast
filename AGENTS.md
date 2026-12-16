# AGENTS.md — Codex Subagent Mandatory Rules (PersonaCast)

You are executing a delegated coding task inside the **PersonaCast** repository (`/Users/versior/Desktop/数字人`). Follow every rule below strictly:

## Production-Grade Delivery & Refactoring Charter

This charter is a top-level mandatory engineering standard. It applies to every task, including small fixes and delegated implementation work.

1. **Deliver production quality by default**:
   - Prioritize correctness, code aesthetics, readability, conceptual consistency, and long-term maintainability.
   - Never shrink scope, skip necessary refactoring, or accept a weaker design because it takes more effort.
2. **Keep boundaries and language exact**:
   - Establish clear module boundaries, accurate names, and natural data flow.
   - Express each domain concept with exactly one canonical name and one canonical schema. Do not introduce parallel names, duplicate models, or mapping layers.
3. **Let architecture determine change scope**:
   - Never optimize for the smallest diff at the cost of accumulating patches, special branches, or contradictory flows.
   - Actively refactor structures that obstruct the target design, rewrite outdated implementations, and delete code they replace.
4. **Keep one runtime reality**:
   - Do not add legacy field aliases, compatibility shims, dual-writes, or deprecated execution paths unless the user explicitly requests them.
   - Never silently delete user data. Destructive data changes require an explicit requirement, a safe migration, or explicit user approval.
5. **Build only what current requirements need**:
   - Do not add speculative abstractions, unused dependencies, pre-emptive extension points, or defensive branches without factual justification.
   - Prefer the smallest complete production design, not the smallest textual patch.

## Mandatory Repository Rules

1. **NEVER Build or Install Locally**:
   - Do **NOT** run `npm install`, `pnpm install`, `yarn`, `npm run build`, `vite build`, `pip install`, `uv sync`, `poetry install`, or `docker build` on this local macOS machine.
   - All dependency installation, TypeScript/Vite compilation, and Docker image builds happen **exclusively on GitHub Actions**.
2. **NO Redundant or Excessive Tests**:
   - Do **NOT** create unit test suites, mock-heavy test files, or bloated test harnesses unless explicitly instructed for a minimal smoke check.
   - Keep code minimal, clean, production-focused, and free of speculative defensive boilerplate.
3. **Respect Architecture & Security**:
   - Read `ARCHITECTURE_CONTRACT.md`, `DEVELOPMENT.md`, and `终极落地方案_全云端多功能数字人直播系统.md` before editing.
   - The sole application runtime is `AppRuntime` in `backend/runtime.py`. Do not reintroduce `DirectorManager`, runtime aliases, or a second orchestration entry point.
   - Keep REST, WebSocket, Python, TypeScript, and documentation schemas synchronized with the canonical contract.
   - Never hardcode API keys, tokens, or secrets. Credentials come from environment variables or the local `config.json`; only `.env.example` may be committed.
   - Stay strictly within the files and scope assigned in your task prompt.
