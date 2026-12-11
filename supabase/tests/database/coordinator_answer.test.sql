-- Coordinator API: a reviewer answers the work a coordinator asked of them.
--   coordinator_accept_document(book)        acceptDocument
--   coordinator_decline_document(book, note) declineDocument
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- ── Fixtures ─────────────────────────────────────────────────

insert into public.institutions (id, name) values ('cb000000-0000-0000-0000-000000000001', 'An Alpha');

insert into auth.users (id, email, email_confirmed_at) values
  ('bb000000-0000-0000-0000-000000000001', 'an-coord@example.test',  now()),
  ('bb000000-0000-0000-0000-000000000010', 'an-author@example.test', now()),
  ('bb000000-0000-0000-0000-000000000011', 'an-r1@example.test',     now()),
  ('bb000000-0000-0000-0000-000000000012', 'an-r2@example.test',     now());

update public.users u set display_name = v.name, institution = 'An Alpha', roles = v.roles
from (values
  ('bb000000-0000-0000-0000-000000000001'::uuid, 'Ann Coord',  '{coordinator}'::text[]),
  ('bb000000-0000-0000-0000-000000000010'::uuid, 'Ann Author', '{author}'),
  ('bb000000-0000-0000-0000-000000000011'::uuid, 'Rae One',    '{reviewer}'),
  ('bb000000-0000-0000-0000-000000000012'::uuid, 'Rae Two',    '{reviewer}')
) as v(id, name, roles)
where u.id = v.id;

-- Book 1: Rae One holds A (accepted) and C (waiting); Rae Two waits on A.
-- Book 2: Rae One has an old whole-book assignment, not answered.
insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft,
                              submission_scope, coordinator_released_at, created_at) values
  ('ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000010', 'An One', 'A', 'biology', 'pdf', false,
   '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:00+00'),
  ('ab000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000010', 'An Two', 'A', 'biology', 'pdf', false,
   '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:01+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('ab000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('ab000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('ab000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001'),
  ('ab000000-0000-0000-0000-000000000002', 'a0000002-0000-0000-0000-000000000002');

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, accepted_at, created_at) values
  ('9b000000-0000-0000-0000-000000000001', 'ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000011',
   'bb000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 09:00+00', '2026-12-02 08:00+00'),
  ('9b000000-0000-0000-0000-000000000002', 'ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000011',
   'bb000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', null, '2026-12-03 08:00+00'),
  ('9b000000-0000-0000-0000-000000000003', 'ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000012',
   'bb000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', null, '2026-12-03 08:01+00'),
  ('9b000000-0000-0000-0000-000000000004', 'ab000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000011',
   'bb000000-0000-0000-0000-000000000001', null, null, '2026-12-03 08:02+00');

-- ── Helpers ──────────────────────────────────────────────────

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

-- One person's states on a book, by rubric title.
create function pg_temp.states(doc text, who text) returns text language sql security definer as $$
  select string_agg(r.title || '=' || (a ->> 'state'), ', ' order by r.title)
    from jsonb_array_elements(public.coordinator_assignments_json(array[doc::uuid])) a
    join public.rubrics r on r.id = (a ->> 'rubricId')::uuid
   where a -> 'reviewer' ->> 'userId' = who;
$$;

create function pg_temp.count_of(q text) returns bigint language plpgsql security definer as $$
declare n bigint;
begin
  execute q into n;
  return n;
end;
$$;

-- ── acceptDocument ───────────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_accept_document('ab000000-0000-0000-0000-000000000001') $$, '42501', null,
  'accept: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('bb000000-0000-0000-0000-000000000010');
select is(pg_temp.err($$ select public.coordinator_accept_document('ab000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: There is nothing to answer here.', 'accept: someone with nothing waiting');

select pg_temp.sign_in('bb000000-0000-0000-0000-000000000011');
select is(public.coordinator_accept_document('ab000000-0000-0000-0000-000000000001') -> 'accepted',
  '["9b000000-0000-0000-0000-000000000002"]', 'accept: says which work was accepted');
select is(pg_temp.states('ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000011'),
  'Accessibility=not_started, Copy Editing=not_started', 'accept: the waiting rubric is accepted');
select is(pg_temp.states('ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000012'),
  'Accessibility=awaiting_acceptance', 'accept: another reviewer still waits');
select is(pg_temp.count_of($$ select count(*) from public.reviews where document_id = 'ab000000-0000-0000-0000-000000000001'
                                 and reviewer_id = 'bb000000-0000-0000-0000-000000000011' and status = 'in_progress' $$),
  1::bigint, 'accept: a review is ready for the accepted rubric');
select is(pg_temp.count_of($$ select count(*) from public.document_acceptances where document_id = 'ab000000-0000-0000-0000-000000000001'
                                 and reviewer_id = 'bb000000-0000-0000-0000-000000000011' $$),
  1::bigint, 'accept: the old reviewer page sees the book as accepted');
select is(pg_temp.count_of($$ select count(*) from public.coordinator_events where type = 'assignment_accepted' $$),
  1::bigint, 'accept: recorded in the history, once per rubric');
select is(pg_temp.err($$ select public.coordinator_accept_document('ab000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: There is nothing to answer here.', 'accept: once only');

select is(pg_temp.err($$ select public.coordinator_accept_document('ab000000-0000-0000-0000-000000000002') $$),
  'no error', 'accept: an old whole-book assignment');
select is(pg_temp.states('ab000000-0000-0000-0000-000000000002', 'bb000000-0000-0000-0000-000000000011'),
  'Accessibility=not_started, Copy Editing=not_started', 'accept: every rubric of an old assignment');

-- ── declineDocument ──────────────────────────────────────────

select pg_temp.sign_in('bb000000-0000-0000-0000-000000000012');
select is(pg_temp.err($$ select public.coordinator_decline_document('ab000000-0000-0000-0000-000000000001', '  ') $$),
  'VALIDATION: Give a reason. (note)', 'decline: a reason is required');
select is(pg_temp.err($$ select public.coordinator_decline_document('ab000000-0000-0000-0000-000000000001', ' Too busy: back in March ') $$),
  'no error', 'decline: with a reason');
select is(pg_temp.states('ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000012'),
  'Accessibility=declined', 'decline: the waiting work is declined');
select is(pg_temp.count_of($$ select count(*) from public.document_assignments
                               where id = '9b000000-0000-0000-0000-000000000003' and decline_note = 'Too busy: back in March' $$),
  1::bigint, 'decline: the reason is kept');
select is(pg_temp.states('ab000000-0000-0000-0000-000000000001', 'bb000000-0000-0000-0000-000000000011'),
  'Accessibility=not_started, Copy Editing=not_started', 'decline: other reviewers are not affected');
select is(pg_temp.count_of($$ select count(*) from public.review_declines $$),
  0::bigint, 'decline: not the old whole-book decline, so later work can be asked');

select pg_temp.sign_in('bb000000-0000-0000-0000-000000000011');
select is(pg_temp.err($$ select public.coordinator_decline_document('ab000000-0000-0000-0000-000000000001', 'No') $$),
  'CONFLICT: There is nothing to answer here.', 'decline: accepted work cannot be declined here');

select * from finish();
rollback;
