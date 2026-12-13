-- Coordinator dashboard, step 2: the first two API functions.
--
--   coordinator_dashboard_snapshot(college)  getDashboard
--   coordinator_accept_submission(book)      acceptSubmission
--
-- Clients still cannot read or write the coordinator tables. These functions
-- run as their owner, check access_grants for the caller first, and return or
-- change only what the contract allows. lib/coordinator/real/ calls them, and
-- builds the contract's shapes with lib/coordinator/views.ts, as the sample
-- data does.
--
-- Errors: message = the contract code (NOT_AUTHENTICATED, FORBIDDEN,
-- NOT_FOUND, CONFLICT); detail = text safe to show.
--
-- Test: supabase/tests/database/coordinator_dashboard.test.sql
-- Adds functions only. Safe to run more than once.

-- ── Helpers (not callable by clients) ────────────────────────

-- A timestamp as the contract writes it: UTC, milliseconds, Z.
create or replace function public.coordinator_iso(t timestamptz)
  returns text
  language sql
  stable
  set search_path = ''
as $$
  select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$$;

-- True when the person has an active grant for the college, or for its district.
create or replace function public.coordinator_can_manage(p_user_id uuid, p_institution_id uuid)
  returns boolean
  language sql
  stable
  set search_path = ''
as $$
  select exists (
    select 1
      from public.access_grants g
      join public.institutions i on i.id = p_institution_id
     where g.user_id = p_user_id
       and g.revoked_at is null
       and (g.institution_id = i.id or g.district_id = i.district_id)
  );
$$;

-- Book.pages: the main link, then every extra page, each once. Empty when the
-- book has no extra pages (PDF, single page), and always for OLI Torus, which
-- is assigned whole: its pages are the extension's screenshots. Old rows store
-- plain strings; entries without a usable link are skipped.
create or replace function public.coordinator_pages(p_platform text, p_main text, p_pages jsonb)
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
  with extra as (
    select min(e.n) as n, u.url
      from jsonb_array_elements(case when jsonb_typeof(p_pages) = 'array' then p_pages else '[]' end)
           with ordinality as e(v, n)
     cross join lateral (
       select case jsonb_typeof(e.v)
                when 'string' then e.v #>> '{}'
                when 'object' then case when jsonb_typeof(e.v -> 'url') = 'string' then e.v ->> 'url' end
              end as url
     ) u
     where nullif(btrim(u.url), '') is not null
       and u.url is distinct from p_main
     group by u.url
  ), all_pages as (
    select 0::bigint as n, p_main as url where p_main is not null and exists (select 1 from extra)
    union all
    select n, url from extra
  )
  select coalesce(jsonb_agg(jsonb_build_object('url', url, 'title', null::text) order by n), '[]')
    from all_pages
   where coalesce(p_platform, '') <> 'OLI Torus';
$$;

