-- Coordinator dashboard, schema step 3: ended work cannot change.
--
-- The coordinator API treats a removed, cancelled or declined assignment and a
-- closed cycle as ended. The review console and the extension write the tables
-- directly, and those rules only asked whether the review was the reviewer's
-- own and not submitted. For anyone but the database owner, this migration:
--
--   1. refuses saving a review, its scores, comments, annotations and
--      submissions once the work has ended, also when they are sent to another,
--      open review of the same reviewer;
--   2. refuses creating a review for it, and skips starting one made ahead of
--      time ('assigned'). Skipped, not refused, because the old accept starts
--      every rubric of the book in one request, and the open ones must go through.
--      (Its insert before that sends only the assigned rubrics since #101.)
--      A review also stays on its book, rubric and reviewer, as 20261214210000
--      says too: its approval would move along with it;
--   3. refuses changing score comments after the review is submitted, as scores
--      and annotations already do;
--   4. keeps reviews.started_at out of clients' hands;
--   5. refuses assigning a book to its own author;
--   6. answers an assign call from someone who does not manage the book the
--      same way whether or not that reviewer is already assigned;
--   7. keeps an approval when a reviewer empties it, not only when they set it
--      back to pending;
--   8. keeps declined_at and decline_note out of clients' hands: a coordinator
--      who also reviews could reopen work they declined.
--
-- Work has ended when the book's cycle is closed, or when the reviewer has
-- assignments for that book and rubric and none is open. Work begun without an
-- assignment is not ended. The book's coordinator is only stopped by a closed
-- cycle: refusing more would tell others that a reviewer was removed, and they
-- can still approve or return what was written before. The coordinator API functions run as the database
-- owner and make their own checks.
--
-- A save sent at the same moment as a removal can still go through; the next
-- one is refused. Waiting for the book here could deadlock with the API, which
-- locks the book before the review.
--
-- Before running it on a project, count the reviews with work whose assignments
-- have all ended (Coordinator Dashboard Planning/21_SQL_Run_List.md). The trigger
-- that 20261214100400 replaced declined everyone else when one reviewer accepted;
-- such a reviewer cannot save any more after this file.
--
-- Needs 20261214100400 (guard_whole_book_assignment), 20261214100500
-- (keep_review_approval) and 20261215100000.
-- Plan: Coordinator Dashboard Planning/16_Schema_Step3_Scope.md, part B.
-- Test: supabase/tests/database/ended_review_work.test.sql
-- Safe to run more than once. Existing rows are not changed.

-- Creating the triggers briefly blocks the review console's autosave. Give up
-- rather than queue every save behind a long transaction.
set local lock_timeout = '5s';

-- Others' assignments stay private: for anyone but the reviewer this only
-- tells whether the cycle is closed.
create or replace function public.review_work_ended(p_document_id uuid, p_rubric_id uuid, p_reviewer_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists (select 1 from public.documents d
                  where d.id = p_document_id and d.cycle_closed_at is not null)
      or (p_reviewer_id = auth.uid() and coalesce((
            select bool_and(a.declined_at is not null or a.removed_at is not null or a.cancelled_at is not null)
              from public.document_assignments a
             where a.document_id = p_document_id
               and a.reviewer_id = p_reviewer_id
               and (a.rubric_id is null or a.rubric_id = p_rubric_id)), false));
$$;

revoke execute on function public.review_work_ended(uuid, uuid, uuid) from public, anon;
grant execute on function public.review_work_ended(uuid, uuid, uuid) to authenticated;

-- ── reviews ──────────────────────────────────────────────────

create or replace function public.guard_ended_review()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.started_at := null;
    if public.review_work_ended(new.document_id, new.rubric_id, new.reviewer_id) then
      raise exception 'This work has ended. It can no longer be changed.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.started_at is distinct from old.started_at then
    raise exception 'Only the database sets when a review started.' using errcode = '42501';
  end if;
  if public.review_work_ended(old.document_id, old.rubric_id, old.reviewer_id) then
    -- Only the start itself: a skipped save of notes would look saved.
    if old.status = 'assigned' and new.status = 'in_progress'
       and to_jsonb(new) - '{status,updated_at}'::text[] = to_jsonb(old) - '{status,updated_at}'::text[] then
      return null;
    end if;
    raise exception 'This work has ended. It can no longer be changed.' using errcode = '42501';
  end if;
  if (new.document_id, new.rubric_id, new.reviewer_id) is distinct from (old.document_id, old.rubric_id, old.reviewer_id) then
    raise exception 'A review cannot move to another book, rubric or reviewer.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_ended_review() from public, anon, authenticated;

-- The name puts it after trg_guard_review_assignment of 20261214210000 (triggers run by name),
-- whose message for a reviewer without an assignment is more exact.
create or replace trigger trg_guard_review_ended
  before insert or update on public.reviews
  for each row
  execute function public.guard_ended_review();

-- ── What a review holds ──────────────────────────────────────

-- As the owner: clients only read the items of preset rubrics.
create or replace function public.rubric_of_item(p_rubric_item_id uuid)
  returns uuid
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select i.rubric_id from public.rubric_items i where i.id = p_rubric_item_id;
$$;

revoke execute on function public.rubric_of_item(uuid) from public, anon;
grant execute on function public.rubric_of_item(uuid) to authenticated;

create or replace function public.guard_ended_review_content()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
declare
  v_review  public.reviews;
  v_rows    jsonb[] := array_remove(array[case when tg_op <> 'INSERT' then to_jsonb(old) end,
                                          case when tg_op <> 'DELETE' then to_jsonb(new) end], null);
  v_rubrics uuid[]; -- of the rows themselves: the console can save one rubric's work under another's review
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return coalesce(new, old);
  end if;

  select array_agg(coalesce((r ->> 'rubric_id')::uuid, public.rubric_of_item((r ->> 'rubric_item_id')::uuid)))
    into v_rubrics from unnest(v_rows) r;

  -- Runs as the caller. A review they cannot see is refused by the row level
  -- security of the table itself.
  for v_review in
    select * from public.reviews r
     where r.id in (select (x ->> 'review_id')::uuid from unnest(v_rows) x)
  loop
    if exists (
      select 1 from unnest(v_rubrics || v_review.rubric_id) g(rubric)
       where g.rubric is not null
         and public.review_work_ended(v_review.document_id, g.rubric, v_review.reviewer_id)
    ) then
      raise exception 'This work has ended. It can no longer be changed.' using errcode = '42501';
    end if;
    if tg_table_name = 'score_comments' and v_review.status = 'submitted' then
      raise exception 'Cannot modify comments on a submitted review.' using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end;
$$;

revoke execute on function public.guard_ended_review_content() from public, anon, authenticated;

create or replace trigger trg_guard_ended_work
  before insert or update or delete on public.review_scores
  for each row execute function public.guard_ended_review_content();
create or replace trigger trg_guard_ended_work
  before insert or update or delete on public.score_comments
  for each row execute function public.guard_ended_review_content();
create or replace trigger trg_guard_ended_work
  before insert or update or delete on public.annotations
  for each row execute function public.guard_ended_review_content();
create or replace trigger trg_guard_ended_work
  before insert or update or delete on public.review_rubric_submissions
  for each row execute function public.guard_ended_review_content();

-- ── The old assign ───────────────────────────────────────────
-- As in 20261214100400, plus the author check. Only the old assign makes
-- whole-book rows. The API refuses authors itself.

create or replace function public.guard_whole_book_assignment()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_doc public.documents;
begin
  -- Left to the table's row level security, which refuses it: this trigger runs
  -- first, and its answer would tell who is assigned.
  if auth.uid() is not null
     and not public.is_org_coordinator_for_document(new.document_id)
     and public.current_user_role() is distinct from 'admin' then
    return new;
  end if;
  select * into v_doc from public.documents d where d.id = new.document_id for update;
  if v_doc.cycle_closed_at is not null then
    raise exception 'This cycle is closed.';
  end if;
  -- While a book waits for its author to sign up, author_id is who submitted it.
  if (v_doc.author_email is null and new.reviewer_id = v_doc.author_id)
     or exists (select 1 from public.users u
                 where u.id = new.reviewer_id and lower(u.email) = lower(v_doc.author_email)) then
    raise exception 'Authors cannot review their own book.';
  end if;
  if exists (select 1 from public.document_assignments a
              where a.document_id = new.document_id and a.reviewer_id = new.reviewer_id) then
    return null;
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_whole_book_assignment() from public, anon, authenticated;

-- ── An approval stays ────────────────────────────────────────
-- As in 20261214100500, which only kept it when the reset was to 'pending'.

create or replace function public.keep_review_approval()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role')
     and old.coordinator_approval = 'approved'
     and coalesce(new.coordinator_approval, 'pending') = 'pending' then
    new.coordinator_approval := old.coordinator_approval;
    new.coordinator_note := old.coordinator_note;
    new.coordinator_decided_at := old.coordinator_decided_at;
  end if;
  return new;
end;
$$;

revoke execute on function public.keep_review_approval() from public, anon, authenticated;

-- ── A decline stays ──────────────────────────────────────────
-- No page or extension call writes these columns. Declining goes through
-- review_declines or the API, which run as the owner.

create or replace function public.guard_assignment_decline()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.declined_at := null;
    new.decline_note := null;
  elsif (new.declined_at, new.decline_note) is distinct from (old.declined_at, old.decline_note) then
    raise exception 'Only the reviewer can decline, and a decline cannot be changed.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_assignment_decline() from public, anon, authenticated;

create or replace trigger trg_guard_assignment_decline
  before insert or update on public.document_assignments
  for each row
  execute function public.guard_assignment_decline();
