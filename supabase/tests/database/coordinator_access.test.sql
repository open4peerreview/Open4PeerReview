-- Coordinator API: district accounts give and take away access.
--   coordinator_grant_access(email, college or null)   grantAccess
--   coordinator_revoke_access(grant)                   revokeAccess
-- Both return the district overview.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- ── Fixtures ─────────────────────────────────────────────────
-- North is in the district; Far is in another one; Lone is in none.

insert into public.districts (id, name) values
  ('d5000000-0000-0000-0000-000000000001', 'Ac District'),
  ('d5000000-0000-0000-0000-000000000002', 'Ac Other');

insert into public.institutions (id, name, district_id) values
  ('c5000000-0000-0000-0000-000000000001', 'Ac North', 'd5000000-0000-0000-0000-000000000001'),
  ('c5000000-0000-0000-0000-000000000002', 'Ac Far',   'd5000000-0000-0000-0000-000000000002'),
  ('c5000000-0000-0000-0000-000000000003', 'Ac Lone',  null);

insert into auth.users (id, email, email_confirmed_at) values
  ('b5000000-0000-0000-0000-000000000001', 'ac-dot@example.test',   now()),
  ('b5000000-0000-0000-0000-000000000002', 'ac-dan@example.test',   now()),
  ('b5000000-0000-0000-0000-000000000003', 'ac-new@example.test',   now()),
  ('b5000000-0000-0000-0000-000000000004', 'ac-self@example.test',  now()),
  ('b5000000-0000-0000-0000-000000000005', 'ac-far@example.test',   now()),
  ('b5000000-0000-0000-0000-000000000006', 'ac-north@example.test', now());

update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('b5000000-0000-0000-0000-000000000001'::uuid, 'Dot District', null,      '{}'::text[]),
  ('b5000000-0000-0000-0000-000000000002'::uuid, 'Dan District', null,      '{}'),
  ('b5000000-0000-0000-0000-000000000003'::uuid, 'Neo New',      'Ac North', '{reviewer}'),
  -- Ticked Coordinator: a self-selected grant for North.
  ('b5000000-0000-0000-0000-000000000004'::uuid, 'Sal Self',     'Ac North', '{coordinator}'),
  ('b5000000-0000-0000-0000-000000000005'::uuid, 'Fay Far',      'Ac Far',   '{}'),
  ('b5000000-0000-0000-0000-000000000006'::uuid, 'Nor North',    'Ac North', '{}')
) as v(id, name, college, roles)
where u.id = v.id;

insert into public.access_grants (id, user_id, institution_id, district_id, granted_at) values
  ('e5000000-0000-0000-0000-000000000001', 'b5000000-0000-0000-0000-000000000001', null, 'd5000000-0000-0000-0000-000000000001', '2026-11-01 09:00+00'),
  ('e5000000-0000-0000-0000-000000000002', 'b5000000-0000-0000-0000-000000000002', null, 'd5000000-0000-0000-0000-000000000001', '2026-11-02 09:00+00'),
  ('e5000000-0000-0000-0000-000000000003', 'b5000000-0000-0000-0000-000000000005', 'c5000000-0000-0000-0000-000000000002', null, '2026-11-03 09:00+00'),
  ('e5000000-0000-0000-0000-000000000004', 'b5000000-0000-0000-0000-000000000006', 'c5000000-0000-0000-0000-000000000001', null, '2026-11-04 09:00+00');

-- ── Helpers ──────────────────────────────────────────────────
-- API calls run as the signed-in user; checks on the tables run as the owner.

create function pg_temp.err(q text) returns text language plpgsql as $$
declare m text; d text; h text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail, h = pg_exception_hint;
  return m || ': ' || coalesce(d, '') || coalesce(' (' || nullif(h, '') || ')', '');
end;
$$;

create function pg_temp.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
$$;

-- Active grants of one person, as 'college|district|by|self'.
create function pg_temp.grants(p_email text) returns text language sql as $$
  select string_agg(coalesce(i.name, '-') || '|' || coalesce(ds.name, '-') || '|' || coalesce(gb.display_name, '-') || '|' || g.self_selected,
                    ', ' order by i.name nulls first)
    from public.access_grants g
    join public.users u on u.id = g.user_id
    left join public.institutions i on i.id = g.institution_id
    left join public.districts ds on ds.id = g.district_id
    left join public.users gb on gb.id = g.granted_by
   where u.email = p_email and g.revoked_at is null;
$$;

