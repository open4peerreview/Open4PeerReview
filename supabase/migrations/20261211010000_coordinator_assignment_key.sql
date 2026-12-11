-- Coordinator dashboard, schema step 3, first part: one assignment per rubric.
--
--   1. Split each whole-book assignment (rubric_id null, made by the old
--      assign code) into one row per rubric it covers.
--   2. Replace the key "one row per book and reviewer" with "one open row per
--      book, rubric and person". Ended rows (declined, removed, cancelled)
--      stay as history and do not count.
--   3. Drop the trigger that declined every other reviewer of a book when one
--      accepted: one reviewer's answer no longer affects another's.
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
    update public.coordinator_events e set assignment_id = v_new
     where e.assignment_id = p_id and e.rubric_id = v_rubric;
  end loop;

  update public.coordinator_events e set assignment_id = v_first where e.assignment_id = p_id;
  delete from public.document_assignments a where a.id = p_id;
  return cardinality(v_rubrics);
end;
$$;

revoke execute on function public.coordinator_split_assignment(uuid) from public, anon, authenticated;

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

-- ── One answer no longer declines the others ─────────────────

drop trigger if exists trg_auto_decline_other_assignments on public.document_acceptances;
drop function if exists public.auto_decline_other_assignments();
