# Printer Enrollment & Guest Submission Design — PrintBridge by DTC

**Branch:** `feat/native-printing-poc`

---

## 1. Least-Privilege Device Enrollment
- **Never** distribute `GATEWAY_API_KEY` or `ADMIN_PASSWORD` to employee laptops.
- **Submission-Only Device Token:** Scoped strictly to `POST /api/jobs` and `GET /api/jobs/:id` for the enrolled `tenantId` (`dtc-office`). Cannot claim jobs, read other users' documents, or access `/api/admin/*`.
- **Enrollment Flow:**
  1. Employee opens PrintBridge website -> clicks **Download PrintBridge Connect** (or scans office QR code).
  2. Runs `PrintBridgeConnect.exe` once -> enters **Name** (e.g., `Priya Shah`) and **6-digit Pairing Code** (or signs in with Staff ID).
  3. Token is saved encrypted via Windows DPAPI; printer `PrintBridge by DTC — Office Printer` is registered in Windows.
  4. Administrators can **revoke** any enrolled device from `/admin` at any time.

## 2. Preserving Guest Printing
- Occasional visitors continue using the existing **Browser / PWA** upload page (`/`).
- Shared-computer mode in `PrintBridgeConnect` optionally prompts for sender name per job.
- **Can a website add the printer in 1 click?** No — browser security sandboxes prevent websites from silently adding OS printers. The simplest legitimate UX is downloading `PrintBridgeConnect.exe` (1-click installer) or copying the IPPS URL into Windows `Add a printer`.
