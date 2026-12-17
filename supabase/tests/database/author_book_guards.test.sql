-- An author cannot delete or re-scope a book in review, and can still work on a draft.
-- Run with: npx supabase test db
-- The locks need two connections and are not covered here; they were checked by hand.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

insert into public.institutions (name) values ('Guard College');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000fb001', 'guard-author@example.test'),
  ('00000000-0000-0000-0000-0000000fb002', 'guard-reviewer@example.test'),
  ('00000000-0000-0000-0000-0000000fb003', 'guard-coordinator@example.test');
update public.users set institution = 'Guard College', roles = '{author}'      where id = '00000000-0000-0000-0000-0000000fb001';
update public.users set institution = 'Guard College', roles = '{coordinator}' where id = '00000000-0000-0000-0000-0000000fb003';

insert into public.documents (id, author_id, title, submission_scope, is_draft) values
  ('00000000-0000-0000-0000-0000000fd001', '00000000-0000-0000-0000-0000000fb001', 'In progress', '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd002', '00000000-0000-0000-0000-0000000fb001', 'Submitted',   '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd003', '00000000-0000-0000-0000-0000000fb001', 'Assigned',    '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd004', '00000000-0000-0000-0000-0000000fb001', 'Draft',       '{organization}', true),
  ('00000000-0000-0000-0000-0000000fd007', '00000000-0000-0000-0000-0000000fb001', 'Draft in review', '{organization}', true),
  ('00000000-0000-0000-0000-0000000fd011', '00000000-0000-0000-0000-0000000fb001', 'Notes',            '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd012', '00000000-0000-0000-0000-0000000fb001', 'Score comment',    '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd013', '00000000-0000-0000-0000-0000000fb001', 'Rubric submitted', '{organization}', true),
  ('00000000-0000-0000-0000-0000000fd014', '00000000-0000-0000-0000-0000000fb001', 'Blank notes',      '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd015', '00000000-0000-0000-0000-0000000fb001', 'Submitted once',   '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd016', '00000000-0000-0000-0000-0000000fb001', 'Started once',     '{organization}', false),
  ('00000000-0000-0000-0000-0000000fd017', '00000000-0000-0000-0000-0000000fb001', 'Annotated',        '{organization}', false);
insert into public.document_rubrics (document_id, rubric_id)
  select d.id, r.id from public.documents d cross join lateral (select id from public.rubrics where is_preset order by title limit 1) r
   where d.author_id = '00000000-0000-0000-0000-0000000fb001';
alter table public.reviews disable trigger trg_enforce_all_criteria_scored;
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
  select v.doc::uuid, '00000000-0000-0000-0000-0000000fb002', r.id, v.status::public.review_status
    from (values ('00000000-0000-0000-0000-0000000fd001', 'in_progress'),
                 ('00000000-0000-0000-0000-0000000fd002', 'submitted'),
                 ('00000000-0000-0000-0000-0000000fd003', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd007', 'in_progress'),
                 ('00000000-0000-0000-0000-0000000fd011', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd012', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd013', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd014', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd015', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd016', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd017', 'assigned')) v(doc, status)
   cross join lateral (select id from public.rubrics where is_preset order by title limit 1) r;
alter table public.reviews enable trigger trg_enforce_all_criteria_scored;
insert into public.annotations (review_id, anchor, body)
  select id, '{"anchor_type":"text"}', 'Marked' from public.reviews where document_id = '00000000-0000-0000-0000-0000000fd017';
update public.reviews set submitted_at = now() where document_id = '00000000-0000-0000-0000-0000000fd015';
update public.reviews set started_at = now()   where document_id = '00000000-0000-0000-0000-0000000fd016';

-- The reviewer saves work while the reviews are still 'assigned', with their own rights.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000fb002","role":"authenticated"}', true);
update public.reviews set notes = 'My notes' where document_id = '00000000-0000-0000-0000-0000000fd011';
update public.reviews set notes = '  '       where document_id = '00000000-0000-0000-0000-0000000fd014';
insert into public.score_comments (review_id, rubric_item_id, score_level, body)
  select r.id, i.id, 'exceeds', 'Good' from public.reviews r
   cross join lateral (select id from public.rubric_items where rubric_id = r.rubric_id limit 1) i
   where r.document_id = '00000000-0000-0000-0000-0000000fd012';
insert into public.review_rubric_submissions (review_id, rubric_id)
  select id, rubric_id from public.reviews where document_id = '00000000-0000-0000-0000-0000000fd013';

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000fb001","role":"authenticated"}', true);

-- ── Deleting ─────────────────────────────────────────────────
select is((select count(*)::int from public.reviews), 0, 'the author sees none of these reviews');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd001' $$,
  '42501', 'Cannot delete a submission that is under review or has been reviewed.', 'a book under review is not deleted');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd002' $$,
  '42501', null, 'nor one with a submitted review');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd015' $$,
  '42501', null, 'nor one whose review was submitted before and is empty now');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd016' $$,
  '42501', null, 'or was started before');

