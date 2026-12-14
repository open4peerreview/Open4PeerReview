-- Coordinator API, step 2: the dashboard read and accepting a submission.
--   coordinator_dashboard_snapshot(institution) returns one college's data for
--   the views in lib/coordinator/views.ts. coordinator_accept_submission(book)
--   accepts a book once and records it.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(54);

-- Books here are sent to their author's college, as the submission form does.
alter table public.documents alter column submission_scope set default '{organization}';

-- ── Fixtures ─────────────────────────────────────────────────
-- Alpha and Beta are in one district; Gamma is in none.
-- Rubric A = Accessibility (8 criteria), C = Copy Editing (10 criteria).

insert into public.districts (id, name) values
  ('d1000000-0000-0000-0000-000000000001', 'Test District');

insert into public.institutions (id, name, district_id) values
  ('c1000000-0000-0000-0000-000000000001', 'Alpha College', 'd1000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000002', 'Beta College',  'd1000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000003', 'Gamma College', null);

insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'dash-coord-a@example.test'),
  ('b1000000-0000-0000-0000-000000000002', 'dash-coord-b@example.test'),
  ('b1000000-0000-0000-0000-000000000003', 'dash-district@example.test'),
  ('b1000000-0000-0000-0000-000000000004', 'dash-revoked@example.test'),
  ('b1000000-0000-0000-0000-000000000005', 'dash-outsider@example.test'),
  ('b1000000-0000-0000-0000-000000000010', 'dash-author@example.test'),
  ('b1000000-0000-0000-0000-000000000011', 'dash-r1@example.test'),
  ('b1000000-0000-0000-0000-000000000012', 'dash-r2@example.test'),
  ('b1000000-0000-0000-0000-000000000013', 'dash-r3@example.test'),
  ('b1000000-0000-0000-0000-000000000014', 'dash-r4@example.test'),
  ('b1000000-0000-0000-0000-000000000015', 'dash-r5@example.test'),
  ('b1000000-0000-0000-0000-000000000016', 'dash-r6@example.test'),
  ('b1000000-0000-0000-0000-000000000017', 'dash-r7@example.test'),
  ('b1000000-0000-0000-0000-000000000020', 'dash-author-b@example.test'),
  ('b1000000-0000-0000-0000-000000000021', 'dash-author-g@example.test');

update public.users u set
  display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('b1000000-0000-0000-0000-000000000001'::uuid, 'Ada Coord',     'Alpha College', '{coordinator}'::text[]),
  ('b1000000-0000-0000-0000-000000000002'::uuid, 'Ben Coord',     'Beta College',  '{coordinator}'),
  ('b1000000-0000-0000-0000-000000000003'::uuid, 'Dee District',  null,            '{}'),
  ('b1000000-0000-0000-0000-000000000004'::uuid, 'Rev Oked',      'Alpha College', '{}'),
  ('b1000000-0000-0000-0000-000000000005'::uuid, 'Out Sider',     'Alpha College', '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000010'::uuid, 'Al Author',     'Alpha College', '{author}'),
  ('b1000000-0000-0000-0000-000000000011'::uuid, 'Rae One',       'Alpha College', '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000012'::uuid, 'Rae Two',       'Beta College',  '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000013'::uuid, 'Rae Three',     'Alpha College', '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000014'::uuid, 'Rae Four',      'Alpha College', '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000015'::uuid, 'Rae Five',      'Alpha College', '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000016'::uuid, 'Rae Six',       'Alpha College', '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000017'::uuid, 'Rae Seven',     'Alpha College', '{reviewer}'),
  ('b1000000-0000-0000-0000-000000000020'::uuid, 'Bo Author',     'Beta College',  '{author}'),
  ('b1000000-0000-0000-0000-000000000021'::uuid, 'Gil Author',    'Gamma College', '{author}')
) as v(id, name, college, roles)
where u.id = v.id;

-- Dee coordinates the whole district. Rev's college access was taken away.
insert into public.access_grants (user_id, district_id) values
  ('b1000000-0000-0000-0000-000000000003', 'd1000000-0000-0000-0000-000000000001');
insert into public.access_grants (user_id, institution_id, revoked_at) values
  ('b1000000-0000-0000-0000-000000000004', 'c1000000-0000-0000-0000-000000000001', now());

