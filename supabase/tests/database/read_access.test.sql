-- Who can read which books, people and uploaded files.
-- Run with: npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(78);

insert into public.institutions (id, name) values
  ('00000000-0000-0000-0000-0000000ac001', 'Read North'), ('00000000-0000-0000-0000-0000000ac002', 'Read South');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000ab001', 'read-author@example.test'),
  ('00000000-0000-0000-0000-0000000ab002', 'read-assigned@example.test'),
  ('00000000-0000-0000-0000-0000000ab003', 'read-coordinator@example.test'),
  ('00000000-0000-0000-0000-0000000ab004', 'read-other-coordinator@example.test'),
  ('00000000-0000-0000-0000-0000000ab005', 'read-stranger@example.test'),
  ('00000000-0000-0000-0000-0000000ab006', 'read-started@example.test'),
  ('00000000-0000-0000-0000-0000000ab007', 'read-admin@example.test');
update public.users set institution = 'Read North', roles = '{author}',      display_name = 'North Author' where id = '00000000-0000-0000-0000-0000000ab001';
update public.users set institution = 'Read South', roles = '{reviewer}',    display_name = 'South Reviewer' where id = '00000000-0000-0000-0000-0000000ab002';
update public.users set institution = 'Read North', roles = '{coordinator}' where id = '00000000-0000-0000-0000-0000000ab003';
update public.users set institution = 'Read South', roles = '{coordinator}' where id = '00000000-0000-0000-0000-0000000ab004';
update public.users set roles = '{author}' where id = '00000000-0000-0000-0000-0000000ab005';
update public.users set roles = '{reviewer}' where id = '00000000-0000-0000-0000-0000000ab006';
update public.users set role = 'admin' where id = '00000000-0000-0000-0000-0000000ab007';

insert into public.documents (id, author_id, title, submission_scope, is_draft, file_type, storage_path, source_url, subject_matter, coordinator_released_at) values
  ('00000000-0000-0000-0000-0000000ad001', '00000000-0000-0000-0000-0000000ab001', 'College book', '{organization}', false, 'pdf',  '00000000-0000-0000-0000-0000000ab001/1.pdf', null, 'Read subject', now()),
  ('00000000-0000-0000-0000-0000000ad002', '00000000-0000-0000-0000-0000000ab001', 'Other book',   '{}',             false, 'html', null, 'https://public.example.org/a', 'Read public subject', null),
  ('00000000-0000-0000-0000-0000000ad003', '00000000-0000-0000-0000-0000000ab001', 'Draft',        '{organization}', true,  'html', null, 'https://draft.example.org/a', 'Read draft subject', null),
  ('00000000-0000-0000-0000-0000000ad004', '00000000-0000-0000-0000-0000000ab001', 'Unread PDF',   '{organization}', false, 'pdf',  '00000000-0000-0000-0000-0000000ab001/2.pdf', null, 'Read subject', null);
-- CI starts only the database, without the buckets of config.toml.
insert into storage.buckets (id, name, public) values ('documents', 'documents', false), ('openstax-snapshots', 'openstax-snapshots', false) on conflict (id) do nothing;
insert into storage.objects (bucket_id, name) values
  ('documents', '00000000-0000-0000-0000-0000000ab001/1.pdf'),
  ('documents', '00000000-0000-0000-0000-0000000ab001/2.pdf');
insert into public.document_rubrics (document_id, rubric_id)
  select d.id, r.id from public.documents d cross join lateral (select id from public.rubrics where is_preset order by title limit 1) r
   where d.author_id = '00000000-0000-0000-0000-0000000ab001';
insert into public.document_assignments (document_id, reviewer_id, assigned_by, rubric_id)
  select '00000000-0000-0000-0000-0000000ad001', '00000000-0000-0000-0000-0000000ab002', '00000000-0000-0000-0000-0000000ab003', id
    from public.rubrics where is_preset order by title limit 1;
-- Work begun without an assignment, on both books.
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
  select d, '00000000-0000-0000-0000-0000000ab006', r.id, 'in_progress'
    from unnest(array['00000000-0000-0000-0000-0000000ad001', '00000000-0000-0000-0000-0000000ad002']::uuid[]) d
   cross join lateral (select id from public.rubrics where is_preset order by title limit 1) r;

