-- Coordinator dashboard, schema step 1 of 3: add only.
--
-- Adds the tables and columns the coordinator API needs, fills them from
-- existing data, and keeps them in step with what the app writes today.
-- Nothing is removed, renamed or re-keyed, and no existing access rule
-- changes, so the code running now keeps working unchanged.
--   Step 2 (later): the coordinator API reads and writes these.
--   Step 3 (later): switch access checks to access_grants, change the
--   document_assignments unique key, retire the old columns.
--
-- Plan: Coordinator Dashboard Planning/12_Blueprint_v0.5.md, section 6.
-- Test: supabase/tests/database/coordinator_schema.test.sql
-- Safe to run more than once.

set local lock_timeout = '5s';

-- ── Districts and colleges ───────────────────────────────────

create table if not exists public.districts (
  id         uuid        primary key default gen_random_uuid(),
  name       text        not null unique,
  created_at timestamptz not null default now()
);

alter table public.institutions
  add column if not exists district_id uuid references public.districts (id);

-- Today any signed-in user can add a college. Only the team places one in a
-- district, since a district account manages every college in it.
create or replace function public.guard_institutions_district()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'supabase_admin', 'service_role') then
    if tg_op = 'INSERT' then
      new.district_id := null;
    elsif new.district_id is distinct from old.district_id then
      raise exception 'Only the project team can change a college''s district.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_institutions_district() from public, anon, authenticated;

create or replace trigger trg_guard_institutions_district
  before insert or update on public.institutions
  for each row
  execute function public.guard_institutions_district();

-- users.institution (free text) stays what the app writes. institution_id is
-- derived from it on every save, so it can never point somewhere else.
alter table public.users
  add column if not exists institution_id uuid references public.institutions (id);

create or replace function public.set_users_institution_id()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  new.institution_id := (
    select i.id from public.institutions i
    where i.name = new.institution
       or lower(btrim(i.name)) = lower(btrim(new.institution))
    order by (i.name = new.institution) desc
    limit 1
  );
  return new;
end;
$$;

revoke execute on function public.set_users_institution_id() from public, anon, authenticated;

create or replace trigger trg_set_users_institution_id
  before insert or update of institution, institution_id on public.users
  for each row
  execute function public.set_users_institution_id();

-- ── Access grants ────────────────────────────────────────────
-- Who coordinates which college, or which district. Clients cannot read or
-- write this table; the coordinator API reads it on the server.
-- self_selected = created because the person ticked Coordinator. Until the
-- client decides how coordinators are approved, ticking the box keeps a
-- self-selected grant for the person's college, which matches today's access.

create table if not exists public.access_grants (
  id             uuid        primary key default gen_random_uuid(),
  user_id        uuid        not null references public.users (id) on delete cascade,
  institution_id uuid        references public.institutions (id),
  district_id    uuid        references public.districts (id),
  self_selected  boolean     not null default false,
  granted_by     uuid        references public.users (id) on delete set null,
  granted_at     timestamptz not null default now(),
  -- No foreign key: who revoked is kept even after that account is deleted,
  -- since a revoke by someone else is final (see sync_self_selected_grant).
  revoked_by     uuid,
  revoked_at     timestamptz,
  constraint access_grants_one_scope check (num_nonnulls(institution_id, district_id) = 1)
);

create unique index if not exists access_grants_active_institution
  on public.access_grants (user_id, institution_id)
  where revoked_at is null and institution_id is not null;

create unique index if not exists access_grants_active_district
  on public.access_grants (user_id, district_id)
  where revoked_at is null and district_id is not null;