-- Books. The managing college comes from the author's college.
insert into public.documents (id, author_id, title, authors, subject_matter, platform, file_type, source_url, pages,
                              coordinator_released_at, cycle_closed_at, is_draft, public_review, created_at) values
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000010', 'Accepted Book', 'Al Author', 'biology', 'OpenStax', 'html',
   'https://oer.example.test/book/p1',
   '[{"url":"https://oer.example.test/book/p2","fingerprint":null},"https://oer.example.test/book/p3"]',
   '2026-12-01 09:00+00', null, false, true, '2026-11-30 09:00+00'),
  ('a1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000010', 'New Book', 'Al Author', 'biology', null, 'pdf',
   null, null, null, null, false, null, '2026-12-05 09:00+00'),
  ('a1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000001', 'Ada Draft', 'Ada Coord', 'biology', 'Pressbooks', 'html',
   null, null, null, null, true, false, '2026-12-06 09:00+00'),
  ('a1000000-0000-0000-0000-000000000004', 'b1000000-0000-0000-0000-000000000020', 'Beta Book', 'Bo Author', 'biology', null, 'pdf',
   null, null, null, null, false, false, '2026-12-02 09:00+00'),
  ('a1000000-0000-0000-0000-000000000005', 'b1000000-0000-0000-0000-000000000021', 'Gamma Book', 'Gil Author', 'biology', null, 'pdf',
   null, null, null, null, false, false, '2026-12-02 09:00+00'),
  ('a1000000-0000-0000-0000-000000000006', 'b1000000-0000-0000-0000-000000000010', 'Closed Book', 'Al Author', 'biology', null, 'pdf',
   null, null, null, '2026-12-07 09:00+00', false, false, '2026-11-01 09:00+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('a1000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('a1000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000003', 'a0000002-0000-0000-0000-000000000002');

-- Assignments on the accepted book. rubric_id null = made before step 3.
insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, accepted_at, removed_at, created_at) values
  ('91000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000011', 'b1000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-11-30 12:00+00', null, '2026-11-30 10:00+00'),
  ('91000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000012', 'b1000000-0000-0000-0000-000000000001', null, null, null, '2026-11-30 10:01+00'),
  ('91000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000013', 'b1000000-0000-0000-0000-000000000001', null, null, null, '2026-11-30 10:02+00'),
  ('91000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000014', 'b1000000-0000-0000-0000-000000000001', null, null, null, '2026-11-30 10:03+00'),
  ('91000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000015', 'b1000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', '2026-11-30 12:00+00', null, '2026-11-30 10:04+00'),
  ('91000000-0000-0000-0000-000000000006', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000016', 'b1000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', '2026-11-30 12:00+00', null, '2026-11-30 10:05+00'),
  ('91000000-0000-0000-0000-000000000007', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000017', 'b1000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', null, '2026-12-01 08:00+00', '2026-11-30 10:06+00');

-- Rae Four declined through the old screen, which only wrote review_declines.
-- Saved before the decline trigger existed, so it must not run here.
set local session_replication_role = replica;
insert into public.review_declines (document_id, reviewer_id, note, created_at) values
  ('a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000014', 'Too busy', '2026-12-01 07:00+00');
set local session_replication_role = origin;

-- Reviews. Draft text is marked SECRET so a leak would show.
insert into public.reviews (id, document_id, rubric_id, reviewer_id, status, coordinator_approval, coordinator_note, coordinator_decided_at, notes, overall_comment) values
  -- Rae One: rubric A, plus an old rubric C row holding one of her rubric A scores.
  ('81000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000011', 'in_progress', null, null, null, 'SECRET notes', 'SECRET overall'),
  ('81000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000011', 'in_progress', null, null, null, null, null),
  -- Rae Two (old assignment, never accepted): A was submitted on the C row; C is released.
  ('81000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000012', 'in_progress', 'pending', null, null, null, null),
  ('81000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000012', 'submitted', 'approved', null, '2026-12-03 09:00+00', null, null),
  -- Rae Five: returned on C.
  ('81000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000015', 'in_progress', 'changes_requested', 'Fix C2', '2026-12-04 09:00+00', null, null);

insert into public.review_rubric_submissions (review_id, rubric_id, submitted_at) values
  ('81000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 09:00+00'),
  ('81000000-0000-0000-0000-000000000004', 'a0000002-0000-0000-0000-000000000002', '2026-12-02 09:00+00');

insert into public.review_scores (review_id, rubric_item_id, criterion_scores, score, comment, created_at, updated_at) values
  -- A1: two levels. A2: an empty row, not counted. A3 (on the C row): old single score with an old comment.
  ('81000000-0000-0000-0000-000000000001', '13b858b9-f996-448b-a2e2-96664847a774', '{exemplifies,exceeds}', null, null, '2026-12-01 10:00+00', '2026-12-01 10:00+00'),
  ('81000000-0000-0000-0000-000000000001', '68a5ae85-9dbd-443e-9dd2-e1f168e05f10', '{}', null, null, '2026-12-07 10:00+00', '2026-12-07 10:00+00'),
  ('81000000-0000-0000-0000-000000000002', 'd28821fd-66b3-4489-adf0-c49670242c13', '{}', 'does_not_meet', 'SECRET old comment', '2026-12-02 10:00+00', '2026-12-02 10:00+00'),
  -- A1 saved again, earlier, on the C row. Only the latest save of a criterion counts.
  ('81000000-0000-0000-0000-000000000002', '13b858b9-f996-448b-a2e2-96664847a774', '{does_not_meet}', null, null, '2026-11-29 10:00+00', '2026-11-29 10:00+00'),
  -- A rubric C score of Rae One's: she has no C assignment, so it shows as C work of its own, not under A.
  ('81000000-0000-0000-0000-000000000002', '40fa4bd9-9289-4f30-a600-320d22c41cf1', '{exceeds}', null, null, '2026-12-08 10:00+00', '2026-12-08 10:00+00');

insert into public.score_comments (review_id, rubric_item_id, score_level, body, created_at) values
  ('81000000-0000-0000-0000-000000000001', '13b858b9-f996-448b-a2e2-96664847a774', 'exceeds', 'SECRET comment', '2026-12-03 10:00+00');

insert into public.annotations (review_id, rubric_item_id, anchor, body, created_at, updated_at) values
  ('81000000-0000-0000-0000-000000000001', '13b858b9-f996-448b-a2e2-96664847a774', '{}', 'SECRET annotation', '2026-12-04 10:00+00', '2026-12-04 10:00+00'),
  ('81000000-0000-0000-0000-000000000001', null, '{}', 'SECRET loose annotation', '2026-12-04 09:00+00', '2026-12-04 09:00+00'),
  ('81000000-0000-0000-0000-000000000002', null, '{}', 'SECRET C annotation', '2026-12-08 11:00+00', '2026-12-08 11:00+00');

-- Each save above moved reviews.updated_at to now. Set it back to before the work.
alter table public.reviews disable trigger trg_reviews_updated_at;
update public.reviews set updated_at = '2026-11-28 10:00+00' where id::text like '81000000-%';
alter table public.reviews enable trigger trg_reviews_updated_at;

insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type, at) values
  ('a1000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000005', 'a0000002-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'review_returned', '2026-12-02 09:00+00'),
  ('a1000000-0000-0000-0000-000000000001', '91000000-0000-0000-0000-000000000005', 'a0000002-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'review_returned', '2026-12-04 09:00+00');

-- ── Helpers ──────────────────────────────────────────────────
-- err() runs a statement and returns 'CODE: message', or 'no error'.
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

-- Rubric letter for readable state lists.
create function pg_temp.letter(rubric text) returns text language sql as $$
  select case rubric when 'a0000001-0000-0000-0000-000000000001' then 'A' when 'a0000002-0000-0000-0000-000000000002' then 'C' else '?' end;
$$;

-- ── Who may read ─────────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_dashboard_snapshot(null) $$, '42501', null,
  'signed out: cannot call the dashboard read');

set local role authenticated;

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000005');
select is(pg_temp.err($$ select public.coordinator_dashboard_snapshot(null) $$),
  'FORBIDDEN: You do not have coordinator access.', 'a reviewer without a grant is refused');

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000004');
select is(pg_temp.err($$ select public.coordinator_dashboard_snapshot(null) $$),
  'FORBIDDEN: You do not have coordinator access.', 'a revoked grant gives no access');

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_dashboard_snapshot('c1000000-0000-0000-0000-000000000001') $$),
  'FORBIDDEN: You do not have access to this college.', 'another college''s coordinator is refused');