create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000ab' || p_user, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.books() returns text language sql as $$
  select coalesce(string_agg(title, ', ' order by title), '') from public.documents where id::text like '00000000-0000-0000-0000-0000000ad%';
$$;
create function pg_temp.people() returns text language sql as $$
  select coalesce(string_agg(right(id::text, 3), ' ' order by id), '') from public.users where id::text like '00000000-0000-0000-0000-0000000ab%';
$$;
create function pg_temp.files() returns text language sql as $$
  select coalesce(string_agg(right(name, 5), ' ' order by name), '') from storage.objects where bucket_id = 'documents' and name like '00000000-0000-0000-0000-0000000ab%';
$$;

set local role authenticated;

-- ── Author ───────────────────────────────────────────────────
select pg_temp.act_as('001');
select is(pg_temp.books(), 'College book, Draft, Other book, Unread PDF', 'an author reads all their books');
select is(pg_temp.people(), '001', 'and no other profile, also not their reviewers''');
select is(pg_temp.files(), '1.pdf 2.pdf', 'and their files');
select is((select count(*)::int from public.document_rubrics), 4, 'and their books'' rubrics');
select results_eq(
  $$ insert into public.documents (author_id, title, submission_scope) values (auth.uid(), 'Returned row', '{public}') returning title $$,
  $$ values ('Returned row') $$, 'a new book comes back from the insert, as the submission form needs');
select results_eq(
  $$ update public.documents set title = 'Returned row 2' where title = 'Returned row' returning title $$,
  $$ values ('Returned row 2') $$, 'and from an update');
delete from public.documents where title = 'Returned row 2';

-- ── Reviewers ────────────────────────────────────────────────
select pg_temp.act_as('002');
select is(public.reviewer_may_start_review('00000000-0000-0000-0000-0000000ad001',
            (select id from public.rubrics where is_preset order by title limit 1), '00000000-0000-0000-0000-0000000ab002'),
          true, 'the reviewer learns it about themself');
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(public.reviewer_may_start_review('00000000-0000-0000-0000-0000000ad001',
            (select id from public.rubrics where is_preset order by title limit 1), '00000000-0000-0000-0000-0000000ab002'),
          false, 'signed out, the answer is no, not unknown');
select pg_temp.act_as('002');
select is(pg_temp.books(), 'College book', 'an assigned reviewer reads that book only');
select is(pg_temp.people(), '002', 'and not the author''s profile');
select is((select display_name from public.person_names('{00000000-0000-0000-0000-0000000ab001}')), 'North Author', 'but gets the author''s name');
select is(pg_temp.files(), '1.pdf', 'and that book''s file only');
select is((select count(*)::int from public.document_rubrics), 1, 'and its rubrics');
select pg_temp.act_as('006');
select is(pg_temp.books(), 'College book, Other book', 'work begun without an assignment keeps its books');

-- An ended assignment.
reset role;
update public.document_assignments set removed_at = now() where reviewer_id = '00000000-0000-0000-0000-0000000ab002';
set local role authenticated;
select pg_temp.act_as('002');
select is(pg_temp.books(), '', 'a reviewer removed before starting no longer reads the book');
reset role;
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
  select '00000000-0000-0000-0000-0000000ad001', '00000000-0000-0000-0000-0000000ab002', id, 'in_progress'
    from public.rubrics where is_preset order by title limit 1;
set local role authenticated;
select is(pg_temp.books(), 'College book', 'one removed later keeps the book their draft is about');

-- ── Coordinators ─────────────────────────────────────────────
select pg_temp.act_as('003');
select is(pg_temp.books(), 'College book, Draft, Unread PDF', 'a coordinator reads the books their college manages');
select is(pg_temp.people(), '001 002 003 006', 'their college''s people, and those who work on its books');
select is((select email from public.users where id = '00000000-0000-0000-0000-0000000ab002'), 'read-assigned@example.test', 'with the email, to contact them');
select is(pg_temp.files(), '1.pdf 2.pdf', 'and the books'' files');
select set_eq($$ select source_url from public.college_submitted_links() $$, $$ values ('https://public.example.org/a') $$,
  'and the links their college''s people submitted, without drafts');
select pg_temp.act_as('004');
select is(pg_temp.books(), '', 'another college''s coordinator reads none of them');
select is(pg_temp.people(), '002 004', 'and only their own college''s people');
select is(pg_temp.files(), '', 'and no files');
select is((select count(*)::int from public.college_submitted_links()), 0, 'and none of the links');
select is((select count(*)::int from public.document_rubrics), 0, 'and no rubrics of those books');

