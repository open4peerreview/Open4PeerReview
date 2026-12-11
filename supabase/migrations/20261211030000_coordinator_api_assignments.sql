-- Coordinator dashboard: writes that create or end assignments.
--
--   coordinator_assign_reviewer(book, rubric, pages, due, person, ...)  assignReviewer
--   coordinator_remove_reviewer(assignment)                            removeReviewer
--   coordinator_reassign(assignment, person, ...)                      reassign
--   coordinator_close_cycle(book, cancel)                              closeCycle
--
-- A person is a user id, or a name and email (and college, if known) for
-- someone without an account. Each function locks the book first, so changes
-- to one book's assignments happen one at a time and always in the same order.
-- Acting on one rubric of an old whole-book assignment splits it first.
--
-- Errors: message = the contract code; detail = text safe to show; for
-- VALIDATION, hint = the field. closeCycle's CONFLICT carries what would be
-- cancelled as JSON in the hint.
-- Test: supabase/tests/database/coordinator_assignments.test.sql
-- Adds functions only. Safe to run more than once.

-- ── Helpers (not callable by clients) ────────────────────────

-- Locks the book an assignment id names, if any, before the assignment itself.
create or replace function public.coordinator_lock_book_of(p_assignment_id text)
  returns void
  language plpgsql
  set search_path = ''
as $$
begin
  if p_assignment_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(:|$)' then
    perform 1 from public.documents d
     where d.id = (select a.document_id from public.document_assignments a where a.id = split_part(p_assignment_id, ':', 1)::uuid)
       for update;
  end if;
end;
$$;

-- The row holding one rubric of an assignment: the row itself, or for an old
-- whole-book row, the row its split made for that rubric.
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
   where a.document_id = p_row.document_id and a.reviewer_id = p_row.reviewer_id
     and a.rubric_id = p_rubric_id and a.created_at = p_row.created_at
   order by a.id
   limit 1;
  if v_id is null then
    raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
  end if;
  return v_id;
end;
$$;

-- Adds one person to one rubric of a book, after the checks assignReviewer
-- and reassign share (contract, "Assignment checks", 3 to 7).
create or replace function public.coordinator_add_assignment(
  p_user_id uuid, p_document_id uuid, p_rubric_id uuid, p_pages text[], p_due_at date,
  p_reviewer_id uuid, p_name text, p_email text, p_institution_id uuid,
  p_paid_by text, p_home_approval_confirmed boolean)
  returns public.document_assignments
  language plpgsql
  set search_path = ''
as $$
declare
  v_doc        public.documents;
  v_field      text := case when p_reviewer_id is null then 'email' else 'reviewer' end;
  v_email      text;
  v_sign_in    text;
  v_roles      text[];
  v_college    uuid;
  v_name       text;
  v_paid_by    text;
  v_row        public.document_assignments;
