-- Existing summaries lack a session ID. Match only complete groups with the same
-- bank, finish time (seconds), and score totals. Pair ties in save order.
WITH session_values AS (
    SELECT s.id, s.bank_id, datetime(s.finished_at) AS created_at,
           COUNT(a.is_correct) AS total, s.correct, s.wrong, s.score AS accuracy
    FROM practice_sessions s JOIN answer_attempts a ON a.session_id = s.id
    WHERE s.attempt_key IS NOT NULL AND s.status IN ('submitted', 'timed_out')
      AND s.score IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM practice_records r WHERE r.session_id = s.id)
    GROUP BY s.id HAVING COUNT(a.is_correct) > 0
), ranked_sessions AS (
    SELECT *, ROW_NUMBER() OVER (score_group ORDER BY id) AS position,
           COUNT(*) OVER score_group AS matches
    FROM session_values
    WINDOW score_group AS (PARTITION BY bank_id, created_at, total, correct, wrong, accuracy)
), ranked_records AS (
    SELECT *, ROW_NUMBER() OVER (score_group ORDER BY id) AS position,
           COUNT(*) OVER score_group AS matches
    FROM practice_records WHERE session_id IS NULL
    WINDOW score_group AS (PARTITION BY bank_id, created_at, total, correct, wrong, accuracy)
), links AS (
    SELECT r.id AS record_id, s.id AS session_id
    FROM ranked_records r JOIN ranked_sessions s
      USING (bank_id, created_at, total, correct, wrong, accuracy, position, matches)
)
UPDATE practice_records SET session_id = links.session_id
FROM links WHERE practice_records.id = links.record_id;
