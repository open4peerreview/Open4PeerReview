-- Coordinator API: submissions made for an author, and editing a submission.
--   coordinator_register_submission(book, email, college)   registerSubmission
--   coordinator_update_submission(book, changes)            updateSubmission
-- And: a book or an invitation moves to its person once they confirm their
-- sign-in email.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

-- ── Fixtures ─────────────────────────────────────────────────
-- Rubric A = Accessibility, C = Copy Editing, R = Copyright Review.

insert into public.institutions (id, name) values
  ('c9000000-0000-0000-0000-000000000001', 'Sb Alpha'),
  ('c9000000-0000-0000-0000-000000000002', 'Sb Beta');

insert into auth.users (id, email, email_confirmed_at) values
  ('b9000000-0000-0000-0000-000000000001', 'sb-coord-a@example.test',  now()),
  ('b9000000-0000-0000-0000-000000000002', 'sb-coord-a2@example.test', now()),
  ('b9000000-0000-0000-0000-000000000003', 'sb-coord-b@example.test',  now()),
  ('b9000000-0000-0000-0000-000000000010', 'sb-author@example.test',   now()),
  ('b9000000-0000-0000-0000-000000000011', 'sb-rev@example.test',      now()),
  ('b9000000-0000-0000-0000-000000000020', 'sb-late@example.test',     null);

update public.users u set display_name = v.name, institution = v.college, roles = v.roles
from (values
  ('b9000000-0000-0000-0000-000000000001'::uuid, 'Ana Coord',  'Sb Alpha', '{coordinator}'::text[]),
  ('b9000000-0000-0000-0000-000000000002'::uuid, 'Abe Coord',  'Sb Alpha', '{coordinator}'),
  ('b9000000-0000-0000-0000-000000000003'::uuid, 'Bea Coord',  'Sb Beta',  '{coordinator}'),
  ('b9000000-0000-0000-0000-000000000010'::uuid, 'Sam Author', 'Sb Alpha', '{author}'),
  ('b9000000-0000-0000-0000-000000000011'::uuid, 'Rev One',    'Sb Alpha', '{reviewer}'),
  ('b9000000-0000-0000-0000-000000000020'::uuid, 'Lee Late',   null,       '{}')
) as v(id, name, college, roles)
where u.id = v.id;

-- Made by Ana with the submission form: For Me (Ana's own row), sent to her college.
--   Fresh: just saved. Accepted: already accepted. Closed: closed.
--   Html: an accepted web book of Sam's.
insert into public.documents (id, author_id, title, authors, subject_matter, file_type, source_url, pages, is_draft,
                              submission_scope, coordinator_released_at, cycle_closed_at, created_at) values
  ('a9000000-0000-0000-0000-000000000001', 'b9000000-0000-0000-0000-000000000001', 'Sb Fresh', 'Sam', 'biology', 'pdf', null, null, false,
   '{organization}', null, null, '2026-12-01 08:00+00'),
  ('a9000000-0000-0000-0000-000000000002', 'b9000000-0000-0000-0000-000000000001', 'Sb Accepted', 'Sam', 'biology', 'pdf', null, null, false,
   '{organization}', '2026-12-02 09:00+00', null, '2026-12-01 08:01+00'),
  ('a9000000-0000-0000-0000-000000000003', 'b9000000-0000-0000-0000-000000000001', 'Sb Closed', 'Sam', 'biology', 'pdf', null, null, false,
   '{organization}', '2026-12-02 09:00+00', '2026-12-05 09:00+00', '2026-12-01 08:02+00'),
  ('a9000000-0000-0000-0000-000000000004', 'b9000000-0000-0000-0000-000000000010', 'Sb Html', 'Sam', 'biology', 'html',
   'https://oer.example.test/sb/1', '["https://oer.example.test/sb/2"]', false, '{organization}', null, null, '2026-12-01 08:03+00');

insert into public.document_rubrics (document_id, rubric_id, assigned_at) values
  ('a9000000-0000-0000-0000-000000000001', 'a0000001-0000-0000-0000-000000000001', '2026-12-01 08:00+00'),
  ('a9000000-0000-0000-0000-000000000002', 'a0000001-0000-0000-0000-000000000001', '2026-12-01 08:00+00'),
  ('a9000000-0000-0000-0000-000000000002', 'a0000002-0000-0000-0000-000000000002', '2026-12-01 08:01+00'),
  ('a9000000-0000-0000-0000-000000000004', 'a0000001-0000-0000-0000-000000000001', '2026-12-01 08:00+00');

-- Rev One reviews A of Accepted.
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id) values
  ('a9000000-0000-0000-0000-000000000002', 'b9000000-0000-0000-0000-000000000011', 'b9000000-0000-0000-0000-000000000001',
   'a0000001-0000-0000-0000-000000000001');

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

