// Fixed elements of Vietnamese administrative documents (Decree 30/2020), matched without diacritics so
// OCR tone-mark errors don't hide them. Used by the layout rules and the HTML builder.
import { removeAccents } from '../../../common/utils/text';

const NATIONAL_NAME = 'cong hoa xa hoi chu nghia viet nam';

export const isNationalName = (t: string) => removeAccents(t).replace(/\s+/g, ' ').includes(NATIONAL_NAME);

export const isMotto = (t: string) => {
  const s = removeAccents(t);
  return s.includes('doc lap') && s.includes('tu do') && s.includes('hanh phuc');
};

// Signing on someone's behalf (Decree 30, art. 13): "TL." thừa lệnh, "KT." ký thay, "Q." quyền,
// "TM." thay mặt, "TUQ." thừa uỷ quyền; e.g. "TL. HIỆU TRƯỞNG", "KT. GIÁM ĐỐC"
const SIGNING_PREFIX = /^(?:TL|KT|Q|TM|TUQ)\.\s*\p{Lu}/u;

// First line of a signature block: a signing prefix, or a title in capitals ("GIÁM ĐỐC", "NGƯỜI LÀM ĐƠN")
export const isSignatureTitle = (line: string) => {
  const t = line.trim();
  return SIGNING_PREFIX.test(t) || (/\p{Lu}/u.test(t) && t === t.toLocaleUpperCase('vi') && !isNationalName(t) && !isMotto(t));
};
