import { utf8FileName } from './file-type';

// What multer hands over: the UTF-8 bytes of the name read as latin1
const asMulter = (name: string) => Buffer.from(name, 'utf8').toString('latin1');

describe('utf8FileName', () => {
  it('restores a Vietnamese name decoded as latin1 by multer', () => {
    expect(asMulter('đơn nghỉ phép.pdf')).not.toBe('đơn nghỉ phép.pdf');
    expect(utf8FileName(asMulter('đơn nghỉ phép.pdf'))).toBe('đơn nghỉ phép.pdf');
  });

  it('returns NFC for names saved in decomposed form (macOS)', () => {
    const nfd = 'Giấy tạm hoãn NVQS.jpeg'.normalize('NFD');
    expect(utf8FileName(asMulter(nfd))).toBe('Giấy tạm hoãn NVQS.jpeg'.normalize('NFC'));
  });

  it('leaves plain ASCII, real latin1 and already-decoded names alone', () => {
    expect(utf8FileName('scan-01.pdf')).toBe('scan-01.pdf');
    expect(utf8FileName('café.pdf')).toBe('café.pdf'); // a single latin1 byte, not valid UTF-8
    expect(utf8FileName('đơn.pdf')).toBe('đơn.pdf');
  });
});
