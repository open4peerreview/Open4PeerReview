export type SortOrder = 'az' | 'recent' | 'oldest'

/** Orders two cards by title or date. A card whose date is not known ('') always comes last. */
export function compareCards(a: { title: string; date: string }, b: { title: string; date: string }, order: SortOrder): number {
  const byTitle = a.title.localeCompare(b.title)
  if (order === 'az') return byTitle
  const [da, db] = [Date.parse(a.date), Date.parse(b.date)]
  if (Number.isNaN(da) || Number.isNaN(db)) return Number(Number.isNaN(da)) - Number(Number.isNaN(db)) || byTitle
  return order === 'recent' ? db - da : da - db
}
