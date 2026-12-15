-- Coordinator dashboard: a reviewer answers the work asked of them.
--
--   coordinator_accept_document(book)        acceptDocument
--   coordinator_decline_document(book, note) declineDocument
--
-- Both act on every rubric of the book that waits for the caller's answer.
-- Other reviewers are not affected. An old whole-book assignment is split
-- first, so a rubric the caller already began is not answered with the rest.
--
-- Accepting also makes each review row and records the old acceptance, so the
-- old reviewer page shows the book as accepted. Declining stamps only the
-- waiting assignments: the old whole-book decline (review_declines) would also
-- end work the reviewer already accepted on this book.
--
-- Errors: message = the contract code; detail = text safe to show; for
-- VALIDATION, hint = the field.
-- Test: supabase/tests/database/coordinator_answer.test.sql
-- Adds functions and two triggers. Safe to run more than once.

-- Creating the triggers briefly blocks accepting and declining. Give up rather
-- than queue reviewers' answers behind a long transaction.
set local lock_timeout = '5s';

-- The caller's assignments on a book that wait for an answer, as the
-- dashboard shows them; CONFLICT if there are none or the cycle is closed. The
-- caller has locked the book. Not callable by clients.
create or replace function public.coordinator_my_waiting(p_user_id uuid, p_document_id uuid)
  returns jsonb
  language plpgsql
  set search_path = ''
as $$
declare
  v_list jsonb;
begin
  if exists (select 1 from public.documents d where d.id = p_document_id and d.cycle_closed_at is not null) then
    raise exception 'CONFLICT' using detail = 'This cycle is closed.';
  end if;
  perform public.coordinator_split_assignment(a.id)
     from public.document_assignments a
    where a.document_id = p_document_id and a.reviewer_id = p_user_id and a.rubric_id is null;
  select coalesce(jsonb_agg(a), '[]') into v_list
    from jsonb_array_elements(public.coordinator_assignments_json(array[p_document_id])) a
   where a -> 'reviewer' ->> 'userId' = p_user_id::text
     and a ->> 'state' = 'awaiting_acceptance'
     and exists (select 1 from public.document_assignments x where x.id::text = a ->> 'id');
  if jsonb_array_length(v_list) = 0 then
    raise exception 'CONFLICT' using detail = 'There is nothing to answer here.';
  end if;
  return v_list;
end;
$$;

revoke execute on function public.coordinator_my_waiting(uuid, uuid) from public, anon, authenticated;

-- The old accept writes document_acceptances, which then updates the
-- assignments: the opposite order to acceptDocument. Locking the book first, as
-- everything else does, keeps the two from waiting for each other.
create or replace function public.lock_book_before_acceptance()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  perform 1 from public.documents d where d.id = new.document_id for no key update;
  return new;
end;
$$;

revoke execute on function public.lock_book_before_acceptance() from public, anon, authenticated;

create or replace trigger trg_lock_book_before_acceptance
  before insert or update on public.document_acceptances
  for each row
  execute function public.lock_book_before_acceptance();

-- The old decline too. Sent twice, it holds its own row while its trigger waits
-- for the book, and assigning holds the book while it deletes that row. This
-- runs before the row is locked.
create or replace trigger trg_lock_book_before_decline
  before insert or update on public.review_declines
  for each row
  execute function public.lock_book_before_acceptance();

-- ── acceptDocument ───────────────────────────────────────────
-- Returns the caller's work, as coordinator_my_assignments does, and the ids
-- just accepted.

create or replace function public.coordinator_accept_document(p_document_id uuid)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user uuid := public.coordinator_caller();
  v_list jsonb;
begin
  -- "No key": a review the old pages are adding can finish meanwhile, instead of
  -- each waiting for the other.
  perform 1 from public.documents d where d.id = p_document_id for no key update;
  v_list := public.coordinator_my_waiting(v_user, p_document_id);

  update public.document_assignments
     set accepted_at = now()
   where id in (select (a ->> 'id')::uuid from jsonb_array_elements(v_list) a);
  insert into public.reviews (document_id, rubric_id, reviewer_id, status)
  select p_document_id, (a ->> 'rubricId')::uuid, v_user, 'in_progress'
    from jsonb_array_elements(v_list) a
  -- The old assign makes the review ahead of time, as 'assigned'.
  on conflict (document_id, rubric_id, reviewer_id) do update set status = 'in_progress' where reviews.status = 'assigned';
  insert into public.document_acceptances (document_id, reviewer_id)
  values (p_document_id, v_user)
  on conflict (document_id, reviewer_id) do nothing;
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
  select p_document_id, (a ->> 'id')::uuid, (a ->> 'rubricId')::uuid, v_user, 'assignment_accepted'
    from jsonb_array_elements(v_list) a;

  return public.coordinator_my_assignments()
      || jsonb_build_object('accepted', (select jsonb_agg(a -> 'id') from jsonb_array_elements(v_list) a));
end;
$$;

-- ── declineDocument ──────────────────────────────────────────

create or replace function public.coordinator_decline_document(p_document_id uuid, p_note text)
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user uuid := public.coordinator_caller();
  v_list jsonb;
  v_note text := nullif(btrim(p_note), '');
begin
  perform 1 from public.documents d where d.id = p_document_id for update;
  v_list := public.coordinator_my_waiting(v_user, p_document_id);
  if v_note is null then
    raise exception 'VALIDATION' using detail = 'Give a reason.', hint = 'note';
  end if;

  update public.document_assignments
     set declined_at = now(), decline_note = v_note
   where id in (select (a ->> 'id')::uuid from jsonb_array_elements(v_list) a);
  insert into public.coordinator_events (document_id, assignment_id, rubric_id, actor_id, type)
  select p_document_id, (a ->> 'id')::uuid, (a ->> 'rubricId')::uuid, v_user, 'assignment_declined'
    from jsonb_array_elements(v_list) a;
end;
$$;

-- ── Who may call ─────────────────────────────────────────────

revoke execute on function public.coordinator_accept_document(uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_decline_document(uuid, text) from public, anon, authenticated;
grant execute on function public.coordinator_accept_document(uuid) to authenticated;
grant execute on function public.coordinator_decline_document(uuid, text) to authenticated;
