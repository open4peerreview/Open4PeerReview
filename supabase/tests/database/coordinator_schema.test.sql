-- Coordinator schema, step 1: new tables and columns, plus the rules that keep
-- them in step with what the app writes today.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(68);

-- Books here are sent to their author's college unless a test says otherwise, as the submission form does.
alter table public.documents alter column submission_scope set default '{organization}';

-- ── Tables and columns ───────────────────────────────────────

select has_table('public', 'districts', 'districts exists');
select has_table('public', 'access_grants', 'access_grants exists');
select has_table('public', 'coordinator_events', 'coordinator_events exists');
select has_table('public', 'reviewer_training', 'reviewer_training exists');

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relrowsecurity
      and c.relname in ('districts', 'access_grants', 'coordinator_events', 'reviewer_training')),
  4, 'row-level security is on for every new table');

select has_column('public', 'institutions', 'district_id', 'institutions.district_id');
select has_column('public', 'users', 'institution_id', 'users.institution_id');
select has_column('public', 'documents', 'managing_institution_id', 'documents.managing_institution_id');
select has_column('public', 'documents', 'submitted_by', 'documents.submitted_by');
select has_column('public', 'documents', 'author_name', 'documents.author_name');
select has_column('public', 'documents', 'author_email', 'documents.author_email');
select has_column('public', 'documents', 'cycle_closed_at', 'documents.cycle_closed_at');
select has_column('public', 'document_assignments', 'rubric_id', 'document_assignments.rubric_id');
select has_column('public', 'document_assignments', 'page_scope', 'document_assignments.page_scope');
select has_column('public', 'document_assignments', 'due_at', 'document_assignments.due_at');
select has_column('public', 'document_assignments', 'accepted_at', 'document_assignments.accepted_at');
select has_column('public', 'document_assignments', 'removed_at', 'document_assignments.removed_at');
select has_column('public', 'document_assignments', 'cancelled_at', 'document_assignments.cancelled_at');
select has_column('public', 'document_assignments', 'credit_institution_id', 'document_assignments.credit_institution_id');
select has_column('public', 'document_assignments', 'paid_by', 'document_assignments.paid_by');
select has_column('public', 'document_assignments', 'home_approval_confirmed_at', 'document_assignments.home_approval_confirmed_at');
select has_column('public', 'document_assignments', 'home_approval_confirmed_by', 'document_assignments.home_approval_confirmed_by');
select has_column('public', 'document_assignments', 'invitee_name', 'document_assignments.invitee_name');
select has_column('public', 'document_assignments', 'invitee_email', 'document_assignments.invitee_email');
select has_column('public', 'reviews', 'started_at', 'reviews.started_at');

-- ── Fixtures ─────────────────────────────────────────────────

insert into public.institutions (id, name) values
  ('00000000-0000-0000-0000-0000000c0001', 'Alpha College'),
  ('00000000-0000-0000-0000-0000000c0002', 'Beta College');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000b0001', 'schema-coord@example.test'),
  ('00000000-0000-0000-0000-0000000b0002', 'schema-author@example.test');

-- ── users.institution_id follows the institution name ───────

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);

update public.users set institution = 'Alpha College' where id = auth.uid();
select is(
  (select institution_id from public.users where id = auth.uid()),
  '00000000-0000-0000-0000-0000000c0001'::uuid,
  'saving an institution name sets institution_id');

update public.users set institution_id = '00000000-0000-0000-0000-0000000c0002' where id = auth.uid();
select is(
  (select institution_id from public.users where id = auth.uid()),
  '00000000-0000-0000-0000-0000000c0001'::uuid,
  'institution_id cannot be set apart from the institution name');

-- ── Ticking Coordinator keeps a self-selected grant in step ──
-- (Until the client decides how coordinators are approved, behaviour stays as today.)

reset role;
create temp view my_active_grants as
  select institution_id, self_selected from public.access_grants
  where user_id = '00000000-0000-0000-0000-0000000b0001' and revoked_at is null;
grant select on my_active_grants to authenticated;
set local role authenticated;

update public.users set roles = '{coordinator}' where id = auth.uid();
select results_eq(
  'select institution_id, self_selected from my_active_grants',
  $$ values ('00000000-0000-0000-0000-0000000c0001'::uuid, true) $$,
  'ticking Coordinator creates a self-selected grant for their college');

update public.users set institution = 'Beta College' where id = auth.uid();
select results_eq(
  'select institution_id, self_selected from my_active_grants',
  $$ values ('00000000-0000-0000-0000-0000000c0002'::uuid, true) $$,
  'changing college moves the self-selected grant');