-- ── grantAccess ──────────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_grant_access('ac-new@example.test', null) $$, '42501', null, 'grant: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b5000000-0000-0000-0000-000000000006');
select is(pg_temp.err($$ select public.coordinator_grant_access('ac-new@example.test', 'c5000000-0000-0000-0000-000000000001') $$),
  'FORBIDDEN: Only a district account can do this.', 'grant: a college coordinator is refused');

select pg_temp.sign_in('b5000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_grant_access('ac-new@example.test', 'c5000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: This college is not in your district.', 'grant: a college of another district is refused');
select is(pg_temp.err($$ select public.coordinator_grant_access('ac-new@example.test', 'c5000000-0000-0000-0000-000000000003') $$),
  'FORBIDDEN: This college is not in your district.', 'grant: a college in no district is refused');
select is(pg_temp.err($$ select public.coordinator_grant_access('nobody@example.test', 'c5000000-0000-0000-0000-000000000001') $$),
  'NOT_FOUND: No account uses this email. Ask them to sign up first. (email)', 'grant: the person needs an account');

select is(
  (select jsonb_build_object('district', r ->> 'districtId', 'granted',
     (select count(*) from jsonb_array_elements(r -> 'data' -> 'grants') g where g ->> 'userId' = 'b5000000-0000-0000-0000-000000000003'))
     from (select public.coordinator_grant_access('  AC-New@Example.test ', 'c5000000-0000-0000-0000-000000000001') as r) x),
  '{"district": "d5000000-0000-0000-0000-000000000001", "granted": 1}',
  'grant: a college, found by email in any case; returns the overview with it');
reset role;
select is(pg_temp.grants('ac-new@example.test'), 'Ac North|-|Dot District|false', 'grant: saved with who gave it, not self-selected');
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_grant_access('ac-new@example.test', 'c5000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: This person already has this access.', 'grant: only once');
select is(pg_temp.err($$ select public.coordinator_grant_access('ac-self@example.test', 'c5000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: This person already has this access.', 'grant: a self-selected grant counts as having it');

select lives_ok($$ select public.coordinator_grant_access('ac-new@example.test', null) $$, 'grant: the whole district');
reset role;
select is(pg_temp.grants('ac-new@example.test'), '-|Ac District|Dot District|false, Ac North|-|Dot District|false', 'grant: a district grant names no college');
create temp table neo_district as
  select id from public.access_grants
   where user_id = 'b5000000-0000-0000-0000-000000000003' and district_id is not null and revoked_at is null;
grant select on neo_district to authenticated;
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_grant_access('ac-new@example.test', null) $$),
  'CONFLICT: This person already has this access.', 'grant: the district only once');

-- ── revokeAccess ─────────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000004') $$, '42501', null, 'revoke: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b5000000-0000-0000-0000-000000000006');
select is(pg_temp.err($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000004') $$),
  'FORBIDDEN: Only a district account can do this.', 'revoke: a college coordinator is refused, even for their own');

select pg_temp.sign_in('b5000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000099') $$),
  'NOT_FOUND: Access not found.', 'revoke: unknown access');
select is(pg_temp.err($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000003') $$),
  'FORBIDDEN: This access is not in your district.', 'revoke: access in another district is refused');
select is(pg_temp.err($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: Ask another district account to remove yours.', 'revoke: not your own');

select is(
  (select count(*) from jsonb_array_elements(public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000004') -> 'data' -> 'grants') g
    where g ->> 'id' = 'e5000000-0000-0000-0000-000000000004')::int,
  0, 'revoke: a college grant; the overview no longer lists it');
reset role;
select is(
  (select (revoked_at is not null, revoked_by::text) from public.access_grants where id = 'e5000000-0000-0000-0000-000000000004')::text,
  '(t,b5000000-0000-0000-0000-000000000001)', 'revoke: saved with who took it away');
set local role authenticated;
select is(pg_temp.err($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000004') $$),
  'NOT_FOUND: Access not found.', 'revoke: only once');

-- Dot removes Dan and Neo's district access. Dot is then the last one.
select lives_ok($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000002') $$, 'revoke: another district account');
select lives_ok($$ select public.coordinator_revoke_access((select id from neo_district)) $$,
  'revoke: a district grant given today');
select is(pg_temp.err($$ select public.coordinator_revoke_access('e5000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: The last district account cannot be removed.', 'revoke: never the last district account');

-- ── Locked down ──────────────────────────────────────────────

reset role;
select is(
  (select count(*) from pg_proc
    where proname in ('coordinator_grant_access', 'coordinator_revoke_access')
      and prosecdef and 'search_path=""' = any (proconfig)
      and has_function_privilege('authenticated', oid, 'execute')
      and not has_function_privilege('anon', oid, 'execute'))::int,
  2, 'both run as owner with an empty search path, for signed-in users only');

select * from finish();
rollback;