select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd011' $$,
  '42501', null, 'nor one whose assigned review has notes');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd012' $$,
  '42501', null, 'or a score comment');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd013' $$,
  '42501', null, 'or a submitted rubric');
select throws_ok($$ update public.documents set submission_scope = '{public}' where id = '00000000-0000-0000-0000-0000000fd013' $$,
  '42501', null, 'and a draft with a submitted rubric keeps its scope');
select throws_ok($$ delete from public.document_rubrics where document_id = '00000000-0000-0000-0000-0000000fd011' $$,
  '42501', null, 'and its rubrics');
select throws_ok($$ delete from public.document_rubrics where document_id = '00000000-0000-0000-0000-0000000fd007' $$,
  '42501', null, 'a draft with a started review keeps its rubrics too');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd017' $$,
  '42501', null, 'a book whose assigned review has an annotation is not deleted');
select lives_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd014' $$, 'blank notes are not work');

-- ── Where it was sent, and the release ───────────────────────
select throws_ok($$ update public.documents set submission_scope = '{public}' where id = '00000000-0000-0000-0000-0000000fd002' $$,
  '42501', 'A book that was submitted or is under review cannot go back to a draft or change where it was sent.', 'a submitted book keeps its scope');
select throws_ok($$ update public.documents set is_draft = true where id = '00000000-0000-0000-0000-0000000fd002' $$,
  '42501', null, 'and does not become a draft again');
select throws_ok($$ update public.documents set coordinator_upload = true where id = '00000000-0000-0000-0000-0000000fd003' $$,
  '42501', null, 'or leave the coordinator''s list');
select throws_ok($$ update public.documents set coordinator_released_at = now() where id = '00000000-0000-0000-0000-0000000fd003' $$,
  '42501', 'Only the coordinator can release a book.', 'an author does not release their own book');

select throws_ok($$ update public.documents set submission_scope = '{public}' where id = '00000000-0000-0000-0000-0000000fd007' $$,
  '42501', null, 'a draft that already has a review keeps its scope too');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd007' $$,
  '42501', null, 'and is not deleted');

-- ── Rubrics ──────────────────────────────────────────────────
select throws_ok($$ delete from public.document_rubrics where document_id = '00000000-0000-0000-0000-0000000fd001' $$,
  '42501', 'The rubrics of a book that was submitted or is under review cannot change.', 'a book under review keeps its rubrics');
select throws_ok(
  $$ insert into public.document_rubrics (document_id, rubric_id)
     select '00000000-0000-0000-0000-0000000fd001', id from public.rubrics where is_preset order by title offset 1 limit 1 $$,
  '42501', null, 'and gets no new one');
select throws_ok($$ delete from public.document_rubrics where document_id = '00000000-0000-0000-0000-0000000fd003' $$,
  '42501', null, 'nor does a submitted book whose review has not started');
select lives_ok($$ update public.documents set coordinator_upload = false where id = '00000000-0000-0000-0000-0000000fd003' $$,
  'writing the same value is fine');
select lives_ok($$ delete from public.document_rubrics where document_id = '00000000-0000-0000-0000-0000000fd004' $$,
  'the rubrics of a draft can be removed');