create function pg_temp.doc(p_id text) returns public.documents language sql security definer as $$
  select * from public.documents where id = p_id::uuid;
$$;

create function pg_temp.events(doc text, kind text) returns bigint language sql security definer as $$
  select count(*) from public.coordinator_events where document_id = doc::uuid and type = kind;
$$;

create function pg_temp.edit(doc text, field text) returns text language sql security definer as $$
  select string_agg(coalesce(details ->> 'from', '(none)') || ' -> ' || coalesce(details ->> 'to', '(none)'), '; ' order by at)
    from public.coordinator_events where document_id = doc::uuid and type = 'submission_edited' and details ->> 'field' = field;
$$;

-- ── registerSubmission ───────────────────────────────────────

set local role anon;
select pg_temp.sign_in(null);
select throws_ok($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000001', 'x@example.test', 'c9000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'register: signed out cannot call it');

set local role authenticated;
select pg_temp.sign_in('b9000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000099', 'x@example.test', 'c9000000-0000-0000-0000-000000000001') $$),
  'NOT_FOUND: Book not found.', 'register: an unknown book is not found');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000001', 'x@example.test', 'c9000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: You do not have access to this college.', 'register: only a college the caller manages');

select pg_temp.sign_in('b9000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000001', 'x@example.test', 'c9000000-0000-0000-0000-000000000001') $$),
  'FORBIDDEN: Only the person who submitted this book can do this.', 'register: another coordinator cannot name the first author');

select pg_temp.sign_in('b9000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000001', 'not an email', 'c9000000-0000-0000-0000-000000000001') $$),
  'VALIDATION: Enter a valid email. (authorEmail)', 'register: the email must look like one');

select is((public.coordinator_register_submission('a9000000-0000-0000-0000-000000000001', '  New.Author@Example.test ', 'c9000000-0000-0000-0000-000000000001')) ->> 'invited',
  'true', 'register: an author without an account is invited');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000001')).author_email, 'new.author@example.test', 'register: the email is kept, trimmed and lowercase');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000001')).submitted_by, 'b9000000-0000-0000-0000-000000000001'::uuid, 'register: the caller is the submitter');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000001')).author_id, 'b9000000-0000-0000-0000-000000000001'::uuid, 'register: the book stays with the submitter until the author joins');
select is(pg_temp.events('a9000000-0000-0000-0000-000000000001', 'author_set'), 1::bigint, 'register: recorded in the history');

-- The managing college can correct the email while the author has not joined.
select pg_temp.sign_in('b9000000-0000-0000-0000-000000000002');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000001', 'sb-late@example.test', 'c9000000-0000-0000-0000-000000000001') $$),
  'no error', 'register: the managing college can correct the email');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000001')).author_id, 'b9000000-0000-0000-0000-000000000001'::uuid,
  'register: an account that has not confirmed its email does not get the book');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000001')).submitted_by, 'b9000000-0000-0000-0000-000000000001'::uuid,
  'register: correcting the email keeps the first submitter');

select pg_temp.sign_in('b9000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000002', 'sb-rev@example.test', 'c9000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: This person is reviewing the book.', 'register: not someone reviewing the book');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000002', 'sb-author@example.test', 'c9000000-0000-0000-0000-000000000002') $$),
  'FORBIDDEN: You do not have access to this college.', 'register: moving needs access to both colleges');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000003', 'sb-author@example.test', 'c9000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: This cycle is closed.', 'register: not on a closed cycle');

select is((public.coordinator_register_submission('a9000000-0000-0000-0000-000000000002', 'SB-Author@example.test', 'c9000000-0000-0000-0000-000000000001')) ->> 'invited',
  'false', 'register: an author with a confirmed account is not invited');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000002')).author_id, 'b9000000-0000-0000-0000-000000000010'::uuid,
  'register: an author with a confirmed account gets the book at once');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000002', 'other@example.test', 'c9000000-0000-0000-0000-000000000001') $$),
  'CONFLICT: The author has already joined.', 'register: the email cannot change once the author has joined');
