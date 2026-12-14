import { describe, expect, it } from 'vitest'
import { authLinkErrorMessage, safeNextPath } from '@/lib/auth/redirects'

describe('where ?next= may lead after sign-in', () => {
  it('keeps a path on this site, with its query', () => {
    expect(safeNextPath('/review?document=1&review=2')).toBe('/review?document=1&review=2')
    expect(safeNextPath('/')).toBe('/')
  })

  it('refuses every way to write another site', () => {
    const tab = String.fromCharCode(9)
    for (const raw of ['https://evil.com', '//evil.com', '/\\evil.com', '/\\/evil.com', `/${tab}/evil.com`, '/..//evil.com', 'javascript:alert(1)', 'review', '', null, undefined]) {
      expect(safeNextPath(raw), String(raw)).toBeNull()
    }
  })
})

describe('the message for ?error=', () => {
  it('knows its own codes and ignores anything else', () => {
    expect(authLinkErrorMessage('link_expired')).toContain('expired')
    for (const code of ['toString', '__proto__', 'x', null]) expect(authLinkErrorMessage(code)).toBeNull()
  })
})
