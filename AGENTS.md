# AGENTS.md — Instructions for AI Coding Agents

## Repository
- **Repo**: `https://github.com/divyasomaiya/printbridge`
- **Active branch**: `feat/print-bridge-mvp-11127241142862166970`
- **Do not** force-push, merge branches, rewrite history, or delete existing files.
- **Do not** modify the external Notion master log (maintained by ChatGPT).

## Mandatory Safety Rules
- **NEVER** touch `SILVERTOUCH-PC` (Windows 7 SP1, ~5 TB company data).
- **PC4** (Windows 10 22H2 x64, 12 GB RAM) is the only authorized Windows agent gateway.
- Never deploy to production (`apps/api/wrangler.toml`) or modify production D1/R2 without explicit owner approval.
- Never reapply `0001_init.sql` to production D1 (`3aa0a5f9-6087-46ea-ba88-e57727f6073b`).
- Never unpause any live print queue or trigger physical printing without explicit approval.
- Never expose credentials, secrets, or tokens in code, logs, or reports.

## Build & Test Commands
```bash
npm ci
npm run build -w @print-bridge/shared
npm run build -w @print-bridge/renderers
npm run build -w @print-bridge/api
node --test tests/**/*.test.js
dotnet test apps/windows-agent/PrintBridgeAgent.Tests/PrintBridgeAgent.Tests.csproj
```
