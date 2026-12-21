-- Work that has ended cannot be changed from the review console, the extension
-- or a direct call, and work that has not ended still can.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

insert into public.institutions (id, name) values ('00000000-0000-0000-0000-0000000ec001', 'Ended College');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000eb001', 'ended-author@example.test'),
  ('00000000-0000-0000-0000-0000000eb002', 'ended-reviewer@example.test'),
  ('00000000-0000-0000-0000-0000000eb003', 'ended-coordinator@example.test'),
  ('00000000-0000-0000-0000-0000000eb004', 'ended-other@example.test');
update public.users set institution = 'Ended College', roles = '{author,reviewer}' where id = '00000000-0000-0000-0000-0000000eb001';
update public.users set institution = 'Ended College', roles = '{reviewer}'        where id = '00000000-0000-0000-0000-0000000eb002';
update public.users set institution = 'Ended College', roles = '{coordinator}'     where id = '00000000-0000-0000-0000-0000000eb003';
update public.users set institution = 'Ended College', roles = '{reviewer}'        where id = '00000000-0000-0000-0000-0000000eb004';

-- Seven cases, one rubric (the first preset) and one review each, all by the same reviewer.
create temp table cases (n int, name text, doc uuid, rev uuid, item uuid, rubric uuid) on commit drop;
insert into cases
select v.n, v.name,
       ('00000000-0000-0000-0000-0000000ed00' || v.n)::uuid, ('00000000-0000-0000-0000-0000000ee00' || v.n)::uuid,
       i.id, r.id
  from (values (1, 'open'), (2, 'removed'), (3, 'declined'), (4, 'closed'), (5, 'no assignment'), (6, 'asked again'), (7, 'submitted')) v(n, name)
 cross join lateral (select id from public.rubrics where is_preset order by title limit 1) r
 cross join lateral (select id from public.rubric_items where rubric_id = r.id order by id limit 1) i;
grant select on cases to authenticated;

insert into public.documents (id, author_id, title, submission_scope, is_draft, coordinator_released_at)
  select doc, '00000000-0000-0000-0000-0000000eb001', name, '{organization}', false, now() from cases;
insert into public.document_rubrics (document_id, rubric_id) select doc, rubric from cases;
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id, removed_at, declined_at)
  select doc, '00000000-0000-0000-0000-0000000eb002', '00000000-0000-0000-0000-0000000eb003', rubric,
         case when name in ('removed', 'asked again') then now() end, case when name = 'declined' then now() end
    from cases where name <> 'no assignment';
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id)
  select doc, '00000000-0000-0000-0000-0000000eb002', '00000000-0000-0000-0000-0000000eb003', rubric from cases where name = 'asked again';
insert into public.reviews (id, document_id, reviewer_id, rubric_id, status)
  select rev, doc, '00000000-0000-0000-0000-0000000eb002', rubric, 'in_progress' from cases;
insert into public.review_scores (review_id, rubric_item_id, score) select rev, item, 'exemplifies' from cases;
insert into public.score_comments (review_id, rubric_item_id, score_level, body) select rev, item, 'exemplifies', 'Before' from cases;
update public.documents set cycle_closed_at = now() where title = 'closed' and id in (select doc from cases);
alter table public.reviews disable trigger trg_enforce_all_criteria_scored;
update public.reviews set status = 'submitted' where id = (select rev from cases where name = 'submitted');

create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.saves(p_name text) returns text language plpgsql as $$
declare
  v_rev uuid := (select rev from cases where name = p_name);
  v_item uuid := (select item from cases where name = p_name);
  v_rubric uuid := (select rubric from cases where name = p_name);
  v_out text := '';
begin
  begin update public.reviews set overall_comment = 'After' where id = v_rev; v_out := v_out || 'review ';
  exception when insufficient_privilege then null; end;
  begin update public.review_scores set score = 'exceeds' where review_id = v_rev; v_out := v_out || 'score ';
  exception when insufficient_privilege then null; end;
  begin insert into public.score_comments (review_id, rubric_item_id, score_level, body) values (v_rev, v_item, 'exceeds', 'After'); v_out := v_out || 'comment ';
  exception when insufficient_privilege then null; end;
  begin insert into public.annotations (review_id, anchor, body) values (v_rev, '{"type":"bbox"}', 'After'); v_out := v_out || 'annotation ';
  exception when insufficient_privilege then null; end;
  begin insert into public.review_rubric_submissions (review_id, rubric_id) values (v_rev, v_rubric); v_out := v_out || 'submission';
  exception when insufficient_privilege then null; end;
  return btrim(v_out);
