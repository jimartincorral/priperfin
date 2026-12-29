/** Ticking categories in a dialog: a group as a whole, or one row of it. */

export interface TickCategory {
  id: string;
  name: string;
  icon: string;
  parentId: string | null;
  /** What is booked in it a month, not in its subcategories. */
  own: number;
  /** The same with its subcategories. */
  monthly: number;
  ticked: boolean;
}

export interface TickRow {
  id: string;
  /** Null: what is booked in the group itself, next to its subcategories. */
  name: string | null;
  icon: string;
  monthly: number;
}

export interface TickGroup extends TickRow {
  name: string;
  /** What it consists of, dearest first. None: it is ticked as a whole. */
  rows: TickRow[];
  /** Everything a tick on the group says something about. */
  ids: string[];
}

/** What can be ticked: only what cost something, unless it is ticked already. */
export function tickGroups(categories: TickCategory[]): TickGroup[] {
  const rowOf = ({ id, name, icon, own }: TickCategory): TickRow => ({ id, name, icon, monthly: own });
  return categories
    .filter((c) => !c.parentId)
    .flatMap((group): TickGroup[] => {
      const members = categories.filter((c) => c.parentId === group.id);
      const rows = members.filter((c) => c.own > 0 || c.ticked).map(rowOf);
      if (!rows.length && !(group.own > 0 || group.ticked)) return [];
      if (rows.length && group.own > 0) rows.push({ ...rowOf(group), name: null });
      return [{
        ...rowOf(group),
        name: group.name,
        monthly: group.monthly,
        rows: rows.sort((a, b) => b.monthly - a.monthly),
        ids: [group.id, ...members.map((c) => c.id)],
      }];
    })
    .sort((a, b) => b.monthly - a.monthly);
}

/** Whether all of a group is ticked, some of it or nothing. */
export function groupTicked({ id, rows }: TickGroup, chosen: ReadonlySet<string>): 'all' | 'some' | 'none' {
  if (!rows.length) return chosen.has(id) ? 'all' : 'none';
  const ticked = rows.filter((r) => chosen.has(r.id)).length;
  return ticked === rows.length ? 'all' : ticked ? 'some' : 'none';
}

/**
 * Ticks or unticks a group, or one row of it. What is not listed, because it
 * cost nothing so far, is ticked only when all of the group is.
 */
export function tick(group: TickGroup, chosen: ReadonlySet<string>, id: string | null, on: boolean): Set<string> {
  const next = new Set(chosen);
  const set = (ids: string[], value: boolean) => ids.forEach((i) => (value ? next.add(i) : next.delete(i)));
  if (id === null) {
    set(group.ids, on);
    return next;
  }
  set([id], on);
  const listed = new Set(group.rows.map((r) => r.id));
  set(group.ids.filter((i) => !listed.has(i)), groupTicked(group, next) === 'all');
  return next;
}