create or replace function public.sync_self_selected_grant()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  wants_grant boolean := 'coordinator' = any (new.roles) and new.institution_id is not null;
begin
  -- A revoke of this college's access waits for, or is seen by, this save.
  if wants_grant then
    perform pg_advisory_xact_lock(hashtextextended('access_grant:' || new.id || ':' || new.institution_id, 0));
  end if;

  update public.access_grants
     set revoked_at = now()
   where user_id = new.id
     and self_selected
     and revoked_at is null
     and (not wants_grant or institution_id is distinct from new.institution_id);

  -- Someone else revoking it (revoked_by set) is final: saving the profile
  -- again does not bring it back.
  if wants_grant and not exists (
    select 1 from public.access_grants g
     where g.user_id = new.id and g.institution_id = new.institution_id and g.revoked_by is not null
  ) then
    insert into public.access_grants (user_id, institution_id, self_selected)
    values (new.id, new.institution_id, true)
    on conflict (user_id, institution_id)
      where revoked_at is null and institution_id is not null
      do nothing;
  end if;
  return null;
end;
$$;

revoke execute on function public.sync_self_selected_grant() from public, anon, authenticated;

create or replace trigger trg_sync_self_selected_grant
  after insert or update of roles, institution, institution_id on public.users
  for each row
  execute function public.sync_self_selected_grant();

-- ── documents ────────────────────────────────────────────────

alter table public.documents
  add column if not exists managing_institution_id uuid references public.institutions (id),
  add column if not exists submitted_by            uuid references public.users (id) on delete set null,
  add column if not exists author_name             text,
  add column if not exists author_email            text,
  add column if not exists cycle_closed_at         timestamptz;

create index if not exists documents_managing_institution_id
  on public.documents (managing_institution_id);

-- Only the team and the coordinator API (service role, database functions)
-- set who manages, submitted or closed a book, and whose email it waits for
-- (author_email: a new account with that email gets the book; empty once the
-- author has joined). A client's insert gets them
-- empty, and its update cannot change them.
create or replace function public.guard_documents_managed_columns()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.managing_institution_id := null;
    new.submitted_by := null;
    new.author_email := null;
    new.cycle_closed_at := null;
  elsif new.managing_institution_id is distinct from old.managing_institution_id
     or new.submitted_by is distinct from old.submitted_by
     or new.author_email is distinct from old.author_email
     or new.cycle_closed_at is distinct from old.cycle_closed_at then
    raise exception 'Only the coordinator can change who manages, submitted, wrote or closed a book.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_documents_managed_columns() from public, anon, authenticated;

create or replace trigger trg_guard_documents_managed_columns
  before insert or update on public.documents
  for each row
  execute function public.guard_documents_managed_columns();

-- A book the author sends to their college ('organization', as the old
-- coordinator page reads it) is managed by the author's college; any other
-- book by no one. Set when the book is created, and again when the author
-- submits a draft that has no review work yet, since they may have joined a
-- college or changed the pool since saving it. A book with work keeps its
-- college. Runs after the guard (triggers run by name), as the owner, so it
-- sees all the work on the book.
create or replace function public.set_documents_managing_college()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
declare
  authors_college uuid := case when 'organization' = any (coalesce(new.submission_scope, '{}')) then (
    select u.institution_id from public.users u where u.id = new.author_id) end;
begin
  if tg_op = 'INSERT' then
    if new.managing_institution_id is null then
      new.managing_institution_id := authors_college;
    end if;
  elsif old.is_draft and not new.is_draft and new.submitted_by is null
    and not exists (select 1 from public.document_assignments a where a.document_id = new.id)
    and not exists (select 1 from public.reviews rv where rv.document_id = new.id) then
    new.managing_institution_id := authors_college;
  end if;
  return new;
end;
$$;

revoke execute on function public.set_documents_managing_college() from public, anon, authenticated;

create or replace trigger trg_set_documents_managing_college
  before insert or update on public.documents
  for each row
  execute function public.set_documents_managing_college();

-- ── document_assignments ─────────────────────────────────────
-- rubric_id stays null on rows made before step 3; they cover every rubric
-- the reviewer has a review for.

