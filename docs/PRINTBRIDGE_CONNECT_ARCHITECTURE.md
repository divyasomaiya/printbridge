# PrintBridge Connect Architecture (`PrintBridgeConnect.exe`)

**Branch:** `feat/native-printing-poc`  
**Status:** `IMPLEMENTED` (Isolated POC)

---

## 1. Overview
**PrintBridge Connect** is a lightweight, **separate employee-side** `.NET 8` Windows application (distinct from the PC4 office gateway). It runs a local IPP/1.1 HTTP listener on `http://127.0.0.1:<port>/ipp/dtc-office` and registers a native Windows printer (`PrintBridge by DTC — Office Printer`) using Windows' built-in **Microsoft IPP Class Driver**.

### Why Local IPP + Built-in Class Driver?
- **Zero Kernel Drivers:** No C++ v3/v4 driver, no WHQL/EV signing required, and **100% compatible with Windows Protected Print Mode (WPP)**.
- **Works from `Ctrl+P` in Any App:** Word, Excel, Chrome, Tally, Acrobat, Photoshop all see `PrintBridge by DTC — Office Printer` as a normal Windows printer.
- **No Daily Login / No Website Visits:** Enrolled once; device token stored encrypted via Windows DPAPI (`CurrentUser`).
- **Offline & Crash Safe:** If internet is down, PrintBridge Connect queues the job locally and uploads to `/api/jobs` when connectivity returns, using an idempotency key so retries never duplicate-print.

---

## 2. End-to-End Data Flow
1. Employee presses `Ctrl+P` -> selects `PrintBridge by DTC — Office Printer` -> clicks **Print**.
2. Windows' built-in Microsoft IPP Class Driver sends an IPP `Print-Job` (PDF or PWG Raster) to `http://127.0.0.1:<port>/ipp/dtc-office`.
3. `PrintBridgeConnect` parses the IPP request, extracts the document + job attributes (copies, orientation, job-name), and responds with IPP `successful-ok` (`job-id`, `job-state: pending`).
4. `PrintBridgeConnect` uploads the document to the existing PrintBridge Cloud API (`POST /api/jobs`) using the employee's **least-privilege submission-only device token** (never the PC4 `GATEWAY_API_KEY` or `ADMIN_PASSWORD`).
5. **PC4 Gateway** polls the cloud queue, claims the job, and prints it on **HP LaserJet Professional M1136 MFP** via the existing deterministic PDFium pipeline.

---

## 3. Offline & Failure Scenarios
| Scenario | Behavior |
| --- | --- |
| Employee online, PC4 offline | Job is stored in Cloudflare D1 + R2 (48h pending retention) and prints when PC4 comes online. |
| Employee offline | `PrintBridgeConnect` persists the IPP payload locally and uploads when internet reconnects. |
| Employee clicks Print twice | Each IPP `Print-Job` gets a unique `idempotencyKey`; retries of the same job never duplicate. |
| Lost cloud acknowledgement | `PrintBridgeConnect` queries receipt/status before re-uploading. |