insert into snap values ('coord-b', public.coordinator_dashboard_snapshot(null));

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_dashboard_snapshot('c1000000-0000-0000-0000-000000000099') $$),
  'FORBIDDEN: You do not have access to this college.', 'an unknown college is refused');
insert into snap values ('coord-a', public.coordinator_dashboard_snapshot(null));

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000003');
select is(pg_temp.err($$ select public.coordinator_dashboard_snapshot('c1000000-0000-0000-0000-000000000003') $$),
  'FORBIDDEN: You do not have access to this college.', 'a district account is refused outside its district');
insert into snap values ('district-default', public.coordinator_dashboard_snapshot(null));
insert into snap values ('district-beta', public.coordinator_dashboard_snapshot('c1000000-0000-0000-0000-000000000002'));

reset role;

-- ── Which college, and only its books ────────────────────────

select is((select body->>'userId' from snap where who = 'coord-a'), 'b1000000-0000-0000-0000-000000000001', 'the snapshot names the caller');
select is((select body->>'institutionId' from snap where who = 'coord-a'), 'c1000000-0000-0000-0000-000000000001',
  'without a college, a coordinator gets their own');
select is((select body->>'institutionId' from snap where who = 'coord-b'), 'c1000000-0000-0000-0000-000000000002',
  'the Beta coordinator gets Beta');
