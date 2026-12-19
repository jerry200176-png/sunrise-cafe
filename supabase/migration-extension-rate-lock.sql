-- #476 (Founder 2026-12-19): an extension is billed at the rate first used for that reservation.
-- Replaces one function body only. No table, column, data or grant change; existing rows untouched.
-- Rollback: supabase/rollback-extension-rate-lock.sql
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
  v_minutes integer;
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

  -- #476: one stay, one rate. Reuse the rate of this reservation's first adjustment, so a price-list
  -- change in between cannot make "extend, then shrink back" land on a different total.
  SELECT e.hourly_rate INTO v_rate FROM reservation_extensions e
   WHERE e.reservation_id = v_res.id ORDER BY e.created_at, e.id LIMIT 1;
  IF v_rate IS NULL THEN
    v_rate := reservation_hourly_rate(v_res.room_id, v_res.start_time);
  END IF;
  v_minutes := (extract(epoch FROM (p_new_end - v_res.end_time)) / 60)::integer;

  UPDATE reservations SET end_time = p_new_end WHERE id = v_res.id;

  INSERT INTO reservation_extensions (reservation_id, from_end, to_end, minutes, hourly_rate, fee, actor)
  VALUES (v_res.id, v_res.end_time, p_new_end, v_minutes, v_rate,
          floor(v_rate * v_minutes / 60.0 + 0.5)::integer, p_actor)
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.extend_reservation_stay(uuid, timestamptz, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.extend_reservation_stay(uuid, timestamptz, timestamptz, text) TO service_role;
COMMIT;
