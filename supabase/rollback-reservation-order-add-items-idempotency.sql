-- Rollback for migration-reservation-order-add-items-idempotency.sql (#441).
-- Drops exactly the 2 triggers, 4 functions and 1 table that file creates, in reverse order.
-- Run only after the app is back on a version that does not call these RPCs; otherwise
-- every add returns 503. Dropping the table discards the add-request ledger and tombstones,
-- so a late retry of an old request is no longer deduplicated.
BEGIN;
DROP TRIGGER IF EXISTS trg_refresh_reservation_order_status_after_item ON public.order_items;
DROP FUNCTION IF EXISTS public.refresh_reservation_order_status_after_item();
DROP TRIGGER IF EXISTS trg_derive_reservation_order_status ON public.orders;
DROP FUNCTION IF EXISTS public.derive_reservation_order_status();
DROP FUNCTION IF EXISTS public.cancel_reservation_order_add(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.add_reservation_order_items_once(uuid, uuid, text, text, jsonb);
DROP TABLE IF EXISTS public.reservation_order_add_requests;
COMMIT;