alter table public.document_assignments
  alter column reviewer_id drop not null,
  add column if not exists rubric_id                  uuid references public.rubrics (id),
  add column if not exists page_scope                 text[],
  add column if not exists due_at                     date,
  add column if not exists accepted_at                timestamptz,
  add column if not exists removed_at                 timestamptz,
  add column if not exists cancelled_at               timestamptz,
  add column if not exists credit_institution_id      uuid references public.institutions (id),
  add column if not exists paid_by                    text,
  add column if not exists home_approval_confirmed_at timestamptz,
  add column if not exists home_approval_confirmed_by uuid references public.users (id) on delete set null,
  add column if not exists invitee_name               text,
  add column if not exists invitee_email              text;

alter table public.document_assignments
  drop constraint if exists document_assignments_reviewer_or_invitee,
  add constraint document_assignments_reviewer_or_invitee
    check (reviewer_id is not null or invitee_email is not null),
  drop constraint if exists document_assignments_paid_by,
  add constraint document_assignments_paid_by
    check (paid_by in ('home_institution', 'managing_institution', 'unpaid')),
  drop constraint if exists document_assignments_home_approval,
  add constraint document_assignments_home_approval
    check (paid_by is distinct from 'home_institution' or home_approval_confirmed_at is not null);

-- Today any coordinator can write any college's assignments. The new columns
-- decide pay, credit and state, so only the coordinator API and the team set
-- them; a client's insert gets them empty, and its update cannot change them.
-- A client cannot move an assignment to another book or reviewer, or delete
-- one (the current code does neither); deleting the book still removes it.
create or replace function public.guard_document_assignments_columns()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from public.documents d where d.id = old.document_id) then
      raise exception 'Only the coordinator API can remove an assignment.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    new.rubric_id := null; new.page_scope := null; new.due_at := null;
    new.accepted_at := null; new.removed_at := null; new.cancelled_at := null;
    new.credit_institution_id := null; new.paid_by := null;
    new.home_approval_confirmed_at := null; new.home_approval_confirmed_by := null;
    new.invitee_name := null; new.invitee_email := null;
  elsif (new.document_id, new.reviewer_id, new.rubric_id, new.page_scope, new.due_at, new.accepted_at,
         new.removed_at, new.cancelled_at, new.credit_institution_id, new.paid_by,
         new.home_approval_confirmed_at, new.home_approval_confirmed_by, new.invitee_name, new.invitee_email)
        is distinct from
        (old.document_id, old.reviewer_id, old.rubric_id, old.page_scope, old.due_at, old.accepted_at,
         old.removed_at, old.cancelled_at, old.credit_institution_id, old.paid_by,
         old.home_approval_confirmed_at, old.home_approval_confirmed_by, old.invitee_name, old.invitee_email) then
    raise exception 'Only the coordinator API can change these assignment details.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_document_assignments_columns() from public, anon, authenticated;

-- Runs before trg_set_assignment_credit_institution (triggers run by name).
create or replace trigger trg_guard_document_assignments_columns
  before insert or update or delete on public.document_assignments
  for each row
  execute function public.guard_document_assignments_columns();

-- Until step 2 replaces the current assign and accept code, these two keep the
-- new columns filled for work created by that code.

-- The reviewer's college when assigned. It never changes afterwards.
create or replace function public.set_assignment_credit_institution()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if new.credit_institution_id is null and new.reviewer_id is not null then
    new.credit_institution_id := (
      select u.institution_id from public.users u where u.id = new.reviewer_id
    );
  end if;
  return new;
end;
$$;

revoke execute on function public.set_assignment_credit_institution() from public, anon, authenticated;

create or replace trigger trg_set_assignment_credit_institution
  before insert on public.document_assignments
  for each row
  execute function public.set_assignment_credit_institution();

-- The current accept button writes document_acceptances (one row per book,
-- updated when the same person accepts later work on it).
-- Reviewers cannot update document_assignments, so this runs as the owner.
-- The time is now, not the row's created_at, which the client can set; and
-- only work that is still open is accepted.
create or replace function public.sync_assignment_accepted_at()
  returns trigger
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  update public.document_assignments
     set accepted_at = now()
   where document_id = new.document_id
     and reviewer_id = new.reviewer_id
     and accepted_at is null
     and declined_at is null and removed_at is null and cancelled_at is null;
  return null;
