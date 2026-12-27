export type DocumentFormat =
  | 'pdf'
  | 'doc'
  | 'docx'
  | 'rtf'
  | 'xls'
  | 'xlsx'
  | 'csv'
  | 'ppt'
  | 'pptx'
  | 'jpg'
  | 'jpeg'
  | 'png'
  | 'bmp'
  | 'webp'
  | 'tif'
  | 'tiff'
  | 'txt'
  | 'html';

export type JobStatus =
  | 'pending'
  | 'claimed'
  | 'rendering'
  | 'spooling'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type Orientation = 'portrait' | 'landscape';
export type PaperSize = 'a4' | 'letter' | 'legal';
export type DuplexMode = 'simplex' | 'duplex_long_edge' | 'duplex_short_edge' | 'manual_duplex';
export type ColorMode = 'grayscale' | 'color';
export type PageRangeType = 'all' | 'custom' | 'odd' | 'even';
export type ScalingMode = 'fit' | 'fill' | 'actual';

export type UserRole = 'super_admin' | 'admin' | 'staff' | 'guest';
export type MarginsMode = 'default' | 'none' | 'minimum' | 'custom';
export type JobPriority = 'normal' | 'high';

export interface PrintSettings {
  copies: number; // 1 to 99
  orientation: Orientation;
  paperSize: PaperSize;
  pageRangeType: PageRangeType;
  customPageRanges?: string; // e.g. "1-5, 8, 11-13"
  duplex: DuplexMode;
  colorMode: ColorMode;
  scaling: ScalingMode;
  collate: boolean;
  pagesPerSheet?: 1 | 2 | 4 | 6 | 9 | 16;
  margins?: MarginsMode;
  customMarginsMm?: { top: number; right: number; bottom: number; left: number };
  scalePercent?: number; // 10 to 400 when custom scaling is used
  headersFooters?: boolean;
  backgroundGraphics?: boolean;
  scheduledAt?: number; // Optional Unix ms not-before timestamp
  priority?: JobPriority;
  selectedSheets?: string[]; // for spreadsheets (e.g. ['Sheet1', 'Sheet2'])
  selectedSlides?: string;   // for presentations (e.g. '1-10')
}

export interface StaffUser {
  id: string;
  staffId: string;
  displayName: string;
  email: string;
  role: Exclude<UserRole, 'guest'>;
  mustChangePassword: boolean;
  isActive: boolean;
  maxCopiesLimit: number;
  lastLoginAt?: number;
  lastActiveAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface GatewayStatus {
  agentId: string;
  tenantId: string;
  hostname: string;
  osVersion: string;
  status: 'online' | 'offline';
  printers: Array<{ id: string; name?: string; isOnline: boolean }>;
  lastSeenAt: number;
  updatedAt: number;
}

export interface PrinterCapability {
  id: string;
  name: string;
  host: string;
  shareName: string;
  fullUncPath: string;
  isOnline: boolean;
  supportsColor: boolean;
  supportsAutoDuplex: boolean;
  supportsManualDuplex: boolean;
  supportedPaperSizes: PaperSize[];
  maxCopies: number;
  description: string;
}

export interface SystemSettings {
  queuePaused: boolean;
  maxCopiesLimit: number;
  maxFileSizeMb: number;
  guestPrintingEnabled: boolean;
  allowedTenants: string[];
}

export interface PrintJob {
  id: string;
  tenantId: string;
  userId: string;
  userEmail: string;
  userRole?: UserRole;
  employeeName?: string;
  printerId: string;
  printerName: string;
  originalFileName: string;
  fileSizeBytes: number;
  fileFormat: DocumentFormat;
  pageCount?: number;
  mimeType: string;
  r2StorageKey: string;
  settings: PrintSettings;
  status: JobStatus;
  statusMessage?: string;
  priority?: JobPriority;
  scheduledAt?: number;
  documentDeletedAt?: number;
  claimedByAgentId?: string;
  leaseExpiresAt?: number; // Unix timestamp ms
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export interface ClaimJobRequest {
  agentId: string;
  agentVersion: string;
  supportedPrinters: string[];
  leaseDurationSeconds?: number;
}

export interface ClaimJobResponse {
  job: PrintJob | null;
  downloadUrl?: string;
  leaseToken?: string;
}

export interface UpdateJobStatusRequest {
  jobId: string;
  agentId: string;
  leaseToken: string;
  status: JobStatus;
  statusMessage?: string;
  errorCode?: string;
}