-- A second college, then a district, then the access is taken away.
reset role;
insert into public.access_grants (user_id, institution_id) values ('00000000-0000-0000-0000-0000000ab004', '00000000-0000-0000-0000-0000000ac001');
set local role authenticated;
select pg_temp.act_as('004');
select is(pg_temp.books(), 'College book, Draft, Unread PDF', 'with a second college, a coordinator reads its books too');
select is(pg_temp.people(), '001 002 003 004 006', 'and the people of both');
reset role;
update public.access_grants set revoked_at = now() where user_id = '00000000-0000-0000-0000-0000000ab004';
insert into public.districts (id, name) values ('00000000-0000-0000-0000-0000000ae001', 'Read District');
update public.institutions set district_id = '00000000-0000-0000-0000-0000000ae001' where id = '00000000-0000-0000-0000-0000000ac001';
insert into public.access_grants (user_id, district_id) values ('00000000-0000-0000-0000-0000000ab005', '00000000-0000-0000-0000-0000000ae001');
set local role authenticated;
select is(pg_temp.books(), '', 'without access: no books');
select is(pg_temp.people(), '004', 'and only their own profile');
select pg_temp.act_as('005');
select is(public.file_in_review('00000000-0000-0000-0000-0000000ab001/1.pdf'), false, 'nobody else learns whether a book''s review has begun');
select pg_temp.act_as('001');
select is(public.file_in_review('00000000-0000-0000-0000-0000000ab001/1.pdf'), true, 'its author does');
select pg_temp.act_as('005');
select is(public.reviewer_may_start_review('00000000-0000-0000-0000-0000000ad001',
            (select id from public.rubrics where is_preset order by title limit 1), '00000000-0000-0000-0000-0000000ab002'),
          false, 'nobody learns whether someone else is assigned');
select pg_temp.act_as('005');
select is(pg_temp.books(), 'College book, Draft, Unread PDF', 'a district coordinator reads the books of its colleges');
select is(pg_temp.people(), '001 002 003 005 006', 'and the people');
select is(pg_temp.files(), '1.pdf 2.pdf', 'and the files');
reset role;
delete from public.access_grants where user_id = '00000000-0000-0000-0000-0000000ab005';
set local role authenticated;

-- ── A stranger ───────────────────────────────────────────────
select pg_temp.act_as('005');
select is(pg_temp.books(), '', 'someone without work reads no books');
select is(pg_temp.people(), '005', 'and only their own profile');
select is(pg_temp.files(), '', 'and no files');
select is((select count(*)::int from public.college_submitted_links()), 0, 'and no links');
select throws_ok(
  $$ insert into public.reviews (document_id, reviewer_id, rubric_id, status)
     select '00000000-0000-0000-0000-0000000ad001', auth.uid(), id, 'assigned' from public.rubrics where is_preset order by title limit 1 $$,
  '42501', null, 'and cannot add a review to get at a book');
select throws_ok(
  $$ insert into public.documents (author_id, title, submission_scope, file_type, storage_path)
     values (auth.uid(), 'Borrowed path', '{public}', 'pdf', '00000000-0000-0000-0000-0000000ab001/1.pdf') $$,
  '42501', 'A book can only use a file you uploaded.', 'nor point a book of their own at someone else''s file');
select lives_ok(
  $$ insert into public.documents (author_id, title, submission_scope, file_type, storage_path) values
     (auth.uid(), 'Own PDF', '{public}', 'pdf', auth.uid() || '/own.pdf'), (auth.uid(), 'Web page', '{public}', 'html', repeat('ab', 32) || '.html') $$,
  'their own file and a web page snapshot are fine');
select throws_ok(
  $$ insert into public.documents (author_id, title, submission_scope, file_type, storage_path) values
     (auth.uid(), 'Same file', '{public}', 'pdf', auth.uid() || '/./own.pdf') $$,
  '42501', 'A book can only use a file you uploaded.', 'a path that hides which file it is, is not');
select throws_ok(
  $$ insert into public.documents (author_id, title, submission_scope, file_type, storage_path) values
     (auth.uid(), 'Same file', '{public}', 'pdf', auth.uid() || '/own%2Epdf') $$,
  '42501', 'A book can only use a file you uploaded.', 'nor another spelling of it');
