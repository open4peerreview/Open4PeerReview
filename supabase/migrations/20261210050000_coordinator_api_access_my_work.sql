-- Coordinator dashboard: district access, and a reviewer's own work.
--
--   coordinator_grant_access(email, college)   grantAccess
--   coordinator_revoke_access(grant)           revokeAccess
--   coordinator_my_assignments()               listMyAssignments
--
-- Access: district accounts only, inside their district. Both return the
-- district overview. Granting sends no email yet (the API says so).
-- My assignments: the caller's current work, and only what their list shows
-- about each book.
--
-- Errors: message = the contract code; detail = text safe to show; hint = the field.
-- Tests: supabase/tests/database/coordinator_access.test.sql, coordinator_my_work.test.sql
-- Adds functions only. Safe to run more than once.

-- ── grantAccess ──────────────────────────────────────────────
-- To one college of the district, or (no college) the whole district. The
-- person is found by their sign-in email, which they must have confirmed; the
-- email on a profile can be edited by its owner, so it is not used. A
-- self-selected grant already counts as access.

create or replace function public.coordinator_grant_access(p_email text, p_institution_id uuid)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user     uuid := public.coordinator_caller();
  v_district uuid := public.coordinator_my_district(v_user);
  v_person   uuid;
  v_count    int;
  v_confirmed boolean;
begin
  if p_institution_id is not null and not exists (
    select 1 from public.institutions i where i.id = p_institution_id and i.district_id = v_district
  ) then
    raise exception 'FORBIDDEN' using detail = 'This college is not in your district.';
  end if;

  select count(*), (array_agg(a.id))[1], bool_and(a.email_confirmed_at is not null)
    into v_count, v_person, v_confirmed
    from auth.users a
    join public.users u on u.id = a.id
   where lower(a.email) = lower(btrim(p_email));
  if v_count = 0 then
    raise exception 'NOT_FOUND' using detail = 'No account uses this email. Ask them to sign up first.', hint = 'email';
  end if;
  if v_count > 1 then
    raise exception 'CONFLICT' using detail = 'More than one account uses this email.', hint = 'email';
  end if;
  if not v_confirmed then
    raise exception 'CONFLICT' using detail = 'This person has not confirmed their email yet.', hint = 'email';
  end if;

  begin
    insert into public.access_grants (user_id, institution_id, district_id, granted_by, self_selected)
    values (v_person, p_institution_id, case when p_institution_id is null then v_district end, v_user, false);
  exception when unique_violation then
    raise exception 'CONFLICT' using detail = 'This person already has this access.';
  end;

  return public.coordinator_district_overview();
end;
$$;

-- ── revokeAccess ─────────────────────────────────────────────
-- Takes effect at once. Not your own, and never the district's last account.

create or replace function public.coordinator_revoke_access(p_grant_id uuid)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user     uuid := public.coordinator_caller();
  v_district uuid := public.coordinator_my_district(v_user);
  v_grant    public.access_grants;
begin
  select * into v_grant from public.access_grants g where g.id = p_grant_id and g.revoked_at is null;
  if not found then
    raise exception 'NOT_FOUND' using detail = 'Access not found.';
  end if;
  if coalesce(v_grant.district_id, (select i.district_id from public.institutions i where i.id = v_grant.institution_id))
     is distinct from v_district then
    raise exception 'FORBIDDEN' using detail = 'This access is not in your district.';
  end if;

  -- Lock before deciding, always in the same order, so two removals at once
  -- can neither leave the district without an account nor wait on each other
  -- forever: the person's access to that college (saving a profile takes the
  -- same lock), then all the district's accounts by id, then the access itself.
  if v_grant.institution_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('access_grant:' || v_grant.user_id || ':' || v_grant.institution_id, 0));
  end if;
  perform 1 from public.access_grants g
   where g.district_id = v_district and g.revoked_at is null
   order by g.id
   for update;
  perform 1 from public.access_grants g where g.id = p_grant_id for update;

  -- Either may have changed while this waited.
  if not exists (select 1 from public.access_grants g
                  where g.user_id = v_user and g.district_id = v_district and g.revoked_at is null) then
    raise exception 'FORBIDDEN' using detail = 'Only a district account can do this.';
  end if;
  select * into v_grant from public.access_grants g where g.id = p_grant_id and g.revoked_at is null;
  if not found then
    raise exception 'NOT_FOUND' using detail = 'Access not found.';
  end if;

  if v_grant.district_id is not null and (
    select count(*) from public.access_grants g
     where g.district_id = v_grant.district_id and g.revoked_at is null) = 1 then
    raise exception 'CONFLICT' using detail = 'The last district account cannot be removed.';
  end if;
  if v_grant.user_id = v_user then
    raise exception 'CONFLICT' using detail = 'Ask another district account to remove yours.';
  end if;

  update public.access_grants set revoked_at = now(), revoked_by = v_user where id = p_grant_id;

  return public.coordinator_district_overview();