end;
$$;

-- Scores are not what this checks, so the all-scored check stays off.
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb002');

-- ── Saving ───────────────────────────────────────────────────
select is(pg_temp.saves('open'), 'review score comment annotation submission', 'open work: everything saves');
select is(pg_temp.saves('no assignment'), 'review score comment annotation submission', 'work begun without an assignment still saves');
select is(pg_temp.saves('asked again'), 'review score comment annotation submission', 'removed, then assigned again: everything saves');
select is(pg_temp.saves('removed'), '', 'a removed reviewer saves nothing');
select is(pg_temp.saves('declined'), '', 'nor one who declined');
select is(pg_temp.saves('closed'), '', 'nor anyone after the cycle closes');
select throws_ok(
  $$ update public.reviews set overall_comment = 'After' where id = (select rev from cases where name = 'removed') $$,
  '42501', 'This work has ended. It can no longer be changed.', 'the refusal is an error, so the console shows that the save failed');
select throws_ok(
  $$ update public.reviews set status = 'submitted' where id = (select rev from cases where name = 'removed') $$,
  '42501', 'This work has ended. It can no longer be changed.', 'a removed reviewer cannot submit');
select throws_ok(
  $$ delete from public.score_comments where review_id = (select rev from cases where name = 'removed') $$,
  '42501', null, 'or delete a comment');
select throws_ok(
  $$ delete from public.review_scores where review_id = (select rev from cases where name = 'closed') $$,
  '42501', null, 'or, after closing, a score');
select is((select body from public.score_comments where review_id = (select rev from cases where name = 'removed')), 'Before',
  'the draft is kept and the reviewer still reads it');

-- Moving work out of an ended review, or into one.
select throws_ok(
  $$ update public.score_comments set review_id = (select rev from cases where name = 'open')
      where review_id = (select rev from cases where name = 'removed') $$,
  '42501', null, 'a comment cannot move out of an ended review');
select throws_ok(
  $$ update public.score_comments set review_id = (select rev from cases where name = 'removed')
      where review_id = (select rev from cases where name = 'open') $$,
  '42501', null, 'or into one');

-- ── Comments after submitting ────────────────────────────────
select throws_ok(
  $$ insert into public.score_comments (review_id, rubric_item_id, score_level, body)
     select rev, item, 'exceeds', 'Late' from cases where name = 'submitted' $$,
  '42501', 'Cannot modify comments on a submitted review.', 'a submitted review gets no new comment');
select throws_ok(
  $$ update public.score_comments set body = 'Late' where review_id = (select rev from cases where name = 'submitted') $$,
  '42501', null, 'its comments cannot change');
select throws_ok(
  $$ delete from public.score_comments where review_id = (select rev from cases where name = 'submitted') $$,
  '42501', null, 'or be deleted');

-- ── Starting ─────────────────────────────────────────────────
reset role;
update public.reviews set status = 'assigned' where id in (select rev from cases where name <> 'submitted');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb002');

select lives_ok(
  $$ update public.reviews set status = 'in_progress'
      where reviewer_id = auth.uid() and status = 'assigned' $$,
  'the old accept starts all the reviewer''s reviews in one request without an error');
select set_eq(
  $$ select c.name from cases c join public.reviews r on r.id = c.rev where r.status = 'in_progress' $$,
  $$ values ('open'), ('no assignment'), ('asked again') $$,
  'and only the open ones start');
select throws_ok(
  $$ update public.reviews set notes = 'Too late' where id = (select rev from cases where name = 'removed') $$,
  '42501', 'This work has ended. It can no longer be changed.', 'notes on a review that was never started are refused, not skipped');

reset role;
delete from public.reviews where id in (select rev from cases where name <> 'submitted');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb002');
select lives_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select doc, auth.uid(), rubric, 'in_progress' from cases where name in ('open', 'asked again') $$,
  'a review is created for open work');
select throws_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select doc, auth.uid(), rubric, 'in_progress' from cases where name = 'removed' $$,
  '42501', null, 'and not for ended work');
select throws_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select doc, auth.uid(), rubric, 'in_progress' from cases where name = 'closed' $$,
  '42501', null, 'nor on a closed cycle');

-- ── started_at ───────────────────────────────────────────────
select throws_ok(
  $$ update public.reviews set started_at = '2020-01-01' where document_id = (select doc from cases where name = 'open') $$,
  '42501', 'Only the database sets when a review started.', 'a reviewer cannot write when they started');
