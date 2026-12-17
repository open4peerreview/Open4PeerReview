-- A review stays on its book, rubric and reviewer, and a reviewer starts one
-- only for work they are assigned, or on a book its author opened to the
-- public pool.
--
-- The insert and update rules on reviews only check that the row is the
-- reviewer's own. A reviewer could move their review to another book or
-- rubric, or start a review of any book. On a public book no coordinator
-- approves it, so the author saw a review on a rubric nobody asked for, or of
-- a college book the reviewer had no part in.
--
-- Reviews come from two places:
--   - a coordinator assigns a reviewer (document_assignments), or
--   - an author submits to the public pool and a reviewer takes it.
-- Both stay possible.
--
-- This trigger refuses, for anyone but the database owner:
--   - changing document_id, rubric_id or reviewer_id of a review,
--   - adding a review unless
--       * the reviewer has an open assignment (not declined, removed or
--         cancelled) to that book, for that rubric or the whole book
--         (rubric_id null, made by the old assign code), or
--       * the book is in the public pool (submission_scope has 'public', not a
--         draft), the reviewer is not its author, and the rubric is one of the
--         book's rubrics (any preset rubric when the book has none, as the
--         review console does).
-- Existing rows are not checked, so work begun without an assignment keeps
-- saving and submitting.
--
-- The coordinator API functions run as the database owner and make their own
-- checks, so they are not checked here.
--
-- Test: supabase/tests/database/review_assignment_guard.test.sql
-- Safe to run more than once. Existing rows are not changed.

-- Creating the trigger briefly blocks writes to reviews, which the review
-- console autosaves to. Give up rather than queue every save behind a long
-- transaction.
set local lock_timeout = '5s';

-- May this reviewer start a review of this book with this rubric?
-- Runs as the owner, so the answer does not depend on what the caller may read.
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
  select exists (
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
         );
$$;

revoke execute on function public.reviewer_may_start_review(uuid, uuid, uuid) from public, anon;
grant execute on function public.reviewer_may_start_review(uuid, uuid, uuid) to authenticated;

create or replace function public.guard_review_assignment()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.document_id is distinct from old.document_id
       or new.rubric_id is distinct from old.rubric_id
       or new.reviewer_id is distinct from old.reviewer_id then
      raise exception 'A review cannot move to another book, rubric or reviewer.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if not public.reviewer_may_start_review(new.document_id, new.rubric_id, new.reviewer_id) then
    raise exception 'You are not assigned to review this.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_review_assignment() from public, anon, authenticated;

create or replace trigger trg_guard_review_assignment
  before insert or update on public.reviews
  for each row
  execute function public.guard_review_assignment();