select is(pg_temp.err($$ select public.coordinator_register_submission('a9000000-0000-0000-0000-000000000004', 'other@example.test', 'c9000000-0000-0000-0000-000000000001') $$),
  'FORBIDDEN: Only the person who submitted this book can do this.', 'register: not on a book an author sent themselves');

-- ── Joining after sign-up ────────────────────────────────────

reset role;
insert into public.document_assignments (document_id, invitee_name, invitee_email, assigned_by, rubric_id) values
  ('a9000000-0000-0000-0000-000000000002', 'Lee Late', 'SB-Late@example.test', 'b9000000-0000-0000-0000-000000000001',
   'a0000002-0000-0000-0000-000000000002');
update auth.users set email_confirmed_at = now() where id = 'b9000000-0000-0000-0000-000000000020';
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000001')).author_id, 'b9000000-0000-0000-0000-000000000020'::uuid,
  'join: confirming the email gives the author the book');
select is((select reviewer_id from public.document_assignments where invitee_email = 'SB-Late@example.test'),
  'b9000000-0000-0000-0000-000000000020'::uuid, 'join: confirming the email gives the reviewer the invitation');

insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, submission_scope, submitted_by, author_email, created_at)
values ('a9000000-0000-0000-0000-000000000005', 'b9000000-0000-0000-0000-000000000001', 'Sb Waiting', 'New', 'biology', 'pdf', false,
        '{organization}', 'b9000000-0000-0000-0000-000000000001', 'new.one@example.test', '2026-12-01 08:04+00');
insert into auth.users (id, email, email_confirmed_at) values ('b9000000-0000-0000-0000-000000000021', 'New.One@example.test', null);
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000005')).author_id, 'b9000000-0000-0000-0000-000000000001'::uuid,
  'join: signing up without confirming does not move the book');
insert into auth.users (id, email, email_confirmed_at) values ('b9000000-0000-0000-0000-000000000022', 'other.new@example.test', now());
update public.documents set author_email = 'other.new@example.test' where id = 'a9000000-0000-0000-0000-000000000005';
update auth.users set email = 'NEW.one@example.test', email_confirmed_at = now() where id = 'b9000000-0000-0000-0000-000000000022';
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000005')).author_id, 'b9000000-0000-0000-0000-000000000001'::uuid,
  'join: a book goes only to the email it names');
update public.documents set author_email = 'new.one@example.test' where id = 'a9000000-0000-0000-0000-000000000005';
update auth.users set email_confirmed_at = now() where id = 'b9000000-0000-0000-0000-000000000021';
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000005')).author_id, 'b9000000-0000-0000-0000-000000000021'::uuid,
  'join: an email confirmed after sign-up moves the book');

-- Linking runs inside sign-up, so a failure in it must never stop the sign-up.
create or replace function public.coordinator_is_reviewing(p_document_id uuid, p_user_id uuid)
  returns boolean language plpgsql set search_path = '' as $$ begin raise exception 'simulated failure'; end $$;
insert into public.documents (id, author_id, title, authors, subject_matter, file_type, is_draft, submission_scope, submitted_by, author_email, created_at)
values ('a9000000-0000-0000-0000-000000000006', 'b9000000-0000-0000-0000-000000000001', 'Sb Broken', 'New', 'biology', 'pdf', false,
        '{organization}', 'b9000000-0000-0000-0000-000000000001', 'broken.link@example.test', '2026-12-01 08:05+00');
insert into auth.users (id, email, email_confirmed_at) values ('b9000000-0000-0000-0000-000000000023', 'broken.link@example.test', null);
select lives_ok(
  $$ update auth.users set email_confirmed_at = now() where id = 'b9000000-0000-0000-0000-000000000023' $$,
  'join: an error while linking does not stop the email confirmation');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000006')).author_email, 'broken.link@example.test',
  'join: and the book keeps waiting, to be linked again later');
create or replace function public.coordinator_is_reviewing(p_document_id uuid, p_user_id uuid)
  returns boolean
  language sql
  stable
  set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(public.coordinator_assignments_json(array[p_document_id])) a
     where a -> 'reviewer' ->> 'userId' = p_user_id::text
       and a ->> 'state' not in ('declined', 'removed', 'cancelled'));
$$;

-- ── updateSubmission ─────────────────────────────────────────