select is((select count(*)::int from public.reviews where started_at is not null and reviewer_id = auth.uid()), 0, 'and it stays empty');
reset role;
delete from public.reviews where document_id = (select doc from cases where name = 'open');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb002');
insert into public.reviews (document_id, reviewer_id, rubric_id, status, started_at)
  select doc, auth.uid(), rubric, 'in_progress', '2020-01-01' from cases where name = 'open';
select is((select started_at from public.reviews where document_id = (select doc from cases where name = 'open')), null,
  'a start time sent with a new review is dropped');

-- ── One of two rubrics ended ─────────────────────────────────
reset role;
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id, removed_at)
  select c.doc, '00000000-0000-0000-0000-0000000eb002', '00000000-0000-0000-0000-0000000eb003', r.id, now()
    from cases c cross join lateral (select id from public.rubrics where is_preset order by title offset 1 limit 1) r where c.name = 'open';
insert into public.reviews (id, document_id, reviewer_id, rubric_id, status)
  select '00000000-0000-0000-0000-0000000ee099', c.doc, '00000000-0000-0000-0000-0000000eb002', r.id, 'in_progress'
    from cases c cross join lateral (select id from public.rubrics where is_preset order by title offset 1 limit 1) r where c.name = 'open';
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb002');
select throws_ok($$ update public.reviews set notes = 'x' where id = '00000000-0000-0000-0000-0000000ee099' $$, '42501', null,
  'removed from one rubric: that rubric is locked');
select lives_ok($$ update public.reviews set notes = 'x' where document_id = (select doc from cases where name = 'open') and id <> '00000000-0000-0000-0000-0000000ee099' $$,
  'and the other still saves');

-- The console saves under the open review when the other rubric has no row.
create function pg_temp.ended_item() returns uuid language sql as $$
  select id from public.rubric_items where rubric_id = (select rubric_id from public.reviews where id = '00000000-0000-0000-0000-0000000ee099') order by id limit 1 $$;
create function pg_temp.open_review() returns uuid language sql as $$
  select id from public.reviews where document_id = (select doc from cases where name = 'open') and id <> '00000000-0000-0000-0000-0000000ee099' $$;
select throws_ok($$ insert into public.review_scores (review_id, rubric_item_id, score) values (pg_temp.open_review(), pg_temp.ended_item(), 'exemplifies') $$,
  '42501', 'This work has ended. It can no longer be changed.', 'a score for the ended rubric is not saved under the open review');
select throws_ok($$ insert into public.annotations (review_id, rubric_item_id, anchor, body) values (pg_temp.open_review(), pg_temp.ended_item(), '{"type":"bbox"}', 'x') $$,
  '42501', null, 'nor an annotation');
select throws_ok($$ insert into public.review_rubric_submissions (review_id, rubric_id)
                     select pg_temp.open_review(), rubric_id from public.reviews where id = '00000000-0000-0000-0000-0000000ee099' $$,
  '42501', null, 'nor its submission');
select lives_ok($$ insert into public.annotations (review_id, rubric_item_id, anchor, body)
                     select pg_temp.open_review(), item, '{"type":"bbox"}', 'x' from cases where name = 'open' $$,
  'an annotation on the open rubric still is');
select throws_ok($$ update public.annotations set rubric_item_id = pg_temp.ended_item() where review_id = pg_temp.open_review() $$,
  '42501', null, 'and cannot be linked to the ended rubric');

select throws_ok($$ update public.reviews set document_id = (select doc from cases where name = 'removed')
                     where document_id = (select doc from cases where name = 'open') and id <> '00000000-0000-0000-0000-0000000ee099' $$,
  '42501', null, 'open work does not move to a book where it ended');
select throws_ok($$ update public.reviews set document_id = (select doc from cases where name = 'submitted')
                     where id = pg_temp.open_review() $$,
  '42501', 'A review cannot move to another book, rubric or reviewer.', 'or to any other book');

-- ── The coordinator ──────────────────────────────────────────
reset role;
insert into public.reviews (id, document_id, reviewer_id, rubric_id, status)
  select '00000000-0000-0000-0000-0000000ee098', doc, '00000000-0000-0000-0000-0000000eb002', rubric, 'submitted' from cases where name = 'closed';
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb003');
select lives_ok(
  $$ update public.reviews set coordinator_approval = 'approved', coordinator_decided_at = now()
      where document_id = (select doc from cases where name = 'submitted') $$,
  'the coordinator still approves a submitted review');
