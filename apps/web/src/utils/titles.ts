/** What a payment is called, next to what the bank wrote. */

/** Its name, or the bank's text where it came without one. */
export function titleOf(t: { title?: string | null; description: string }): string;
export function titleOf(t: { title?: string | null; description: string | null }): string | null;
export function titleOf(t: { title?: string | null; description: string | null }): string | null {
  return t.title || t.description;
}

/** The bank's own text, when what is shown is something else. */
export const bankText = (t: { title?: string | null; description: string }): string | null =>
  t.title && t.title !== t.description ? t.description : null;
