-- Serialize LINE Pay finalization in reservation -> payment order (#631).
-- Apply only through the approved database migration path.
BEGIN;

CREATE OR REPLACE FUNCTION public.finalize_line_pay_payment(
  p_payment_id UUID,
  p_transaction_id TEXT,
  p_response_payload JSONB,
  p_payload JSONB
) RETURNS TABLE(payment_id UUID, reservation_id UUID, outbox_id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reservation_id UUID;
  v_payment public.line_pay_payments%ROWTYPE;
  v_outbox_id UUID;
BEGIN
  -- Match reservation transitions that also need payment rows. The join reads
  -- the payment reference but locks only the reservation in this statement.
  SELECT r.id INTO v_reservation_id
  FROM public.line_pay_payments AS p
  JOIN public.reservations AS r ON r.id = p.reservation_id
  WHERE p.id = p_payment_id
  FOR UPDATE OF r;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LINE Pay payment not found';
  END IF;

  -- Recheck the association after waiting for the reservation lock.
  SELECT p.* INTO v_payment
  FROM public.line_pay_payments AS p
  WHERE p.id = p_payment_id AND p.reservation_id = v_reservation_id
  FOR UPDATE OF p;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LINE Pay payment not found';
  END IF;

  IF v_payment.status = 'paid' THEN
    SELECT outbox.id INTO v_outbox_id
    FROM public.line_pay_notification_outbox AS outbox
    WHERE outbox.payment_id = v_payment.id
      AND outbox.event_key = 'linepay:payment-confirmed:' || v_payment.id::text
    LIMIT 1;

    IF v_outbox_id IS NULL THEN
      INSERT INTO public.line_pay_notification_outbox (
        payment_id, reservation_id, event_key, event_type, payload
      ) VALUES (
        v_payment.id,
        v_payment.reservation_id,
        'linepay:payment-confirmed:' || v_payment.id::text,
        'payment_confirmed',
        COALESCE(p_payload, '{}'::jsonb)
      )
      RETURNING id INTO v_outbox_id;
    END IF;

    RETURN QUERY SELECT v_payment.id, v_payment.reservation_id, v_outbox_id;
    RETURN;
  END IF;

  IF v_payment.status NOT IN ('pending', 'confirming') THEN
    RAISE EXCEPTION 'LINE Pay payment is not confirmable';
  END IF;

  UPDATE public.line_pay_payments
  SET status = 'paid',
      transaction_id = p_transaction_id,
      confirmed_at = COALESCE(confirmed_at, now()),
      response_payload = p_response_payload,
      last_provider_code = '0000',
      reconciliation_status = 'resolved',
      last_reconciled_at = now(),
      updated_at = now()
  WHERE id = v_payment.id;

  UPDATE public.reservations
  SET is_deposit_paid = true,
      deposit_status = 'paid',
      deposit_payment_note = 'LINE Pay paid: ' || p_transaction_id
  WHERE id = v_payment.reservation_id;

  INSERT INTO public.line_pay_notification_outbox (
    payment_id, reservation_id, event_key, event_type, payload
  ) VALUES (
    v_payment.id,
    v_payment.reservation_id,
    'linepay:payment-confirmed:' || v_payment.id::text,
    'payment_confirmed',
    COALESCE(p_payload, '{}'::jsonb)
  )
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO v_outbox_id;

  IF v_outbox_id IS NULL THEN
    SELECT outbox.id INTO v_outbox_id
    FROM public.line_pay_notification_outbox AS outbox
    WHERE outbox.event_key = 'linepay:payment-confirmed:' || v_payment.id::text
    LIMIT 1;
  END IF;

  RETURN QUERY SELECT v_payment.id, v_payment.reservation_id, v_outbox_id;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_line_pay_payment(UUID, TEXT, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_line_pay_payment(UUID, TEXT, JSONB, JSONB) TO service_role;

INSERT INTO public.schema_migrations (version, name)
VALUES ('20261207-line-pay-reservation-lock-order', 'migration-line-pay-reservation-lock-order.sql')
ON CONFLICT (version) DO NOTHING;

COMMIT;
