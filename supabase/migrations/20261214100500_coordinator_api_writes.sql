-- Coordinator dashboard: writes that do not create or end assignments.
--
--   coordinator_set_due_date(assignment, day)       setDueDate
--   coordinator_approve_review(review)              approveReview
--   coordinator_return_review(review, note)         returnReview
--   coordinator_record_training(reviewer, rubric, day)  recordTraining
--   coordinator_log_contact(kind, ...)              logContact
--
-- Each checks access first, changes the data, records what it did in
-- coordinator_events, and (except logContact, which returns nothing) returns
-- the college's data in the same transaction, like accept.
--
-- Errors: message = the contract code; detail = text safe to show; for
-- VALIDATION, hint = the field.
-- Test: supabase/tests/database/coordinator_writes.test.sql
-- Adds functions, and one trigger on reviews. Safe to run more than once.

-- Creating the trigger briefly blocks writes to reviews, which the review
-- console autosaves to. Give up rather than queue every save behind a long
-- transaction.
set local lock_timeout = '5s';

-- ── Helpers ──────────────────────────────────────────────────

-- The college's data, as every write returns it, with the book it changed.
create or replace function public.coordinator_envelope(p_user_id uuid, p_institution_id uuid, p_document_id uuid)
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
  select jsonb_build_object(
    'userId', p_user_id,
    'institutionId', p_institution_id,
    'documentId', p_document_id,
    'data', public.coordinator_snapshot_data(p_user_id, p_institution_id));
$$;

-- A book whose cycle is running: not closed, and accepted.
create or replace function public.coordinator_require_active(p_document_id uuid)
  returns void
  language plpgsql
  stable
  set search_path = ''
as $$
begin
  if exists (select 1 from public.documents d where d.id = p_document_id and d.cycle_closed_at is not null) then
    raise exception 'CONFLICT' using detail = 'This cycle is closed.';
  end if;
  if exists (select 1 from public.documents d where d.id = p_document_id and d.coordinator_released_at is null) then
    raise exception 'CONFLICT' using detail = 'Accept the submission first.';
  end if;
end;
$$;

-- An assignment id as the dashboard shows it: the row's id, or for a row made
-- before step 3 (no rubric), '<row id>:<rubric id>'. Returns the row, locked.
-- Every function locks the book first, then its assignments and reviews, so
-- two of them never wait for each other.
create or replace function public.coordinator_assignment_row(p_id text)
  returns public.document_assignments
  language plpgsql
  set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(p_id, ':');
  v_row   public.document_assignments;
begin
  if p_id is null
     or p_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$' then
    raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
  end if;
  perform 1 from public.documents d
   where d.id = (select a.document_id from public.document_assignments a where a.id = v_parts[1]::uuid)
     for update;
  select * into v_row from public.document_assignments a where a.id = v_parts[1]::uuid for update;
  if not found or (v_row.rubric_id is null) <> (cardinality(v_parts) = 2) then
    raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
  end if;
  return v_row;
end;
$$;

-- One assignment of a book, as the dashboard reads it, by its id or its review.
create or replace function public.coordinator_assignment_view(p_document_id uuid, p_id text, p_review_id uuid)
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
  select a
    from jsonb_array_elements(public.coordinator_assignments_json(array[p_document_id])) a
   where (p_id is not null and a ->> 'id' = p_id)
      or (p_review_id is not null and a ->> 'reviewId' = p_review_id::text)
   -- A reviewer reassigned to the same work has an ended row too: current first.
   order by a ->> 'state' in ('declined', 'removed', 'cancelled'), a ->> 'assignedAt' desc
   limit 1;
$$;

-- Pages chosen for a task: null (the whole book), or some of Book.pages.
create or replace function public.coordinator_check_pages(p_document_id uuid, p_pages text[])
  returns void
  language plpgsql
  stable
  set search_path = ''
as $$
declare
  v_pages jsonb;
