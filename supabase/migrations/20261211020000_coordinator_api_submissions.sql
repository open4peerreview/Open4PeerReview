-- Coordinator dashboard: submissions made for an author, and edits.
--
--   coordinator_register_submission(book, email, college)  registerSubmission
--   coordinator_update_submission(book, changes, page)     updateSubmission
--
-- And a trigger: once someone confirms their sign-in email, a book submitted
-- for that email, and any assignment waiting for it, move to their account.
--
-- A book submitted for someone else stays with its submitter (author_id) until
-- the author joins, so the author pages keep working unchanged. Until then
-- author_email is the email it waits for; joining empties it, for good
-- (11_Compatibility_Audit.md, section 4; 12_Blueprint_v0.5.md).
--
-- Errors: message = the contract code; detail = text safe to show; for
-- VALIDATION, hint = the field.
-- Test: supabase/tests/database/coordinator_submissions.test.sql
-- Adds functions and one trigger. Safe to run more than once.

-- Naming a person by email and that person confirming the email can happen at
-- the same moment. Both take this lock, before any other, so the later one
-- always sees the earlier one. Not callable by clients.
create or replace function public.coordinator_lock_email(p_email text)
  returns void
  language sql
  set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('coordinator_email:' || lower(btrim(p_email)), 0));
$$;

-- Whether someone holds current work on a book.
create or replace function public.coordinator_is_reviewing(p_document_id uuid, p_user_id uuid)
  returns boolean
  language sql
  stable
  set search_path = ''
as $$
  select exists (
    select 1 from jsonb_array_elements(public.coordinator_assignments_json(array[p_document_id])) a
     where a -> 'reviewer' ->> 'userId' = p_user_id::text
       and a ->> 'state' not in ('declined', 'removed', 'cancelled'));
$$;

revoke execute on function public.coordinator_lock_email(text) from public, anon, authenticated;
revoke execute on function public.coordinator_is_reviewing(uuid, uuid) from public, anon, authenticated;

-- ── registerSubmission ───────────────────────────────────────
-- Called right after the submission form saves the book. The submitter names
-- the author's email and the college. Until the author joins, any coordinator
-- of the managing college can correct the email. An author whose sign-in email
-- is confirmed gets the book at once; anyone else is invited ('invited': true).

create or replace function public.coordinator_register_submission(p_document_id uuid, p_author_email text, p_institution_id uuid)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user   uuid := public.coordinator_caller();
  v_doc    public.documents;
  v_email  text := lower(btrim(p_author_email));
  v_author uuid;
begin
  perform public.coordinator_lock_email(v_email);
  select * into v_doc from public.documents d where d.id = p_document_id and not d.is_draft for update;
  if not found then
    raise exception 'NOT_FOUND' using detail = 'Book not found.';
  end if;
  if p_institution_id is null or not public.coordinator_can_manage(v_user, p_institution_id) then
    raise exception 'FORBIDDEN' using detail = 'You do not have access to this college.';
  end if;
  -- The submitter names the author once. After that the managing college does.
  if v_doc.submitted_by is null then
    if v_doc.author_id <> v_user then
      raise exception 'FORBIDDEN' using detail = 'Only the person who submitted this book can do this.';
    end if;
  elsif v_doc.managing_institution_id is null or not public.coordinator_can_manage(v_user, v_doc.managing_institution_id) then
    raise exception 'FORBIDDEN' using detail = 'Only the college that manages this book can change its author.';
  end if;
  if v_doc.cycle_closed_at is not null then
    raise exception 'CONFLICT' using detail = 'This cycle is closed.';
  end if;
  if v_doc.submitted_by is not null and v_doc.author_email is null then
    raise exception 'CONFLICT' using detail = 'The author has already joined.';
  end if;
  if v_doc.coordinator_released_at is not null and p_institution_id is distinct from v_doc.managing_institution_id then
    raise exception 'CONFLICT' using detail = 'An accepted book cannot move to another college.';
  end if;
  if v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'VALIDATION' using detail = 'Enter a valid email.', hint = 'authorEmail';
  end if;
  if exists (
    select 1 from jsonb_array_elements(public.coordinator_assignments_json(array[p_document_id])) a
     where lower(a -> 'reviewer' ->> 'email') = v_email
       and a ->> 'state' not in ('declined', 'removed', 'cancelled')
  ) or exists (
    select 1 from auth.users u where lower(u.email) = v_email and public.coordinator_is_reviewing(p_document_id, u.id)
  ) then
    raise exception 'CONFLICT' using detail = 'This person is reviewing the book.';
  end if;

  -- Only a confirmed sign-in email names an account: a profile email can be
  -- edited by its owner.
  select a.id into v_author
    from auth.users a
    join public.users u on u.id = a.id
   where lower(a.email) = v_email and a.email_confirmed_at is not null
   order by a.created_at
   limit 1;

  update public.documents
     set author_email = case when v_author is null then v_email end,
         managing_institution_id = p_institution_id,
         submitted_by = coalesce(v_doc.submitted_by, v_doc.author_id),
         author_id = coalesce(v_author, v_doc.author_id)
   where id = p_document_id;
  insert into public.coordinator_events (document_id, actor_id, type)
  values (p_document_id, v_user, 'author_set');

  return public.coordinator_envelope(v_user, p_institution_id, p_document_id)
         || jsonb_build_object('invited', v_author is null);
