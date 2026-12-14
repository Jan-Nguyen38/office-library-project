// File type from the first bytes. The browser's MIME type and the file name are chosen by the client,
// so neither may decide how a stored file is served (its extension under public/).
export interface FileKind {
  mime: string;
  ext: string;
}

export function sniffFile(buf: Buffer): FileKind | null {
  const ascii = (from: number, to: number) => buf.subarray(from, to).toString('latin1');
  if (ascii(0, 5) === '%PDF-') return { mime: 'application/pdf', ext: '.pdf' };
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return { mime: 'image/png', ext: '.png' };
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return { mime: 'image/gif', ext: '.gif' };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { mime: 'image/webp', ext: '.webp' };
  // .docx is a ZIP container
  if (buf.length > 4 && buf.readUInt32BE(0) === 0x504b0304) return { mime: 'application/zip', ext: '.zip' };
  return null;
}

// Images we store and serve as thumbnails. SVG is excluded on purpose: it can carry scripts.
export function sniffImage(buf: Buffer): FileKind | null {
  const kind = sniffFile(buf);
  return kind?.mime.startsWith('image/') ? kind : null;
}

// multer (busboy) decodes multipart file names as latin1, so the UTF-8 bytes of "đơn.pdf" arrive as
// "Ä\x91Æ¡n.pdf". Re-decode them, and use NFC so names saved in decomposed form (macOS) display the same.
export function utf8FileName(name: string): string {
  if (Array.from(name).some((c) => c.codePointAt(0)! > 0xff)) return name.normalize('NFC'); // already real Unicode
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return (decoded.includes('�') ? name : decoded).normalize('NFC'); // not UTF-8 bytes: keep as sent
}