select is((select body->>'institutionId' from snap where who = 'district-default'), 'c1000000-0000-0000-0000-000000000001',
  'a district account without a college gets the first by name');

select is(
  (select string_agg(d->>'title', ', ' order by d->>'title') from snap, jsonb_array_elements(body->'data'->'docs') d where who = 'coord-a'),
  'Accepted Book, Closed Book, New Book', 'Alpha''s books only, without drafts');
select is(
  (select string_agg(d->>'title', ', ') from snap, jsonb_array_elements(body->'data'->'docs') d where who = 'district-beta'),
  'Beta Book', 'a district account can read another college of its district');
select is(
  (select string_agg(d->>'title', ', ') from snap, jsonb_array_elements(body->'data'->'docs') d where who = 'coord-b'),
  'Beta Book', 'the Beta coordinator reads Beta''s book');

select is(
  (select string_agg(g->>'institutionId', ',') from snap, jsonb_array_elements(body->'data'->'grants') g where who = 'coord-a'),
  'c1000000-0000-0000-0000-000000000001', 'only the caller''s active grants are included');
select is(
  (select string_agg(i->>'name', ', ' order by i->>'name') from snap, jsonb_array_elements(body->'data'->'institutions') i where who = 'coord-a'),
  'Alpha College, Beta College, Gamma College, Test University', 'every college is a form choice');

-- People: the caller, the books' authors and Alpha's reviewers. Not other colleges' coordinators.
select is(
  (select string_agg(u->>'email', ', ' order by u->>'email') from snap, jsonb_array_elements(body->'data'->'users') u where who = 'coord-a'),
  'dash-author@example.test, dash-coord-a@example.test, dash-outsider@example.test, dash-r1@example.test, dash-r3@example.test, '
  'dash-r4@example.test, dash-r5@example.test, dash-r6@example.test, dash-r7@example.test',
  'users: only the people the dashboard shows');

-- ── The book ─────────────────────────────────────────────────

create temp view doc1 as
  select d from snap, jsonb_array_elements(body->'data'->'docs') d
  where who = 'coord-a' and d->>'id' = 'a1000000-0000-0000-0000-000000000001';
create temp view doc2 as
  select d from snap, jsonb_array_elements(body->'data'->'docs') d
  where who = 'coord-a' and d->>'id' = 'a1000000-0000-0000-0000-000000000002';

select is((select d->'pages' from doc1),
  '[{"url":"https://oer.example.test/book/p1","title":null},{"url":"https://oer.example.test/book/p2","title":null},{"url":"https://oer.example.test/book/p3","title":null}]'::jsonb,
  'pages: the main link, then every extra page, old string pages included');
select is((select d->'pages' from doc2), '[]'::jsonb, 'a single-page book has no pages to choose');
select is((select d->>'acceptedAt' from doc1), '2026-12-01T09:00:00.000Z', 'acceptance is coordinator_released_at, in UTC');
select is((select d->'acceptedAt' from doc2), 'null'::jsonb, 'a new book is not accepted');
select is((select d->>'submittedById' from doc1), 'b1000000-0000-0000-0000-000000000010', 'an old book was submitted by its author');
select is((select d->>'managingId' from doc1), 'c1000000-0000-0000-0000-000000000001', 'the managing college');
select is((select d->'rubricIds' from doc1),
  '["a0000001-0000-0000-0000-000000000001","a0000002-0000-0000-0000-000000000002"]'::jsonb, 'the book''s rubrics');
