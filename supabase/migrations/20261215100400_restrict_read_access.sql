-- Coordinator dashboard, schema step 3, part C, file 2 of 2: who can read what.
--
-- Who can read what after this:
--
--   documents, document_rubrics: the author; a coordinator who manages the
--     book; reviewers with an open assignment, and anyone with a review on it;
--     every signed-in user, for a submitted book in the public pool; admins.
--   users: their own row; a coordinator who manages the person's college or a
--     book the person wrote, is assigned to or reviews; admins. Others get
--     names from person_names().
--   uploaded PDFs: whoever can read the book, and the uploader. The bucket is
--     private: the app always makes signed links. An uploader cannot replace
--     or delete the PDF of a book under review, and the author cannot make the
--     book show something else. Once a book belongs to the author it was submitted
--     for, nobody can replace the file: it is in the submitter's folder. If the
--     submitter's account is deleted, nobody can open it any more.
--     A book only uses files its author, or who submitted it for them, uploaded.
--
-- Run it AFTER the app code of the same change is live: the old pages would
-- show shorter lists and "Unknown" names, without an error.
-- Needs 20261214210000 (without it anyone could add a review to any book, and
-- so read it; this file stops if it is missing), 20261215100000, 20261215100300.
-- Test: supabase/tests/database/read_access.test.sql
-- Safe to run more than once. Existing rows are not changed.

set local lock_timeout = '5s';

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_guard_review_assignment'
                   and tgrelid = 'public.reviews'::regclass and tgenabled <> 'D') then
    raise exception 'Run 20261214210000_guard_review_assignment.sql first.';
  end if;
end $$;

-- The rules below look up a book's assignments for every book read, and a file's
-- book for every PDF link. At 2,000 books a link took seconds without these.
create index if not exists document_assignments_document_reviewer
  on public.document_assignments (document_id, reviewer_id);
create index if not exists documents_storage_path on public.documents (storage_path);

