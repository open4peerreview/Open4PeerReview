-- Coordinator API, reviewer side: a reviewer's own current work.
--   coordinator_my_assignments()   listMyAssignments
-- Only the caller's assignments that have not ended, and only what the
-- reviewer's list shows about each book.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- ── Fixtures ─────────────────────────────────────────────────
-- Rubric A = Accessibility, C = Copy Editing. Rae is at Beta; the books are Alpha's.

insert into public.institutions (id, name) values
  ('c6000000-0000-0000-0000-000000000001', 'Mw Alpha'),
  ('c6000000-0000-0000-0000-000000000002', 'Mw Beta');

insert into auth.users (id, email) values
  ('b6000000-0000-0000-0000-000000000001', 'mw-coord@example.test'),
  ('b6000000-0000-0000-0000-000000000010', 'mw-author@example.test'),
  ('b6000000-0000-0000-0000-000000000011', 'mw-rae@example.test'),
  ('b6000000-0000-0000-0000-000000000012', 'mw-other@example.test'),
  ('b6000000-0000-0000-0000-000000000013', 'mw-idle@example.test');

update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('b6000000-0000-0000-0000-000000000001'::uuid, 'Cy Coord',   'Mw Alpha', '{coordinator}'::text[]),
  ('b6000000-0000-0000-0000-000000000010'::uuid, 'Al Author',  'Mw Alpha', '{author}'),
  ('b6000000-0000-0000-0000-000000000011'::uuid, 'Rae Beta',   'Mw Beta',  '{reviewer}'),
  ('b6000000-0000-0000-0000-000000000012'::uuid, 'Oz Other',   'Mw Alpha', '{reviewer}'),
  ('b6000000-0000-0000-0000-000000000013'::uuid, 'Ida Idle',   'Mw Beta',  '{reviewer}')
) as v(id, name, college, roles)
where u.id = v.id;

insert into public.documents (id, author_id, title, authors, subject_matter, file_type, source_url, pages, is_draft,
                              submission_scope, coordinator_released_at, cycle_closed_at, created_at) values
  ('a6000000-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-000000000010', 'Book One', 'Al Author', 'biology', 'html',
   'https://mw.example.test/p1', '["https://mw.example.test/p2"]', false, '{organization}', '2026-12-01 09:00+00', null, '2026-11-30 09:00+00'),
  ('a6000000-0000-0000-0000-000000000002', 'b6000000-0000-0000-0000-000000000010', 'Declined Book', 'Al Author', 'biology', 'pdf',
   null, null, false, '{organization}', '2026-12-01 09:00+00', null, '2026-11-30 09:01+00'),
  ('a6000000-0000-0000-0000-000000000003', 'b6000000-0000-0000-0000-000000000010', 'Removed Book', 'Al Author', 'biology', 'pdf',
   null, null, false, '{organization}', '2026-12-01 09:00+00', null, '2026-11-30 09:02+00'),
  ('a6000000-0000-0000-0000-000000000004', 'b6000000-0000-0000-0000-000000000010', 'Old Book', 'Al Author', 'biology', 'pdf',
   null, null, false, '{organization}', '2026-12-01 09:00+00', null, '2026-11-30 09:03+00'),
  ('a6000000-0000-0000-0000-000000000005', 'b6000000-0000-0000-0000-000000000010', 'Pool Book', 'Al Author', 'biology', 'pdf',
   null, null, false, '{public}', null, null, '2026-11-30 09:04+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('a6000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a6000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('a6000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001'),
  ('a6000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001'),
  ('a6000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001'),
  ('a6000000-0000-0000-0000-000000000004', 'a0000002-0000-0000-0000-000000000002'),
  ('a6000000-0000-0000-0000-000000000005', 'a0000001-0000-0000-0000-000000000001');

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, page_scope, accepted_at, due_at,
                                         declined_at, decline_note, removed_at, created_at) values
  -- Rae: A of Book One, two pages, working.
  ('96000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-000000000011', 'b6000000-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001', '{https://mw.example.test/p2}', '2026-12-02 09:00+00', '2026-12-20', null, null, null, '2026-12-02 08:00+00'),
  -- Oz: C of Book One.
  ('96000000-0000-0000-0000-000000000002', 'a6000000-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-000000000012', 'b6000000-0000-0000-0000-000000000001',
   'a0000002-0000-0000-0000-000000000002', null, '2026-12-02 09:00+00', null, null, null, null, '2026-12-02 08:01+00'),
  -- Rae: declined, and removed.
  ('96000000-0000-0000-0000-000000000003', 'a6000000-0000-0000-0000-000000000002', 'b6000000-0000-0000-0000-000000000011', 'b6000000-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001', null, null, null, '2026-12-03 09:00+00', 'SECRET decline', null, '2026-12-02 08:02+00'),
  ('96000000-0000-0000-0000-000000000004', 'a6000000-0000-0000-0000-000000000003', 'b6000000-0000-0000-0000-000000000011', 'b6000000-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001', null, null, null, null, null, '2026-12-03 09:00+00', '2026-12-02 08:03+00'),
  -- Rae: an old assignment for the whole closed Old Book, not yet accepted.
  ('96000000-0000-0000-0000-000000000005', 'a6000000-0000-0000-0000-000000000004', 'b6000000-0000-0000-0000-000000000011', 'b6000000-0000-0000-0000-000000000001',
   null, null, null, null, null, null, null, '2026-12-02 08:04+00');