select is((select d->>'fileType' || '/' || (d->>'platform') || '/' || (d->>'license') || '/' || (d->>'publicReview') from doc1),
  'html/OpenStax/cc_by/true', 'file type, platform, license and public review');
select is((select (d->>'platform') || '/' || (d->>'fileType') || '/' || (d->>'publicReview') from doc2),
  '/pdf/false', 'missing platform and public review become empty and false');

select is(
  (select jsonb_agg(x - 'savedAt') from snap, jsonb_array_elements(body->'data'->'drafts') x where who = 'coord-a'),
  '[{"id":"a1000000-0000-0000-0000-000000000003","ownerId":"b1000000-0000-0000-0000-000000000001","title":"Ada Draft","platform":"Pressbooks","rubricIds":["a0000002-0000-0000-0000-000000000002"]}]'::jsonb,
  'drafts: the caller''s own');
select is((select jsonb_array_length(body->'data'->'drafts') from snap where who = 'district-default'), 0, 'drafts are never someone else''s');

-- ── Assignments ──────────────────────────────────────────────

create temp view asg as
  select a from snap, jsonb_array_elements(body->'data'->'assignments') a where who = 'coord-a';

select is(
  (select string_agg(split_part(a->'reviewer'->>'email', '@', 1) || ' ' || pg_temp.letter(a->>'rubricId') || ' ' || (a->>'state'), ', '
     order by a->'reviewer'->>'email', pg_temp.letter(a->>'rubricId')) from asg),
  'dash-r1 A in_progress, dash-r1 C in_progress, dash-r2 A submitted, dash-r2 C released, dash-r3 A awaiting_acceptance, dash-r3 C awaiting_acceptance, '
  'dash-r4 A declined, dash-r4 C declined, dash-r5 C returned, dash-r6 C not_started, dash-r7 A removed',
  'every assignment state, old rows spread over their rubrics');

select is((select string_agg(a->>'id', ',' order by a->>'id') from asg where a->'reviewer'->>'email' = 'dash-r2@example.test'),
  '91000000-0000-0000-0000-000000000002:a0000001-0000-0000-0000-000000000001,91000000-0000-0000-0000-000000000002:a0000002-0000-0000-0000-000000000002',
  'an old row shown under two rubrics gets one id per rubric');
select is((select a->>'id' from asg where a->'reviewer'->>'email' = 'dash-r1@example.test' and pg_temp.letter(a->>'rubricId') = 'A'), '91000000-0000-0000-0000-000000000001',
  'a row with a rubric keeps its own id');

select is((select a->'progress' from asg where a->'reviewer'->>'email' = 'dash-r1@example.test' and pg_temp.letter(a->>'rubricId') = 'A'),
  '{"criteriaRated":2,"criteriaTotal":8,"commentCount":3,"annotationCount":2,"ratingSpread":{"doesNotMeet":1,"exemplifies":1,"exceeds":1},"lastActivityAt":"2026-12-04T10:00:00.000Z"}'::jsonb,
  'progress counts by the criterion''s rubric and skips empty rows');
select is((select a->'progress' from asg where a->'reviewer'->>'email' = 'dash-r6@example.test'),
  '{"criteriaRated":0,"criteriaTotal":10,"commentCount":0,"annotationCount":0,"ratingSpread":{"doesNotMeet":0,"exemplifies":0,"exceeds":0},"lastActivityAt":null}'::jsonb,
  'accepted with nothing saved: zero progress');
select is((select count(*)::int from asg where a->'reviewer'->>'email' in ('dash-r3@example.test', 'dash-r7@example.test') and a->'progress' <> 'null'::jsonb),
  0, 'no progress before acceptance');
select ok((select bool_and(a->'progress' <> 'null'::jsonb) from asg where a->'reviewer'->>'email' = 'dash-r2@example.test'),
  'old work submitted without an acceptance record still shows progress');

select is(
  (select (a->>'submittedAt') || ' ' || coalesce(a->>'releasedAt', '-') || ' ' || (a->>'reviewId') from asg
    where a->'reviewer'->>'email' = 'dash-r2@example.test' and pg_temp.letter(a->>'rubricId') = 'C'),
  '2026-12-02T09:00:00.000Z 2026-12-03T09:00:00.000Z 81000000-0000-0000-0000-000000000004', 'submitted and released times, and the review');