begin
  select * into v_doc from public.documents d where d.id = p_document_id;

  -- 3. A reviewer with an account, or an email without one.
  if p_reviewer_id is not null then
    select lower(u.email), lower(a.email), u.roles, u.institution_id
      into v_email, v_sign_in, v_roles, v_college
      from public.users u
      left join auth.users a on a.id = u.id
     where u.id = p_reviewer_id;
    if not found then
      raise exception 'NOT_FOUND' using detail = 'Person not found.';
    end if;
    if not ('reviewer' = any (coalesce(v_roles, '{}'))) then
      raise exception 'VALIDATION' using detail = 'This person is not a reviewer.', hint = 'reviewer';
    end if;
  else
    v_name := nullif(btrim(p_name), '');
    v_email := lower(btrim(p_email));
    if v_name is null then
      raise exception 'VALIDATION' using detail = 'Enter a name.', hint = 'name';
    end if;
    if v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      raise exception 'VALIDATION' using detail = 'Enter a valid email.', hint = 'email';
    end if;
    if exists (select 1 from public.users u where lower(u.email) = v_email)
       or exists (select 1 from auth.users a where lower(a.email) = v_email) then
      raise exception 'VALIDATION' using detail = 'This person already has an account. Choose them from the list.', hint = 'email';
    end if;
    if p_institution_id is not null and not exists (select 1 from public.institutions i where i.id = p_institution_id) then
      raise exception 'VALIDATION' using detail = 'Choose a college from the list.', hint = 'institutionId';
    end if;
    v_college := p_institution_id;
  end if;

  -- 4. Not the author: by email once one is named, otherwise the author's account.
  if (v_doc.author_email is not null and v_doc.author_email in (v_email, v_sign_in))
     or (p_reviewer_id = v_doc.author_id and (v_doc.submitted_by is null or v_doc.author_id <> v_doc.submitted_by)) then
    raise exception 'VALIDATION' using detail = 'Authors cannot review their own book.', hint = v_field;
  end if;

  -- 5. No current work, and no locked draft, on this rubric. Someone declined
  -- or removed before starting can be asked again.
  if exists (
    select 1 from jsonb_array_elements(public.coordinator_assignments_json(array[p_document_id])) a
     where a ->> 'rubricId' = p_rubric_id::text
       and (a -> 'reviewer' ->> 'userId' = p_reviewer_id::text or lower(a -> 'reviewer' ->> 'email') = v_email)
       and (a ->> 'state' not in ('declined', 'removed', 'cancelled')
            or (a ->> 'state' <> 'declined' and jsonb_typeof(a -> 'progress') = 'object'))
  ) then
    raise exception 'CONFLICT' using detail = 'This person already has, or had, a review for this rubric.';
  end if;

  -- 6 and 7. Who pays, when the person is from another college or none known.
  if v_college is distinct from v_doc.managing_institution_id then
    if p_paid_by is null or p_paid_by not in ('home_institution', 'managing_institution', 'unpaid') then
      raise exception 'VALIDATION' using detail = 'Choose who pays.', hint = 'paidBy';
    end if;
    if p_paid_by = 'home_institution' and not coalesce(p_home_approval_confirmed, false) then
      raise exception 'VALIDATION' using detail = 'Confirm that the home institution approved.', hint = 'homeApprovalConfirmed';
    end if;
    v_paid_by := p_paid_by;
  end if;

  -- The old page declines a whole book in review_declines and leaves the rows
  -- open. Mark them declined, as the dashboard shows them, so they no longer
  -- hold the one open row this person may have per rubric.
  if p_reviewer_id is not null then
    update public.document_assignments a
       set declined_at = rd.created_at
      from public.review_declines rd
     where a.document_id = p_document_id and a.reviewer_id = p_reviewer_id
       and rd.document_id = a.document_id and rd.reviewer_id = a.reviewer_id and rd.created_at >= a.created_at
       and a.declined_at is null and a.removed_at is null and a.cancelled_at is null;
  end if;

  begin
    insert into public.document_assignments (
      document_id, rubric_id, page_scope, due_at, reviewer_id, invitee_name, invitee_email, assigned_by,
      credit_institution_id, paid_by, home_approval_confirmed_at, home_approval_confirmed_by)
    values (
      p_document_id, p_rubric_id, p_pages, p_due_at, p_reviewer_id, v_name,
      case when p_reviewer_id is null then v_email end, p_user_id, v_college, v_paid_by,
      case when v_paid_by = 'home_institution' then now() end,
      case when v_paid_by = 'home_institution' then p_user_id end)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'CONFLICT' using detail = 'This person already has, or had, a review for this rubric.';
  end;
  return v_row;
end;
$$;

