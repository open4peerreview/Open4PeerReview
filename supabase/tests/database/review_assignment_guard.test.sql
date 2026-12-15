-- A review stays on its book, rubric and reviewer, and a reviewer starts one only for assigned work.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000f101', 'assign-guard-author@example.test'),
  ('00000000-0000-0000-0000-00000000f102', 'assign-guard-whole-book@example.test'),
  ('00000000-0000-0000-0000-00000000f103', 'assign-guard-one-rubric@example.test'),
  ('00000000-0000-0000-0000-00000000f104', 'assign-guard-coordinator@example.test');
insert into public.institutions (name) values ('Guard College') on conflict do nothing;
update public.users set institution = 'Guard College', roles = '{author}'      where id = '00000000-0000-0000-0000-00000000f101';
update public.users set institution = 'Guard College', roles = '{reviewer}'    where id = '00000000-0000-0000-0000-00000000f102';
update public.users set institution = 'Guard College', roles = '{reviewer}'    where id = '00000000-0000-0000-0000-00000000f103';
update public.users set institution = 'Guard College', roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000f104';

-- f201: a college book. f202: a public book. f203: nobody is assigned to it.
insert into public.documents (id, author_id, title, submission_scope, is_draft, coordinator_released_at) values
  ('00000000-0000-0000-0000-00000000f201', '00000000-0000-0000-0000-00000000f101', 'College book',   '{organization}', false, now()),
  ('00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f101', 'Public book',    '{public}',       false, null),
  ('00000000-0000-0000-0000-00000000f203', '00000000-0000-0000-0000-00000000f101', 'Unassigned book', '{public}',      false, null);

create temp table rubric_no as
  select id, row_number() over (order by title) as n from public.rubrics where is_preset;
grant select on rubric_no to authenticated;

-- f102: the whole college book (old assign code). f103: rubric 1 of the public
-- book, and rubric 2 of it, which they declined.
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id, declined_at)
select '00000000-0000-0000-0000-00000000f201'::uuid, '00000000-0000-0000-0000-00000000f102'::uuid, '00000000-0000-0000-0000-00000000f104'::uuid, null::uuid, null::timestamptz
union all
select '00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f103', '00000000-0000-0000-0000-00000000f104', id, null from rubric_no where n = 1
union all
select '00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f103', '00000000-0000-0000-0000-00000000f104', id, now() from rubric_no where n = 2;

-- Work begun before assignments were recorded.
insert into public.reviews (id, document_id, reviewer_id, rubric_id, status)
select '00000000-0000-0000-0000-00000000f301', '00000000-0000-0000-0000-00000000f203', '00000000-0000-0000-0000-00000000f102', id, 'in_progress'
  from rubric_no where n = 1;

-- The reviewer assigned the whole college book.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f102","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.reviews (id, document_id, reviewer_id, rubric_id, status)
     select '00000000-0000-0000-0000-00000000f302', '00000000-0000-0000-0000-00000000f201', '00000000-0000-0000-0000-00000000f102', id, 'in_progress'
       from rubric_no where n = 1 $$,
  'a reviewer starts a review of a book they are assigned');
select lives_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select '00000000-0000-0000-0000-00000000f201', '00000000-0000-0000-0000-00000000f102', id, 'in_progress'
       from rubric_no where n = 2 $$,
  'with any rubric, when the assignment covers the whole book');
select throws_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select '00000000-0000-0000-0000-00000000f203', '00000000-0000-0000-0000-00000000f102', id, 'in_progress'
       from rubric_no where n = 2 $$,
  '42501', 'You are not assigned to review this.',
  'but not a review of a book nobody assigned them');
select throws_ok(
  $$ update public.reviews set document_id = '00000000-0000-0000-0000-00000000f203'
      where id = '00000000-0000-0000-0000-00000000f302' $$,
  '42501', 'A review cannot move to another book, rubric or reviewer.',
  'a reviewer cannot move their review to another book');
select throws_ok(
  $$ update public.reviews set rubric_id = (select id from rubric_no where n = 3)
      where id = '00000000-0000-0000-0000-00000000f302' $$,
  '42501', null, 'or to another rubric');
select throws_ok(
  $$ update public.reviews set reviewer_id = '00000000-0000-0000-0000-00000000f103'
      where id = '00000000-0000-0000-0000-00000000f302' $$,
  '42501', null, 'or hand it to another reviewer');
select lives_ok(
  $$ update public.reviews set overall_comment = 'Still saving'
      where id = '00000000-0000-0000-0000-00000000f301' $$,
  'work begun before assignments were recorded still saves');

-- The reviewer assigned one rubric of the public book.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f103","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select '00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f103', id, 'in_progress'
       from rubric_no where n = 1 $$,
  'a reviewer starts a review of the rubric they are assigned');
select throws_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select '00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f103', id, 'in_progress'
       from rubric_no where n = 3 $$,
  '42501', null, 'but not another rubric of the same book');
select throws_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select '00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f103', id, 'in_progress'
       from rubric_no where n = 2 $$,
  '42501', null, 'or a rubric they declined');

-- The book's coordinator may update reviews, but not move one.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000f104","role":"authenticated"}', true);
select throws_ok(
  $$ update public.reviews set document_id = '00000000-0000-0000-0000-00000000f203'
      where id = '00000000-0000-0000-0000-00000000f302' $$,
  '42501', null, 'the coordinator cannot move a review either');

reset role;
select is(
  (select document_id || '/' || rubric_id || '/' || reviewer_id from public.reviews where id = '00000000-0000-0000-0000-00000000f302'),
  (select '00000000-0000-0000-0000-00000000f201/' || id || '/00000000-0000-0000-0000-00000000f102' from rubric_no where n = 1),
  'the review is still on its book, rubric and reviewer');
select is(
  (select count(*)::int from public.reviews where document_id = '00000000-0000-0000-0000-00000000f203'),
  1, 'the unassigned book has only the work begun before');
select is(
  (select overall_comment from public.reviews where id = '00000000-0000-0000-0000-00000000f301'),
  'Still saving', 'and that work saved');
select is(
  (select count(*)::int from public.reviews where document_id = '00000000-0000-0000-0000-00000000f202'),
  1, 'the public book has only the assigned rubric''s review');

select * from finish();
rollback;
