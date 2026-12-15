-- Releasing a book from the old coordinator page takes effect.
--
-- Only the author may update a book. The page updated documents directly as
-- the coordinator, and row level security skipped the row without an error:
-- the page reported success, but the book stayed under "Need Assignment", and
-- reviews submitted for it never reached "Need Approval".
--
-- This function sets coordinator_released_at for the author's coordinator, and
-- nothing else, so the update rule on documents stays as it is.
--
-- Temporary: the coordinator API has its own accept function. Remove this with
-- the old page once that is switched on.
--
-- Test: supabase/tests/database/release_document.test.sql
-- Safe to run more than once. Existing rows are not changed.

create or replace function public.release_document(p_document_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  -- Same answer for a book that does not exist and one at another college.
  if not public.is_org_coordinator_for_document(p_document_id) then
    raise exception 'Document does not belong to your organization' using errcode = '42501';
  end if;

  -- The author has not submitted it yet. Released now, it would skip the
  -- coordinator when they do.
  if exists (select 1 from public.documents where id = p_document_id and is_draft) then
    raise exception 'This document has not been submitted yet.' using errcode = '55000';
  end if;

  -- Already released: keep the first date.
  update public.documents
     set coordinator_released_at = now()
   where id = p_document_id
     and coordinator_released_at is null;
end;
$$;

revoke execute on function public.release_document(uuid) from public, anon;
grant execute on function public.release_document(uuid) to authenticated;
