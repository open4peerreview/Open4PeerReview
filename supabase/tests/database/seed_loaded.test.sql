-- The local seed loaded. Other database tests and local development rely on it.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

select is(
  (select count(*)::int from public.users
    where email in ('reviewer@example.test', 'author@example.test',
                    'coordinator@example.test', 'admin@example.test')),
  4,
  'the four seed accounts exist');

select ok(
  (select count(*) from public.rubrics) > 0,
  'the seed rubrics exist');

select * from finish();
rollback;
