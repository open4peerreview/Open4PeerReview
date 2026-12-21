import { describe, expect, it } from 'vitest'
import { assignedRubrics } from '@/app/review/assignedRubrics'

const book = [{ id: 'accessibility' }, { id: 'copy-editing' }]

describe('assignedRubrics', () => {
  it('shows only the rubrics of open assignments', () => {
    expect(assignedRubrics(book, [{ rubric_id: 'copy-editing' }])).toEqual([{ id: 'copy-editing' }])
  })

  it('shows every rubric for a whole-book assignment', () => {
    expect(assignedRubrics(book, [{ rubric_id: 'copy-editing' }, { rubric_id: null }])).toEqual(book)
  })

  it('shows every rubric without an open assignment: a public book, or work that has ended', () => {
    expect(assignedRubrics(book, [])).toEqual(book)
  })
})
