-- #476 (Founder 2026-12-22): compute extension fee by cumulative rounding delta on the reservation's
-- first hourly rate, so "extend +5, +5, shrink -10" always lands on 0 residual without clawing back
-- historical pre-fix discrepancies.
-- Replaces one function body only. No table, column, data or grant change; existing rows untouched.
-- Rollback: supabase/rollback-extension-cumulative-rounding.sql
BEGIN;
CREATE OR REPLACE FUNCTION public.extend_reservation_stay(
  p_reservation_id uuid,
  p_expected_end timestamptz,
  p_new_end timestamptz,
  p_actor text DEFAULT NULL
) RETURNS reservation_extensions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_res reservations%ROWTYPE;
  v_rate numeric;
  v_prev_minutes integer;
  v_minutes integer;
  v_next_minutes integer;
  v_fee integer;
  v_row reservation_extensions%ROWTYPE;
BEGIN
  SELECT * INTO v_res FROM reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'reservation_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_res.status <> 'checked_in' THEN
    RAISE EXCEPTION 'not_checked_in' USING ERRCODE = 'P0001';
  END IF;
  IF v_res.end_time <> p_expected_end THEN
    RAISE EXCEPTION 'stale_end_time' USING ERRCODE = 'P0001';
  END IF;
  IF p_new_end <= v_res.start_time THEN
    RAISE EXCEPTION 'end_before_start' USING ERRCODE = 'P0001';
  END IF;
  IF p_new_end = v_res.end_time THEN
    RAISE EXCEPTION 'no_change' USING ERRCODE = 'P0001';
  END IF;
  IF extract(epoch FROM (p_new_end - v_res.end_time)) % 60 <> 0 THEN
    RAISE EXCEPTION 'not_whole_minutes' USING ERRCODE = 'P0001';
  END IF;

  -- #476: lock first hourly rate and sum prior extension minutes under the reservation row lock.
  SELECT e.hourly_rate INTO v_rate FROM reservation_extensions e
   WHERE e.reservation_id = v_res.id ORDER BY e.created_at, e.id LIMIT 1;
  IF v_rate IS NULL THEN
    v_rate := reservation_hourly_rate(v_res.room_id, v_res.start_time);
  END IF;

  SELECT COALESCE(SUM(e.minutes), 0)::integer INTO v_prev_minutes
    FROM reservation_extensions e
   WHERE e.reservation_id = v_res.id;

  v_minutes := (extract(epoch FROM (p_new_end - v_res.end_time)) / 60)::integer;
  v_next_minutes := v_prev_minutes + v_minutes;
  -- Cumulative rounding delta (not target minus SUM(fee)) so pre-fix discrepancies stay isolated.
  v_fee := floor(v_rate * v_next_minutes / 60.0 + 0.5)::integer
         - floor(v_rate * v_prev_minutes / 60.0 + 0.5)::integer;

  UPDATE reservations SET end_time = p_new_end WHERE id = v_res.id;

  INSERT INTO reservation_extensions (reservation_id, from_end, to_end, minutes, hourly_rate, fee, actor)
  VALUES (v_res.id, v_res.end_time, p_new_end, v_minutes, v_rate, v_fee, p_actor)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.extend_reservation_stay(uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.extend_reservation_stay(uuid, timestamptz, timestamptz, text) TO service_role;
COMMIT;
