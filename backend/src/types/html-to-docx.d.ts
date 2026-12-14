// html-to-docx ships no type definitions
declare module 'html-to-docx' {
  const HTMLtoDOCX: (html: string, header: string | null, options?: Record<string, unknown>) => Promise<Buffer>;
  export default HTMLtoDOCX;
}