revoke execute on function public.coordinator_lock_book_of(text) from public, anon, authenticated;
revoke execute on function public.coordinator_rubric_row(public.document_assignments, uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_add_assignment(uuid, uuid, uuid, text[], date, uuid, text, text, uuid, text, boolean)
  from public, anon, authenticated;

-- ── assignReviewer ───────────────────────────────────────────

create or replace function public.coordinator_assign_reviewer(p_document_id uuid, p_rubric_id uuid, p_pages text[], p_due_at date,
  p_reviewer_id uuid, p_name text, p_email text, p_institution_id uuid, p_paid_by text, p_home_approval_confirmed boolean)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_college uuid;
  v_row     public.document_assignments;
begin
  -- Lock the book before checking its college, so the college cannot change in between.
  perform 1 from public.documents d where d.id = p_document_id for update;
  v_college := public.coordinator_book_college(v_user, p_document_id);
  -- 1. An accepted, open book that uses this rubric.
  perform public.coordinator_require_active(p_document_id);
  if not exists (select 1 from public.document_rubrics dr where dr.document_id = p_document_id and dr.rubric_id = p_rubric_id) then
    raise exception 'NOT_FOUND' using detail = 'This book does not use this rubric.';
  end if;
  -- 2. Pages of the book; today or later.
  perform public.coordinator_check_pages(p_document_id, p_pages);
  if p_due_at < current_date then
    raise exception 'VALIDATION' using detail = 'Choose today or a later date.', hint = 'dueAt';
  end if;

  v_row := public.coordinator_add_assignment(v_user, p_document_id, p_rubric_id, p_pages, p_due_at,
    p_reviewer_id, p_name, p_email, p_institution_id, p_paid_by, p_home_approval_confirmed);
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
  values (p_document_id, v_row.id, p_rubric_id, v_user, 'reviewer_assigned');

  return public.coordinator_envelope(v_user, v_college, p_document_id);
end;
$$;

-- ── removeReviewer ───────────────────────────────────────────
-- Before the reviewer starts only. Removing it also forgets the acceptance,
-- so the person can be asked again; nothing was saved.

create or replace function public.coordinator_remove_reviewer(p_assignment_id text)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_row     public.document_assignments;
  v_college uuid;
  v_view    jsonb;
  v_id      uuid;
begin
  perform public.coordinator_lock_book_of(p_assignment_id);
  v_row := public.coordinator_assignment_row(p_assignment_id);
  v_college := public.coordinator_book_college(v_user, v_row.document_id);
  perform public.coordinator_require_active(v_row.document_id);
  v_view := public.coordinator_assignment_view(v_row.document_id, p_assignment_id, null);
  if v_view is null then
    raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
  end if;
  if v_view ->> 'state' not in ('awaiting_acceptance', 'not_started') then
    raise exception 'CONFLICT' using detail = 'This reviewer has started. Reassign the work instead.';
  end if;

  v_id := public.coordinator_rubric_row(v_row, (v_view ->> 'rubricId')::uuid);
  update public.document_assignments set removed_at = now(), accepted_at = null where id = v_id;
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
  values (v_row.document_id, v_id, (v_view ->> 'rubricId')::uuid, v_user, 'reviewer_removed');

  return public.coordinator_envelope(v_user, v_college, v_row.document_id);
end;
$$;

-- ── reassign ─────────────────────────────────────────────────
-- Unfinished work goes to another person, with the same rubric, pages and due
-- date. The old reviewer's draft stays, read only for the dashboard; they
-- cannot be given this rubric again.

create or replace function public.coordinator_reassign(p_assignment_id text, p_reviewer_id uuid, p_name text, p_email text,
  p_institution_id uuid, p_paid_by text, p_home_approval_confirmed boolean)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_row     public.document_assignments;
  v_old     public.document_assignments;
  v_new     public.document_assignments;
  v_college uuid;
  v_view    jsonb;
  v_rubric  uuid;
begin
  perform public.coordinator_lock_book_of(p_assignment_id);
  v_row := public.coordinator_assignment_row(p_assignment_id);
  v_college := public.coordinator_book_college(v_user, v_row.document_id);
  perform public.coordinator_require_active(v_row.document_id);
  v_view := public.coordinator_assignment_view(v_row.document_id, p_assignment_id, null);
  if v_view is null then
    raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
  end if;
  if v_view ->> 'state' not in ('awaiting_acceptance', 'not_started', 'in_progress', 'returned') then
    raise exception 'CONFLICT' using detail = 'Only unfinished work can be reassigned.';
  end if;
  v_rubric := (v_view ->> 'rubricId')::uuid;

  select * into v_old from public.document_assignments a where a.id = public.coordinator_rubric_row(v_row, v_rubric);
  -- The new person is checked while the old one still holds the work, so
  -- reassigning to the same person is refused.
  v_new := public.coordinator_add_assignment(v_user, v_row.document_id, v_rubric, v_old.page_scope, v_old.due_at,
    p_reviewer_id, p_name, p_email, p_institution_id, p_paid_by, p_home_approval_confirmed);
  update public.document_assignments
     set removed_at = now(),
         accepted_at = case when v_view ->> 'state' in ('awaiting_acceptance', 'not_started') then null else accepted_at end
   where id = v_old.id;
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type, details)
  values (v_row.document_id, v_old.id, v_rubric, v_user, 'reviewer_reassigned',
          jsonb_build_object('field', 'reviewer', 'from', v_view -> 'reviewer' ->> 'name',
            'to', public.coordinator_assignment_view(v_row.document_id, v_new.id::text, null) -> 'reviewer' ->> 'name'));

  return public.coordinator_envelope(v_user, v_college, v_row.document_id);
