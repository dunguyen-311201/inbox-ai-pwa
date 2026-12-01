/** Lower-case and strip Vietnamese diacritics so "Đơn hàng" ≈ "don hang". */
export function normalizeVi(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d");
}

/** Whole-word / whole-phrase match on normalised text. */
export function containsPhrase(normalized: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(normalized);
}