-- The assignments of some books in the shape of ModelAssignment, one per
-- assignment and rubric. Includes progress numbers and notes: callers outside
-- the managing college must project it down.
create or replace function public.coordinator_assignments_json(p_doc_ids uuid[])
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
with
docs as (
  select d.id from public.documents d where d.id = any (p_doc_ids)
),
-- Every assignment, plus work begun without one: the old review console
-- opens any book it is linked to. Such work is shown under an id made from the
-- book and the reviewer.
src as (
  select a.id, a.document_id, a.reviewer_id, a.rubric_id, a.page_scope, a.due_at, a.accepted_at,
         a.removed_at, a.cancelled_at, a.declined_at, a.decline_note, a.credit_institution_id, a.paid_by,
         a.home_approval_confirmed_at, a.home_approval_confirmed_by, a.invitee_name, a.invitee_email, a.created_at,
         false as unassigned
    from public.document_assignments a
    join docs d on d.id = a.document_id
  union all
  select md5(rv.document_id::text || ':' || rv.reviewer_id::text)::uuid, rv.document_id, rv.reviewer_id, null::uuid,
         null::text[], null::date, min(rv.created_at), null::timestamptz, null::timestamptz, null::timestamptz,
         null::text, u.institution_id, null::text, null::timestamptz, null::uuid, null::text, null::text,
         min(rv.created_at), true
    from public.reviews rv
    join docs d on d.id = rv.document_id
    join public.users u on u.id = rv.reviewer_id
   where not exists (select 1 from public.document_assignments a
                      where a.document_id = rv.document_id and a.reviewer_id = rv.reviewer_id
                        and (a.rubric_id is null or a.rubric_id = rv.rubric_id))
   group by rv.document_id, rv.reviewer_id, u.institution_id
),
-- One row per assignment and rubric. A row made before step 3 has no rubric:
-- it covers each rubric the reviewer has a review for, or, before any review
-- exists, every rubric of the book.
asg as (
  select a.*, r.rubric, a.rubric_id is null as legacy
    from src a
    cross join lateral (
      select a.rubric_id as rubric
       where a.rubric_id is not null
      union
      select rv.rubric_id
        from public.reviews rv
       where a.rubric_id is null
         and rv.document_id = a.document_id and rv.reviewer_id = a.reviewer_id
         and not (a.unassigned and exists (
               select 1 from public.document_assignments b
                where b.document_id = rv.document_id and b.reviewer_id = rv.reviewer_id and b.rubric_id = rv.rubric_id))
      union
      select dr.rubric_id
        from public.document_rubrics dr
       where a.rubric_id is null
         and dr.document_id = a.document_id
         and not exists (select 1 from public.reviews rv
                          where rv.document_id = a.document_id and rv.reviewer_id = a.reviewer_id)
    ) r
),
-- What the reviewer has done on that rubric. Old work can sit on another
-- rubric's review row, so scores, comments and annotations are counted by
-- their criterion's rubric, across all of the reviewer's rows for the book.
facts as (
  select x.*,
         rv.id as review_id, rv.status as review_status, rv.coordinator_approval, rv.coordinator_note,
         rv.coordinator_decided_at, rv.started_at, rv.submitted_at as review_submitted_at,
         old_decline.note as old_decline_note, old_decline.created_at as old_declined_at,
         (select max(s.submitted_at)
            from public.review_rubric_submissions s
            join public.reviews r2 on r2.id = s.review_id
           where r2.document_id = x.document_id and r2.reviewer_id = x.reviewer_id
             and s.rubric_id = x.rubric) as rubric_submitted_at,
         coalesce(sc.rated, 0) as rated, coalesce(sc.dnm, 0) as dnm, coalesce(sc.exm, 0) as exm,
         coalesce(sc.exc, 0) as exc, coalesce(sc.old_comments, 0) as old_comments,
         cm.n as comments, an.n as annotations,
         (nullif(btrim(rv.notes), '') is not null)::int as notes,
         greatest(sc.last, cm.last, an.last, rv.updated_at) as last_activity,
         (select count(*) from public.rubric_items ri where ri.rubric_id = x.rubric)::int as total,
         -- The old screen returned reviews without recording it: count that once.
         greatest(
           (select count(*) from public.coordinator_events e
             where e.assignment_id = x.id and e.type = 'review_returned'
               and (e.rubric_id = x.rubric or e.rubric_id is null))::int,
           coalesce(rv.coordinator_approval = 'changes_requested', false)::int) as returns
    from asg x
    left join public.reviews rv
      on rv.document_id = x.document_id and rv.reviewer_id = x.reviewer_id and rv.rubric_id = x.rubric
    -- The old decline is for the whole book: work assigned after it is new.
    left join public.review_declines old_decline
      on old_decline.document_id = x.document_id and old_decline.reviewer_id = x.reviewer_id
     and old_decline.created_at >= x.created_at
    -- A criterion saved on two rows counts once, as last saved, and not if that
    -- save is empty. One criterion can hold several levels.
    left join lateral (
      select count(*)::int as rated,
             sum(lv.dnm)::int as dnm, sum(lv.exm)::int as exm, sum(lv.exc)::int as exc,
             (count(*) filter (where nullif(btrim(s.comment), '') is not null))::int as old_comments,
             max(s.updated_at) as last
        from (
          select distinct on (s.rubric_item_id) s.*
            from public.review_scores s
            join public.reviews r2 on r2.id = s.review_id
            join public.rubric_items ri on ri.id = s.rubric_item_id
           where r2.document_id = x.document_id and r2.reviewer_id = x.reviewer_id
             and ri.rubric_id = x.rubric
           order by s.rubric_item_id, s.updated_at desc, s.id
        ) s
        cross join lateral (
          select count(*) filter (where v = 'does_not_meet') as dnm,
                 count(*) filter (where v = 'exemplifies') as exm,
                 count(*) filter (where v = 'exceeds') as exc
            from unnest(case when cardinality(s.criterion_scores) > 0 then s.criterion_scores
                             else array[s.score] end) as v
        ) lv
       where cardinality(s.criterion_scores) > 0 or s.score is not null
    ) sc on true
    left join lateral (
      select count(*)::int as n, max(c.created_at) as last
        from public.score_comments c
        join public.reviews r2 on r2.id = c.review_id
        join public.rubric_items ri on ri.id = c.rubric_item_id
       where r2.document_id = x.document_id and r2.reviewer_id = x.reviewer_id
         and ri.rubric_id = x.rubric
    ) cm on true
    -- An annotation without a criterion counts for its review row's rubric.
    left join lateral (
      select count(*)::int as n, max(n.updated_at) as last
        from public.annotations n
        join public.reviews r2 on r2.id = n.review_id
        left join public.rubric_items ri on ri.id = n.rubric_item_id
       where r2.document_id = x.document_id and r2.reviewer_id = x.reviewer_id
         and coalesce(ri.rubric_id, r2.rubric_id) = x.rubric
    ) an on true
),
derived as (
  select f.*,
         coalesce(f.rubric_submitted_at,
                  case when f.review_status = 'submitted' then f.review_submitted_at end) as submitted,
         f.rated + f.comments + f.old_comments + f.notes + f.annotations > 0 as has_work
    from facts f
),
-- Old work can lack an acceptance record: work done counts as accepted.
accepted as (
  select d.*,
         d.accepted_at is not null or d.has_work or d.submitted is not null
           or coalesce(d.review_status = 'submitted', false)
           or coalesce(d.coordinator_approval in ('approved', 'changes_requested'), false) as accepted
    from derived d
),
staged as (
  select a.*,
         case
           when a.cancelled_at is not null then 'cancelled'
           when a.removed_at is not null then 'removed'
           when a.declined_at is not null or a.old_declined_at is not null then 'declined'
           when not a.accepted then 'awaiting_acceptance'
           when a.coordinator_approval = 'approved' then 'released'
           -- Returning withdraws the rubric's submission. The console resets the
           -- approval only when the reviewer's last rubric goes in, so a newer
           -- submission means the returned rubric was submitted again.
           when a.coordinator_approval = 'changes_requested'
                and (a.submitted is null or a.submitted <= a.coordinator_decided_at) then 'returned'
           when a.submitted is not null or a.review_status = 'submitted' then 'submitted'
           when a.has_work then 'in_progress'
           else 'not_started'
         end as state
    from accepted a
)
select coalesce(jsonb_agg(jsonb_build_object(
             'id', case when s.legacy then s.id::text || ':' || s.rubric::text else s.id::text end,
             'docId', s.document_id, 'rubricId', s.rubric,
             'pages', to_jsonb(s.page_scope), 'dueAt', to_char(s.due_at, 'YYYY-MM-DD'),
             'reviewer', jsonb_build_object(
               'userId', s.reviewer_id,
               'name', coalesce(u.display_name, s.invitee_name, u.email, s.invitee_email),
               'email', coalesce(u.email, s.invitee_email),
               'institutionId', case when s.reviewer_id is null then s.credit_institution_id else u.institution_id end),
             'creditId', s.credit_institution_id,
             'compensation', case when s.paid_by is null then null else jsonb_build_object(
               'paidBy', s.paid_by,
               'homeApproval', case when s.home_approval_confirmed_at is null then null else jsonb_build_object(
                 'confirmedAt', public.coordinator_iso(s.home_approval_confirmed_at),
                 'confirmedByName', coalesce(cu.display_name, cu.email, '')) end) end,
             'state', s.state,
             'assignedAt', public.coordinator_iso(s.created_at),
             'acceptedAt', public.coordinator_iso(s.accepted_at),
             'startedAt', public.coordinator_iso(s.started_at),
             'submittedAt', public.coordinator_iso(s.submitted),
             'releasedAt', case when s.state = 'released' then public.coordinator_iso(s.coordinator_decided_at) end,
             'endedAt', public.coordinator_iso(case s.state
               when 'cancelled' then s.cancelled_at
               when 'removed' then s.removed_at
               when 'declined' then coalesce(s.declined_at, s.old_declined_at) end),
             'declineNote', case when s.state = 'declined' then coalesce(s.decline_note, s.old_decline_note) end,
             'returnCount', s.returns,
             'returnNote', case when s.state = 'returned' then s.coordinator_note end,
             'reviewId', s.review_id,
             -- Numbers only, from acceptance on. Kept after the work ends.
             'progress', case when s.accepted then jsonb_build_object(
               'criteriaRated', s.rated, 'criteriaTotal', s.total,
               'commentCount', s.comments + s.old_comments + s.notes,
               'annotationCount', s.annotations,
               'ratingSpread', jsonb_build_object('doesNotMeet', s.dnm, 'exemplifies', s.exm, 'exceeds', s.exc),
               'lastActivityAt', public.coordinator_iso(s.last_activity)) end)
           order by s.created_at, s.id, s.rubric), '[]')
      from staged s
      left join public.users u on u.id = s.reviewer_id
      left join public.users cu on cu.id = s.home_approval_confirmed_by
     -- The old accept makes a review for every rubric of the book: for someone
     -- assigned only some of them, an empty one is not work.
     where not (s.unassigned and s.state = 'not_started' and exists (
             select 1 from public.document_assignments b
              where b.document_id = s.document_id and b.reviewer_id = s.reviewer_id));