update public.users set roles = '{reviewer}' where id = auth.uid();
select is((select count(*)::int from my_active_grants), 0,
  'unticking Coordinator revokes the self-selected grant');

reset role;
insert into public.access_grants (user_id, institution_id, self_selected)
  values ('00000000-0000-0000-0000-0000000b0001', '00000000-0000-0000-0000-0000000c0001', false);
set local role authenticated;
update public.users set roles = '{coordinator}', institution = 'Alpha College' where id = auth.uid();
update public.users set roles = '{reviewer}' where id = auth.uid();
select results_eq(
  'select institution_id, self_selected from my_active_grants',
  $$ values ('00000000-0000-0000-0000-0000000c0001'::uuid, false) $$,
  'a grant set up by the team survives unticking Coordinator');

-- ── Clients cannot read or write the new tables directly ────

select throws_ok('select count(*) from public.access_grants', '42501', null,
  'a signed-in user cannot read access_grants');
select throws_ok(
  $$ insert into public.access_grants (user_id, institution_id) values (auth.uid(), '00000000-0000-0000-0000-0000000c0002') $$,
  '42501', null, 'a signed-in user cannot grant themselves access');
select throws_ok('select count(*) from public.coordinator_events', '42501', null,
  'a signed-in user cannot read coordinator_events');
select throws_ok('select count(*) from public.reviewer_training', '42501', null,
  'a signed-in user cannot read reviewer_training');
select throws_ok('select count(*) from public.districts', '42501', null,
  'a signed-in user cannot read districts');

reset role;
set local role anon;
select throws_ok('select count(*) from public.access_grants', '42501', null,
  'a signed-out client cannot read access_grants');
reset role;
set local role authenticated;

-- ── documents: managing college is set by the database ──────

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000b0002","role":"authenticated"}', true);
update public.users set institution = 'Alpha College' where id = auth.uid();

insert into public.documents (id, author_id, title)
  values ('00000000-0000-0000-0000-0000000d0001', auth.uid(), 'Schema Test Book');
select is(
  (select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-0000000d0001'),
  '00000000-0000-0000-0000-0000000c0001'::uuid,
  'a new book is managed by its author''s college');

insert into public.documents (id, author_id, title, managing_institution_id, submitted_by, cycle_closed_at)
  values ('00000000-0000-0000-0000-0000000d0002', auth.uid(), 'Schema Test Book 2',
          '00000000-0000-0000-0000-0000000c0002', '00000000-0000-0000-0000-0000000b0001', now());
select results_eq(
  $$ select managing_institution_id, submitted_by, cycle_closed_at from public.documents
     where id = '00000000-0000-0000-0000-0000000d0002' $$,
  $$ values ('00000000-0000-0000-0000-0000000c0001'::uuid, null::uuid, null::timestamptz) $$,
  'a client cannot choose the managing college, submitter or close date');

select lives_ok(
  $$ update public.documents set title = 'Renamed Book' where id = '00000000-0000-0000-0000-0000000d0001' $$,
  'the author can still edit their book');
select throws_ok(
  $$ update public.documents set managing_institution_id = '00000000-0000-0000-0000-0000000c0002'
     where id = '00000000-0000-0000-0000-0000000d0001' $$,
  '42501', null, 'the author cannot move their book to another college');
select throws_ok(
  $$ update public.documents set submitted_by = auth.uid() where id = '00000000-0000-0000-0000-0000000d0001' $$,
  '42501', null, 'the author cannot change who submitted it');
select throws_ok(
  $$ update public.documents set cycle_closed_at = now() where id = '00000000-0000-0000-0000-0000000d0001' $$,
  '42501', null, 'the author cannot close the cycle');

update public.users set institution = 'Beta College' where id = auth.uid();
reset role;
select is(
  (select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-0000000d0001'),
  '00000000-0000-0000-0000-0000000c0001'::uuid,
  'the managing college stays when the author changes college');

select lives_ok(
  $$ update public.documents set managing_institution_id = '00000000-0000-0000-0000-0000000c0002'
     where id = '00000000-0000-0000-0000-0000000d0001' $$,
  'the team can move a book to another college');

-- ── document_assignments: invitees and payment ──────────────

select lives_ok(
  $$ insert into public.document_assignments (document_id, assigned_by, invitee_name, invitee_email)
     values ('00000000-0000-0000-0000-0000000d0001', '00000000-0000-0000-0000-0000000b0001',
             'New Reviewer', 'new-reviewer@example.test') $$,
  'someone without an account can be assigned by email');
select throws_ok(
  $$ insert into public.document_assignments (document_id, assigned_by)
     values ('00000000-0000-0000-0000-0000000d0001', '00000000-0000-0000-0000-0000000b0001') $$,
  '23514', null, 'an assignment needs a reviewer or an invitee email');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by, paid_by)
     values ('00000000-0000-0000-0000-0000000d0002', '00000000-0000-0000-0000-0000000b0001',
             '00000000-0000-0000-0000-0000000b0001', 'someone') $$,
  '23514', null, 'paid_by only takes the three contract values');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by, paid_by)
     values ('00000000-0000-0000-0000-0000000d0002', '00000000-0000-0000-0000-0000000b0001',
             '00000000-0000-0000-0000-0000000b0001', 'home_institution') $$,
  '23514', null, 'home-paid work needs the home approval recorded');