end;
$$;

-- ── listMyAssignments ────────────────────────────────────────
-- Work that has not ended, on books with a managing college. Pool work begun
-- without an assignment stays on the existing reviewer dashboard.

create or replace function public.coordinator_my_assignments()
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_user uuid := public.coordinator_caller();
  v_work jsonb;
begin
  select coalesce(jsonb_agg(a order by a ->> 'assignedAt', a ->> 'id'), '[]')
    into v_work
    from jsonb_array_elements(public.coordinator_assignments_json(array(
           select d.id from public.documents d
            where not d.is_draft and d.managing_institution_id is not null
              and exists (select 1 from public.document_assignments x
                           where x.document_id = d.id and x.reviewer_id = v_user)))) a
   where a -> 'reviewer' ->> 'userId' = v_user::text
     and a ->> 'state' not in ('declined', 'removed', 'cancelled')
     and exists (select 1 from public.document_assignments x where x.id = split_part(a ->> 'id', ':', 1)::uuid);

  return jsonb_build_object(
    'userId', v_user,
    'data', jsonb_build_object(
      'districts', '[]'::jsonb,
      'institutions', (
        select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'districtId', i.district_id) order by i.name), '[]')
          from public.institutions i
         where i.id in (select d.managing_institution_id from public.documents d
                         where d.id in (select (w ->> 'docId')::uuid from jsonb_array_elements(v_work) w))),
      'rubrics', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', r.id, 'title', r.title,
                 'criteria', (select count(*) from public.rubric_items ri where ri.rubric_id = r.id))
               order by r.title), '[]')
          from public.rubrics r
         where r.id in (select (w ->> 'rubricId')::uuid from jsonb_array_elements(v_work) w)),
      'users', public.coordinator_users_json(array[v_user]),
      'docs', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', d.id, 'title', d.title, 'managingId', d.managing_institution_id,
                 'pages', public.coordinator_pages(d.platform, coalesce(d.source_url, d.file_url), d.pages),
                 'rubricIds', (select coalesce(jsonb_agg(dr.rubric_id order by dr.assigned_at, dr.rubric_id), '[]')
                                 from public.document_rubrics dr where dr.document_id = d.id),
                 'closedAt', public.coordinator_iso(d.cycle_closed_at))
               order by d.created_at, d.id), '[]')
          from public.documents d
         where d.id in (select (w ->> 'docId')::uuid from jsonb_array_elements(v_work) w)),
      'assignments', v_work,
      'grants', '[]'::jsonb, 'drafts', '[]'::jsonb, 'training', '[]'::jsonb,
      'asks', '[]'::jsonb, 'events', '[]'::jsonb));
end;
$$;

-- ── Who may call ─────────────────────────────────────────────

revoke execute on function public.coordinator_grant_access(text, uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_revoke_access(uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_my_assignments() from public, anon, authenticated;

grant execute on function public.coordinator_grant_access(text, uuid) to authenticated;
grant execute on function public.coordinator_revoke_access(uuid) to authenticated;
grant execute on function public.coordinator_my_assignments() to authenticated;