$$;

-- People in the shape of ModelUser. Specializations keep only preset rubric
-- ids; the profile stores whatever onboarding sent.
create or replace function public.coordinator_users_json(p_ids uuid[])
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', u.id, 'name', coalesce(u.display_name, u.email), 'email', u.email,
           'institutionId', u.institution_id, 'roles', to_jsonb(u.roles),
           'reviewerType', case when u.reviewer_type in ('academic_peer', 'industry_expert') then u.reviewer_type end,
           'discipline', nullif(btrim(u.primary_discipline), ''),
           'expertise', to_jsonb(coalesce(u.expertise_tags, '{}')),
           'specializations', (select coalesce(jsonb_agg(r.id order by r.title, r.id), '[]')
                                 from public.rubrics r
                                where r.is_preset and r.id::text = any (u.rubric_specializations)))
         order by u.email), '[]')
    from public.users u
   where u.id = any (p_ids);
$$;

-- Training records in the shape of ModelTraining.
create or replace function public.coordinator_training_json(p_ids uuid[])
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'reviewerId', t.user_id, 'rubricId', t.rubric_id, 'completedOn', to_char(t.completed_on, 'YYYY-MM-DD'))
         order by t.user_id, t.rubric_id nulls first), '[]')
    from public.reviewer_training t
   where t.user_id = any (p_ids);
