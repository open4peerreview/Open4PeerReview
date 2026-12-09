-- Coordinator dashboard, step 3: the remaining reads.
--
--   coordinator_book_history(book)          getHistory
--   coordinator_reviewer_search(book)       searchReviewers
--   coordinator_home_reviewer_work(college) listHomeReviewerWork
--
-- Like coordinator_dashboard_snapshot, each checks the caller's access, then
-- returns one college's data (coordinator_snapshot_data) plus what the read
-- needs. lib/coordinator/views.ts builds the contract's shapes from it.
-- Work at other colleges never carries review progress, notes or return
-- notes, and in search not even the reviewer's name or pay.
--
-- Errors: message = the contract code; detail = text safe to show.
-- Test: supabase/tests/database/coordinator_reads.test.sql
-- Adds functions only. Safe to run more than once.

-- ── Helper (not callable by clients) ─────────────────────────

-- The college that manages a submitted book, if the person can manage it.
create or replace function public.coordinator_book_college(p_user_id uuid, p_document_id uuid)
  returns uuid
  language plpgsql
  stable
  set search_path = ''
as $$
declare
  v_college uuid;
begin
  select d.managing_institution_id into v_college
    from public.documents d
   where d.id = p_document_id and not d.is_draft;

  if not found then
    raise exception 'NOT_FOUND' using detail = 'Book not found.';
  end if;
  if v_college is null or not public.coordinator_can_manage(p_user_id, v_college) then
    raise exception 'FORBIDDEN' using detail = 'Another college manages this book.';
  end if;
  return v_college;
end;
$$;

revoke execute on function public.coordinator_book_college(uuid, uuid) from public, anon, authenticated;

-- ── getHistory ───────────────────────────────────────────────
-- The views add "received" from the book itself, so a stored one is skipped.

create or replace function public.coordinator_book_history(p_document_id uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_college uuid := public.coordinator_book_college(v_user, p_document_id);
begin
  return jsonb_build_object(
    'userId', v_user,
    'institutionId', v_college,
    'data', public.coordinator_snapshot_data(v_user, v_college) || jsonb_build_object('events', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', e.id, 'docId', e.document_id, 'at', public.coordinator_iso(e.at),
               'actorName', coalesce(actor.display_name, actor.email, ''),
               'type', e.type,
               'rubric', case when r.id is null then null else jsonb_build_object('id', r.id, 'title', r.title) end,
               'reviewerName', coalesce(ru.display_name, a.invitee_name, ru.email, a.invitee_email),
               'change', case when e.details ? 'field' then jsonb_build_object(
                 'field', e.details ->> 'field', 'from', e.details ->> 'from', 'to', e.details ->> 'to') end)
             order by e.at, e.id), '[]')
        from public.coordinator_events e
        left join public.users actor on actor.id = e.actor_id
        left join public.document_assignments a on a.id = e.assignment_id
        left join public.users ru on ru.id = a.reviewer_id
        left join public.rubrics r on r.id = coalesce(e.rubric_id, a.rubric_id)
       where e.document_id = p_document_id
         and e.type <> 'submission_received')));
end;
$$;

revoke execute on function public.coordinator_book_history(uuid) from public, anon, authenticated;
grant execute on function public.coordinator_book_history(uuid) to authenticated;

-- ── searchReviewers ──────────────────────────────────────────
-- Adds every reviewer, their training, and their work at other colleges as
-- rubric, due date and state only: enough to count it, nothing to read.

create or replace function public.coordinator_reviewer_search(p_document_id uuid)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_user      uuid  := public.coordinator_caller();
  v_college   uuid  := public.coordinator_book_college(v_user, p_document_id);
  v_data      jsonb := public.coordinator_snapshot_data(v_user, v_college);
  v_people    uuid[];
  v_elsewhere jsonb;
begin
  v_people := array(
    select (x ->> 'id')::uuid from jsonb_array_elements(v_data -> 'users') x
    union select u.id from public.users u where 'reviewer' = any (u.roles));

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a -> 'id', 'docId', a -> 'docId', 'rubricId', a -> 'rubricId', 'pages', null::text,
           'dueAt', a -> 'dueAt',
           'reviewer', jsonb_build_object('userId', a -> 'reviewer' -> 'userId', 'name', '', 'email', '', 'institutionId', null::text),
           'creditId', null::text, 'compensation', null::text, 'state', a -> 'state',
           'assignedAt', a -> 'assignedAt', 'acceptedAt', null::text, 'startedAt', null::text,
           'submittedAt', null::text, 'releasedAt', null::text, 'endedAt', null::text,
           'declineNote', null::text, 'returnCount', 0, 'returnNote', null::text,
           'reviewId', null::text, 'progress', null::text)), '[]')
    into v_elsewhere
    from jsonb_array_elements(public.coordinator_assignments_json(array(
           select d.id from public.documents d
            where not d.is_draft and d.managing_institution_id is distinct from v_college))) a
   where a -> 'reviewer' ->> 'userId' is not null;

  return jsonb_build_object(
    'userId', v_user,
    'institutionId', v_college,
    'data', v_data || jsonb_build_object(
      'users', public.coordinator_users_json(v_people),
      'assignments', (v_data -> 'assignments') || v_elsewhere,
      'training', public.coordinator_training_json(array(
        select (t ->> 'reviewerId')::uuid from jsonb_array_elements(v_data -> 'training') t
        union select unnest(v_people)))));
end;
$$;

revoke execute on function public.coordinator_reviewer_search(uuid) from public, anon, authenticated;
grant execute on function public.coordinator_reviewer_search(uuid) to authenticated;

-- ── listHomeReviewerWork ─────────────────────────────────────
-- Adds work credited to the college on other colleges' books: the reviewer,
-- dates, pay and state, but no progress or notes. Those books come with
-- their title and managing college only.

create or replace function public.coordinator_home_reviewer_work(p_institution_id uuid default null)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid  := public.coordinator_caller();
  v_college uuid  := public.coordinator_college(v_user, p_institution_id);
  v_data    jsonb := public.coordinator_snapshot_data(v_user, v_college);
  v_books   uuid[];
  v_work    jsonb;
begin
  v_books := array(
    select distinct d.id
      from public.document_assignments a
      join public.documents d on d.id = a.document_id
     where a.credit_institution_id = v_college
       and not d.is_draft
       and d.managing_institution_id is not null
       and d.managing_institution_id <> v_college);

  select coalesce(jsonb_agg(a || jsonb_build_object(
           'progress', null::text, 'declineNote', null::text, 'returnNote', null::text,
           'reviewId', null::text, 'returnCount', 0)), '[]')
    into v_work
    from jsonb_array_elements(public.coordinator_assignments_json(v_books)) a
   where a ->> 'creditId' = v_college::text;

  return jsonb_build_object(
    'userId', v_user,
    'institutionId', v_college,
    'data', v_data || jsonb_build_object(
      'docs', (v_data -> 'docs') || (
        select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'managingId', d.managing_institution_id)
                                  order by d.title, d.id), '[]')
          from public.documents d
         where d.id = any (v_books)),
      'assignments', (v_data -> 'assignments') || v_work,
      'training', public.coordinator_training_json(array(
        select (t ->> 'reviewerId')::uuid from jsonb_array_elements(v_data -> 'training') t
        union select (w -> 'reviewer' ->> 'userId')::uuid from jsonb_array_elements(v_work) w
               where w -> 'reviewer' ->> 'userId' is not null))));
end;
$$;

revoke execute on function public.coordinator_home_reviewer_work(uuid) from public, anon, authenticated;
grant execute on function public.coordinator_home_reviewer_work(uuid) to authenticated;
