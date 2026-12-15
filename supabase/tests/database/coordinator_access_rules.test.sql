-- Coordinators read and write only books their access covers, also when they
-- call the tables directly instead of the coordinator API.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into public.districts (id, name) values ('00000000-0000-0000-0000-00000000c0d1', 'Rules District');
insert into public.institutions (id, name, district_id) values
  ('00000000-0000-0000-0000-00000000c001', 'Rules College A', '00000000-0000-0000-0000-00000000c0d1'),
  ('00000000-0000-0000-0000-00000000c002', 'Rules College B', null);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000c101', 'rules-author@example.test'),
  ('00000000-0000-0000-0000-00000000c102', 'rules-reviewer@example.test'),
  ('00000000-0000-0000-0000-00000000c103', 'rules-coordinator-a@example.test'),
  ('00000000-0000-0000-0000-00000000c104', 'rules-coordinator-b@example.test'),
  ('00000000-0000-0000-0000-00000000c105', 'rules-district@example.test'),
  ('00000000-0000-0000-0000-00000000c106', 'rules-admin@example.test'),
  ('00000000-0000-0000-0000-00000000c107', 'rules-reviewer-2@example.test');
update public.users set institution = 'Rules College A', roles = '{author}'      where id = '00000000-0000-0000-0000-00000000c101';
update public.users set institution = 'Rules College A', roles = '{reviewer}'    where id = '00000000-0000-0000-0000-00000000c102';
update public.users set institution = 'Rules College A', roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000c103';
update public.users set institution = 'Rules College B', roles = '{coordinator}' where id = '00000000-0000-0000-0000-00000000c104';
update public.users set role = 'admin'                                           where id = '00000000-0000-0000-0000-00000000c106';
insert into public.access_grants (user_id, district_id)
  values ('00000000-0000-0000-0000-00000000c105', '00000000-0000-0000-0000-00000000c0d1');

-- f1: sent to College A. f2: in the public pool, managed by no college.
insert into public.documents (id, author_id, title, submission_scope, is_draft) values
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c101', 'College book', '{organization}', false),
  ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000c101', 'Pool book',    '{public}',       false);
insert into public.document_assignments (id, document_id, reviewer_id, assigned_by) values
  ('00000000-0000-0000-0000-00000000fa01', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c102', '00000000-0000-0000-0000-00000000c103');
insert into public.reviews (id, document_id, reviewer_id, rubric_id, status)
  select '00000000-0000-0000-0000-00000000fb01', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c102', id, 'submitted'
    from public.rubrics where is_preset order by title limit 1;

create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.assignments() returns int language sql as $$
  select count(*)::int from public.document_assignments where document_id = '00000000-0000-0000-0000-00000000f001';
$$;
create function pg_temp.reviews() returns int language sql as $$
  select count(*)::int from public.reviews where document_id = '00000000-0000-0000-0000-00000000f001';
$$;

set local role authenticated;

-- ── The managing college's coordinator ───────────────────────
select pg_temp.act_as('00000000-0000-0000-0000-00000000c103');
select ok(public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000f001'), 'college A''s coordinator manages the book');
select is(pg_temp.assignments(), 1, 'sees its assignments');
select is(pg_temp.reviews(), 1, 'and its reviews');
select lives_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000c107', auth.uid()) $$,
  'and assigns a reviewer from the old page');
select ok(not public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000f002'), 'a pool book has no coordinator, also not at the author''s college');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     values ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000c107', auth.uid()) $$,
  '42501', null, 'so nobody assigns a reviewer to it from the old page');