$$;

-- The signed-in caller, who must have a profile.
create or replace function public.coordinator_caller()
  returns uuid
  language plpgsql
  stable
  set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null or not exists (select 1 from public.users where id = v_user) then
    raise exception 'NOT_AUTHENTICATED' using detail = 'Please sign in.';
  end if;
  return v_user;
end;
$$;

-- The college a read is for. Without one: the caller's own if they can manage
-- it, otherwise the first they can manage, by name.
create or replace function public.coordinator_college(p_user_id uuid, p_institution_id uuid)
  returns uuid
  language plpgsql
  stable
  set search_path = ''
as $$
declare
  v_college uuid;
begin
  select i.id into v_college
    from public.institutions i
   where public.coordinator_can_manage(p_user_id, i.id)
   order by i.id = (select u.institution_id from public.users u where u.id = p_user_id) desc nulls last, i.name, i.id
   limit 1;

  if v_college is null then
    raise exception 'FORBIDDEN' using detail = 'You do not have coordinator access.';
  end if;

  if p_institution_id is not null then
    if not public.coordinator_can_manage(p_user_id, p_institution_id) then
      raise exception 'FORBIDDEN' using detail = 'You do not have access to this college.';
    end if;
    v_college := p_institution_id;
  end if;

  return v_college;