select is(
  (select (a->>'returnCount') || ' ' || (a->>'returnNote') from asg where a->'reviewer'->>'email' = 'dash-r5@example.test'),
  '2 Fix C2', 'returns are counted from events; the note comes from the review');
select is(
  (select string_agg(distinct (a->>'declineNote') || ' ' || (a->>'endedAt'), ',') from asg where a->'reviewer'->>'email' = 'dash-r4@example.test'),
  'Too busy 2026-12-01T07:00:00.000Z', 'a decline from the old screen shows its note and time');
select is(
  (select (a->>'endedAt') from asg where a->'reviewer'->>'email' = 'dash-r7@example.test'),
  '2026-12-01T08:00:00.000Z', 'removal time');
select is(
  (select a->'reviewer' || jsonb_build_object('credit', a->'creditId', 'pay', a->'compensation') from asg where a->'reviewer'->>'email' = 'dash-r2@example.test' limit 1),
  '{"userId":"b1000000-0000-0000-0000-000000000012","name":"Rae Two","email":"dash-r2@example.test","institutionId":"c1000000-0000-0000-0000-000000000002","credit":"c1000000-0000-0000-0000-000000000002","pay":null}'::jsonb,
  'the reviewer, their college and the credited college');

select ok((select body::text not like '%SECRET%' from snap where who = 'coord-a'), 'no review text, notes or annotation text in the snapshot');

-- ── The functions are locked down ────────────────────────────

select ok(not has_function_privilege('anon', 'public.coordinator_dashboard_snapshot(uuid)', 'execute'), 'anon cannot run the dashboard read');
select ok(not has_function_privilege('authenticated', 'public.coordinator_can_manage(uuid, uuid)', 'execute'), 'clients cannot call the access check');
select is(
  (select count(*)::int from pg_proc where proname in ('coordinator_dashboard_snapshot', 'coordinator_accept_submission')
     and prosecdef and 'search_path=""' = any (proconfig)),
  2, 'both functions run as owner with an empty search_path');

-- ── Accepting a submission ───────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000002') $$, '42501', null,
  'signed out: cannot accept');

set local role authenticated;
select pg_temp.sign_in('b1000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: Another college manages this book.', 'another college''s coordinator cannot accept');

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000004');
select is(pg_temp.err($$ select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: Another college manages this book.', 'a revoked grant cannot accept');

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000099') $$),
  'NOT_FOUND: Book not found.', 'an unknown book');
select is(pg_temp.err($$ select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000003') $$),
  'NOT_FOUND: Book not found.', 'a draft is not a submission');
select is(pg_temp.err($$ select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000006') $$),
  'CONFLICT: This cycle is closed.', 'a closed cycle cannot be accepted');

select is(
  (select jsonb_build_object('college', r ->> 'institutionId', 'acceptedAt', d ->> 'acceptedAt' is not null)
     from (select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000002') as r) x,
          jsonb_array_elements(r -> 'data' -> 'docs') d
    where d ->> 'id' = 'a1000000-0000-0000-0000-000000000002'),
  '{"college": "c1000000-0000-0000-0000-000000000001", "acceptedAt": true}',
  'the managing coordinator accepts; the college''s data comes back with the book accepted');
select is(pg_temp.err($$ select public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000002') $$),
  'CONFLICT: This submission is already accepted.', 'only once');

select pg_temp.sign_in('b1000000-0000-0000-0000-000000000003');
select is(public.coordinator_accept_submission('a1000000-0000-0000-0000-000000000004') ->> 'institutionId',
  'c1000000-0000-0000-0000-000000000002', 'a district account accepts in another college of its district');

reset role;
select ok((select coordinator_released_at is not null from public.documents where id = 'a1000000-0000-0000-0000-000000000002'),
  'the book is accepted');
select is(
  (select string_agg(document_id::text || ' ' || type || ' ' || actor_id::text, ', ' order by at, document_id) from public.coordinator_events
    where type = 'submission_accepted' and document_id::text like 'a1000000-%'),
  'a1000000-0000-0000-0000-000000000002 submission_accepted b1000000-0000-0000-0000-000000000001, '
  'a1000000-0000-0000-0000-000000000004 submission_accepted b1000000-0000-0000-0000-000000000003',
  'each acceptance is recorded once, with who did it');

select * from finish();
rollback;
