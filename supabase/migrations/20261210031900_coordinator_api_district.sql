-- Coordinator dashboard: the district overview.
--
--   coordinator_district_overview()  getDistrictOverview
--
-- For a district account only. Returns every college of the district
-- (coordinator_colleges_data) plus the active access of everyone in it, so
-- lib/coordinator/views.ts can count books per tab and overdue work, and list
-- the coordinators and district accounts.
--
-- Errors: message = the contract code; detail = text safe to show.
-- Test: supabase/tests/database/coordinator_district.test.sql
-- Adds functions only. Safe to run more than once.

-- The caller's district: their first active district grant. The views pick
-- the same one (myDistrict).
create or replace function public.coordinator_my_district(p_user_id uuid)
  returns uuid
  language plpgsql
  stable
  set search_path = ''
as $$
declare
  v_district uuid;
begin
  select g.district_id into v_district
    from public.access_grants g
   where g.user_id = p_user_id and g.revoked_at is null and g.district_id is not null
   order by g.granted_at, g.id
   limit 1;
  if v_district is null then
    raise exception 'FORBIDDEN' using detail = 'Only a district account can do this.';
  end if;
  return v_district;
end;
$$;

revoke execute on function public.coordinator_my_district(uuid) from public, anon, authenticated;

create or replace function public.coordinator_district_overview()
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_user     uuid := public.coordinator_caller();
  v_district uuid := public.coordinator_my_district(v_user);
  v_colleges uuid[];
  v_data     jsonb;
  v_grants   jsonb;
begin
  v_colleges := array(select i.id from public.institutions i where i.district_id = v_district);
  v_data := public.coordinator_colleges_data(v_user, v_colleges);

  -- Everyone's active access to the district or one of its colleges.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'userId', g.user_id, 'institutionId', g.institution_id, 'districtId', g.district_id,
           'grantedAt', public.coordinator_iso(g.granted_at), 'grantedById', g.granted_by, 'revokedAt', null::text)
         order by g.granted_at, g.id), '[]')
    into v_grants
    from public.access_grants g
   where g.revoked_at is null
     and (g.district_id = v_district or g.institution_id = any (v_colleges));

  return jsonb_build_object(
    'userId', v_user,
    'districtId', v_district,
    'data', v_data || jsonb_build_object(
      'drafts', '[]'::jsonb,
      'grants', v_grants,
      'users', public.coordinator_users_json(array(
        select (u ->> 'id')::uuid from jsonb_array_elements(v_data -> 'users') u
        union select (g ->> 'userId')::uuid from jsonb_array_elements(v_grants) g
        union select (g ->> 'grantedById')::uuid from jsonb_array_elements(v_grants) g
               where g ->> 'grantedById' is not null))));
end;
$$;

revoke execute on function public.coordinator_district_overview() from public, anon, authenticated;
grant execute on function public.coordinator_district_overview() to authenticated;