end;
$$;

-- Some colleges' data in the shape of ModelData (lib/coordinator/model.ts).
-- Only contract fields: never review text, notes, comments or annotation text,
-- and a review's id only once it is submitted.
create or replace function public.coordinator_colleges_data(p_user_id uuid, p_institution_ids uuid[])
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
with
docs as (
  select d.*
    from public.documents d
   where d.managing_institution_id = any (p_institution_ids)
     and not d.is_draft
),
people as (
  select p_user_id as id
  union select author_id from docs
  union select submitted_by from docs where submitted_by is not null
  union select u.id from public.users u
         where u.institution_id = any (p_institution_ids) and 'reviewer' = any (u.roles)
),
trained as (
  select id from people
  union select a.reviewer_id from public.document_assignments a
         where a.document_id in (select id from docs) and a.reviewer_id is not null
)
select jsonb_build_object(
  'districts', (
    select coalesce(jsonb_agg(jsonb_build_object('id', ds.id, 'name', ds.name) order by ds.name), '[]')
      from public.districts ds
     where ds.id in (select g.district_id from public.access_grants g
                      where g.user_id = p_user_id and g.revoked_at is null)),
  'institutions', (
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'districtId', i.district_id) order by i.name), '[]')
      from public.institutions i),
  'rubrics', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', r.id, 'title', r.title,
             'criteria', (select count(*) from public.rubric_items ri where ri.rubric_id = r.id))
           order by r.title), '[]')
      from public.rubrics r
     where r.is_preset
        or r.id in (select dr.rubric_id from public.document_rubrics dr
                     join public.documents d on d.id = dr.document_id
                    where d.id in (select id from docs) or (d.is_draft and d.author_id = p_user_id))),
  'users', public.coordinator_users_json(array(select id from people)),
  'docs', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', d.id, 'title', d.title, 'platform', coalesce(d.platform, ''),
             'fileType', case d.file_type when 'pdf' then 'pdf' when 'html' then 'html' end,
             'authors', d.authors, 'subjectMatter', d.subject_matter,
             'disclosure', d.third_party_content_disclosure, 'sourceUrl', d.source_url,
             'license', d.creative_commons_license::text,
             'pages', public.coordinator_pages(d.platform, coalesce(d.source_url, d.file_url), d.pages),
             'rubricIds', (select coalesce(jsonb_agg(dr.rubric_id order by dr.assigned_at, dr.rubric_id), '[]')
                             from public.document_rubrics dr where dr.document_id = d.id),
             'publicReview', coalesce(d.public_review, false),
             'published', coalesce(d.report_status = 'published', false),
             'authorId', d.author_id, 'authorEmail', d.author_email,
             'submittedById', coalesce(d.submitted_by, d.author_id),
             'managingId', d.managing_institution_id,
             'submittedAt', public.coordinator_iso(d.created_at),
             'acceptedAt', public.coordinator_iso(d.coordinator_released_at),
             'closedAt', public.coordinator_iso(d.cycle_closed_at))
           order by d.created_at desc, d.id), '[]')
      from docs d),
  'assignments', (
    select coalesce(jsonb_agg(case when a ->> 'state' in ('submitted', 'released') then a
                                   else a || '{"reviewId": null}' end), '[]')
      from jsonb_array_elements(public.coordinator_assignments_json(array(select id from docs))) a),
  'grants', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', g.id, 'userId', g.user_id, 'institutionId', g.institution_id, 'districtId', g.district_id,
             'grantedAt', public.coordinator_iso(g.granted_at), 'grantedById', g.granted_by, 'revokedAt', null::text)
           order by g.granted_at, g.id), '[]')
      from public.access_grants g
     where g.user_id = p_user_id and g.revoked_at is null),
  'drafts', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', d.id, 'ownerId', d.author_id, 'title', d.title, 'platform', coalesce(d.platform, ''),
             'rubricIds', (select coalesce(jsonb_agg(dr.rubric_id order by dr.assigned_at, dr.rubric_id), '[]')
                             from public.document_rubrics dr where dr.document_id = d.id),
             'savedAt', public.coordinator_iso(d.created_at))
           order by d.created_at desc, d.id), '[]')
      from public.documents d
     where d.is_draft and d.author_id = p_user_id),
  'training', public.coordinator_training_json(array(select id from trained)),
  'asks', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'docId', e.document_id, 'rubricId', e.rubric_id,
             'pages', e.details -> 'pages', 'dueAt', e.details -> 'dueAt',
             'askedAt', public.coordinator_iso(e.at))
           order by e.at, e.id), '[]')
      from public.coordinator_events e
     where e.type = 'availability_asked' and e.document_id in (select id from docs)),
  'events', '[]'::jsonb
);
$$;