set local role authenticated;
select pg_temp.sign_in('b9000000-0000-0000-0000-000000000003');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"title": "X"}') $$),
  'FORBIDDEN: Another college manages this book.', 'update: another college is refused');

select pg_temp.sign_in('b9000000-0000-0000-0000-000000000001');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000003', '{"title": "X"}') $$),
  'CONFLICT: This cycle is closed.', 'update: not on a closed cycle');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"title": "  "}') $$),
  'VALIDATION: This cannot be empty. (title)', 'update: a title cannot be empty');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"license": "all_rights"}') $$),
  'VALIDATION: Choose a license. (license)', 'update: a license from the list');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"title": 7}') $$),
  'VALIDATION: This cannot be empty. (title)', 'update: a title must be text');

select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004',
  '{"title": " Sb Html 2 ", "license": "cc_by_sa", "thirdPartyDisclosure": null, "authors": "Sam"}') $$),
  'no error', 'update: several fields at once');
select is(pg_temp.edit('a9000000-0000-0000-0000-000000000004', 'title'), 'Sb Html -> Sb Html 2', 'update: a changed field is recorded with its old and new value');
select is(pg_temp.edit('a9000000-0000-0000-0000-000000000004', 'license'), 'cc_by -> cc_by_sa', 'update: the license is recorded');
select is(pg_temp.events('a9000000-0000-0000-0000-000000000004', 'submission_edited'), 2::bigint, 'update: an unchanged field is not recorded');

select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"sourceUrl": "http://oer.example.test/sb/9"}') $$),
  'VALIDATION: Enter a public https link. (sourceUrl)', 'update: a link must be https');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"sourceUrl": "https://oer.example.test/sb/9"}') $$),
  'CONFLICT: The new page has not been read yet. (page)', 'update: a new link needs its page');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"sourceUrl": "https://oer.example.test/sb/9"}',
  '{"platform": "Other", "fingerprint": "../x"}') $$),
  'VALIDATION: This page could not be read. (sourceUrl)', 'update: only a real snapshot');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"sourceUrl": "https://oer.example.test/sb/9"}',
  jsonb_build_object('platform', 'OpenStax', 'fingerprint', repeat('ab', 32))) $$),
  'no error', 'update: the link can change before acceptance');
select is((select (d.file_url, d.platform, d.content_fingerprint = repeat('ab', 32), d.storage_path = repeat('ab', 32) || '.html')::text
             from pg_temp.doc('a9000000-0000-0000-0000-000000000004') d),
  '(https://oer.example.test/sb/9,OpenStax,t,t)', 'update: reviewers then see the new page');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000004', '{"sourceUrl": "https://oer.example.test/sb/9", "title": "Sb Html 3"}') $$),
  'no error', 'update: the same link needs no page');
select is((pg_temp.doc('a9000000-0000-0000-0000-000000000004')).pages, null::jsonb, 'update: a new link drops the old extra pages');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000001', '{"sourceUrl": "https://oer.example.test/sb/9"}') $$),
  'VALIDATION: A PDF has no link. (sourceUrl)', 'update: a PDF has no link');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000002', '{"sourceUrl": "https://oer.example.test/sb/9"}') $$),
  'CONFLICT: The link cannot change after acceptance.', 'update: not after acceptance');

select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000002', '{"rubricIds": []}') $$),
  'VALIDATION: Choose at least one rubric. (rubricIds)', 'update: at least one rubric');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000002', '{"rubricIds": ["a0000001-0000-0000-0000-000000000099"]}') $$),
  'NOT_FOUND: Rubric not found.', 'update: a rubric that exists');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000002', '{"rubricIds": ["a0000001-0000-0000-0000-000000000001"]}') $$),
  'CONFLICT: Rubrics cannot be removed after acceptance.', 'update: no rubric removed after acceptance');
select is(pg_temp.err($$ select public.coordinator_update_submission('a9000000-0000-0000-0000-000000000002',
  '{"rubricIds": ["a0000001-0000-0000-0000-000000000001", "a0000002-0000-0000-0000-000000000002", "a0000003-0000-0000-0000-000000000003"]}') $$),
  'no error', 'update: a rubric can be added after acceptance');
select is(pg_temp.edit('a9000000-0000-0000-0000-000000000002', 'rubricIds'),
  'Accessibility, Copy Editing -> Accessibility, Copy Editing, Copyright Review', 'update: rubrics are recorded by title');

select * from finish();
rollback;