select lives_ok(
  $$ insert into public.document_rubrics (document_id, rubric_id)
     select '00000000-0000-0000-0000-0000000fd004', id from public.rubrics where is_preset order by title limit 2 $$,
  'and chosen again');

-- A page open since before the guard, or a second window, submits before saving the rubrics.
select lives_ok($$ insert into public.documents (id, author_id, title, submission_scope, is_draft)
                   values ('00000000-0000-0000-0000-0000000fd021', '00000000-0000-0000-0000-0000000fb001', 'No rubrics yet', '{organization}', false) $$,
  'a book can be submitted before its rubrics');
select lives_ok(
  $$ insert into public.document_rubrics (document_id, rubric_id, assigned_at)
     select '00000000-0000-0000-0000-0000000fd021', id, now() + interval '1 year' from public.rubrics where is_preset order by title limit 2 $$,
  'and then gets them');
reset role;
update public.document_rubrics set assigned_at = assigned_at - interval '1 minute' where document_id = '00000000-0000-0000-0000-0000000fd021';
set local role authenticated;
select throws_ok(
  $$ insert into public.document_rubrics (document_id, rubric_id)
     select '00000000-0000-0000-0000-0000000fd021', id from public.rubrics where is_preset order by title offset 2 limit 1 $$,
  '42501', null, 'but only once: its date was set by the database, not the author');

-- ── What an author still does ────────────────────────────────
select lives_ok($$ update public.documents set title = 'Renamed', report_status = 'private' where id = '00000000-0000-0000-0000-0000000fd002' $$,
  'an author changes the title and the report status');
select lives_ok($$ update public.documents set submission_scope = '{public}' where id = '00000000-0000-0000-0000-0000000fd004' $$,
  'changes where a draft will go');
select lives_ok($$ update public.documents set submission_scope = '{organization}', is_draft = false where id = '00000000-0000-0000-0000-0000000fd004' $$,
  'submits it, changing the scope at the same time');
select lives_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd003' $$,
  'deletes a book whose review has not started');
select lives_ok(
  $$ insert into public.documents (id, author_id, title, submission_scope, is_draft, coordinator_released_at)
     values ('00000000-0000-0000-0000-0000000fd005', auth.uid(), 'New', '{organization}', false, now()) $$,
  'and submits a new book');
select is((select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-0000000fd005'), null,
  'which is not released yet');
insert into public.documents (id, author_id, title, is_draft) values ('00000000-0000-0000-0000-0000000fd006', auth.uid(), 'Draft 2', true);
select lives_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd006' $$, 'a draft is deleted');
select ok(not public.book_has_started_review('00000000-0000-0000-0000-0000000fd003', false), 'the check is false for a book without work');

-- ── Others ───────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000fb002","role":"authenticated"}', true);
select ok(not public.book_has_started_review('00000000-0000-0000-0000-0000000fd001', true), 'nobody but the author learns anything from the check');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000fb003","role":"authenticated"}', true);
select lives_ok($$ select public.release_document('00000000-0000-0000-0000-0000000fd005') $$, 'the coordinator releases a book');
reset role;
select isnt((select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-0000000fd005'), null, 'and it is saved');
select is((select count(*)::int from public.reviews where document_id in ('00000000-0000-0000-0000-0000000fd001', '00000000-0000-0000-0000-0000000fd002')), 2,
  'the reviews are still there');
select lives_ok($$ delete from auth.users where id = '00000000-0000-0000-0000-0000000fb001' $$,
  'the team can still remove an author whose books have reviews');
select is((select count(*)::int from public.reviews where reviewer_id = '00000000-0000-0000-0000-0000000fb002'), 0, 'and the reviews go with the books');
select lives_ok($$ delete from auth.users where id = '00000000-0000-0000-0000-0000000fb002' $$, 'and a reviewer account');
select is((select count(*)::int from public.documents where author_id = '00000000-0000-0000-0000-0000000fb001'), 0, 'no book is left');

select * from finish();
rollback;