select ok(not public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000ffff'), 'a book that does not exist has none');

-- ── Another college's coordinator ────────────────────────────
select pg_temp.act_as('00000000-0000-0000-0000-00000000c104');
select ok(not public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000f001'), 'college B''s coordinator does not manage it');
select is(pg_temp.assignments(), 0, 'sees none of its assignments');
select is(pg_temp.reviews(), 0, 'and none of its reviews');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     values ('00000000-0000-0000-0000-00000000f001', auth.uid(), auth.uid()) $$,
  '42501', null, 'cannot assign themselves to it');
update public.document_assignments set declined_at = now() where id = '00000000-0000-0000-0000-00000000fa01';
reset role;
select is((select declined_at from public.document_assignments where id = '00000000-0000-0000-0000-00000000fa01'), null,
  'and cannot change an assignment on it');
set local role authenticated;

-- ── District account and admin ───────────────────────────────
select pg_temp.act_as('00000000-0000-0000-0000-00000000c105');
select ok(public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000f001'), 'a district account manages its colleges'' books');
select is(pg_temp.assignments(), 2, 'and sees their assignments');
select pg_temp.act_as('00000000-0000-0000-0000-00000000c106');
select is(pg_temp.assignments(), 2, 'an admin still sees every assignment');

-- ── Everyone else ────────────────────────────────────────────
select pg_temp.act_as('00000000-0000-0000-0000-00000000c102');
select is(pg_temp.assignments(), 1, 'a reviewer sees only their own assignment');
select throws_ok(
  $$ insert into public.document_assignments (document_id, reviewer_id, assigned_by)
     values ('00000000-0000-0000-0000-00000000f002', auth.uid(), auth.uid()) $$,
  '42501', null, 'and cannot assign themselves');
select pg_temp.act_as('00000000-0000-0000-0000-00000000c101');
select is(pg_temp.assignments(), 0, 'an author sees no assignments');

-- ── The college that manages the book decides, not the author's ──
select pg_temp.act_as('00000000-0000-0000-0000-00000000c101');
update public.users set institution = 'Rules College B' where id = auth.uid();
select pg_temp.act_as('00000000-0000-0000-0000-00000000c103');
select ok(public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000f001'), 'the author moves to college B: college A keeps the book');
select pg_temp.act_as('00000000-0000-0000-0000-00000000c104');
select ok(not public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000f001'), 'and college B does not get it');

-- ── An author without a college, who joins one later ─────────
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000c108', 'rules-author-2@example.test');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-00000000c108');
insert into public.documents (id, author_id, title, submission_scope, is_draft) values
  ('00000000-0000-0000-0000-00000000f003', auth.uid(), 'Sent before joining', '{organization}', false),
  ('00000000-0000-0000-0000-00000000f004', auth.uid(), 'Pool book',           '{public}',       false);
select is((select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-00000000f003'), null, 'a book of an author without a college has no managing college');
update public.users set institution = 'Rules College B' where id = auth.uid();
select is((select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-00000000f003'), '00000000-0000-0000-0000-00000000c002', 'it gets one when the author joins a college');
select is((select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-00000000f004'), null, 'a pool book does not');
update public.users set institution = 'Rules College A' where id = auth.uid();
select is((select managing_institution_id from public.documents where id = '00000000-0000-0000-0000-00000000f003'), '00000000-0000-0000-0000-00000000c002', 'and it stays there when the author moves');

-- ── Access that ended ────────────────────────────────────────
reset role;
update public.access_grants set revoked_at = now(), revoked_by = '00000000-0000-0000-0000-00000000c105'
 where user_id = '00000000-0000-0000-0000-00000000c103' and revoked_at is null;
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-00000000c103');
select ok(not public.is_org_coordinator_for_document('00000000-0000-0000-0000-00000000f001'), 'a coordinator whose access was revoked loses the book, although they still have the role');
select is(pg_temp.assignments(), 0, 'and its assignments');
select is(pg_temp.reviews(), 0, 'and its reviews');
update public.users set roles = '{coordinator,reviewer}' where id = auth.uid();
select is(pg_temp.assignments(), 0, 'saving their profile again does not bring it back');

-- ── Signed out ───────────────────────────────────────────────
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.assignments(), 0, 'a signed-out visitor sees nothing');
reset role;

select * from finish();
rollback;
