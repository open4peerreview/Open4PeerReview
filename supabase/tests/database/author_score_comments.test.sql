-- An author reads a reviewer's score comments exactly when they can read the score.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000a101', 'comments-author@example.test'),
  ('00000000-0000-0000-0000-00000000a102', 'comments-other-author@example.test'),
  ('00000000-0000-0000-0000-00000000a103', 'comments-reviewer@example.test'),
  ('00000000-0000-0000-0000-00000000a104', 'comments-other-reviewer@example.test');

insert into public.documents (id, author_id, title, submission_scope, is_draft) values
  ('00000000-0000-0000-0000-00000000a201', '00000000-0000-0000-0000-00000000a101', 'College book', '{organization}', false),
  ('00000000-0000-0000-0000-00000000a202', '00000000-0000-0000-0000-00000000a101', 'Public book',  '{public}',       false),
  ('00000000-0000-0000-0000-00000000a203', '00000000-0000-0000-0000-00000000a102', 'Someone else''s book', '{public}', false);

-- One review per case, each with one score and one comment on the same criterion.
create temp table cases (review_id uuid, document_id uuid, approval text, submitted boolean, name text, rubric_no int);
insert into cases values
  ('00000000-0000-0000-0000-00000000a301', '00000000-0000-0000-0000-00000000a201', 'approved',          true,  'approved',      1),
  ('00000000-0000-0000-0000-00000000a302', '00000000-0000-0000-0000-00000000a201', 'pending',           true,  'pending',       2),
  ('00000000-0000-0000-0000-00000000a303', '00000000-0000-0000-0000-00000000a201', 'changes_requested', true,  'returned',      3),
  ('00000000-0000-0000-0000-00000000a304', '00000000-0000-0000-0000-00000000a201', 'approved',          false, 'not submitted', 4),
  ('00000000-0000-0000-0000-00000000a305', '00000000-0000-0000-0000-00000000a202', null,                true,  'public',        1),
  ('00000000-0000-0000-0000-00000000a306', '00000000-0000-0000-0000-00000000a203', null,                true,  'other book',    1);
create temp table case_items as
  select c.*, r.id as rubric_id, (select i.id from public.rubric_items i where i.rubric_id = r.id order by i.sort_order limit 1) as item_id
  from cases c
  join (select id, row_number() over (order by title) as n from public.rubrics where is_preset) r on r.n = c.rubric_no;

-- Written as finished work, without the triggers that guard a live review.
set local session_replication_role = replica;
insert into public.reviews (id, document_id, reviewer_id, rubric_id, status, coordinator_approval)
  select review_id, document_id, '00000000-0000-0000-0000-00000000a103', rubric_id, 'in_progress', approval from case_items;
insert into public.review_rubric_submissions (review_id, rubric_id)
  select review_id, rubric_id from case_items where submitted;
insert into public.review_scores (review_id, document_id, rubric_item_id)
  select review_id, document_id, item_id from case_items;
insert into public.score_comments (review_id, rubric_item_id, score_level, body)
  select review_id, item_id, 'exceeds', name from case_items;
set local session_replication_role = origin;

select is((select count(*)::int from public.score_comments where review_id in (select review_id from cases)), 6,
  'all six cases are set up');
grant select on cases to authenticated;

-- The author.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a101","role":"authenticated"}', true);
select isnt_empty($$ select 1 from public.score_comments where body = 'approved' $$,
  'an author reads the comments of an approved review');
select isnt_empty($$ select 1 from public.score_comments where body = 'public' $$,
  'and of a submitted review on a public book, which needs no approval');
select is_empty($$ select 1 from public.score_comments where body = 'pending' $$,
  'not before the coordinator decides');
select is_empty($$ select 1 from public.score_comments where body = 'returned' $$,
  'not when the coordinator sent the review back');
select is_empty($$ select 1 from public.score_comments where body = 'not submitted' $$,
  'not before the reviewer submits the rubric');
select is_empty($$ select 1 from public.score_comments where body = 'other book' $$,
  'and never on another author''s book');
select set_eq(
  $$ select review_id from public.score_comments $$,
  $$ select review_id from public.review_scores $$,
  'comments are visible for exactly the reviews whose scores are');

update public.score_comments set body = 'changed' where body = 'approved';
delete from public.score_comments where body = 'public';
select set_eq($$ select body from public.score_comments $$, array['approved', 'public'],
  'an author cannot change or delete a comment');

-- Everyone else.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a104","role":"authenticated"}', true);
select is_empty($$ select 1 from public.score_comments where review_id in (select review_id from cases) $$,
  'another reviewer reads none');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000a103","role":"authenticated"}', true);
select is((select count(*)::int from public.score_comments where review_id in (select review_id from cases)), 6,
  'the reviewer still reads all their own');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is_empty($$ select 1 from public.score_comments $$, 'a signed-out visitor reads none');

select * from finish();
rollback;
