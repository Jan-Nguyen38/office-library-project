// Fixed elements of Vietnamese administrative documents (Decree 30/2020), matched without diacritics so
// OCR tone-mark errors don't hide them. Used by the layout rules and the HTML builder.
import { removeAccents } from '../../../common/utils/text';

const NATIONAL_NAME = 'cong hoa xa hoi chu nghia viet nam';

export const isNationalName = (t: string) => removeAccents(t).replace(/\s+/g, ' ').includes(NATIONAL_NAME);

export const isMotto = (t: string) => {
  const s = removeAccents(t);
  return s.includes('doc lap') && s.includes('tu do') && s.includes('hanh phuc');
};
