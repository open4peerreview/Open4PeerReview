-- A review stays on its book, rubric and reviewer, and a reviewer starts one
-- only for work they are assigned.
--
-- The insert and update rules on reviews only check that the row is the
-- reviewer's own. A reviewer could move their review to another book or
-- rubric, or start a review of any book without an assignment. On a public
-- book no coordinator approves it, so the author saw a review nobody asked for.
--
-- This trigger refuses, for anyone but the database owner:
--   - changing document_id, rubric_id or reviewer_id of a review,
--   - adding a review without an open assignment (not declined, removed or
--     cancelled) of that reviewer to that book, for that rubric or the whole
--     book (rubric_id null, made by the old assign code).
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

  -- Runs as the caller: a reviewer reads their own assignments.
  if not exists (
    select 1
      from public.document_assignments a
     where a.document_id = new.document_id
       and a.reviewer_id = new.reviewer_id
       and (a.rubric_id is null or a.rubric_id = new.rubric_id)
       and a.declined_at is null
       and a.removed_at is null
       and a.cancelled_at is null
  ) then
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