select throws_ok(
  $$ insert into public.documents (author_id, title, submission_scope, storage_path) values
     (auth.uid(), 'No type', '{public}', auth.uid() || '/own.pdf') $$,
  '42501', 'An uploaded file must be a PDF.', 'nor an upload that does not say it is a PDF');
delete from public.documents where author_id = auth.uid();
select is(pg_temp.books(), '', 'and still reads no books');
select ok((select array_agg(s) from public.used_subject_matters() s) @> '{Read subject,Read public subject}', 'the form still suggests everyone''s subjects');
select ok(not 'Read draft subject' in (select public.used_subject_matters()), 'but not those of drafts');
select lives_ok(
  $$ insert into public.users (id, email, display_name) values (auth.uid(), 'read-stranger@example.test', 'Stranger')
     on conflict (id) do update set display_name = excluded.display_name $$, 'saving one''s own profile still works');

-- ── The public pool ─────────────────────────────────────────
-- Any reviewer may take a submitted book in the public pool, so everyone signed in reads it.
reset role;
insert into public.documents (id, author_id, title, submission_scope, is_draft, file_type, source_url) values
  ('00000000-0000-0000-0000-0000000ae001', '00000000-0000-0000-0000-0000000ab001', 'Pool book',  '{public}', false, 'html', 'https://pool.example.org/a'),
  ('00000000-0000-0000-0000-0000000ae002', '00000000-0000-0000-0000-0000000ab001', 'Pool draft', '{public}', true,  'html', 'https://pool.example.org/b');
create function pg_temp.pool() returns text language sql as $$
  select coalesce(string_agg(title, ', ' order by title), '') from public.documents where id::text like '00000000-0000-0000-0000-0000000ae%';
$$;
set local role authenticated;
select pg_temp.act_as('005');
select is(pg_temp.pool(), 'Pool book', 'a submitted book in the public pool is readable by everyone signed in, a draft is not');
select pg_temp.act_as('004');
select is(pg_temp.pool(), 'Pool book', 'also by another college''s coordinator');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.pool(), '', 'but not signed out');
reset role;
set local role authenticated;

-- ── Admin, signed out ────────────────────────────────────────
select pg_temp.act_as('007');
select is(pg_temp.books(), 'College book, Draft, Other book, Unread PDF', 'an admin reads every book');
select is(pg_temp.people(), '001 002 003 004 005 006 007', 'and every person');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(pg_temp.books(), '', 'signed out: no books');
select is(pg_temp.people(), '', 'no people');
select throws_ok($$ select public.person_names('{00000000-0000-0000-0000-0000000ab001}') $$, '42501', null, 'and no names');
reset role;
select is((select public from storage.buckets where id = 'documents'), false, 'links to PDFs need a signature');

-- ── The file of a book under review ──────────────────────────
set local role authenticated;
select pg_temp.act_as('001');
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id = 'documents' and name like '00000000-0000-0000-0000-0000000ab001/%';
select is(pg_temp.files(), '1.pdf', 'the uploader deletes a file, but not the one under review');
update storage.objects set metadata = '{"replaced": true}' where bucket_id = 'documents' and name like '%ab001/1.pdf';
select is((select metadata from storage.objects where name like '%ab001/1.pdf'), null, 'or replaces it');
select throws_ok($$ update public.documents set storage_path = null where id = '00000000-0000-0000-0000-0000000ad001' $$,
  '42501', 'The PDF of a book under review cannot change.', 'or takes the book off it first');
select throws_ok($$ update public.documents set storage_path = auth.uid() || '/new.pdf' where id = '00000000-0000-0000-0000-0000000ad001' $$,
  '42501', null, 'or points the book at another file');
select lives_ok($$ update public.documents set storage_path = auth.uid() || '/new.pdf' where id = '00000000-0000-0000-0000-0000000ad004' $$,
  'a book without a review can get another file');
select throws_ok($$ update public.documents set file_type = 'html', content_fingerprint = 'other' where id = '00000000-0000-0000-0000-0000000ad001' $$,
  '42501', 'The PDF of a book under review cannot change.', 'a web page cannot take the place of a PDF under review');
select throws_ok($$ update public.documents set platform = 'OLI Torus' where id = '00000000-0000-0000-0000-0000000ad001' $$,
  '42501', null, 'nor another viewer');
