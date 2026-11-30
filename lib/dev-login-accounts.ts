// lib/dev-login-accounts.ts
// The seeded @example.test accounts (supabase/seed.sql) offered by the local
// dev sign-in. Kept free of Node imports so the client login form can use it;
// the guard and password lookup live in lib/dev-login.ts (server only).

export const DEV_LOGIN_ACCOUNTS = {
  reviewer: { label: 'Reviewer', email: 'reviewer@example.test', destination: '/reviewer' },
  author: { label: 'Author', email: 'author@example.test', destination: '/author' },
  coordinator: { label: 'Coordinator', email: 'coordinator@example.test', destination: '/coordinator' },
  // admin has roles = {coordinator} in the seed; there is no /admin route.
  admin: { label: 'Admin', email: 'admin@example.test', destination: '/coordinator' },
} as const

export type DevLoginRole = keyof typeof DEV_LOGIN_ACCOUNTS
