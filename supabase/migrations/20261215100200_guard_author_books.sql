-- An author cannot delete or re-scope a book that is in review.
--
-- Authors may update and delete their own books directly, with no limit on when
-- or which columns. And they do not see a review until it is approved, so the
-- author's page shows a book under review as unassigned, offers to delete it,
-- and its own check finds no reviews. Deleting the book deletes the reviews.
--
-- For everyone who signs in (not the database owner or service_role), this refuses:
--   1. deleting a book on which a review has started, was submitted or has any content;
--   2. an author adding or removing the rubrics of their submitted book, or of a
--      draft with such a review: the review pages load the current list, so work
--      on a removed rubric disappears from them;
--   3. turning a submitted book back into a draft, or changing its
--      submission_scope or coordinator_upload; and changing the submission_scope
--      of a draft with such a review;
--   4. changing coordinator_released_at, unless is_org_coordinator_for_document
--      says the caller is the book's coordinator. Who that is, and which college
--      a book belongs to, is decided there and not changed here.
--
-- Run it AFTER the app code of the same change is live. The old delete removes
-- the PDF first, so a refusal would leave a book under review without its file.
-- Wait until pages opened before the deploy are closed, for example a day: they
-- submit first and save the rubrics after, which is refused here, and the book
-- stays without rubrics.
-- Prefer fixing forward to rolling the app back: the old app then submits without
-- rubrics and removes the PDF of a book it cannot delete. If it must be rolled
-- back, first run
--   drop trigger trg_guard_author_book_rubrics on public.document_rubrics;
-- and keep the other trigger: without it the old app deletes the reviews too.
-- The PDF is then only safe once 20261215100400 has run.
-- Otherwise it uses only tables and functions from the baseline, so it can run
-- before or after the other coordinator migrations.
-- Test: supabase/tests/database/author_book_guards.test.sql
-- Safe to run more than once. Existing rows are not changed.

set local lock_timeout = '5s';

-- Reads reviews as the owner: the author does not see them. A review also counts
-- as started when it has any content: reviewers can save notes, score comments
-- and submitted rubrics while its status is still 'assigned'.
-- p_lock: for deleting and re-scoping. The book's lock stops new reviews, the
-- reviews' locks stop one from starting. It does not wait for either: a book or
-- review someone is saving right now counts as started, and the author can try
-- again. (A delete waits for the book before this runs, holding nothing else.)
-- The rubrics check takes no lock: the row being changed is already locked, and
-- the coordinator's edit locks the book first, then the rubrics. It needs none on
-- a submitted book, whose rubrics the author cannot change at all. On a draft, a
-- review that starts in the same moment is missed; reviewers are not shown drafts.
create or replace function public.book_has_started_review(p_document_id uuid, p_lock boolean)
  returns boolean
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if not exists (select 1 from public.documents d where d.id = p_document_id and d.author_id = auth.uid()) then
    return false;
  end if;
  if p_lock then
    begin
      perform 1 from public.documents d where d.id = p_document_id for update nowait;
      perform 1 from public.reviews r where r.document_id = p_document_id for update nowait;
    exception when lock_not_available then
      return true;
    end;
  end if;
  return exists (
    select 1 from public.reviews r
     where r.document_id = p_document_id
       and (r.status in ('in_progress', 'submitted')
         or r.submitted_at is not null
         or to_jsonb(r) ->> 'started_at' is not null -- added by another migration
         or nullif(btrim(concat(r.overall_comment, r.general_comment, r.notes, r.reviewer_notes)), '') is not null
         or exists (select 1 from public.review_scores x where x.review_id = r.id)
         or exists (select 1 from public.score_comments x where x.review_id = r.id)
         or exists (select 1 from public.annotations x where x.review_id = r.id)
         or exists (select 1 from public.review_rubric_submissions x where x.review_id = r.id)));
end;
$$;

revoke execute on function public.book_has_started_review(uuid, boolean) from public, anon;
grant execute on function public.book_has_started_review(uuid, boolean) to authenticated;

create or replace function public.guard_author_books()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if public.book_has_started_review(old.id, true) then
      raise exception 'Cannot delete a submission that is under review or has been reviewed.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.coordinator_released_at := null;
    return new;
  end if;

  if (not old.is_draft and (new.is_draft or new.submission_scope is distinct from old.submission_scope
                            or new.coordinator_upload is distinct from old.coordinator_upload))
     or (new.submission_scope is distinct from old.submission_scope and public.book_has_started_review(old.id, true)) then
    raise exception 'A book that was submitted or is under review cannot go back to a draft or change where it was sent.' using errcode = '42501';
  end if;
  if new.coordinator_released_at is distinct from old.coordinator_released_at
     and not public.is_org_coordinator_for_document(old.id) then
    raise exception 'Only the coordinator can release a book.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_author_books() from public, anon, authenticated;

create or replace trigger trg_guard_author_books
  before insert or update or delete on public.documents
  for each row
  execute function public.guard_author_books();

create or replace function public.guard_author_book_rubrics()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
declare
  v_books uuid[] := array[case when tg_op <> 'INSERT' then old.document_id end,
                          case when tg_op <> 'DELETE' then new.document_id end];
begin
  if current_user in ('postgres', 'supabase_admin', 'service_role') then
    return coalesce(new, old);
  end if;
  if tg_op = 'INSERT' then
    new.assigned_at := now(); -- the check below relies on it
  end if;
  if exists (
    select 1 from public.documents d
     where d.id = any (v_books) and d.author_id = auth.uid()
       and (not d.is_draft or public.book_has_started_review(d.id, false))
       -- A submitted book without rubrics gets its first ones, in one go: a page
       -- open since before this file, or a second window, can submit a book before
       -- its rubrics are saved.
       and not (tg_op = 'INSERT' and not public.book_has_started_review(d.id, false)
                and not exists (select 1 from public.document_rubrics x
                                 where x.document_id = d.id and x.assigned_at < now()))
  ) then
    raise exception 'The rubrics of a book that was submitted or is under review cannot change.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

revoke execute on function public.guard_author_book_rubrics() from public, anon, authenticated;

create or replace trigger trg_guard_author_book_rubrics
  before insert or update or delete on public.document_rubrics
  for each row
  execute function public.guard_author_book_rubrics();