select is((select coordinator_approval from public.reviews where document_id = (select doc from cases where name = 'submitted')), 'approved', 'and it is saved');
select throws_ok(
  $$ update public.reviews set coordinator_approval = 'approved' where id = '00000000-0000-0000-0000-0000000ee098' $$,
  '42501', null, 'but not on a closed cycle');
select lives_ok(
  $$ update public.reviews set status = 'in_progress', coordinator_approval = 'changes_requested', coordinator_note = 'Add sources.', coordinator_decided_at = now(), submitted_at = null
      where document_id = (select doc from cases where name = 'submitted') $$,
  'and returns a review');
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb002');
select lives_ok(
  $$ insert into public.score_comments (review_id, rubric_item_id, score_level, body)
     select rev, item, 'exceeds', 'Fixed' from cases where name = 'submitted' $$,
  'after which the reviewer comments again');

-- ── Private to the reviewer ──────────────────────────────────
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb004');
select ok(not public.review_work_ended((select doc from cases where name = 'removed'), (select rubric from cases where name = 'removed'), '00000000-0000-0000-0000-0000000eb002'),
  'nobody else learns that a reviewer was removed');

-- ── Assigning the author ─────────────────────────────────────
reset role;
insert into public.documents (id, author_id, title, submission_scope, is_draft, author_email) values
  ('00000000-0000-0000-0000-0000000ed0a1', '00000000-0000-0000-0000-0000000eb001', 'New book', '{organization}', false, null),
  ('00000000-0000-0000-0000-0000000ed0a2', '00000000-0000-0000-0000-0000000eb003', 'Waiting book', '{organization}', false, 'ended-other@example.test');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb003');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     values ('00000000-0000-0000-0000-0000000ed0a1', '00000000-0000-0000-0000-0000000eb001', auth.uid()) $$,
  'P0001', 'Authors cannot review their own book.', 'a book is not assigned to its author');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     values ('00000000-0000-0000-0000-0000000ed0a2', '00000000-0000-0000-0000-0000000eb004', auth.uid()) $$,
  'P0001', 'Authors cannot review their own book.', 'or to the person it waits for');
select lives_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     values ('00000000-0000-0000-0000-0000000ed0a1', '00000000-0000-0000-0000-0000000eb002', auth.uid()) $$,
  'anyone else can be assigned');

-- ── Assigning a book they do not manage ──────────────────────
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb004');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     select doc, '00000000-0000-0000-0000-0000000eb002', auth.uid() from cases where name = 'open' $$,
  '42501', 'new row violates row-level security policy for table "document_assignments"',
  'someone who does not manage the book gets the same refusal for an assigned reviewer');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     select doc, '00000000-0000-0000-0000-0000000eb003', auth.uid() from cases where name = 'open' $$,
  '42501', 'new row violates row-level security policy for table "document_assignments"',
  'as for one who is not');

-- ── An approval stays ────────────────────────────────────────
reset role;
update public.reviews set coordinator_approval = 'approved', coordinator_decided_at = now()
 where document_id = (select doc from cases where name = 'open') and id <> '00000000-0000-0000-0000-0000000ee099';
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000eb002');
update public.reviews set coordinator_approval = null
 where document_id = (select doc from cases where name = 'open') and id <> '00000000-0000-0000-0000-0000000ee099';
select is((select coordinator_approval from public.reviews
            where document_id = (select doc from cases where name = 'open') and id <> '00000000-0000-0000-0000-0000000ee099'),
  'approved', 'a reviewer cannot empty an approval');

-- ── A decline stays ──────────────────────────────────────────
reset role;
update public.users set roles = '{coordinator,reviewer}' where id = '00000000-0000-0000-0000-0000000eb002';
set local role authenticated;
select throws_ok(
  $$ update public.document_assignments set declined_at = null where document_id = (select doc from cases where name = 'declined') $$,
  '42501', 'Only the reviewer can decline, and a decline cannot be changed.', 'a coordinator who also reviews cannot reopen work they declined');
select isnt((select declined_at from public.document_assignments where document_id = (select doc from cases where name = 'declined')), null, 'and it stays declined');

reset role;
-- ── The coordinator API is not checked ───────────────────────
select lives_ok($$ update public.reviews set notes = 'team' where id = '00000000-0000-0000-0000-0000000ee099' $$, 'the database owner still writes');

select * from finish();
rollback;
