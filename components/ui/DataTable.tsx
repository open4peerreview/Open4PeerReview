import type { ReactNode } from 'react'

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ')
}

export interface DataTableColumn<T> {
  id: string
  header: ReactNode
  cell: (row: T) => ReactNode
  align?: 'left' | 'right'
  /** Tailwind width class, e.g. "w-40". */
  width?: string
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  /** Shown in place of the rows when there are none. */
  empty?: ReactNode
  caption?: string
  onRowClick?: (row: T) => void
  className?: string
}

/**
 * The plain table used across coordinator pages: Members, work for other
 * colleges, All colleges and Access. Scrolls sideways on narrow screens.
 */
export function DataTable<T>({ columns, rows, rowKey, empty, caption, onRowClick, className }: DataTableProps<T>) {
  return (
    <div className={cx('overflow-x-auto rounded-lg border border-border bg-surface-card shadow-1', className)}>
      <table className="w-full border-collapse text-left">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-border bg-surface-container-low">
            {columns.map(col => (
              <th
                key={col.id}
                scope="col"
                className={cx(
                  'px-4 py-3 text-label-sm font-label font-semibold uppercase tracking-widest text-text-muted whitespace-nowrap',
                  col.align === 'right' && 'text-right',
                  col.width,
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-10 text-center text-body-sm text-text-muted">
                {empty ?? 'Nothing to show.'}
              </td>
            </tr>
          ) : rows.map(row => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cx(
                'border-b border-border last:border-b-0 align-top',
                onRowClick && 'cursor-pointer transition-colors hover:bg-surface-container-low',
              )}
            >
              {columns.map(col => (
                <td
                  key={col.id}
                  className={cx('px-4 py-3 text-body-sm text-text-primary', col.align === 'right' && 'text-right')}
                >
                  {col.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default DataTable
