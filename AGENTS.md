# AGENTS.md — Codex Subagent Mandatory Rules (PersonaCast)

You are executing a delegated coding task inside the **PersonaCast** repository (`/Users/versior/Desktop/数字人`). Follow every rule below strictly:

1. **NEVER Build or Install Locally**:
   - Do **NOT** run `npm install`, `pnpm install`, `yarn`, `npm run build`, `vite build`, `pip install`, `uv sync`, `poetry install`, or `docker build` on this local macOS machine.
   - All dependency installation, TypeScript/Vite compilation, and Docker image builds happen **exclusively on GitHub Actions**.
2. **NO Redundant or Excessive Tests**:
   - Do **NOT** create unit test suites, mock-heavy test files, or bloated test harnesses unless explicitly instructed for a minimal smoke check.
   - Keep code minimal, clean, production-focused, and free of speculative defensive boilerplate.
3. **Respect Architecture & Security**:
   - Read `DEVELOPMENT.md` and `终极落地方案_全云端多功能数字人直播系统.md` for architecture and protocol contracts before editing.
   - Never hardcode API keys, tokens, or secrets; always load credentials via environment variables (`.env.example` only).
   - Stay strictly within the files and scope assigned in your task prompt.
