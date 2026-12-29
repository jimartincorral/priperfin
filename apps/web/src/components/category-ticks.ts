import { css, html, nothing } from 'lit';
import { i18n } from '../i18n/i18n';
import { groupTicked, tick, type TickGroup, type TickRow } from '../utils/category-ticks';
import { whole } from '../utils/savings-pace';

interface Ticks {
  groups: TickGroup[];
  chosen: ReadonlySet<string>;
  change: (chosen: Set<string>) => void;
  /** Something to say about a category, under its name. */
  note?: (id: string) => unknown;
}

/** Categories to tick, with what each costs a month, for in a dialog. */
export function categoryTicks({ groups, chosen, change, note }: Ticks) {
  const row = (r: TickRow, ticked: 'all' | 'some' | 'none', set: (on: boolean) => void, about: unknown, child = false) => html`
    <label class="check ${child ? 'child' : ''}">
      <input
        type="checkbox"
        .checked="${ticked === 'all'}"
        .indeterminate="${ticked === 'some'}"
        @change="${(e: Event) => set((e.target as HTMLInputElement).checked)}" />
      <span class="name">
        ${r.name === null
          ? i18n.t('cushion.not_in_subcategory')
          : html`${r.icon ? html`<span class="emoji" aria-hidden="true">${r.icon}</span>` : nothing}${r.name}`}
        ${about ?? nothing}
      </span>
      <span class="figure">${whole(Math.round(r.monthly))}</span>
    </label>
  `;
  return groups.map((group) => {
    const set = (id: string | null) => (on: boolean) => change(tick(group, chosen, id, on));
    return html`
      ${row(group, groupTicked(group, chosen), set(null), group.rows.length ? nothing : note?.(group.id))}
      ${group.rows.map((r) => row(r, chosen.has(r.id) ? 'all' : 'none', set(r.id), note?.(r.id), true))}
    `;
  });
}

/** For next to dialogStyles: the list scrolls, what is under it stays in sight. */
export const tickStyles = css`
  .dialog { overflow: hidden; }
  .list { display: flex; flex-direction: column; min-height: 88px; margin: 0 -8px; padding: 0 8px; overflow-y: auto; overscroll-behavior: contain; }
  .check { align-items: center; flex-shrink: 0; min-height: 40px; }
  .check input { margin: 0; }
  .check.child { padding-inline-start: 28px; }
  .check.fixed { padding: 6px 0; cursor: default; }
  .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .emoji { display: inline-block; width: 22px; margin-inline-end: 6px; text-align: center; }
  .figure { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .foot { display: flex; flex-direction: column; gap: 16px; }
  @media (max-width: 600px) { .check { min-height: 44px; } }
`;
