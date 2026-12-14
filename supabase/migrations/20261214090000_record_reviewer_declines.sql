-- A reviewer's decline takes effect on the assignment.
--
-- Reviewers may write their own review_declines row, but only read
-- document_assignments, and may not delete reviews or update documents. The app
-- tried all three after a decline, and row level security skipped them without
-- an error: the page said "declined" while the book stayed in the task pool.
--
-- This trigger does that work in the same transaction as the decline, so
-- reviewers need no write access to assignments. It
--   1. stamps the reviewer's own active assignment with the reason,
--   2. removes their review rows that were created ahead and never started,
--   3. returns the document to the coordinator once nobody is assigned any more.
-- Declining work that was already started is refused.
--
-- Test: supabase/tests/database/reviewer_decline.test.sql
--
-- Safe to run more than once. Existing rows are not changed: a reviewer whose
-- earlier decline was lost still sees the book and can decline it again.

-- Creating the trigger briefly blocks writes to review_declines.
set local lock_timeout = '5s';

create or replace function public.apply_reviewer_decline()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  -- One decline per document at a time, so the last two reviewers declining
  -- together cannot each miss the other's. Not "for update": the foreign key
  -- check already holds a key share lock on this row, and two declines would
  -- then wait for each other.
  perform 1 from public.documents where id = new.document_id for no key update;

  -- Nothing active to decline: not assigned, or already stamped by
  -- auto_decline_other_assignments(), which adds its review_declines rows after.
  if not exists (
    select 1 from public.document_assignments
    where document_id = new.document_id
      and reviewer_id = new.reviewer_id
      and declined_at is null
  ) then
    return new;
  end if;

  if exists (
    select 1 from public.reviews
    where document_id = new.document_id
      and reviewer_id = new.reviewer_id
      and status in ('in_progress', 'submitted')
  ) then
    raise exception 'This review was already started and can no longer be declined.'
      using errcode = '55000';
  end if;

  update public.document_assignments
  set declined_at = now(), decline_note = new.note
  where document_id = new.document_id
    and reviewer_id = new.reviewer_id
    and declined_at is null;

  delete from public.reviews
  where document_id = new.document_id
    and reviewer_id = new.reviewer_id
    and status = 'assigned';

  if not exists (
    select 1 from public.document_assignments
    where document_id = new.document_id and declined_at is null
  ) then
    update public.documents
    set coordinator_released_at = null
    where id = new.document_id;
  end if;

  return new;
end;
$$;

revoke execute on function public.apply_reviewer_decline() from public, anon, authenticated;

create or replace trigger trg_apply_reviewer_decline
  after insert or update on public.review_declines
  for each row
  execute function public.apply_reviewer_decline();