end;
$$;

revoke execute on function public.sync_assignment_accepted_at() from public, anon, authenticated;

create or replace trigger trg_sync_assignment_accepted_at
  after insert or update on public.document_acceptances
  for each row
  execute function public.sync_assignment_accepted_at();

-- ── reviews ──────────────────────────────────────────────────
-- reviews.created_at is when the row was pre-made at assignment, not when the
-- reviewer began. started_at stays null for reviews begun before this.

alter table public.reviews
  add column if not exists started_at timestamptz;

-- ── History ──────────────────────────────────────────────────
-- Never holds review content. details depends on the type:
--   edits and due_date_changed: {"field": ..., "from": ..., "to": ...}
--   availability_asked:         {"pages": [...] | null, "dueAt": "YYYY-MM-DD" | null}
--   review_returned:            null (the note stays on reviews.coordinator_note)

create table if not exists public.coordinator_events (
  id            uuid        primary key default gen_random_uuid(),
  document_id   uuid        not null references public.documents (id) on delete cascade,
  assignment_id uuid        references public.document_assignments (id) on delete set null,
  rubric_id     uuid        references public.rubrics (id),
  actor_id      uuid        references public.users (id) on delete set null,
  type          text        not null,
  details       jsonb,
  at            timestamptz not null default now(),
  constraint coordinator_events_type check (type in (
    'submission_received', 'author_set', 'submission_edited', 'submission_accepted',
    'availability_asked', 'reviewer_assigned', 'assignment_accepted', 'assignment_declined',
    'reviewer_removed', 'reviewer_reassigned', 'due_date_changed', 'check_in_sent', 'reminder_sent',
    'author_reminded', 'review_submitted', 'review_released', 'review_returned',
    'assignment_cancelled', 'cycle_closed'))
);

create index if not exists coordinator_events_document_at
  on public.coordinator_events (document_id, at);

-- ── Training ─────────────────────────────────────────────────
-- Display only; never blocks an assignment.

create table if not exists public.reviewer_training (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references public.users (id) on delete cascade,
  kind         text        not null,
  rubric_id    uuid        references public.rubrics (id),
  completed_on date        not null,
  recorded_by  uuid        references public.users (id) on delete set null,
  recorded_at  timestamptz not null default now(),
  constraint reviewer_training_kind check (kind in ('hub', 'rubric')),
  constraint reviewer_training_rubric check ((kind = 'hub') = (rubric_id is null)),
  constraint reviewer_training_one_row unique nulls not distinct (user_id, kind, rubric_id)
);

-- ── New tables: closed to clients ────────────────────────────
-- No policies yet, so signed-in and signed-out clients see nothing. The
-- coordinator API adds reads and writes through database functions in step 2.

alter table public.districts          enable row level security;
alter table public.access_grants      enable row level security;
alter table public.coordinator_events enable row level security;
alter table public.reviewer_training  enable row level security;

revoke all on public.districts, public.access_grants, public.coordinator_events, public.reviewer_training
  from anon, authenticated;

-- ── Fill from existing data ──────────────────────────────────
-- Each statement only fills empty values, so running it again changes nothing.

-- Sets institution_id from the name. The grant trigger then gives every user
-- who ticked Coordinator a self-selected grant for their college.
update public.users
   set institution_id = null
 where institution is not null and institution_id is null;

update public.documents d
   set managing_institution_id = u.institution_id
  from public.users u
 where u.id = d.author_id
   and d.managing_institution_id is null
   and u.institution_id is not null
   and 'organization' = any (coalesce(d.submission_scope, '{}'));

update public.document_assignments a
   set accepted_at = da.created_at
  from public.document_acceptances da
 where da.document_id = a.document_id
   and da.reviewer_id = a.reviewer_id
   and a.accepted_at is null;

update public.document_assignments a
   set credit_institution_id = u.institution_id
  from public.users u
 where u.id = a.reviewer_id
   and a.credit_institution_id is null
   and u.institution_id is not null;
