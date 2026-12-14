import { describe, expect, it } from 'vitest'
import { newPasswordErrors, signedInByLink } from '@/lib/auth/password'

describe('choosing a new password', () => {
  it('names the field that is wrong', () => {
    expect(newPasswordErrors('', '')).toEqual({ password: 'Enter a new password.' })
    expect(newPasswordErrors('short', 'short')).toEqual({ password: 'Use at least 8 characters.' })
    expect(newPasswordErrors('long enough', 'different')).toEqual({ confirm: 'The passwords do not match.' })
    expect(newPasswordErrors('long enough', 'long enough')).toEqual({})
  })

  it('needs a session from an email link, not one opened with a password', () => {
    expect(signedInByLink({ amr: [{ method: 'otp', timestamp: 1 }] })).toBe(true)
    expect(signedInByLink({ amr: ['recovery'] })).toBe(true)
    expect(signedInByLink({ amr: [{ method: 'password', timestamp: 1 }] })).toBe(false)
    for (const none of [null, undefined, {}, { amr: [] }, { amr: 'otp' }]) expect(signedInByLink(none)).toBe(false)
  })
})
