-- Only the book's coordinator can approve or return a review.
--
-- A reviewer may update their own review row while it is open, and that rule
-- does not limit which columns change. A reviewer could set
-- coordinator_approval = 'approved' together with status = 'submitted', and
-- the author of a book sent to a college then saw the review without the
-- coordinator ever reading it.
--
-- This trigger refuses, for anyone but the book's coordinator:
--   - setting coordinator_approval to 'approved' or 'changes_requested',
--   - writing a coordinator_note,
--   - changing coordinator_decided_at.
-- A reviewer may still set the approval back to 'pending' (or empty) and clear
-- the note: the review console does this when they submit again.
--
-- The coordinator API functions run as the database owner and are not checked
-- here; they make their own access checks.
--
-- Test: supabase/tests/database/review_approval_guard.test.sql
-- Safe to run more than once. Existing rows are not changed.

-- Creating the trigger briefly blocks writes to reviews, which the review
-- console autosaves to. Give up rather than queue every save behind a long
-- transaction.
set local lock_timeout = '5s';

create or replace function public.guard_review_approval()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
declare
  v_decides boolean;
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_decides := coalesce(new.coordinator_approval, 'pending') <> 'pending'
              or new.coordinator_note is not null
              or new.coordinator_decided_at is not null;
  else
    v_decides := (new.coordinator_approval is distinct from old.coordinator_approval
                  and coalesce(new.coordinator_approval, 'pending') <> 'pending')
              or (new.coordinator_note is distinct from old.coordinator_note
                  and new.coordinator_note is not null)
              or new.coordinator_decided_at is distinct from old.coordinator_decided_at;
  end if;

  if v_decides
     and not (public.is_org_coordinator_for_document(new.document_id)
              and (tg_op = 'INSERT' or public.is_org_coordinator_for_document(old.document_id))) then
    raise exception 'Only the coordinator can approve or return a review.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_review_approval() from public, anon, authenticated;

create or replace trigger trg_guard_review_approval
  before insert or update on public.reviews
  for each row
  execute function public.guard_review_approval();