select lives_ok($$ update public.documents set title = 'College book', report_status = 'private' where id = '00000000-0000-0000-0000-0000000ad001' $$,
  'the title and report status can change');

-- ── The reviewer's screenshots path ──────────────────────────
select pg_temp.act_as('006');
select throws_ok(
  $$ select public.update_torus_document_pages('00000000-0000-0000-0000-0000000ad002', '00000000-0000-0000-0000-0000000ab001/2.pdf', '{"url":"u"}') $$,
  'P0001', 'Access denied: not a path of this document', 'a reviewer cannot point a book at another file of its author');
select lives_ok(
  $$ select public.update_torus_document_pages('00000000-0000-0000-0000-0000000ad002', 'torus/00000000-0000-0000-0000-0000000ad002/', '{"url":"u"}') $$,
  'what the extension sends is saved');

-- ── An upload link made earlier ──────────────────────────────
-- The storage service writes these itself, without the rules for signed-in users.
reset role;
select throws_ok($$ update storage.objects set version = 'new' where name like '%ab001/1.pdf' $$,
  '42501', 'The PDF of a book under review cannot change.', 'an upload link from before the review does not replace the PDF');
select lives_ok($$ update storage.objects set last_accessed_at = now() where name like '%ab001/1.pdf' $$, 'reading it still works');
select lives_ok($$ insert into storage.objects (bucket_id, name, version) values ('openstax-snapshots', 'guard-test.html', 'a') $$, 'and other buckets are not checked');

-- ── A PDF submitted for an author ────────────────────────────
-- The coordinator uploaded it; the book now belongs to the author.
reset role;
insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-0000-0000-0000000ab003/3.pdf');
insert into public.documents (id, author_id, submitted_by, managing_institution_id, title, submission_scope, is_draft, file_type, storage_path) values
  ('00000000-0000-0000-0000-0000000ad005', '00000000-0000-0000-0000-0000000ab005', '00000000-0000-0000-0000-0000000ab003',
   '00000000-0000-0000-0000-0000000ac001', 'On behalf', '{organization}', false, 'pdf', '00000000-0000-0000-0000-0000000ab003/3.pdf');
set local role authenticated;
select pg_temp.act_as('003');
delete from storage.objects where bucket_id = 'documents' and name like '%ab003/3.pdf';
select ok(pg_temp.files() like '%3.pdf%', 'who uploaded it cannot delete it once the author has the book');
reset role;
update public.documents set author_id = submitted_by where id = '00000000-0000-0000-0000-0000000ad005';
insert into public.reviews (document_id, reviewer_id, rubric_id, status, notes)
  select '00000000-0000-0000-0000-0000000ad005', '00000000-0000-0000-0000-0000000ab006', id, 'assigned', 'Saved early' from public.rubrics where is_preset order by title limit 1;
set local role authenticated;
delete from storage.objects where bucket_id = 'documents' and name like '%ab003/3.pdf';
select ok(pg_temp.files() like '%3.pdf%', 'nor while an assigned review has notes');
reset role;
update public.documents set author_id = '00000000-0000-0000-0000-0000000ab005' where id = '00000000-0000-0000-0000-0000000ad005';
insert into public.reviews (document_id, reviewer_id, rubric_id, status)
  select '00000000-0000-0000-0000-0000000ad005', '00000000-0000-0000-0000-0000000ab002', id, 'in_progress' from public.rubrics where is_preset order by title limit 1;
set local role authenticated;
select pg_temp.act_as('005');
select is(pg_temp.files(), '3.pdf', 'its author opens it');
select pg_temp.act_as('002');
select ok(pg_temp.files() like '%3.pdf%', 'and its reviewer');
select pg_temp.act_as('003');
delete from storage.objects where bucket_id = 'documents' and name like '%ab003/3.pdf';
select ok(pg_temp.files() like '%3.pdf%', 'and who uploaded it cannot delete it during the review');
select pg_temp.act_as('001');
reset role;
delete from public.documents where id = '00000000-0000-0000-0000-0000000ad001';
set local role authenticated;
delete from storage.objects where bucket_id = 'documents' and name like '%ab001/1.pdf';
select is(pg_temp.files(), '', 'once the book is gone, its file can go');

select * from finish();
rollback;
