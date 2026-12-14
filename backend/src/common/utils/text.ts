// Search key for Vietnamese text: "Đơn xin nghỉ" -> "don xin nghi".
// NFD splits letters from their diacritics (U+0300–U+036F), which are then dropped;
// đ/Đ have no decomposition, so they are mapped by hand.
export const removeAccents = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
