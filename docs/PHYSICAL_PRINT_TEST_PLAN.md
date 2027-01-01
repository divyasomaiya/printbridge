# Attended Single-Page Physical Print Test Plan (Requires Owner Approval)

> **STOP**: Do **NOT** execute this plan until the owner explicitly approves unpausing the queue for a single attended physical test. **NEVER** touch `SILVERTOUCH-PC`.

## Preconditions
1. PC4 (`Windows 10 x64`) one-time setup completed via `PrintBridgeAgent.exe --setup` (`docs/WINDOWS_SETUP_WIZARD.md`).
2. PC4 heartbeat shows **online** in `/admin` → **Overview & Gateways**.
3. Owner is physically standing at the **HP LaserJet Professional M1136 MFP** with plain A4 paper loaded.

## Controlled Test Steps
1. Upload a **non-confidential 1-page synthetic test PDF** with `copies = 1`, `orientation = portrait`, `colorMode = grayscale`, `duplex = simplex`.
2. Verify the custom PDF.js preview shows **1 prepared page / 1 physical sheet**.
3. In `/admin`, temporarily click **Resume Queue**.
4. Confirm PC4 claims the job, hands it to the printer driver, and reports status.
5. **Physically verify**: paper draws cleanly, text is sharp, margins match preview, and no duplicate sheet prints.
6. Immediately click **Pause Queue** in `/admin` after the test completes.
7. Record the result (pass/fail, printout quality, any driver scaling offset) for GPT to update the Notion master log.
