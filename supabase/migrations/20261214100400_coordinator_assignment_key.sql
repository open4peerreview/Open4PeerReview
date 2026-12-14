-- Coordinator dashboard, schema step 3, first part: one assignment per rubric.
--
--   1. Split each whole-book assignment (rubric_id null, made by the old
--      assign code) into one row per rubric it covers.
--   2. Replace the key "one row per book and reviewer" with "one open row per
--      book, rubric and person". Ended rows (declined, removed, cancelled)
--      stay as history and do not count.
--   3. Drop the trigger that declined every other reviewer of a book when one
--      accepted: one reviewer's answer no longer affects another's.
--   4. Let a decline on the old reviewer page touch only open rows: a removed
--      or cancelled one keeps its own ending.
--
-- The old assign and decline code already handle several rows per reviewer
-- (they no longer rely on the old key), and must be deployed before this.
-- The old assign code still makes whole-book rows; the key keeps one per
-- reviewer, and the coordinator API splits one before changing it.
--
-- Plan: Coordinator Dashboard Planning/11_Compatibility_Audit.md, section 2.2;
-- 16_Schema_Step3_Scope.md.
-- Test: supabase/tests/database/coordinator_assignment_key.test.sql
-- Safe to run more than once.

set local lock_timeout = '5s';

-- The last part replaces a function from that file. Run later, that file would
-- put the old function back.
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_apply_reviewer_decline') then
    raise exception 'Run 20261214090000_record_reviewer_declines.sql first.';
  end if;
end;
$$;

-- ── Split ────────────────────────────────────────────────────
-- A whole-book row covers each rubric its reviewer has a review for, or,
-- before any review exists, every rubric of the book: the rubrics the
-- dashboard already shows for it. Each new row keeps every detail of the old
-- one, and the history follows its rubric (history without a rubric goes to
-- the first). Returns the number of rows made: 0 for a row with a rubric, or
-- one that covers none, which stays as it is.

create or replace function public.coordinator_split_assignment(p_id uuid)
  returns integer
  language plpgsql
  set search_path = ''
as $$
declare
  v_row     public.document_assignments;
  v_rubrics uuid[];
  v_rubric  uuid;
  v_new     uuid;
  v_first   uuid;
begin
  select * into v_row from public.document_assignments a where a.id = p_id for update;
  if not found or v_row.rubric_id is not null then
    return 0;
  end if;

  select array_agg(distinct s.rubric_id order by s.rubric_id) into v_rubrics
    from (
      select rv.rubric_id
        from public.reviews rv
       where rv.document_id = v_row.document_id and rv.reviewer_id = v_row.reviewer_id
      union
      select dr.rubric_id
        from public.document_rubrics dr
       where dr.document_id = v_row.document_id
         and not exists (select 1 from public.reviews rv
                          where rv.document_id = v_row.document_id and rv.reviewer_id = v_row.reviewer_id)
    ) s;
  if v_rubrics is null then
    return 0;
  end if;

  foreach v_rubric in array v_rubrics loop
    insert into public.document_assignments (
      document_id, reviewer_id, assigned_by, created_at, decline_note, declined_at, rubric_id, page_scope,
      due_at, accepted_at, removed_at, cancelled_at, credit_institution_id, paid_by,
      home_approval_confirmed_at, home_approval_confirmed_by, invitee_name, invitee_email)
    values (
      v_row.document_id, v_row.reviewer_id, v_row.assigned_by, v_row.created_at, v_row.decline_note, v_row.declined_at,
      v_rubric, v_row.page_scope, v_row.due_at, v_row.accepted_at, v_row.removed_at, v_row.cancelled_at,
      v_row.credit_institution_id, v_row.paid_by, v_row.home_approval_confirmed_at, v_row.home_approval_confirmed_by,
      v_row.invitee_name, v_row.invitee_email)
    returning id into v_new;
    v_first := coalesce(v_first, v_new);
    -- Inserting fills in today's college; none was recorded then.
    if v_row.credit_institution_id is null then
      update public.document_assignments set credit_institution_id = null where id = v_new;
    end if;
    update public.coordinator_events e set assignment_id = v_new
     where e.assignment_id = p_id and e.rubric_id = v_rubric;
  end loop;

  update public.coordinator_events e set assignment_id = v_first where e.assignment_id = p_id;
  delete from public.document_assignments a where a.id = p_id;
  return cardinality(v_rubrics);
end;
$$;

revoke execute on function public.coordinator_split_assignment(uuid) from public, anon, authenticated;

-- The row holding one rubric of an open assignment: the row itself, or for an
-- old whole-book row, the row its split made for that rubric.
create or replace function public.coordinator_rubric_row(p_row public.document_assignments, p_rubric_id uuid)
  returns uuid
  language plpgsql
  set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_row.rubric_id is not null then
    return p_row.id;
  end if;
  perform public.coordinator_split_assignment(p_row.id);
  select a.id into v_id
    from public.document_assignments a
   where a.document_id = p_row.document_id and a.reviewer_id = p_row.reviewer_id and a.rubric_id = p_rubric_id
     and a.declined_at is null and a.removed_at is null and a.cancelled_at is null;
  if v_id is null then
    raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
  end if;
  return v_id;
end;
$$;

revoke execute on function public.coordinator_rubric_row(public.document_assignments, uuid) from public, anon, authenticated;

-- ── Key ──────────────────────────────────────────────────────

alter table public.document_assignments
  drop constraint if exists document_assignments_document_id_reviewer_id_key;

