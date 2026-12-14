-- Authors can read the comments reviewers write on a score.
--
-- score_comments had read rules for the reviewer and the coordinator, but none
-- for the book's author. Row level security returned no rows and no error, so
-- the feedback page showed the author the scores without the reviewer's
-- reasons.
--
-- Same conditions as review_scores_select_document_author: it is the author's
-- book, the reviewer submitted that rubric, and a book sent to a college has
-- been approved by its coordinator. Read only.
--
-- Test: supabase/tests/database/author_score_comments.test.sql
-- Safe to run more than once.

drop policy if exists "score_comments_select_document_author" on public.score_comments;

create policy "score_comments_select_document_author" on public.score_comments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.reviews r
      join public.documents d on d.id = r.document_id
      join public.rubric_items ri on ri.id = score_comments.rubric_item_id
      where r.id = score_comments.review_id
        and d.author_id = auth.uid()
        and public.rubric_submitted_for_review(r.id, ri.rubric_id)
    )
    and public.review_approved_for_author(review_id)
  );
