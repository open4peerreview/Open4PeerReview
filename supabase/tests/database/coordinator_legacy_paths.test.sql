-- Coordinator data stays right when old screens, old data or a changed
-- profile touch it: who gets access, approvals, the managing college,
-- acceptance times, assignment rows, and what the raw API responses carry.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- ── Fixtures ─────────────────────────────────────────────────
-- North and South are in the district. Rubric A = Accessibility, C = Copy Editing.

insert into public.districts (id, name) values ('d7000000-0000-0000-0000-000000000001', 'Lp District');
insert into public.institutions (id, name, district_id) values
  ('c7000000-0000-0000-0000-000000000001', 'Lp North', 'd7000000-0000-0000-0000-000000000001'),
  ('c7000000-0000-0000-0000-000000000002', 'Lp South', 'd7000000-0000-0000-0000-000000000001');

insert into auth.users (id, email, email_confirmed_at) values
  ('b7000000-0000-0000-0000-000000000001', 'lp-dot@example.test',        now()),
  ('b7000000-0000-0000-0000-000000000002', 'lp-dan@example.test',        now()),
  ('b7000000-0000-0000-0000-000000000003', 'lp-coord-north@example.test', now()),
  ('b7000000-0000-0000-0000-000000000004', 'lp-coord-south@example.test', now()),
  ('b7000000-0000-0000-0000-000000000005', 'lp-xen@example.test',        now()),
  ('b7000000-0000-0000-0000-000000000010', 'lp-author@example.test',     now()),
  ('b7000000-0000-0000-0000-000000000011', 'lp-rae@example.test',        now()),
  ('b7000000-0000-0000-0000-000000000012', 'lp-rio@example.test',        now()),
  ('b7000000-0000-0000-0000-000000000020', 'lp-spoof@example.test',      now()),
  ('b7000000-0000-0000-0000-000000000021', 'lp-target@example.test',     now()),
  ('b7000000-0000-0000-0000-000000000022', 'lp-unconfirmed@example.test', null);

update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('b7000000-0000-0000-0000-000000000001'::uuid, 'Dot District', null,       '{}'::text[]),
  ('b7000000-0000-0000-0000-000000000002'::uuid, 'Dan District', null,       '{}'),
  ('b7000000-0000-0000-0000-000000000003'::uuid, 'Nia North',    'Lp North', '{coordinator}'),
  ('b7000000-0000-0000-0000-000000000004'::uuid, 'Sam South',    'Lp South', '{coordinator}'),
  ('b7000000-0000-0000-0000-000000000005'::uuid, 'Xen North',    'Lp North', '{coordinator}'),
  ('b7000000-0000-0000-0000-000000000010'::uuid, 'Al Author',    'Lp North', '{author}'),
  ('b7000000-0000-0000-0000-000000000011'::uuid, 'Rae South',    'Lp South', '{reviewer}'),
  ('b7000000-0000-0000-0000-000000000012'::uuid, 'Rio South',    'Lp South', '{reviewer}'),
  ('b7000000-0000-0000-0000-000000000020'::uuid, 'Spo Spoof',    'Lp North', '{}'),
  ('b7000000-0000-0000-0000-000000000021'::uuid, 'Tia Target',   'Lp North', '{}'),
  ('b7000000-0000-0000-0000-000000000022'::uuid, 'Una Unconf',   'Lp North', '{}')
) as v(id, name, college, roles)
where u.id = v.id;

insert into public.access_grants (user_id, district_id, granted_at) values
  ('b7000000-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-000000000001', '2026-11-01 09:00+00'),
  ('b7000000-0000-0000-0000-000000000002', 'd7000000-0000-0000-0000-000000000001', '2026-11-02 09:00+00');

-- A custom rubric that only North's books use.
insert into public.rubrics (id, title, is_preset) values ('a7000000-0000-0000-0000-0000000000ff', 'Lp North Only', false);

insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, submission_scope, coordinator_released_at, created_at) values
  ('a7000000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000010', 'Lp Approved', 'Al', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:00+00'),
  ('a7000000-0000-0000-0000-000000000002', 'b7000000-0000-0000-0000-000000000010', 'Lp In Review', 'Al', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:01+00'),
  ('a7000000-0000-0000-0000-000000000003', 'b7000000-0000-0000-0000-000000000010', 'Lp Accept', 'Al', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:02+00'),
  ('a7000000-0000-0000-0000-000000000004', 'b7000000-0000-0000-0000-000000000010', 'Lp Pool Work', 'Al', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:03+00'),
  ('a7000000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000010', 'Lp SECRET Ended', 'Al', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:04+00'),
  ('a7000000-0000-0000-0000-000000000006', 'b7000000-0000-0000-0000-000000000010', 'Lp Removed', 'Al', 'biology', 'pdf', false, '{organization}', '2026-12-01 09:00+00', '2026-12-01 08:05+00'),
  ('a7000000-0000-0000-0000-000000000007', 'b7000000-0000-0000-0000-000000000001', 'Lp District Draft', 'Dot', 'biology', 'pdf', true, '{organization}', null, '2026-12-01 08:06+00');

insert into public.document_rubrics (document_id, rubric_id) values
  ('a7000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001'),
  ('a7000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002'),
  ('a7000000-0000-0000-0000-000000000002', 'a7000000-0000-0000-0000-0000000000ff'),
  ('a7000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001'),
  ('a7000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001'),
  ('a7000000-0000-0000-0000-000000000005', 'a0000001-0000-0000-0000-000000000001'),
  ('a7000000-0000-0000-0000-000000000006', 'a0000001-0000-0000-0000-000000000001');

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, rubric_id, created_at) values
  ('97000000-0000-0000-0000-000000000002', 'a7000000-0000-0000-0000-000000000002', 'b7000000-0000-0000-0000-000000000011', 'b7000000-0000-0000-0000-000000000003', 'a7000000-0000-0000-0000-0000000000ff', '2026-12-02 08:00+00'),
  ('97000000-0000-0000-0000-000000000003', 'a7000000-0000-0000-0000-000000000003', 'b7000000-0000-0000-0000-000000000011', 'b7000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:01+00'),
  ('97000000-0000-0000-0000-000000000005', 'a7000000-0000-0000-0000-000000000005', 'b7000000-0000-0000-0000-000000000011', 'b7000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:02+00'),
  ('97000000-0000-0000-0000-000000000006', 'a7000000-0000-0000-0000-000000000006', 'b7000000-0000-0000-0000-000000000011', 'b7000000-0000-0000-0000-000000000003', 'a0000001-0000-0000-0000-000000000001', '2026-12-02 08:03+00');
update public.document_assignments set removed_at = '2026-12-03 09:00+00'
 where id in ('97000000-0000-0000-0000-000000000005', '97000000-0000-0000-0000-000000000006');

-- Rae's two rubrics on Lp Approved: A submitted and approved, C still open.
-- Rio began Lp Pool Work from the old task pool: no assignment.
insert into public.reviews (id, document_id, rubric_id, reviewer_id, status, coordinator_approval, coordinator_decided_at) values
  ('87000000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000011', 'in_progress', 'approved', '2026-12-04 09:00+00'),
  ('87000000-0000-0000-0000-000000000002', 'a7000000-0000-0000-0000-000000000001', 'a0000002-0000-0000-0000-000000000002', 'b7000000-0000-0000-0000-000000000011', 'in_progress', null, null),
  ('87000000-0000-0000-0000-000000000003', 'a7000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000012', 'in_progress', null, null);
insert into public.review_rubric_submissions (review_id, rubric_id) values
  ('87000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001');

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

create function pg_temp.sign_in(id text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
$$;

create temp table snap (who text primary key, body jsonb);
grant select, insert on snap to authenticated;

-- ── grantAccess uses the sign-in email ───────────────────────
-- Anyone can change the email on their own profile, not their sign-in email.

set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000020');
update public.users set email = 'lp-ghost@example.test' where id = auth.uid();
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_grant_access('lp-ghost@example.test', 'c7000000-0000-0000-0000-000000000001') $$),
  'NOT_FOUND: No account uses this email. Ask them to sign up first.', 'grant: a profile email that is not a sign-in email finds no one');
select is(pg_temp.err($$ select public.coordinator_grant_access('lp-unconfirmed@example.test', 'c7000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: This person has not confirmed their email yet.', 'grant: the email must be confirmed');
select lives_ok($$ select public.coordinator_grant_access('lp-target@example.test', 'c7000000-0000-0000-0000-000000000001') $$,
  'grant: a confirmed sign-in email');

-- ── A revoke stays, even after the account that made it is deleted ──

reset role;
create temp table xen_grant as
  select id from public.access_grants where user_id = 'b7000000-0000-0000-0000-000000000005' and revoked_at is null;
grant select on xen_grant to authenticated;
set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000002');
select public.coordinator_revoke_access((select id from xen_grant));
reset role;
delete from auth.users where id = 'b7000000-0000-0000-0000-000000000002';
select is((select revoked_by::text from public.access_grants where user_id = 'b7000000-0000-0000-0000-000000000005'),
  'b7000000-0000-0000-0000-000000000002', 'revoke: who revoked is kept after their account is deleted');
set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000005');
update public.users set roles = '{coordinator,reviewer}', institution = 'Lp North' where id = auth.uid();
reset role;
select is((select count(*)::int from public.access_grants where user_id = 'b7000000-0000-0000-0000-000000000005' and revoked_at is null),
  0, 'revoke: saving the profile then does not bring the access back');

-- ── The old review console keeps an approved rubric approved ──
-- Submitting the last rubric C sets every open row back to pending.
-- (Scores are not what this checks, so the all-scored check is off here.)

alter table public.reviews disable trigger trg_enforce_all_criteria_scored;
set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000011');
insert into public.review_rubric_submissions (review_id, rubric_id) values ('87000000-0000-0000-0000-000000000002', 'a0000002-0000-0000-0000-000000000002');
update public.reviews set status = 'submitted', coordinator_approval = 'pending', coordinator_note = null
 where id = '87000000-0000-0000-0000-000000000002';
update public.reviews set status = 'submitted', coordinator_approval = 'pending', coordinator_note = null
 where document_id = 'a7000000-0000-0000-0000-000000000001' and reviewer_id = auth.uid()
   and status = 'in_progress' and id <> '87000000-0000-0000-0000-000000000002';
reset role;
alter table public.reviews enable trigger trg_enforce_all_criteria_scored;
select is((select coordinator_approval::text from public.reviews where id = '87000000-0000-0000-0000-000000000001'),
  'approved', 'console: submitting the last rubric does not undo an approval');

-- ── The managing college ─────────────────────────────────────

-- A book already in review keeps its college when the author resubmits it.
-- (Only the team can turn a submitted book back into a draft.)
update public.documents set is_draft = true where id = 'a7000000-0000-0000-0000-000000000002';
set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000010');
update public.users set institution = 'Lp South' where id = auth.uid();
update public.documents set is_draft = false where id = 'a7000000-0000-0000-0000-000000000002';
-- Books sent to the college and the pool at once are the college's, as on the old page.
insert into public.documents (id, author_id, title, submission_scope) values
  ('a7000000-0000-0000-0000-000000000008', auth.uid(), 'Lp Both', '{organization,public}'),
  ('a7000000-0000-0000-0000-000000000009', auth.uid(), 'Lp Nowhere', '{}');
reset role;
select is((select managing_institution_id::text from public.documents where id = 'a7000000-0000-0000-0000-000000000002'),
  'c7000000-0000-0000-0000-000000000001', 'college: a book with work keeps its college when resubmitted');
select is((select managing_institution_id::text from public.documents where id = 'a7000000-0000-0000-0000-000000000008'),
  'c7000000-0000-0000-0000-000000000002', 'college: a book sent to the college and the pool is the college''s');
select is((select managing_institution_id::text from public.documents where id = 'a7000000-0000-0000-0000-000000000009'),
  null, 'college: a book sent nowhere is no college''s');

-- ── Accepting with the old button ────────────────────────────

set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000011');
insert into public.document_acceptances (document_id, reviewer_id, created_at) values
  ('a7000000-0000-0000-0000-000000000003', auth.uid(), '2020-01-01 00:00+00'),
  ('a7000000-0000-0000-0000-000000000006', auth.uid(), '2020-01-01 00:00+00');
reset role;
select ok((select accepted_at > now() - interval '1 minute' from public.document_assignments where id = '97000000-0000-0000-0000-000000000003'),
  'accept: the time is when it happened, not one the client gives');
select is((select accepted_at from public.document_assignments where id = '97000000-0000-0000-0000-000000000006'),
  null, 'accept: removed work stays unaccepted');

-- ── Old coordinator rules cannot move or delete assignments ──

set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000003');
select throws_ok($$ update public.document_assignments set document_id = 'a7000000-0000-0000-0000-000000000004'
                     where id = '97000000-0000-0000-0000-000000000003' $$,
  '42501', null, 'assignments: a client cannot move one to another book or reviewer');
select throws_ok($$ delete from public.document_assignments where id = '97000000-0000-0000-0000-000000000003' $$,
  '42501', null, 'assignments: a client cannot delete one');

-- ── What the raw responses carry ─────────────────────────────

insert into snap values ('north', public.coordinator_dashboard_snapshot('c7000000-0000-0000-0000-000000000001'));
insert into snap values ('search', public.coordinator_reviewer_search('a7000000-0000-0000-0000-000000000001'));
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000004');
insert into snap values ('south home', public.coordinator_home_reviewer_work('c7000000-0000-0000-0000-000000000002'));
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000001');
insert into snap values ('overview', public.coordinator_district_overview());
reset role;

select is(
  (select count(*)::int from snap, jsonb_array_elements(body -> 'data' -> 'assignments') a
    where who = 'north' and a ->> 'docId' = 'a7000000-0000-0000-0000-000000000004' and a ->> 'id' not like '%87000000-0000-0000-0000-000000000003%'),
  1, 'work without an assignment is listed without its review''s id');
select is(
  (select (w ->> 'activeCount')::int from snap, jsonb_array_elements(body -> 'data' -> 'workload') w
    where who = 'search' and w ->> 'userId' = 'b7000000-0000-0000-0000-000000000012'),
  1, 'search counts work begun without an assignment');
select is((select position('SECRET' in body::text) from snap where who = 'south home'), 0,
  'home work leaves out books whose only work has ended');
select is((select body -> 'data' -> 'drafts' from snap where who = 'overview'), '[]'::jsonb, 'the district overview carries no drafts');

-- ── recordTraining: only a rubric the reviewer's college uses ──

set local role authenticated;
select pg_temp.sign_in('b7000000-0000-0000-0000-000000000004');
select is(pg_temp.err($$ select public.coordinator_record_training('b7000000-0000-0000-0000-000000000011', 'a7000000-0000-0000-0000-0000000000ff', current_date) $$),
  'NOT_FOUND: Rubric not found.', 'training: not a rubric only another college uses');
reset role;

select * from finish();
rollback;
