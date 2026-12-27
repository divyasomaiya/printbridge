# Testing Guide — Print Bridge by DTC

## Build & Run Commands
```bash
# Install dependencies
npm ci

# Build TypeScript packages in dependency order
npm run build -w @print-bridge/shared
npm run build -w @print-bridge/renderers
npm run build -w @print-bridge/api

# Run Node.js test suite
node --test tests/**/*.test.js

# Run .NET agent tests
dotnet test apps/windows-agent/PrintBridgeAgent.Tests/PrintBridgeAgent.Tests.csproj
```

## Current Test Counts (Real Print Preview)
- **Node.js / TypeScript**: **38 passed, 0 failed** (`tests/api/api.test.js`, `tests/e2e/e2e.test.js`, `tests/preview/pdf-composer.test.js`, `tests/renderers/renderers.test.js`, `tests/shared/shared.test.js`)
- **.NET xUnit**: **8 passed, 0 failed** (`apps/windows-agent/PrintBridgeAgent.Tests/PrintBridgeAgent.Tests.csproj`)

## Continuous Integration
- `.github/workflows/ci-node.yml`: Runs TypeScript builds and Node.js tests on `ubuntu-latest`.
- `.github/workflows/build-windows.yml`: Restores, tests, and publishes self-contained `PrintBridgeAgent.exe` (`win-x64`) on `windows-latest`.

## Format & Print Setting Status
| Area | Status |
| --- | --- |
| Shared validators (`copies`, color, duplex, paper size, page range, magic bytes) | Implemented & unit tested |
| Renderers (Text, PDF, Image, Office, HTML) | Modular adapters; Office requires external engine in non-dry-run |
| Cloudflare Access RS256/JWKS auth | Implemented & regression tested with mocked JWKS |
| Windows `FileSandbox` & `MockSpooler` | Implemented & tested on Linux/Windows |
| Windows `printto` driver bridge | Implemented; **hardware-untested** |
| Physical printing on HP LaserJet M1136 MFP | **UNTESTED** |