-- ── Work created by the current assign and accept code ──────
-- At this point coord (…b0001) is at Alpha College and author (…b0002) at Beta College.

insert into public.document_assignments (id, document_id, reviewer_id, assigned_by)
  values ('00000000-0000-0000-0000-0000000a0001', '00000000-0000-0000-0000-0000000d0001',
          '00000000-0000-0000-0000-0000000b0002', '00000000-0000-0000-0000-0000000b0001');
select is(
  (select credit_institution_id from public.document_assignments where id = '00000000-0000-0000-0000-0000000a0001'),
  '00000000-0000-0000-0000-0000000c0002'::uuid,
  'a new assignment records the reviewer''s college');

update public.users set institution = 'Alpha College' where id = '00000000-0000-0000-0000-0000000b0002';
select is(
  (select credit_institution_id from public.document_assignments where id = '00000000-0000-0000-0000-0000000a0001'),
  '00000000-0000-0000-0000-0000000c0002'::uuid,
  'the credited college stays when the reviewer changes college');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-0000000b0002","role":"authenticated"}', true);
select lives_ok(
  $$ insert into public.document_acceptances (document_id, reviewer_id)
     values ('00000000-0000-0000-0000-0000000d0001', auth.uid()) $$,
  'a reviewer accepts with the current accept code');
reset role;
select isnt(
  (select accepted_at from public.document_assignments where id = '00000000-0000-0000-0000-0000000a0001'),
  null,
  'accepting fills accepted_at on their assignment');
select is(
  (select declined_at from public.document_assignments
    where document_id = '00000000-0000-0000-0000-0000000d0001' and invitee_email = 'new-reviewer@example.test'),
  null,
  'an invitee''s assignment is not auto-declined when someone else accepts');

-- ── reviewer_training and coordinator_events ────────────────

select throws_ok(
  $$ insert into public.reviewer_training (user_id, kind, completed_on)
     values ('00000000-0000-0000-0000-0000000b0001', 'rubric', current_date) $$,
  '23514', null, 'rubric training names a rubric');
select throws_ok(
  $$ insert into public.reviewer_training (user_id, kind, rubric_id, completed_on)
     values ('00000000-0000-0000-0000-0000000b0001', 'hub', 'a0000001-0000-0000-0000-000000000001', current_date) $$,
  '23514', null, 'hub training names no rubric');
insert into public.reviewer_training (user_id, kind, completed_on)
  values ('00000000-0000-0000-0000-0000000b0001', 'hub', current_date);
select throws_ok(
  $$ insert into public.reviewer_training (user_id, kind, completed_on)
     values ('00000000-0000-0000-0000-0000000b0001', 'hub', current_date) $$,
  '23505', null, 'one hub training row per reviewer');
insert into public.reviewer_training (user_id, kind, rubric_id, completed_on)
  values ('00000000-0000-0000-0000-0000000b0001', 'rubric', 'a0000001-0000-0000-0000-000000000001', current_date);
select throws_ok(
  $$ insert into public.reviewer_training (user_id, kind, rubric_id, completed_on)
     values ('00000000-0000-0000-0000-0000000b0001', 'rubric', 'a0000001-0000-0000-0000-000000000001', current_date) $$,
  '23505', null, 'one training row per reviewer and rubric');

select throws_ok(
  $$ insert into public.coordinator_events (document_id, type)
     values ('00000000-0000-0000-0000-0000000d0001', 'made_up_event') $$,
  '23514', null, 'events only take the contract event types');
select lives_ok(
  $$ insert into public.coordinator_events (document_id, type, details)
     values ('00000000-0000-0000-0000-0000000d0001', 'due_date_changed',
             '{"field":"dueAt","from":null,"to":"2027-01-15"}') $$,
  'a contract event type is accepted');

