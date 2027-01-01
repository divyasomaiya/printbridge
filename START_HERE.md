# START HERE — PrintBridge by DTC

Welcome to **PrintBridge by DTC**, a universal cloud-to-local-printer platform built on Cloudflare Workers, D1, R2, and a Windows .NET 8 gateway agent.

## Quick Links
- **PC4 Acceptance Checklist (Nontechnical Owner Guide)**: [docs/PC4_ACCEPTANCE_CHECKLIST.md](docs/PC4_ACCEPTANCE_CHECKLIST.md)
- **Release Candidate & PC4 One-Click Setup**: [docs/RELEASE_CANDIDATE.md](docs/RELEASE_CANDIDATE.md)
- **Live Staging URL**: `https://print-bridge-api-staging.yapxyz19.workers.dev` (queue paused, `mock-printer-test` only)
- **Employee Guide**: [docs/EMPLOYEE_GUIDE.md](docs/EMPLOYEE_GUIDE.md)
- **Current Status**: [docs/CURRENT_STATUS.md](docs/CURRENT_STATUS.md)
- **Next Prompt / Milestone**: [NEXT_PROMPT.md](NEXT_PROMPT.md)
- **AI Agent Rules**: [AGENTS.md](AGENTS.md)
- **Carry Forward & Blockers**: [docs/CARRY_FORWARD.md](docs/CARRY_FORWARD.md)
- **Deployment Runbook**: [docs/DEPLOYMENT_RUNBOOK.md](docs/DEPLOYMENT_RUNBOOK.md)
- **PC4 Windows Startup Guide**: [docs/PC4_SERVICE_SETUP.md](docs/PC4_SERVICE_SETUP.md)
- **Windows Compatibility**: [docs/WINDOWS_COMPATIBILITY.md](docs/WINDOWS_COMPATIBILITY.md)
- **Security Audit**: [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md)
- **Testing Guide**: [docs/TESTING.md](docs/TESTING.md)
- **Third-Party Licenses**: [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md)

## Non-Negotiable Safety Rules
1. **NEVER** install, configure, modify, or run scripts on `SILVERTOUCH-PC` (Windows 7 SP1, ~5 TB historical data).
2. **PC4** (Windows 10 22H2 x64, 12 GB RAM) is the only authorized Windows agent gateway.
3. Do **not** reapply `apps/api/migrations/0001_init.sql` to production D1 (`print-bridge-d1`); the six tables already exist.
4. Do **not** unpause the print queue or print physical documents without explicit owner approval.
5. Never commit secrets, API tokens, or passwords.