-- The author is not listed: the policy compares author_id itself, because a
-- function does not see a row that is just being inserted.
create or replace function public.can_read_document(p_document_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select public.is_org_coordinator_for_document(p_document_id)
      or exists (select 1 from public.document_assignments a
                  where a.document_id = p_document_id and a.reviewer_id = auth.uid()
                    and a.declined_at is null and a.removed_at is null and a.cancelled_at is null)
      or exists (select 1 from public.reviews r
                  where r.document_id = p_document_id and r.reviewer_id = auth.uid())
      -- Any reviewer may take a book in the public pool (reviewer_may_start_review).
      or exists (select 1 from public.documents d
                  where d.id = p_document_id and 'public' = any (d.submission_scope) and d.is_draft is not true)
      or coalesce(public.current_user_role() = 'admin', false);
$$;

-- As in 20261214210000, but it only answers for the caller: for anyone else it
-- told whether that person was assigned to the book. Reviews for other people
-- are refused by the table's rules anyway.
create or replace function public.reviewer_may_start_review(
  p_document_id uuid,
  p_rubric_id uuid,
  p_reviewer_id uuid
)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  -- coalesce: signed out, auth.uid() is null, and the trigger only refuses a false.
  select coalesce(p_reviewer_id = auth.uid(), false) and (
         exists (
           select 1
             from public.document_assignments a
            where a.document_id = p_document_id
              and a.reviewer_id = p_reviewer_id
              and (a.rubric_id is null or a.rubric_id = p_rubric_id)
              and a.declined_at is null
              and a.removed_at is null
              and a.cancelled_at is null
         )
      or exists (
           select 1
             from public.documents d
            where d.id = p_document_id
              and 'public' = any (d.submission_scope)
              and d.is_draft is not true
              and d.author_id is distinct from p_reviewer_id
              and (
                exists (
                  select 1 from public.document_rubrics dr
                   where dr.document_id = d.id and dr.rubric_id = p_rubric_id
                )
                or (
                  not exists (
                    select 1 from public.document_rubrics dr where dr.document_id = d.id
                  )
                  and exists (
                    select 1 from public.rubrics r where r.id = p_rubric_id and r.is_preset
                  )
                )
              )
         )
  );
$$;

create or replace function public.can_read_person(p_user_id uuid, p_institution_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select coalesce(public.coordinator_can_manage(auth.uid(), p_institution_id), false)
      or exists (
        select 1 from public.documents d
         where (d.author_id = p_user_id
                or exists (select 1 from public.document_assignments a
                            where a.document_id = d.id and a.reviewer_id = p_user_id)
                or exists (select 1 from public.reviews r
                            where r.document_id = d.id and r.reviewer_id = p_user_id))
           and public.coordinator_can_manage(auth.uid(), d.managing_institution_id));
$$;

-- For the triggers below, which run whoever writes: has review work begun on the
-- book that uses this file? Started means the same as in book_has_started_review
-- (20261215100200): reviewers can save notes, scores and comments while the
-- status is still 'assigned'. Clients cannot call it. p_asked_by: count only
-- the books of this person.
create or replace function public.file_review_started(p_storage_path text, p_asked_by uuid default null)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists (select 1 from public.documents d
                   join public.reviews r on r.document_id = d.id
                  where d.storage_path = p_storage_path
                    and split_part(p_storage_path, '/', 1) in (d.author_id::text, d.submitted_by::text)
                    and (p_asked_by is null or p_asked_by in (d.author_id, d.submitted_by))
                    and (r.status in ('in_progress', 'submitted')
                      or r.submitted_at is not null
                      or r.started_at is not null
                      or nullif(btrim(concat(r.overall_comment, r.general_comment, r.notes, r.reviewer_notes)), '') is not null
                      or exists (select 1 from public.review_scores x where x.review_id = r.id)
                      or exists (select 1 from public.score_comments x where x.review_id = r.id)
                      or exists (select 1 from public.annotations x where x.review_id = r.id)
                      or exists (select 1 from public.review_rubric_submissions x where x.review_id = r.id)));
$$;

revoke execute on function public.file_review_started(text, uuid) from public, anon, authenticated;

-- The same for the storage rules, which run as the uploader. It answers only the
-- book's author and who submitted it: anyone else would learn whether a book's
-- review has begun.
create or replace function public.file_in_review(p_storage_path text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  -- Only books of the caller count, also if another book used the same path.
  select auth.uid() is not null and public.file_review_started(p_storage_path, auth.uid());
$$;

-- A book uses the file, but belongs to someone else than who uploaded it.
create or replace function public.file_handed_over(p_storage_path text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists (select 1 from public.documents d
                  where d.storage_path = p_storage_path
                    and split_part(p_storage_path, '/', 1) = d.submitted_by::text
                    and d.author_id is distinct from d.submitted_by);
$$;

revoke execute on function public.can_read_document(uuid) from public, anon;
revoke execute on function public.can_read_person(uuid, uuid) from public, anon;
revoke execute on function public.file_in_review(text) from public, anon;
revoke execute on function public.file_handed_over(text) from public, anon;
grant execute on function public.can_read_document(uuid) to authenticated;
grant execute on function public.can_read_person(uuid, uuid) to authenticated;
grant execute on function public.file_in_review(text) to authenticated;
grant execute on function public.file_handed_over(text) to authenticated;

-- ── Books ────────────────────────────────────────────────────

drop policy if exists "documents: authenticated read" on public.documents;
drop policy if exists "documents: read with work" on public.documents;
create policy "documents: read with work" on public.documents
  for select to authenticated
  using (author_id = auth.uid() or public.can_read_document(id));

drop policy if exists "document_rubrics: authenticated read" on public.document_rubrics;
drop policy if exists "document_rubrics: read with book" on public.document_rubrics;
create policy "document_rubrics: read with book" on public.document_rubrics
  for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_rubrics.document_id));

-- ── People ───────────────────────────────────────────────────

drop policy if exists "users: authenticated read profile" on public.users;
drop policy if exists "users: coordinator read" on public.users;
create policy "users: coordinator read" on public.users
  for select to authenticated
  using (public.can_read_person(id, institution_id));

-- ── Uploaded PDFs ────────────────────────────────────────────

update storage.buckets set public = false where id = 'documents' and public;

drop policy if exists "storage: authenticated read" on storage.objects;
drop policy if exists "storage: read with book" on storage.objects;
-- The file must be in the folder of the author, or of who submitted the book for
-- them: otherwise someone could write another person's file path into a book of
-- their own and read it. Clients cannot set submitted_by.
create policy "storage: read with book" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or exists (select 1 from public.documents d
                          where d.storage_path = objects.name
                            and (storage.foldername(objects.name))[1] in (d.author_id::text, d.submitted_by::text))));