-- ── access_grants shape ─────────────────────────────────────

select throws_ok(
  $$ insert into public.access_grants (user_id) values ('00000000-0000-0000-0000-0000000b0002') $$,
  '23514', null, 'a grant names a college or a district');
select throws_ok(
  $$ insert into public.access_grants (user_id, institution_id) values
       ('00000000-0000-0000-0000-0000000b0001', '00000000-0000-0000-0000-0000000c0001') $$,
  '23505', null, 'one active grant per person and college');

-- ── Fixes after the first Codex review ──────────────────────

reset role;
insert into public.districts (id, name) values ('00000000-0000-0000-0000-0000000e0001', 'Schema District');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000b0003', 'schema-self@example.test'),
  ('00000000-0000-0000-0000-0000000b0004', 'schema-drafter@example.test');
update public.users set roles = '{coordinator}' where id = '00000000-0000-0000-0000-0000000b0001';

-- A self-selected grant revoked by someone else does not come back.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0003","role":"authenticated"}', true);
update public.users set institution = 'Alpha College', roles = '{coordinator}' where id = auth.uid();
reset role;
update public.access_grants set revoked_at = now(), revoked_by = '00000000-0000-0000-0000-0000000b0001'
 where user_id = '00000000-0000-0000-0000-0000000b0003' and revoked_at is null;
set local role authenticated;
update public.users set roles = '{coordinator,reviewer}', institution = 'Alpha College' where id = auth.uid();
reset role;
select is(
  (select count(*)::int from public.access_grants where user_id = '00000000-0000-0000-0000-0000000b0003' and revoked_at is null),
  0, 'saving the profile again does not undo someone else''s revoke');

-- The public pool has no managing college. A draft gets one when submitted.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0004","role":"authenticated"}', true);
update public.users set institution = 'Alpha College' where id = auth.uid();
insert into public.documents (id, author_id, title, submission_scope)
  values ('00000000-0000-0000-0000-0000000d0003', auth.uid(), 'Pool Book', '{public}');
update public.users set institution = null where id = auth.uid();
insert into public.documents (id, author_id, title, is_draft, submission_scope)
  values ('00000000-0000-0000-0000-0000000d0004', auth.uid(), 'Early Draft', true, '{organization}');
update public.users set institution = 'Beta College' where id = auth.uid();
update public.documents set is_draft = false where id = '00000000-0000-0000-0000-0000000d0004';
reset role;
select is((select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-0000000d0003'), null,
  'a public-pool book has no managing college');
select is((select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-0000000d0004'),
  '00000000-0000-0000-0000-0000000c0002'::uuid, 'a draft saved before joining a college gets the college when submitted');

-- Clients cannot write the new assignment columns, whatever the old rules allow.
insert into public.access_grants (user_id, institution_id)
  select '00000000-0000-0000-0000-0000000b0001', managing_institution_id from public.documents
   where id = '00000000-0000-0000-0000-0000000d0001'
  on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000b0001","role":"authenticated"}', true);
select throws_ok(
  $$ update public.document_assignments set credit_institution_id = '00000000-0000-0000-0000-0000000c0001'
      where id = '00000000-0000-0000-0000-0000000a0001' $$,
  '42501', null, 'a client cannot change the credited college');
insert into public.document_assignments (id, document_id, reviewer_id, assigned_by, credit_institution_id, paid_by, removed_at)
  values ('00000000-0000-0000-0000-0000000a0002', '00000000-0000-0000-0000-0000000d0001', '00000000-0000-0000-0000-0000000b0003',
          auth.uid(), '00000000-0000-0000-0000-0000000c0002', 'unpaid', now());
reset role;
select results_eq(
  $$ select credit_institution_id, paid_by, removed_at from public.document_assignments where id = '00000000-0000-0000-0000-0000000a0002' $$,
  $$ values ('00000000-0000-0000-0000-0000000c0001'::uuid, null::text, null::timestamptz) $$,
  'a client''s assignment gets the reviewer''s college and none of the new details');

-- Clients cannot place a college in a district.
set local role authenticated;
insert into public.institutions (id, name, district_id)
  values ('00000000-0000-0000-0000-0000000c0009', 'Self-made College', '00000000-0000-0000-0000-0000000e0001');
reset role;
select is((select district_id from public.institutions where id = '00000000-0000-0000-0000-0000000c0009'), null,
  'a college added by a client is in no district');

select * from finish();
rollback;
