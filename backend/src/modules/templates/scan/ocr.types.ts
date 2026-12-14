// Engine-neutral OCR result. Every OcrEngine maps its provider's output to these types, and everything
// after OCR (headings, blanks, HTML) works on them only, so engines can be swapped (spec NFR-07).

export type BlockAlign = 'left' | 'center' | 'right';

export interface OcrTableCell {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  header: boolean;
  text: string;
}

// Position on the page, normalised to 0..1 of the page width/height so rules don't depend on resolution or
// units. angle: tilt of the text's top edge in degrees (0 = horizontal, positive = clockwise).
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  angle: number;
}

export interface OcrLine {
  text: string;
  box: Box;
  // Text height measured across the text direction (not the axis-aligned box, which grows on tilted lines),
  // as a share of the page height. Optional: only ratios between lines of the same page are meaningful.
  height?: number;
}

// Geometry is optional: an engine that returns none still works, and layout rules then keep today's output
export interface OcrTextBlock {
  kind: 'title' | 'heading' | 'paragraph';
  text: string;
  align: BlockAlign;
  box?: Box;
  lines?: OcrLine[];
}

export interface OcrTableBlock {
  kind: 'table';
  rows: number;
  cols: number;
  cells: OcrTableCell[];
  box?: Box;
}

export type OcrBlock = OcrTextBlock | OcrTableBlock;

export const hasBox = <T extends OcrBlock>(block: T): block is T & { box: Box } => block.box !== undefined;

// A text block whose position and lines are known, so geometry-based rules may apply to it
export const hasGeometry = (block: OcrBlock): block is OcrTextBlock & { box: Box; lines: OcrLine[] } =>
  block.kind !== 'table' && block.box !== undefined && !!block.lines?.length;

export interface OcrWord {
  text: string;
  confidence: number; // 0..1
}

export interface OcrPage {
  index: number; // 1-based
  blocks: OcrBlock[]; // in reading order
  words: OcrWord[];
}

// Pages are sent in batches (two per request on Azure F0). The engine reports when a batch starts and when it
// waits on a rate limit, so the UI can say what is happening instead of sitting still.
export interface OcrProgress {
  phase: 'ocr' | 'rate_limited';
  // Pages finished before this batch
  processedPages: number;
  // Pages of the batch being read, 1-based and inclusive
  currentBatch: { from: number; to: number };
  // rate_limited only: seconds until the engine tries again
  retryAfterSec?: number;
}

export interface OcrInput {
  buffer: Buffer;
  mimeType: string;
  pageCount: number;
  signal?: AbortSignal;
  onProgress?: (progress: OcrProgress) => void;
}

export interface OcrEngine {
  readonly name: string;
  recognize(input: OcrInput): Promise<OcrPage[]>;
}

// Injection token. The provider is null when no engine is configured, which turns the feature off.
export const OCR_ENGINE = Symbol('OCR_ENGINE');

// Errors whose message is safe and useful to show to the admin (Vietnamese, no provider internals)
export class OcrUserError extends Error {}
