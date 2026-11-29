const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Every value from content or catalogue goes through this function: no stored HTML is executed. */
export const escape = (value: unknown) => String(value).replace(/[&<>"']/g, character => entities[character]);