begin
  if p_pages is null then
    return;
  end if;
  select public.coordinator_pages(d.platform, coalesce(d.source_url, d.file_url), d.pages) into v_pages
    from public.documents d where d.id = p_document_id;
  if v_pages = '[]' then
    raise exception 'VALIDATION' using detail = 'Pages cannot be chosen for this book.', hint = 'pages';
  end if;
  if cardinality(p_pages) = 0
     or exists (select 1 from unnest(p_pages) p
                 where not exists (select 1 from jsonb_array_elements(v_pages) x where x ->> 'url' = p)) then
    raise exception 'VALIDATION' using detail = 'Choose at least one page of this book.', hint = 'pages';
  end if;
end;
$$;

revoke execute on function public.coordinator_check_pages(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.coordinator_envelope(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_require_active(uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_assignment_row(text) from public, anon, authenticated;
revoke execute on function public.coordinator_assignment_view(uuid, text, uuid) from public, anon, authenticated;

-- ── setDueDate ───────────────────────────────────────────────
-- Unfinished work only. An old whole-book row is split first, so the other
-- rubrics keep their date (coordinator_rubric_row, in 20261211010000).

create or replace function public.coordinator_set_due_date(p_assignment_id text, p_due_at date)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_row     public.document_assignments := public.coordinator_assignment_row(p_assignment_id);
  v_college uuid := public.coordinator_book_college(v_user, v_row.document_id);
  v_view    jsonb;
  v_id      uuid;
begin
  perform public.coordinator_require_active(v_row.document_id);
  v_view := public.coordinator_assignment_view(v_row.document_id, p_assignment_id, null);
  if v_view is null then
    raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
  end if;
  if v_view ->> 'state' not in ('awaiting_acceptance', 'not_started', 'in_progress', 'returned', 'submitted') then
    raise exception 'CONFLICT' using detail = 'This work is finished.';
  end if;
  if p_due_at < current_date then
    raise exception 'VALIDATION' using detail = 'Choose today or a later date.', hint = 'dueAt';
  end if;

  v_id := public.coordinator_rubric_row(v_row, (v_view ->> 'rubricId')::uuid);
  update public.document_assignments set due_at = p_due_at where id = v_id;
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type, details)
  values (v_row.document_id, v_id, (v_view ->> 'rubricId')::uuid, v_user, 'due_date_changed',
          jsonb_build_object('field', 'dueAt', 'from', to_char(v_row.due_at, 'YYYY-MM-DD'), 'to', to_char(p_due_at, 'YYYY-MM-DD')));

  return public.coordinator_envelope(v_user, v_college, v_row.document_id);
end;
$$;

-- ── approveReview and returnReview ───────────────────────────
-- A submitted review only. Old work can have one rubric's submission on
-- another rubric's review row, so returning withdraws that rubric's
-- submissions from all of the reviewer's rows for the book, and nothing else.

create or replace function public.coordinator_submitted_review(p_user_id uuid, p_review_id uuid,
  out review public.reviews, out college uuid, out assignment_id uuid)
  language plpgsql
  set search_path = ''
as $$
declare
  v_view jsonb;
begin
  perform 1 from public.documents d
   where d.id = (select r.document_id from public.reviews r where r.id = p_review_id)
     for update;
  select * into review from public.reviews r where r.id = p_review_id for update;
  if not found then
    raise exception 'NOT_FOUND' using detail = 'Review not found.';
  end if;
  college := public.coordinator_book_college(p_user_id, review.document_id);
  perform public.coordinator_require_active(review.document_id);
  v_view := public.coordinator_assignment_view(review.document_id, null, p_review_id);
  if v_view is null then
    raise exception 'NOT_FOUND' using detail = 'Review not found.';
  end if;
  if v_view ->> 'state' <> 'submitted' then
    raise exception 'CONFLICT' using detail = 'This review is not waiting for you.';
  end if;
  -- Work begun without an assignment shows under a review id: no row to name.
  select a.id into assignment_id
    from public.document_assignments a
   where a.id = split_part(v_view ->> 'id', ':', 1)::uuid;
end;
$$;

revoke execute on function public.coordinator_submitted_review(uuid, uuid) from public, anon, authenticated;

create or replace function public.coordinator_approve_review(p_review_id uuid)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user uuid := public.coordinator_caller();
  v      record;
begin
  select * into v from public.coordinator_submitted_review(v_user, p_review_id);

  update public.reviews
     set coordinator_approval = 'approved', coordinator_note = null, coordinator_decided_at = now()
   where id = p_review_id;
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
  values ((v.review).document_id, v.assignment_id, (v.review).rubric_id, v_user, 'review_released');

  return public.coordinator_envelope(v_user, v.college, (v.review).document_id);
end;
$$;

create or replace function public.coordinator_return_review(p_review_id uuid, p_note text)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user uuid := public.coordinator_caller();
  v      record;
begin
  select * into v from public.coordinator_submitted_review(v_user, p_review_id);
  if nullif(btrim(p_note), '') is null then
    raise exception 'VALIDATION' using detail = 'Write a note for the reviewer.', hint = 'note';
  end if;

  update public.reviews
     set status = 'in_progress', submitted_at = null, coordinator_approval = 'changes_requested',
         coordinator_note = btrim(p_note), coordinator_decided_at = now()
   where id = p_review_id;
  delete from public.review_rubric_submissions s
   using public.reviews r
   where s.review_id = r.id
     and r.document_id = (v.review).document_id and r.reviewer_id = (v.review).reviewer_id
     and s.rubric_id = (v.review).rubric_id;
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
  values ((v.review).document_id, v.assignment_id, (v.review).rubric_id, v_user, 'review_returned');

  return public.coordinator_envelope(v_user, v.college, (v.review).document_id);
end;
$$;

-- ── recordTraining ───────────────────────────────────────────
-- By the reviewer's own college. One record per reviewer and kind; the last
-- one saved wins, and no day clears it. Returns the reviewer's college.

create or replace function public.coordinator_record_training(p_reviewer_id uuid, p_rubric_id uuid, p_completed_on date)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_college uuid;
begin
  select u.institution_id into v_college
    from public.users u
   where u.id = p_reviewer_id and 'reviewer' = any (u.roles);
  if not found then
    raise exception 'NOT_FOUND' using detail = 'Reviewer not found.';
  end if;
  if v_college is null or not public.coordinator_can_manage(v_user, v_college) then
    raise exception 'FORBIDDEN' using detail = 'Only the reviewer''s own college can record training.';
  end if;
  -- A preset rubric, or one a book of the reviewer's college uses: the ones
  -- the college's data lists.
  if p_rubric_id is not null and not exists (
    select 1 from public.rubrics r
     where r.id = p_rubric_id
       and (r.is_preset or exists (
         select 1 from public.document_rubrics dr
           join public.documents d on d.id = dr.document_id
          where dr.rubric_id = r.id and d.managing_institution_id = v_college))
  ) then
    raise exception 'NOT_FOUND' using detail = 'Rubric not found.';
  end if;
  if p_completed_on > current_date then
    raise exception 'VALIDATION' using detail = 'Choose today or an earlier date.', hint = 'completedOn';
  end if;

  if p_completed_on is null then
    delete from public.reviewer_training t
     where t.user_id = p_reviewer_id and t.rubric_id is not distinct from p_rubric_id;
  else
    insert into public.reviewer_training (user_id, kind, rubric_id, completed_on, recorded_by)
    values (p_reviewer_id, case when p_rubric_id is null then 'hub' else 'rubric' end, p_rubric_id, p_completed_on, v_user)
    on conflict on constraint reviewer_training_one_row do update
      set completed_on = excluded.completed_on, recorded_by = excluded.recorded_by, recorded_at = now();
  end if;

  return public.coordinator_envelope(v_user, v_college, null);
end;
$$;

-- ── logContact ───────────────────────────────────────────────
-- Records that the coordinator asked or reminded someone. Sends nothing.
--   availability_asked: document, rubric, pages (or null for all), dueAt
--   check_in_sent, reminder_sent: assignment
--   author_reminded: document
-- Asking needs a running cycle; reminders work after it closes.

create or replace function public.coordinator_log_contact(p_kind text, p_document_id uuid, p_assignment_id text,
  p_rubric_id uuid, p_pages text[], p_due_at date)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user  uuid := public.coordinator_caller();
  v_row   public.document_assignments;
  v_view  jsonb;
begin
  if p_kind = 'availability_asked' then
    perform public.coordinator_book_college(v_user, p_document_id);
    perform public.coordinator_require_active(p_document_id);
    if not exists (select 1 from public.document_rubrics dr where dr.document_id = p_document_id and dr.rubric_id = p_rubric_id) then
      raise exception 'NOT_FOUND' using detail = 'This book does not use this rubric.';
    end if;
    perform public.coordinator_check_pages(p_document_id, p_pages);
    insert into public.coordinator_events (document_id, rubric_id, actor_id, type, details)
    values (p_document_id, p_rubric_id, v_user, p_kind,
            jsonb_build_object('pages', to_jsonb(p_pages), 'dueAt', to_char(p_due_at, 'YYYY-MM-DD')));

  elsif p_kind = 'author_reminded' then
    perform public.coordinator_book_college(v_user, p_document_id);
    insert into public.coordinator_events (document_id, actor_id, type) values (p_document_id, v_user, p_kind);

  elsif p_kind in ('check_in_sent', 'reminder_sent') then
    v_row := public.coordinator_assignment_row(p_assignment_id);
    perform public.coordinator_book_college(v_user, v_row.document_id);
    v_view := public.coordinator_assignment_view(v_row.document_id, p_assignment_id, null);
    if v_view is null then
      raise exception 'NOT_FOUND' using detail = 'Assignment not found.';
    end if;
    insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
    values (v_row.document_id, v_row.id, (v_view ->> 'rubricId')::uuid, v_user, p_kind);

  else
    raise exception 'VALIDATION' using detail = 'Choose what kind of contact this was.', hint = 'kind';
  end if;
end;
$$;

-- ── The old review console keeps an approval ─────────────────
-- Submitting the last rubric in the current console sets every other open
-- row of the reviewer back to pending, including a rubric the coordinator has
-- already approved one at a time. That reset keeps the approval. Returning a
-- review (old page or returnReview) still works.

create or replace function public.keep_review_approval()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role')
     and old.coordinator_approval = 'approved' and new.coordinator_approval = 'pending' then
    new.coordinator_approval := old.coordinator_approval;
    new.coordinator_note := old.coordinator_note;
    new.coordinator_decided_at := old.coordinator_decided_at;
  end if;
  return new;
end;
$$;

revoke execute on function public.keep_review_approval() from public, anon, authenticated;

create or replace trigger trg_keep_review_approval
  before update on public.reviews
  for each row
  execute function public.keep_review_approval();

-- ── Who may call ─────────────────────────────────────────────

revoke execute on function public.coordinator_set_due_date(text, date) from public, anon, authenticated;
revoke execute on function public.coordinator_approve_review(uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_return_review(uuid, text) from public, anon, authenticated;
revoke execute on function public.coordinator_record_training(uuid, uuid, date) from public, anon, authenticated;
revoke execute on function public.coordinator_log_contact(text, uuid, text, uuid, text[], date) from public, anon, authenticated;

grant execute on function public.coordinator_set_due_date(text, date) to authenticated;
grant execute on function public.coordinator_approve_review(uuid) to authenticated;
grant execute on function public.coordinator_return_review(uuid, text) to authenticated;
grant execute on function public.coordinator_record_training(uuid, uuid, date) to authenticated;
grant execute on function public.coordinator_log_contact(text, uuid, text, uuid, text[], date) to authenticated;
