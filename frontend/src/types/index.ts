export interface ITemplate {
    _id: string;
  name: string;
  category: string;
  filePath: string;
  description?: string;
  tags?: string[];
  thumbnail?: string;
  createdAt?: Date;
  updatedAt?: Date;
}
// Shape returned by GET /templates
export interface IPaginate<T> {
  total: number;
  results: T[];
}
export interface IUserDoc {
    _id: string;
  title: string;
  templateId: string;
  content: string;
  createdAt?: string;
  updatedAt?: string;
}
// GET /auth/me
export interface IMe {
  _id: string;
  email: string;
  name: string;
  avatarUrl: string;
  role: 'user' | 'admin';
}
// Step of a scan in progress: file received, reading a batch of pages, waiting on the OCR rate limit, building
export type ScanPhase = 'uploading' | 'ocr' | 'rate_limited' | 'building';
// GET /templates/scan/:draftId (template from a scanned PDF/image)
export interface IScanDraft {
  draftId: string;
  fileName: string;
  mimeType: string;
  pageCount: number;
  processedPages: number;
  status: 'processing' | 'ready' | 'failed';
  createdAt: string;
  error?: string;
  // Progress detail while processing; missing on drafts from an older backend
  phase?: ScanPhase;
  currentBatch?: { from: number; to: number };
  retryAfterSec?: number;
  phaseStartedAt?: string;
  result?: {
    html: string;
    lowConfidenceWords: string[];
    lowConfidenceCount: number;
    suggestedBlanks: string[];
    // Stamp/seal text the backend left out of the draft. Missing on drafts made before this field existed.
    droppedText?: string[];
  };
}
