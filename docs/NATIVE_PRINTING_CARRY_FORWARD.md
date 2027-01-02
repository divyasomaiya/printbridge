# PrintBridge Connect — Phase NP-2.3 Carry-Forward & Acceptance Summary

**Branch:** `feat/native-printing-poc`

## Completed in Phase NP-2.3

1. **Cloud API Adapter & Local Emulator End-to-End**:
   - Wired `CloudApiJobSubmitter`, `LocalPendingQueue` (DPAPI-protected on Windows + idempotency keys), and `EnrollmentStore` into `Program.cs` (`--cloud-url`, `--device-token`, `--employee`, `--queue-dir`, or auto-loaded from `EnrollmentStore.Load()`).
   - Added `CloudEmulator_EndToEnd_SubmitPollAck_And_OfflineRecovery` in `PrintBridgeConnect.Tests` verifying:
     - `IppServer` -> `CloudApiJobSubmitter` -> Local Cloud Emulator (`/api/jobs`)
     - Mock PC4 gateway `/api/gateway/poll` + `/api/gateway/ack`
     - Offline queuing (`LocalPendingQueue`) + reconnect flush (`FlushPendingAsync`)
     - Device revocation (`401`/`403` throws `UnauthorizedAccessException` without queuing retries)
   - **6/6** unit/integration tests passing in `PrintBridgeConnect.Tests`.
2. **Visual Output Proof (`Synthetic-Print-Output-Samples.zip`)**:
   - Automated 5 synthetic `PrintDocument` submissions in Windows CI (Portrait A4 letter, 2-page invoice, Landscape A4 table, Hindi/Gujarati Unicode, graphics + 2 copies) through `PrintBridge by DTC - Office Printer`, capturing `%PDF-1.7` outputs into `Synthetic-Print-Output-Samples.zip`.
3. **Windows 10 Compatibility Fallback**:
   - `RegisterWindowsPrinter()` in `Program.cs` preserves `Add-Printer -IppURL` as primary and falls back to `rundll32.exe printui.dll,PrintUIEntry` (30s bounded timeout) if `Add-Printer -IppURL` is unavailable on Windows 10.
4. **Mandatory Installer Acceptance**:
   - `PrintBridgeConnectSetup-test.exe` verified on `windows-latest`: silent install -> listener start -> printer registration -> `PrintDocument` #1 -> listener restart -> `PrintDocument` #2 -> silent uninstall cleanup.

## Remaining Work (Post-NP-2.3 / Desktop Verification)

- **Graphical Setup Wizard & System Tray UI**: `EnrollmentStore` and `LocalPendingQueue` are implemented; a dedicated `net8.0-windows` WinForms/Tray UI (`WinExe` with no console window) remains to be added.
- **Physical Windows 10 22H2 Desktop Verification**: Verify `PrintBridgeConnectSetup-test.exe` on a real Windows 10 22H2 workstation (outside Windows Server 2025 CI).
- **Live Cloud Pairing Endpoints**: Wire `/api/devices/enroll` and `/api/devices/revoke` on the main Worker when approved.
