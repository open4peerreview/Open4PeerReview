-- Coordinator API: the district overview.
--   coordinator_district_overview() returns every college of the caller's
--   district, with the active access of everyone in it, for the views in
--   lib/coordinator/views.ts.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- Books here are sent to their author's college, as the submission form does.
alter table public.documents alter column submission_scope set default '{organization}';

-- ── Fixtures ─────────────────────────────────────────────────
-- North and South are in the district; Far is not.

insert into public.districts (id, name) values
  ('d3000000-0000-0000-0000-000000000001', 'Ov District'),
  ('d3000000-0000-0000-0000-000000000002', 'Other District');

insert into public.institutions (id, name, district_id) values
  ('c3000000-0000-0000-0000-000000000001', 'Ov North', 'd3000000-0000-0000-0000-000000000001'),
  ('c3000000-0000-0000-0000-000000000002', 'Ov South', 'd3000000-0000-0000-0000-000000000001'),
  ('c3000000-0000-0000-0000-000000000003', 'Ov Far',   'd3000000-0000-0000-0000-000000000002');

insert into auth.users (id, email) values
  ('b3000000-0000-0000-0000-000000000001', 'ov-district@example.test'),
  ('b3000000-0000-0000-0000-000000000002', 'ov-district-2@example.test'),
  ('b3000000-0000-0000-0000-000000000003', 'ov-revoked@example.test'),
  ('b3000000-0000-0000-0000-000000000004', 'ov-coord-north@example.test'),
  ('b3000000-0000-0000-0000-000000000005', 'ov-coord-far@example.test'),
  ('b3000000-0000-0000-0000-000000000006', 'ov-former@example.test'),
  ('b3000000-0000-0000-0000-000000000010', 'ov-author@example.test'),
  ('b3000000-0000-0000-0000-000000000011', 'ov-author-far@example.test'),
  ('b3000000-0000-0000-0000-000000000012', 'ov-reviewer@example.test');

update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('b3000000-0000-0000-0000-000000000001'::uuid, 'Dot District', null,       '{}'::text[]),
  ('b3000000-0000-0000-0000-000000000002'::uuid, 'Dan District', null,       '{}'),
  ('b3000000-0000-0000-0000-000000000003'::uuid, 'Rev District', null,       '{}'),
  -- Ticking Coordinator gives a self-selected grant for the college.
  ('b3000000-0000-0000-0000-000000000004'::uuid, 'Nia Coord',    'Ov North', '{coordinator}'),
  ('b3000000-0000-0000-0000-000000000005'::uuid, 'Fay Coord',    'Ov Far',   '{coordinator}'),
  ('b3000000-0000-0000-0000-000000000006'::uuid, 'Fo Former',    'Ov South', '{}'),
  ('b3000000-0000-0000-0000-000000000010'::uuid, 'Ann Author',   'Ov North', '{author}'),
  ('b3000000-0000-0000-0000-000000000011'::uuid, 'Fen Author',   'Ov Far',   '{author}'),
  ('b3000000-0000-0000-0000-000000000012'::uuid, 'Rio Reviewer', 'Ov South', '{reviewer}')
) as v(id, name, college, roles)
where u.id = v.id;

-- Dot was given the district by Dan. Rev's district access was taken away.
-- Fo's South access was taken away too.
insert into public.access_grants (user_id, district_id, granted_by, granted_at) values
  ('b3000000-0000-0000-0000-000000000002', 'd3000000-0000-0000-0000-000000000001', null, '2026-11-01 09:00+00'),
  ('b3000000-0000-0000-0000-000000000001', 'd3000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000002', '2026-11-02 09:00+00');
insert into public.access_grants (user_id, district_id, revoked_at) values
  ('b3000000-0000-0000-0000-000000000003', 'd3000000-0000-0000-0000-000000000001', now());
insert into public.access_grants (user_id, institution_id, revoked_at) values
  ('b3000000-0000-0000-0000-000000000006', 'c3000000-0000-0000-0000-000000000002', now());

insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, created_at) values
  ('a3000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000010', 'North Book', 'Ann Author', 'biology', 'pdf', false, '2026-12-01 09:00+00'),
  ('a3000000-0000-0000-0000-000000000002', 'b3000000-0000-0000-0000-000000000011', 'Far Book',   'Fen Author', 'biology', 'pdf', false, '2026-12-01 09:00+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('a3000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a3000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001');

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, accepted_at, due_at, created_at) values
  ('93000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000012', 'b3000000-0000-0000-0000-000000000004',
   'a0000001-0000-0000-0000-000000000001', '2026-12-02 09:00+00', '2026-12-03', '2026-12-02 08:00+00');

