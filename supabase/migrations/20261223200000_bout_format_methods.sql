-- New ways a bout can end. On their own in this file because Postgres can't use
-- a new enum value in the same transaction that adds it.
alter type result_method add value 'no_decision';   -- overtime with no submission, standard bout
alter type result_method add value 'ref_decision';  -- overtime with no submission, championship bout
