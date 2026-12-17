-- Coordinator dashboard, schema step 3, part C, file 1 of 2: what the pages
-- need once signed-in users can no longer read every person and every book.
--
-- Only adds functions, so it runs BEFORE the app code that calls them. File 2
-- (20261215100400) closes the reads and runs AFTER that code is live.
-- Needs 20261214100100 (coordinator_can_manage).
-- Test: supabase/tests/database/read_access.test.sql
-- Safe to run more than once.

-- Names stay visible to everyone signed in; emails do not.
create or replace function public.person_names(p_ids uuid[])
  returns table (id uuid, display_name text, reviewer_type text)
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select u.id, u.display_name, u.reviewer_type::text from public.users u where u.id = any (p_ids);
$$;

-- The subjects the submission form suggests, without the books they came from.
create or replace function public.used_subject_matters()
  returns setof text
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select distinct d.subject_matter::text from public.documents d
   where nullif(btrim(d.subject_matter::text), '') is not null and not d.is_draft;
$$;

-- The links that people of the caller's colleges submitted, for the "Submitted
-- domains" table. Includes books their college does not manage, without saying
-- which book it is.
create or replace function public.college_submitted_links()
  returns table (author_id uuid, source_url text, platform text, created_at timestamptz)
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select d.author_id, d.source_url, d.platform, d.created_at
    from public.documents d
    join public.users u on u.id = d.author_id
   where d.source_url is not null and not d.is_draft
     and public.coordinator_can_manage(auth.uid(), u.institution_id);
$$;

revoke execute on function public.person_names(uuid[]) from public, anon;
revoke execute on function public.used_subject_matters() from public, anon;
revoke execute on function public.college_submitted_links() from public, anon;
grant execute on function public.person_names(uuid[]) to authenticated;
grant execute on function public.used_subject_matters() to authenticated;
grant execute on function public.college_submitted_links() to authenticated;