-- One college's data.
create or replace function public.coordinator_snapshot_data(p_user_id uuid, p_institution_id uuid)
  returns jsonb
  language sql
  stable
  set search_path = ''
as $$
  select public.coordinator_colleges_data(p_user_id, array[p_institution_id]);
$$;

revoke execute on function public.coordinator_iso(timestamptz) from public, anon, authenticated;
revoke execute on function public.coordinator_can_manage(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_pages(text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.coordinator_snapshot_data(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.coordinator_colleges_data(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.coordinator_assignments_json(uuid[]) from public, anon, authenticated;
revoke execute on function public.coordinator_users_json(uuid[]) from public, anon, authenticated;
revoke execute on function public.coordinator_training_json(uuid[]) from public, anon, authenticated;
revoke execute on function public.coordinator_caller() from public, anon, authenticated;
revoke execute on function public.coordinator_college(uuid, uuid) from public, anon, authenticated;

-- ── getDashboard ─────────────────────────────────────────────

create or replace function public.coordinator_dashboard_snapshot(p_institution_id uuid default null)
  returns jsonb
  language plpgsql
  stable
  security definer
  set search_path = ''
as $$
declare
  v_user    uuid := public.coordinator_caller();
  v_college uuid := public.coordinator_college(v_user, p_institution_id);
begin
  return jsonb_build_object(
    'userId', v_user,
    'institutionId', v_college,
    'data', public.coordinator_snapshot_data(v_user, v_college));
end;
$$;

revoke execute on function public.coordinator_dashboard_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.coordinator_dashboard_snapshot(uuid) to authenticated;

-- ── acceptSubmission ─────────────────────────────────────────
-- Once only, and not on a closed cycle. Sets the acceptance, records it, and
-- returns the college's data, all in one transaction, so a slow re-read can
-- never report a failure for an acceptance that was saved.

create or replace function public.coordinator_accept_submission(p_document_id uuid)
  returns jsonb
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  v_user uuid := public.coordinator_caller();
  v_doc  public.documents%rowtype;
begin

  select * into v_doc
    from public.documents
   where id = p_document_id and not is_draft
     for update;

  if not found then
    raise exception 'NOT_FOUND' using detail = 'Book not found.';
  end if;
  if v_doc.managing_institution_id is null
     or not public.coordinator_can_manage(v_user, v_doc.managing_institution_id) then
    raise exception 'FORBIDDEN' using detail = 'Another college manages this book.';
  end if;
  if v_doc.cycle_closed_at is not null then
    raise exception 'CONFLICT' using detail = 'This cycle is closed.';
  end if;
  if v_doc.coordinator_released_at is not null then
    raise exception 'CONFLICT' using detail = 'This submission is already accepted.';
  end if;

  update public.documents
     set coordinator_released_at = now()
   where id = p_document_id;

  insert into public.coordinator_events (document_id, actor_id, type)
  values (p_document_id, v_user, 'submission_accepted');

  return jsonb_build_object(
    'userId', v_user,
    'institutionId', v_doc.managing_institution_id,
    'data', public.coordinator_snapshot_data(v_user, v_doc.managing_institution_id));
end;
$$;

revoke execute on function public.coordinator_accept_submission(uuid) from public, anon, authenticated;
grant execute on function public.coordinator_accept_submission(uuid) to authenticated;