end;
$$;

-- ── closeCycle ───────────────────────────────────────────────
-- With unfinished work, or a rubric nobody holds, refuses until asked to
-- cancel the unfinished work. Released reviews stay released. Work begun
-- without an assignment has no row to end and is left as it is.

create or replace function public.coordinator_close_cycle(p_document_id uuid, p_cancel_open_work boolean)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_college uuid;
  v_work    jsonb;
  v_open    jsonb;
  v_nobody  int;
begin
  perform 1 from public.documents d where d.id = p_document_id for update;
  v_college := public.coordinator_book_college(v_user, p_document_id);
  perform public.coordinator_require_active(p_document_id);
  -- Each rubric of an old whole-book assignment can then end on its own.
  perform public.coordinator_split_assignment(a.id)
     from public.document_assignments a
    where a.document_id = p_document_id and a.rubric_id is null;

  v_work := public.coordinator_assignments_json(array[p_document_id]);
  select coalesce(jsonb_agg(a), '[]') into v_open
    from jsonb_array_elements(v_work) a
   where a ->> 'state' not in ('declined', 'removed', 'cancelled', 'released')
     and exists (select 1 from public.document_assignments x where x.id::text = a ->> 'id');
  select count(*) into v_nobody
    from public.document_rubrics dr
   where dr.document_id = p_document_id
     and not exists (select 1 from jsonb_array_elements(v_work) a
                      where a ->> 'rubricId' = dr.rubric_id::text and a ->> 'state' not in ('declined', 'removed', 'cancelled'));

  if (jsonb_array_length(v_open) > 0 or v_nobody > 0) and not coalesce(p_cancel_open_work, false) then
    raise exception 'CONFLICT' using detail = 'Some work is not finished.',
      hint = jsonb_build_object('assignments', jsonb_array_length(v_open),
        'submittedReviews', (select count(*) from jsonb_array_elements(v_open) a where a ->> 'state' = 'submitted'))::text;
  end if;

  update public.document_assignments
     set cancelled_at = now()
   where id in (select (a ->> 'id')::uuid from jsonb_array_elements(v_open) a);
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
  select p_document_id, (a ->> 'id')::uuid, (a ->> 'rubricId')::uuid, v_user, 'assignment_cancelled'
    from jsonb_array_elements(v_open) a;
  update public.documents set cycle_closed_at = now() where id = p_document_id;
  insert into public.coordinator_events (document_id, actor_id, type) values (p_document_id, v_user, 'cycle_closed');

  return public.coordinator_envelope(v_user, v_college, p_document_id);
end;
$$;

-- ── Who may call ─────────────────────────────────────────────

revoke execute on function public.coordinator_assign_reviewer(uuid, uuid, text[], date, uuid, text, text, uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.coordinator_remove_reviewer(text) from public, anon, authenticated;
revoke execute on function public.coordinator_reassign(text, uuid, text, text, uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.coordinator_close_cycle(uuid, boolean) from public, anon, authenticated;

grant execute on function public.coordinator_assign_reviewer(uuid, uuid, text[], date, uuid, text, text, uuid, text, boolean) to authenticated;
grant execute on function public.coordinator_remove_reviewer(text) to authenticated;
grant execute on function public.coordinator_reassign(text, uuid, text, text, uuid, text, boolean) to authenticated;
grant execute on function public.coordinator_close_cycle(uuid, boolean) to authenticated;
