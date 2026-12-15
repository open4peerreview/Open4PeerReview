-- Coordinator dashboard, schema step 3: who may act on a book.
--
-- The coordinator API checks access_grants and the college that manages the
-- book. The rules behind the old pages, which anyone can also call directly,
-- still compared names: the coordinator's college with the author's college
-- today. And any coordinator could read, add and change assignments on every
-- college's books. Both now ask the same question as the API.
--
--   1. is_org_coordinator_for_document: the caller has access to the college
--      that manages the book. It decides the coordinator rules on reviews,
--      review_scores, score_comments, annotations and
--      review_rubric_submissions, release_document and guard_review_approval.
--   2. coordinators_manage_assignments: only on those books. Admins keep
--      access to all.
--
-- Ticking "Coordinator" still gives access to the person's own college
-- (trg_sync_self_selected_grant), so today's coordinators keep their books.
-- A book no college manages has no coordinator.
--
-- Needs 20261214100100 (coordinator_can_manage).
-- Plan: Coordinator Dashboard Planning/16_Schema_Step3_Scope.md, part A.
-- Test: supabase/tests/database/coordinator_access_rules.test.sql
-- Safe to run more than once. Existing rows are not changed.

set local lock_timeout = '5s';

create or replace function public.is_org_coordinator_for_document(p_document_id uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select exists (
    select 1
      from public.documents d
     where d.id = p_document_id
       and public.coordinator_can_manage(auth.uid(), d.managing_institution_id)
  );
$$;

drop policy if exists coordinators_manage_assignments on public.document_assignments;
create policy coordinators_manage_assignments on public.document_assignments
  for all
  using (public.is_org_coordinator_for_document(document_id)
         or public.current_user_role() = 'admin'::public.user_role)
  with check (public.is_org_coordinator_for_document(document_id)
              or public.current_user_role() = 'admin'::public.user_role);