update public.documents set cycle_closed_at = '2026-12-08 09:00+00' where id = 'a6000000-0000-0000-0000-000000000004';

insert into public.reviews (id, document_id, rubric_id, reviewer_id, status, notes) values
  ('86000000-0000-0000-0000-000000000001', 'a6000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-000000000011', 'in_progress', 'SECRET notes'),
  ('86000000-0000-0000-0000-000000000002', 'a6000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b6000000-0000-0000-0000-000000000012', 'in_progress', 'SECRET other notes'),
  -- Rae picked the Pool Book from the old task pool: work without an assignment.
  ('86000000-0000-0000-0000-000000000003', 'a6000000-0000-0000-0000-000000000005', 'a0000001-0000-0000-0000-000000000001', 'b6000000-0000-0000-0000-000000000011', 'in_progress', null);

-- ── Helpers ──────────────────────────────────────────────────

create temp table snap (who text primary key, body jsonb);
grant select, insert on snap to anon, authenticated;

create function pg_temp.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
$$;

-- ── Who may call ─────────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_my_assignments() $$, '42501', null, 'signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b6000000-0000-0000-0000-000000000011');
insert into snap values ('rae', public.coordinator_my_assignments());
select pg_temp.sign_in('b6000000-0000-0000-0000-000000000013');
insert into snap values ('idle', public.coordinator_my_assignments());
reset role;

-- ── What comes back ──────────────────────────────────────────

select is((select body ->> 'userId' from snap where who = 'rae'), 'b6000000-0000-0000-0000-000000000011', 'returns the caller');
select is(
  (select jsonb_agg(a ->> 'id') from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a where who = 'rae'),
  '["96000000-0000-0000-0000-000000000001",
    "96000000-0000-0000-0000-000000000005:a0000001-0000-0000-0000-000000000001",
    "96000000-0000-0000-0000-000000000005:a0000002-0000-0000-0000-000000000002"]',
  'their current assignments only: not declined, removed, other reviewers'', or pool work without an assignment');
select is(
  (select jsonb_build_object('state', a ->> 'state', 'pages', a -> 'pages', 'dueAt', a ->> 'dueAt', 'reviewId', a ->> 'reviewId')
     from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a where who = 'rae' and a ->> 'id' = '96000000-0000-0000-0000-000000000001'),
  '{"state": "in_progress", "pages": ["https://mw.example.test/p2"], "dueAt": "2026-12-20", "reviewId": "86000000-0000-0000-0000-000000000001"}',
  'with its state, pages, due date and their own review');
select is(
  (select jsonb_agg(d order by d ->> 'title') from snap, jsonb_array_elements(body -> 'data' -> 'docs') d where who = 'rae'),
  '[{"id": "a6000000-0000-0000-0000-000000000001", "title": "Book One", "managingId": "c6000000-0000-0000-0000-000000000001", "closedAt": null,
     "pages": [{"url": "https://mw.example.test/p1", "title": null}, {"url": "https://mw.example.test/p2", "title": null}],
     "rubricIds": ["a0000001-0000-0000-0000-000000000001", "a0000002-0000-0000-0000-000000000002"]},
    {"id": "a6000000-0000-0000-0000-000000000004", "title": "Old Book", "managingId": "c6000000-0000-0000-0000-000000000001", "closedAt": "2026-12-08T09:00:00.000Z",
     "pages": [], "rubricIds": ["a0000001-0000-0000-0000-000000000001", "a0000002-0000-0000-0000-000000000002"]}]',
  'each book: title, pages, managing college and whether it is closed; nothing about its author');
select is(
  (select jsonb_agg(i ->> 'name') from snap, jsonb_array_elements(body -> 'data' -> 'institutions') i where who = 'rae'),
  '["Mw Alpha"]', 'the managing colleges');
select is(
  (select jsonb_agg(r ->> 'title' order by r ->> 'title') from snap, jsonb_array_elements(body -> 'data' -> 'rubrics') r where who = 'rae'),
  '["Accessibility", "Copy Editing"]', 'the rubrics of their work');
select is(
  (select jsonb_agg(u ->> 'name') from snap, jsonb_array_elements(body -> 'data' -> 'users') u where who = 'rae'),
  '["Rae Beta"]', 'no one else');
select is((select position('SECRET' in body::text) from snap where who = 'rae'), 0, 'no notes or decline text');
select is(
  (select body -> 'data' -> 'assignments' from snap where who = 'idle'), '[]'::jsonb, 'a reviewer with no work gets an empty list');

-- ── Locked down ──────────────────────────────────────────────

select ok(has_function_privilege('authenticated', 'public.coordinator_my_assignments()', 'execute')
          and not has_function_privilege('anon', 'public.coordinator_my_assignments()', 'execute'),
  'signed-in users only');
select is(
  (select count(*) from pg_proc where proname = 'coordinator_my_assignments' and prosecdef and 'search_path=""' = any (proconfig))::int,
  1, 'runs as owner with an empty search path');

select * from finish();
rollback;