end;
$$;

-- ── updateSubmission ─────────────────────────────────────────
-- Changes the fields given in p_changes, named as in SubmissionChanges.
-- Each changed field is recorded with its old and new value; rubrics by title.
-- A new link needs the page it leads to, as the server read it (p_page:
-- platform, and the snapshot's fingerprint unless it is OLI Torus). Without
-- it: CONFLICT with hint 'page', after every other check on the link.

create or replace function public.coordinator_update_submission(p_document_id uuid, p_changes jsonb, p_page jsonb default null)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user     uuid := public.coordinator_caller();
  v_college  uuid;
  v_doc      public.documents;
  v_next     public.documents;
  v_old_ids  uuid[];
  v_new_ids  uuid[];
  v_value    jsonb;
  v_text     text;
  v_field    record;
begin
  -- Lock the book before checking its college, so the college cannot change in between.
  perform 1 from public.documents d where d.id = p_document_id for update;
  v_college := public.coordinator_book_college(v_user, p_document_id);
  select * into v_doc from public.documents d where d.id = p_document_id;
  if v_doc.cycle_closed_at is not null then
    raise exception 'CONFLICT' using detail = 'This cycle is closed.';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'object' then
    raise exception 'VALIDATION' using detail = 'Nothing to change.', hint = 'changes';
  end if;
  v_next := v_doc;

  for v_field in select * from (values ('title'), ('authors'), ('subjectMatter')) f(name) loop
    if p_changes ? v_field.name then
      v_value := p_changes -> v_field.name;
      v_text := case when jsonb_typeof(v_value) = 'string' then btrim(v_value #>> '{}') end;
      if nullif(v_text, '') is null then
        raise exception 'VALIDATION' using detail = 'This cannot be empty.', hint = v_field.name;
      end if;
      case v_field.name
        when 'title' then v_next.title := v_text;
        when 'authors' then v_next.authors := v_text;
        else v_next.subject_matter := v_text;
      end case;
    end if;
  end loop;

  if p_changes ? 'license' then
    v_text := case when jsonb_typeof(p_changes -> 'license') = 'string' then p_changes ->> 'license' end;
    if v_text is null or v_text not in (select unnest(enum_range(null::public.creative_commons_license))::text) then
      raise exception 'VALIDATION' using detail = 'Choose a license.', hint = 'license';
    end if;
    v_next.creative_commons_license := v_text::public.creative_commons_license;
  end if;

  if p_changes ? 'thirdPartyDisclosure' then
    if jsonb_typeof(p_changes -> 'thirdPartyDisclosure') not in ('string', 'null') then
      raise exception 'VALIDATION' using detail = 'Enter text.', hint = 'thirdPartyDisclosure';
    end if;
    v_next.third_party_content_disclosure := p_changes ->> 'thirdPartyDisclosure';
  end if;

  if p_changes ? 'sourceUrl' then
    v_text := case when jsonb_typeof(p_changes -> 'sourceUrl') = 'string' then p_changes ->> 'sourceUrl' end;
    if v_text is distinct from v_doc.source_url then
      if v_doc.coordinator_released_at is not null then
        raise exception 'CONFLICT' using detail = 'The link cannot change after acceptance.';
      end if;
      if v_doc.file_type = 'pdf' then
        raise exception 'VALIDATION' using detail = 'A PDF has no link.', hint = 'sourceUrl';
      end if;
      if v_text is null or v_text !~ '^https://\S+$' then
        raise exception 'VALIDATION' using detail = 'Enter a public https link.', hint = 'sourceUrl';
      end if;
      if p_page is null then
        raise exception 'CONFLICT' using detail = 'The new page has not been read yet.', hint = 'page';
      end if;
      if nullif(p_page ->> 'platform', '') is null
         or ((p_page ->> 'platform' = 'OLI Torus') = (coalesce(p_page ->> 'fingerprint', '') ~ '^[0-9a-f]{64}$')) then
        raise exception 'VALIDATION' using detail = 'This page could not be read.', hint = 'sourceUrl';
      end if;
      -- What reviewers see comes from the new page. The extra pages belonged to the old link.
      v_next.source_url := v_text;
      v_next.file_url := v_text;
      v_next.platform := p_page ->> 'platform';
      v_next.content_fingerprint := p_page ->> 'fingerprint';
      v_next.storage_path := (p_page ->> 'fingerprint') || '.html';
      v_next.pages := null;
    end if;
  end if;

  select coalesce(array_agg(dr.rubric_id order by dr.assigned_at, dr.rubric_id), '{}') into v_old_ids
    from public.document_rubrics dr where dr.document_id = p_document_id;
  v_new_ids := v_old_ids;
  if p_changes ? 'rubricIds' then
    if jsonb_typeof(p_changes -> 'rubricIds') <> 'array'
       or exists (select 1 from jsonb_array_elements(p_changes -> 'rubricIds') x where jsonb_typeof(x) <> 'string') then
      raise exception 'VALIDATION' using detail = 'Choose at least one rubric.', hint = 'rubricIds';
    end if;
    -- Each once: the book's rubrics as they are stored, then the new ones in the order given.
    select coalesce(array_agg(x.id order by array_position(v_old_ids, x.id), x.n), '{}') into v_new_ids
      from (select distinct on (lower(e.value)) lower(e.value) as id_text, e.n,
                   case when e.value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then e.value::uuid end as id
              from jsonb_array_elements_text(p_changes -> 'rubricIds') with ordinality e(value, n)
             order by lower(e.value), e.n) x;
    if cardinality(v_new_ids) = 0 then
      raise exception 'VALIDATION' using detail = 'Choose at least one rubric.', hint = 'rubricIds';
    end if;
    -- A preset rubric, or one a book of this college uses.
    if exists (
      select 1 from unnest(v_new_ids) n(id)
       where n.id is null or not exists (
         select 1 from public.rubrics r
          where r.id = n.id
            and (r.is_preset or exists (
              select 1 from public.document_rubrics dr
                join public.documents d on d.id = dr.document_id
               where dr.rubric_id = r.id and d.managing_institution_id = v_college)))
    ) then
      raise exception 'NOT_FOUND' using detail = 'Rubric not found.';
    end if;
    if v_doc.coordinator_released_at is not null and not (v_old_ids <@ v_new_ids) then
      raise exception 'CONFLICT' using detail = 'Rubrics cannot be removed after acceptance.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(public.coordinator_assignments_json(array[p_document_id])) a
       where (a ->> 'rubricId')::uuid <> all (v_new_ids)
         and a ->> 'state' not in ('declined', 'removed', 'cancelled')
    ) then
      raise exception 'CONFLICT' using detail = 'Someone is assigned to this rubric.';
    end if;
  end if;

  -- Record and save.
  insert into public.coordinator_events (document_id, actor_id, type, details)
  select p_document_id, v_user, 'submission_edited', jsonb_build_object('field', c.field, 'from', c.was, 'to', c.now)
    from (values
      (1, 'title', v_doc.title, v_next.title),
      (2, 'authors', v_doc.authors, v_next.authors),
      (3, 'subjectMatter', v_doc.subject_matter, v_next.subject_matter),
      (4, 'license', v_doc.creative_commons_license::text, v_next.creative_commons_license::text),
      (5, 'disclosure', v_doc.third_party_content_disclosure, v_next.third_party_content_disclosure),
      (6, 'sourceUrl', v_doc.source_url, v_next.source_url),
      (7, 'rubricIds',
         (select string_agg(r.title, ', ' order by x.n) from unnest(v_old_ids) with ordinality x(id, n) join public.rubrics r on r.id = x.id),
         (select string_agg(r.title, ', ' order by x.n) from unnest(v_new_ids) with ordinality x(id, n) join public.rubrics r on r.id = x.id))
    ) c(n, field, was, now)
   where c.was is distinct from c.now
   order by c.n;

  update public.documents
     set title = v_next.title, authors = v_next.authors, subject_matter = v_next.subject_matter,
         creative_commons_license = v_next.creative_commons_license,
         third_party_content_disclosure = v_next.third_party_content_disclosure,
         source_url = v_next.source_url, file_url = v_next.file_url, platform = v_next.platform,
         content_fingerprint = v_next.content_fingerprint, storage_path = v_next.storage_path, pages = v_next.pages
   where id = p_document_id;
  delete from public.document_rubrics dr
   where dr.document_id = p_document_id and dr.rubric_id <> all (v_new_ids);
  insert into public.document_rubrics (document_id, rubric_id, assigned_at)
  select p_document_id, n.id, now() + (n.k * interval '1 microsecond')
    from unnest(v_new_ids) with ordinality n(id, k)
   where n.id <> all (v_old_ids);

  return public.coordinator_envelope(v_user, v_college, p_document_id);
end;
$$;

-- ── Joining after sign-up ────────────────────────────────────
-- When a sign-in email is confirmed (at sign-up or later), a book submitted
-- for it moves to that account, and so does every assignment waiting for it,
-- unless the person already holds that rubric of that book (an old whole-book
-- assignment is split first, to compare by rubric). No one becomes both author
-- and reviewer of a book: the second stays as it is, for the college to correct. Never stops a sign-up: a failure here is logged and skipped, and
-- naming the author again, or assigning again, links it.

create or replace function public.coordinator_link_confirmed_email()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if new.email is null or new.email_confirmed_at is null
     or (tg_op = 'UPDATE' and old.email_confirmed_at is not null and old.email is not distinct from new.email)
     or not exists (select 1 from public.users u where u.id = new.id) then
    return null;
  end if;
  begin
    perform public.coordinator_lock_email(new.email);
    -- Lock the books first: whoever is being assigned one of them now is then seen below.
    perform 1 from public.documents d
      where d.author_email = lower(new.email)
         or d.id in (select a.document_id from public.document_assignments a
                      where a.reviewer_id is null and lower(a.invitee_email) = lower(new.email))
      order by d.id for update;
    update public.documents d
       set author_id = new.id, author_email = null
     where d.author_email = lower(new.email)
       and not public.coordinator_is_reviewing(d.id, new.id);
    perform public.coordinator_split_assignment(b.id)
       from public.document_assignments b
      where b.reviewer_id = new.id and b.rubric_id is null
        and exists (select 1 from public.document_assignments a
                     where a.document_id = b.document_id and a.reviewer_id is null and lower(a.invitee_email) = lower(new.email));
    update public.document_assignments a
       set reviewer_id = new.id
     where a.reviewer_id is null and lower(a.invitee_email) = lower(new.email)
       and not exists (select 1 from public.documents d where d.id = a.document_id and d.author_id = new.id)
       and not exists (select 1 from public.document_assignments b
                        where b.document_id = a.document_id and b.rubric_id = a.rubric_id and b.reviewer_id = new.id
                          and b.declined_at is null and b.removed_at is null and b.cancelled_at is null);
  exception when others then
    raise warning 'coordinator: could not link work to a new account: %', sqlerrm;
  end;
  return null;
end;
$$;

revoke execute on function public.coordinator_link_confirmed_email() from public, anon, authenticated;

-- Runs after on_auth_user_created (triggers run by name), which makes the profile.
drop trigger if exists on_auth_user_link_coordinator_work on auth.users;
create trigger on_auth_user_link_coordinator_work
  after insert or update of email, email_confirmed_at on auth.users
  for each row
  execute function public.coordinator_link_confirmed_email();

-- ── Who may call ─────────────────────────────────────────────

revoke execute on function public.coordinator_register_submission(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_update_submission(uuid, jsonb, jsonb) from public, anon, authenticated;

grant execute on function public.coordinator_register_submission(uuid, text, uuid) to authenticated;
grant execute on function public.coordinator_update_submission(uuid, jsonb, jsonb) to authenticated;