-- The old assign code makes at most one whole-book row per reviewer, as before.
create unique index if not exists document_assignments_one_whole_book
  on public.document_assignments (document_id, reviewer_id)
  where rubric_id is null;

do $$
declare
  v_id uuid;
begin
  for v_id in select a.id from public.document_assignments a where a.rubric_id is null order by a.created_at, a.id loop
    perform public.coordinator_split_assignment(v_id);
  end loop;
end;
$$;

create unique index if not exists document_assignments_one_open_per_rubric
  on public.document_assignments (document_id, rubric_id, reviewer_id)
  where rubric_id is not null and reviewer_id is not null
    and declined_at is null and removed_at is null and cancelled_at is null;

create unique index if not exists document_assignments_one_open_invite_per_rubric
  on public.document_assignments (document_id, rubric_id, lower(invitee_email))
  where rubric_id is not null and reviewer_id is null
    and declined_at is null and removed_at is null and cancelled_at is null;

-- ── The old assign beside the new one ────────────────────────
-- The old assign code makes whole-book rows. Not for someone who already has
-- an assignment on the book, as that code intends, and not on a closed cycle.
-- Locking the book makes this true when two people assign at the same moment.

create or replace function public.guard_whole_book_assignment()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_closed timestamptz;
begin
  select d.cycle_closed_at into v_closed from public.documents d where d.id = new.document_id for update;
  if v_closed is not null then
    raise exception 'This cycle is closed.';
  end if;
  if exists (select 1 from public.document_assignments a
              where a.document_id = new.document_id and a.reviewer_id = new.reviewer_id) then
    return null;
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_whole_book_assignment() from public, anon, authenticated;

-- Runs after trg_guard_document_assignments_columns (triggers run by name),
-- which empties the rubric of a client's insert.
create or replace trigger trg_guard_whole_book_assignment
  before insert on public.document_assignments
  for each row
  when (new.rubric_id is null)
  execute function public.guard_whole_book_assignment();

-- ── One answer no longer declines the others ─────────────────

drop trigger if exists trg_auto_decline_other_assignments on public.document_acceptances;
drop function if exists public.auto_decline_other_assignments();

-- ── A decline on the old page ends open rows only ────────────
-- Replaces the function from 20261214090000_record_reviewer_declines.sql, which
-- knew one row per reviewer and book. Changed:
--   * removed and cancelled rows do not count;
--   * work started on a rubric that was since taken away does not block
--     declining the rest;
--   * nobody can decline a book after starting a review nobody assigned them;
--   * a review made ahead is deleted only if nothing was written in it;
--   * the book does not go back to the coordinator while someone else has a
--     started review on it, unless every assignment of that rubric has ended.

create or replace function public.apply_reviewer_decline()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  -- One change per book at a time. Not "for update": the foreign key check
  -- already holds a key share lock on this row.
  perform 1 from public.documents where id = new.document_id for no key update;

  if exists (
    select 1 from public.reviews rv
    where rv.document_id = new.document_id
      and rv.reviewer_id = new.reviewer_id
      and rv.status in ('in_progress', 'submitted')
      -- Unless every assignment of that rubric has ended.
      and (not exists (select 1 from public.document_assignments a
                        where a.document_id = rv.document_id and a.reviewer_id = rv.reviewer_id
                          and a.rubric_id = rv.rubric_id)
           or exists (select 1 from public.document_assignments a
                       where a.document_id = rv.document_id and a.reviewer_id = rv.reviewer_id
                         and (a.rubric_id is null or a.rubric_id = rv.rubric_id)
                         and a.declined_at is null and a.removed_at is null and a.cancelled_at is null))
  ) then
    raise exception 'This review was already started and can no longer be declined.'
      using errcode = '55000';
  end if;

  if not exists (
    select 1 from public.document_assignments
    where document_id = new.document_id
      and reviewer_id = new.reviewer_id
      and declined_at is null and removed_at is null and cancelled_at is null
  ) then
    return new;
  end if;

  update public.document_assignments
  set declined_at = now(), decline_note = new.note
  where document_id = new.document_id
    and reviewer_id = new.reviewer_id
    and declined_at is null and removed_at is null and cancelled_at is null;

  delete from public.reviews rv
  where rv.document_id = new.document_id
    and rv.reviewer_id = new.reviewer_id
    and rv.status = 'assigned'
    and nullif(btrim(rv.notes), '') is null
    and nullif(btrim(rv.overall_comment), '') is null
    and not exists (select 1 from public.review_scores s where s.review_id = rv.id)
    and not exists (select 1 from public.score_comments c where c.review_id = rv.id)
    and not exists (select 1 from public.review_rubric_submissions b where b.review_id = rv.id)
    and not exists (select 1 from public.annotations n where n.review_id = rv.id);

  if not exists (
    select 1 from public.document_assignments
    where document_id = new.document_id
      and declined_at is null and removed_at is null and cancelled_at is null
  ) and not exists (
    -- No assignment is open here, so one for the rubric means it has ended.
    select 1 from public.reviews rv
    where rv.document_id = new.document_id and rv.status in ('in_progress', 'submitted')
      and not exists (select 1 from public.document_assignments a
                       where a.document_id = rv.document_id and a.reviewer_id = rv.reviewer_id
                         and (a.rubric_id is null or a.rubric_id = rv.rubric_id))
  ) then
    update public.documents
    set coordinator_released_at = null
    where id = new.document_id;
  end if;

  return new;
end;
$$;

revoke execute on function public.apply_reviewer_decline() from public, anon, authenticated;
