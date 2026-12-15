-- An author cannot delete or re-scope a book in review, and can still work on a draft.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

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
  ('00000000-0000-0000-0000-0000000fd007', '00000000-0000-0000-0000-0000000fb001', 'Draft in review', '{organization}', true);
insert into public.document_rubrics (document_id, rubric_id)
  select d.id, r.id from public.documents d cross join lateral (select id from public.rubrics where is_preset order by title limit 1) r
   where d.author_id = '00000000-0000-0000-0000-0000000fb001';
alter table public.reviews disable trigger trg_enforce_all_criteria_scored;
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
  select v.doc::uuid, '00000000-0000-0000-0000-0000000fb002', r.id, v.status::public.review_status
    from (values ('00000000-0000-0000-0000-0000000fd001', 'in_progress'),
                 ('00000000-0000-0000-0000-0000000fd002', 'submitted'),
                 ('00000000-0000-0000-0000-0000000fd003', 'assigned'),
                 ('00000000-0000-0000-0000-0000000fd007', 'in_progress')) v(doc, status)
   cross join lateral (select id from public.rubrics where is_preset order by title limit 1) r;
alter table public.reviews enable trigger trg_enforce_all_criteria_scored;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000fb001","role":"authenticated"}', true);

-- ── Deleting ─────────────────────────────────────────────────
select is((select count(*)::int from public.reviews), 0, 'the author sees none of these reviews');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd001' $$,
  '42501', 'Cannot delete a submission that is under review or has been reviewed.', 'a book under review is not deleted');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd002' $$,
  '42501', null, 'nor one with a submitted review');

-- ── Where it was sent, and the release ───────────────────────
select throws_ok($$ update public.documents set submission_scope = '{public}' where id = '00000000-0000-0000-0000-0000000fd002' $$,
  '42501', 'A submitted book cannot go back to a draft or change where it was sent.', 'a submitted book keeps its scope');
select throws_ok($$ update public.documents set is_draft = true where id = '00000000-0000-0000-0000-0000000fd002' $$,
  '42501', null, 'and does not become a draft again');
select throws_ok($$ update public.documents set coordinator_released_at = now() where id = '00000000-0000-0000-0000-0000000fd003' $$,
  '42501', 'Only the coordinator can release a book.', 'an author does not release their own book');

select throws_ok($$ update public.documents set submission_scope = '{public}' where id = '00000000-0000-0000-0000-0000000fd007' $$,
  '42501', null, 'a draft that already has a review keeps its scope too');
select throws_ok($$ delete from public.documents where id = '00000000-0000-0000-0000-0000000fd007' $$,
  '42501', null, 'and is not deleted');

-- ── Rubrics ──────────────────────────────────────────────────
select throws_ok($$ delete from public.document_rubrics where document_id = '00000000-0000-0000-0000-0000000fd001' $$,
  '42501', 'The rubrics of a book under review cannot change.', 'a book under review keeps its rubrics');
select throws_ok(
  $$ insert into public.document_rubrics (document_id, rubric_id)
     select '00000000-0000-0000-0000-0000000fd001', id from public.rubrics where is_preset order by title offset 1 limit 1 $$,
  '42501', null, 'and gets no new one');
select lives_ok($$ delete from public.document_rubrics where document_id = '00000000-0000-0000-0000-0000000fd004' $$,
  'the rubrics of a draft can be removed');
select lives_ok(
  $$ insert into public.document_rubrics (document_id, rubric_id)
     select '00000000-0000-0000-0000-0000000fd004', id from public.rubrics where is_preset order by title limit 2 $$,
  'and chosen again');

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
select ok(not public.book_has_started_review('00000000-0000-0000-0000-0000000fd003'), 'the check is false for a book without work');

-- ── Others ───────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000fb002","role":"authenticated"}', true);
select ok(not public.book_has_started_review('00000000-0000-0000-0000-0000000fd001'), 'nobody but the author learns anything from the check');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000fb003","role":"authenticated"}', true);
select lives_ok($$ select public.release_document('00000000-0000-0000-0000-0000000fd005') $$, 'the coordinator releases a book');
reset role;
select isnt((select coordinator_released_at from public.documents where id = '00000000-0000-0000-0000-0000000fd005'), null, 'and it is saved');
select is((select count(*)::int from public.reviews where document_id in ('00000000-0000-0000-0000-0000000fd001', '00000000-0000-0000-0000-0000000fd002')), 2,
  'the reviews are still there');
select lives_ok($$ delete from auth.users where id = '00000000-0000-0000-0000-0000000fb002' $$, 'a reviewer account can still be removed by the team');

select lives_ok($$ delete from auth.users where id = '00000000-0000-0000-0000-0000000fb001' $$, 'and an author account');
select is((select count(*)::int from public.documents where author_id = '00000000-0000-0000-0000-0000000fb001'), 0, 'with its books');

select * from finish();
rollback;
