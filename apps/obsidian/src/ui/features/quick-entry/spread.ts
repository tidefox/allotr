import type { CategoryView } from '@allotr/shared';

/**
 * Whether new spending in a category is spread over the days left (ADR
 * 0054), as the server decides it: the category's own setting, else its
 * parent's, else it counts against its day.
 */
export function spreadsByDefault(
  categories: readonly CategoryView[],
  id: string,
): boolean {
  const own = categories.find((c) => c.id === id);
  if (own === undefined) return false;
  const parent = categories.find((c) => c.id === own.parentId);
  return own.spread ?? parent?.spread ?? false;
}