insert into public.reviews (document_id, rubric_id, reviewer_id, status, notes) values
  ('a3000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000012', 'in_progress', 'SECRET notes');

-- ── Helpers ──────────────────────────────────────────────────

create function pg_temp.err(q text) returns text language plpgsql as $$
declare m text; d text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics m = message_text, d = pg_exception_detail;
  return m || ': ' || coalesce(d, '');
end;
$$;

create temp table snap (who text primary key, body jsonb);
grant select, insert on snap to anon, authenticated;

create function pg_temp.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
$$;

-- ── Who may read ─────────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_district_overview() $$, '42501', null, 'signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b3000000-0000-0000-0000-000000000004');
select is(pg_temp.err($$ select public.coordinator_district_overview() $$),
  'FORBIDDEN: Only a district account can do this.', 'a college coordinator is refused');
select pg_temp.sign_in('b3000000-0000-0000-0000-000000000003');
select is(pg_temp.err($$ select public.coordinator_district_overview() $$),
  'FORBIDDEN: Only a district account can do this.', 'a revoked district grant gives no access');
select pg_temp.sign_in('b3000000-0000-0000-0000-000000000001');
insert into snap values ('dot', public.coordinator_district_overview());

reset role;

-- ── What comes back ──────────────────────────────────────────

select is((select body ->> 'userId' from snap where who = 'dot'), 'b3000000-0000-0000-0000-000000000001', 'returns the caller');
select is((select body -> 'data' -> 'districts' from snap where who = 'dot'),
  '[{"id": "d3000000-0000-0000-0000-000000000001", "name": "Ov District"}]', 'the caller''s district');
select is(
  (select jsonb_agg(d ->> 'title' order by d ->> 'title') from snap, jsonb_array_elements(body -> 'data' -> 'docs') d where who = 'dot'),
  '["North Book"]', 'books of the district''s colleges only');
select is(
  (select jsonb_agg(a ->> 'id') from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a where who = 'dot'),
  '["93000000-0000-0000-0000-000000000001"]', 'their assignments, for the overdue count');
select is(
  (select a ->> 'dueAt' from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a where who = 'dot'),
  '2026-12-03', 'with the due date');
select is(
  (select jsonb_agg(jsonb_build_object('user', g ->> 'userId', 'college', g ->> 'institutionId', 'district', g ->> 'districtId', 'by', g ->> 'grantedById')
                    order by g ->> 'userId')
     from snap, jsonb_array_elements(body -> 'data' -> 'grants') g where who = 'dot'),
  '[{"user": "b3000000-0000-0000-0000-000000000001", "college": null, "district": "d3000000-0000-0000-0000-000000000001", "by": "b3000000-0000-0000-0000-000000000002"},
    {"user": "b3000000-0000-0000-0000-000000000002", "college": null, "district": "d3000000-0000-0000-0000-000000000001", "by": null},
    {"user": "b3000000-0000-0000-0000-000000000004", "college": "c3000000-0000-0000-0000-000000000001", "district": null, "by": null}]',
  'active access in the district: its accounts and its colleges'' coordinators, not revoked or outside access');
select is(
  (select count(*) from snap, jsonb_array_elements(body -> 'data' -> 'grants') g where who = 'dot' and g ->> 'revokedAt' is not null)::int,
  0, 'no revoked access');
select is(
  (select jsonb_agg(u ->> 'name' order by u ->> 'name') from snap, jsonb_array_elements(body -> 'data' -> 'users') u
    where who = 'dot' and u ->> 'email' like 'ov-%'),
  '["Ann Author", "Dan District", "Dot District", "Nia Coord", "Rio Reviewer"]',
  'people named on the page: access holders, who granted it, authors, reviewers');
select is(
  (select count(*) from snap, jsonb_array_elements(body -> 'data' -> 'users') u where who = 'dot')::int,
  (select count(distinct u ->> 'id') from snap, jsonb_array_elements(body -> 'data' -> 'users') u where who = 'dot')::int,
  'no one is listed twice');
select is((select position('SECRET' in body::text) from snap where who = 'dot'), 0, 'no review text or notes');

-- ── Locked down ──────────────────────────────────────────────

select ok(has_function_privilege('authenticated', 'public.coordinator_district_overview()', 'execute'), 'signed-in users can call it');
select ok(not has_function_privilege('anon', 'public.coordinator_district_overview()', 'execute'), 'signed-out users cannot');
select is(
  (select count(*) from pg_proc where proname = 'coordinator_district_overview' and prosecdef and 'search_path=""' = any (proconfig))::int,
  1, 'runs as owner with an empty search path');

select * from finish();
rollback;