drop policy if exists "storage: owner delete" on storage.objects;
create policy "storage: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text
         and not public.file_in_review(name) and not public.file_handed_over(name));

drop policy if exists "storage: owner update" on storage.objects;
create policy "storage: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text
         and not public.file_in_review(name) and not public.file_handed_over(name));

-- A signed upload link is checked when it is made, not when it is used: made
-- before the review, it could replace the PDF during it. The storage service
-- then writes as its own role, so this does not ask who is writing.
create or replace function public.guard_stored_pdf()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if new.bucket_id = 'documents'
     and (tg_op = 'INSERT' or new.version is distinct from old.version or new.name is distinct from old.name)
     and (public.file_review_started(new.name) or public.file_handed_over(new.name)) then
    raise exception 'The PDF of a book under review cannot change.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_stored_pdf() from public, anon, authenticated;

create or replace trigger trg_guard_stored_pdf
  before insert or update on storage.objects
  for each row
  execute function public.guard_stored_pdf();

-- Web page snapshots have no folder; uploaded PDFs are in the uploader's. The
-- other columns decide which viewer the review page opens and what it shows.
create or replace function public.guard_document_file()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role')
     or (tg_op = 'UPDATE'
         and (new.storage_path, new.file_url, new.file_type, new.platform, new.source_url, new.content_fingerprint, new.pages)
             is not distinct from
             (old.storage_path, old.file_url, old.file_type, old.platform, old.source_url, old.content_fingerprint, old.pages)) then
    return new;
  end if;
  -- Only the shapes the app writes: the storage service reads other spellings
  -- ('./', '%2E', '?', '#', '\') as the same file, and the checks here would not.
  if new.storage_path is not null and (tg_op = 'INSERT' or new.storage_path is distinct from old.storage_path)
     and not (new.storage_path ~ ('^' || auth.uid() || '/[A-Za-z0-9_-]+(\.[A-Za-z0-9]+)?$')
              or new.storage_path ~ '^[0-9a-f]{64}\.html$'
              or new.storage_path = 'torus/' || new.id || '/') then
    raise exception 'A book can only use a file you uploaded.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and public.file_in_review(old.storage_path) then
    raise exception 'The PDF of a book under review cannot change.' using errcode = '42501';
  end if;
  -- The coordinator's edit replaces the file of any other type by a link.
  if new.storage_path like '%/%' and new.storage_path not like 'torus/%' and new.file_type is distinct from 'pdf' then
    raise exception 'An uploaded file must be a PDF.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_document_file() from public, anon, authenticated;

create or replace trigger trg_guard_document_file
  before insert or update on public.documents
  for each row
  execute function public.guard_document_file();

-- As in the baseline, plus the path check. The extension calls it for the
-- reviewer and always sends 'torus/<book id>/'. Any other path would let a
-- reviewer read another file of the author through this book.
create or replace function public.update_torus_document_pages(p_document_id uuid, p_storage_path text, p_page_entry jsonb)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.reviews
     where document_id = p_document_id
       and reviewer_id = auth.uid()
       and status in ('assigned', 'in_progress')
  ) then
    raise exception 'Access denied: no active review for this document';
  end if;
  if not starts_with(p_storage_path, 'torus/' || p_document_id || '/') then
    raise exception 'Access denied: not a path of this document';
  end if;

  -- Sets storage_path if it is empty, and replaces the entry with the same URL.
  update public.documents
     set storage_path = coalesce(storage_path, p_storage_path),
         pages = coalesce(
           (select jsonb_agg(p)
              from jsonb_array_elements(coalesce(pages, '[]'::jsonb)) as p
             where p ->> 'url' != (p_page_entry ->> 'url')),
           '[]'::jsonb
         ) || jsonb_build_array(p_page_entry)
   where id = p_document_id;
end;
$$;
