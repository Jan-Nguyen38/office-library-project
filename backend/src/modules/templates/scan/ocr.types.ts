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

export type OcrBlock =
  | { kind: 'title' | 'heading' | 'paragraph'; text: string; align: BlockAlign }
  | { kind: 'table'; rows: number; cols: number; cells: OcrTableCell[] };

export interface OcrWord {
  text: string;
  confidence: number; // 0..1
}

export interface OcrPage {
  index: number; // 1-based
  blocks: OcrBlock[]; // in reading order
  words: OcrWord[];
}

export interface OcrInput {
  buffer: Buffer;
  mimeType: string;
  pageCount: number;
  signal?: AbortSignal;
  // Called after each recognised page so the UI can show "page x/y"
  onProgress?: (processedPages: number) => void;
}

export interface OcrEngine {
  readonly name: string;
  recognize(input: OcrInput): Promise<OcrPage[]>;
}

// Injection token. The provider is null when no engine is configured, which turns the feature off.
export const OCR_ENGINE = Symbol('OCR_ENGINE');

// Errors whose message is safe and useful to show to the admin (Vietnamese, no provider internals)
export class OcrUserError extends Error {}
