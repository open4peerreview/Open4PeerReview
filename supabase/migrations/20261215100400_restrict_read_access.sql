-- Coordinator dashboard, schema step 3, part C, file 2 of 2: who can read what.
--
-- Until now every signed-in user could read every person (with their email),
-- every book, and every uploaded PDF; the PDFs also without signing in, for
-- anyone who had the link. After this:
--
--   documents, document_rubrics: the author; a coordinator who manages the
--     book; reviewers with an open assignment, and anyone with a review on it;
--     admins.
--   users: their own row; a coordinator who manages the person's college or a
--     book the person wrote, is assigned to or reviews; admins. Others get
--     names from person_names().
--   uploaded PDFs: whoever can read the book, and the uploader. The bucket is
--     private: the app always makes signed links. An uploader cannot replace
--     or delete the PDF of a book under review.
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
      or coalesce(public.current_user_role() = 'admin', false);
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

-- For the storage rules: the caller may not see the review.
create or replace function public.file_in_review(p_storage_path text)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists (select 1 from public.documents d
                   join public.reviews r on r.document_id = d.id
                  where d.storage_path = p_storage_path
                    and split_part(p_storage_path, '/', 1) = d.author_id::text
                    and r.status in ('in_progress', 'submitted'));
$$;

revoke execute on function public.can_read_document(uuid) from public, anon;
revoke execute on function public.can_read_person(uuid, uuid) from public, anon;
revoke execute on function public.file_in_review(text) from public, anon;
grant execute on function public.can_read_document(uuid) to authenticated;
grant execute on function public.can_read_person(uuid, uuid) to authenticated;
grant execute on function public.file_in_review(text) to authenticated;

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
-- The file must be in the author's own folder: otherwise someone could write
-- another person's file path into a book of their own and read it.
create policy "storage: read with book" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents'
         and ((storage.foldername(name))[1] = auth.uid()::text
              or exists (select 1 from public.documents d
                          where d.storage_path = objects.name
                            and (storage.foldername(objects.name))[1] = d.author_id::text)));

drop policy if exists "storage: owner delete" on storage.objects;
create policy "storage: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text
         and not public.file_in_review(name));

drop policy if exists "storage: owner update" on storage.objects;
create policy "storage: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text
         and not public.file_in_review(name));
