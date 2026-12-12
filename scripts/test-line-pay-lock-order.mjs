// Standalone integration check for #631. Needs PostgreSQL 16+ initdb and pg_ctl.
// Only a new, private Unix socket is used. No provider requests or application database.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { userInfo } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";

const root = mkdtempSync("/tmp/sunrise-631-");
const data = root + "/data";
const run = (bin, args) => execFileSync(bin, args, {
  env: { PATH: process.env.PATH, LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH, LANG: "C" },
  timeout: 60000,
});
const migration = (name) => readFileSync(new URL("../supabase/migration-line-pay-" + name + ".sql", import.meta.url), "utf8");
const signature = "public.finalize_line_pay_payment(uuid,text,jsonb,jsonb)";
const candidateHash = "82a9a22a6bc58f20a1d742b9877592108f9f5fd337fedb5694adbe85b22b50d9";
const sql = postgres({
  path: root + "/.s.PGSQL.5432", username: userInfo().username, database: "postgres",
  max: 4, ssl: false, onnotice() {},
  connection: { statement_timeout: 15000, deadlock_timeout: 350 },
});
const metadata = async () => (await sql`
  SELECT pg_get_functiondef(oid) AS definition, proowner, proacl::text AS acl,
         proconfig, prosecdef, pg_get_function_result(oid) AS result
  FROM pg_proc WHERE oid = ${signature}::regprocedure`)[0];

async function seed(status = "pending") {
  const reservation = randomUUID();
  const id = randomUUID();
  const txn = "fixture-" + id;
  await sql`INSERT INTO reservations(id) VALUES (${reservation})`;
  await sql`INSERT INTO line_pay_payments(id, reservation_id, order_id, transaction_id, status, amount)
            VALUES (${id}, ${reservation}, ${id}, ${txn}, ${status}, 350)`;
  return { id, txn, reservation };
}

async function settle({ id, txn }, connection = sql) {
  const [result] = await connection`SELECT * FROM public.finalize_line_pay_payment(
    ${id}, ${txn}, '{"returnCode":"0000"}', '{"fixture":true}')`;
  return result;
}

async function state({ id, reservation }) {
  const [result] = await sql`
    SELECT p.status, r.is_deposit_paid, r.deposit_status,
           (SELECT count(*)::int FROM line_pay_notification_outbox WHERE payment_id = p.id) AS notices
    FROM line_pay_payments p, reservations r WHERE p.id = ${id} AND r.id = ${reservation}`;
  return result;
}

// Hold the reservation until the other transaction is provably queued, then touch the payment.
// The original function takes those locks in reverse. No fixed delay determines the ordering.
async function race(fixture, moveTo) {
  const holder = await sql.reserve();
  const worker = await sql.reserve();
  let callback;
  let holderError;
  try {
    const [{ pid }] = await worker`SELECT pg_backend_pid() AS pid`;
    await holder`BEGIN`;
    await holder`SELECT id FROM reservations WHERE id = ${fixture.reservation} FOR UPDATE`;
    callback = settle(fixture, worker).catch(e => ({ error: e }));
    const deadline = Date.now() + 10000;
    for (;;) {
      const [{ waiting }] = await holder`SELECT pg_backend_pid() = ANY(pg_blocking_pids(${pid})) AS waiting`;
      if (waiting) break;
      assert(Date.now() < deadline, "Callback did not wait for the reservation");
      await delay(15);
    }
    if (moveTo) {
      await holder`UPDATE line_pay_payments SET reservation_id = ${moveTo} WHERE id = ${fixture.id}`;
    } else {
      await holder`SELECT id FROM line_pay_payments WHERE id = ${fixture.id} FOR UPDATE`;
    }
    await holder`COMMIT`;
  } catch (e) {
    await holder`ROLLBACK`;
    holderError = e;
  } finally {
    holder.release();
  }
  const result = await callback;
  worker.release();
  if (holderError) throw holderError;
  if (result.error) throw result.error;
  return result;
}

async function exercise() {
  await sql.unsafe(`
    CREATE ROLE service_role NOLOGIN;
    CREATE TABLE schema_migrations (version text PRIMARY KEY, name text);
    CREATE TABLE reservations (
      id uuid PRIMARY KEY, status text DEFAULT 'confirmed', is_deposit_paid boolean DEFAULT false,
      deposit_status text DEFAULT 'pending', deposit_payment_note text
    );
  `);
  for (const name of ["payments", "safety"]) await sql.unsafe(migration(name));
  const before = await metadata();
  const old = await seed();
  await assert.rejects(race(old), { code: "40P01" });
  const retry = await seed("confirming");
  await settle(retry);
  await assert.rejects(settle(retry), { code: "42702" });
  console.log("Original function reproduced 40P01 and 42702");
  if (!process.argv.includes("--candidate")) {
    console.log("Baseline only. Use --candidate to exercise the pinned F1 proposal.");
    return;
  }

  const update = migration("reservation-lock-order");
  assert.equal(createHash("sha256").update(update).digest("hex"), candidateHash);
  const runner = await sql.reserve();
  try {
    await runner.unsafe(update);
    await runner.unsafe(update);
  } finally {
    runner.release();
  }
  const { definition, ...access } = await metadata();
  assert.notEqual(definition, before.definition);
  assert.deepEqual({ ...access, definition: before.definition }, before);
  assert.equal((await sql`SELECT count(*)::int AS n FROM schema_migrations
    WHERE name = 'migration-line-pay-reservation-lock-order.sql'`)[0].n, 1);
  console.log("Reapply, owner, execution grants and signature OK");

  const locked = await seed();
  const result = await race(locked);
  assert.equal(result.reservation_id, locked.reservation);
  assert.equal(result.payment_id, locked.id);
  assert.ok(result.outbox_id);
  assert.deepEqual(await settle(locked), result);
  const concurrent = await seed("confirming");
  const [a, b] = await Promise.all([settle(concurrent), settle(concurrent)]);
  assert.ok(a.outbox_id);
  assert.deepEqual(a, b);
  assert.deepEqual(await state(concurrent), { status: "paid", is_deposit_paid: true, deposit_status: "paid", notices: 1 });
  assert.ok((await settle(retry)).outbox_id);
  assert.equal((await state(retry)).notices, 1);
  await assert.rejects(settle({ ...retry, txn: "different" }), /transaction mismatch/);
  const recovered = await seed("paid");
  const recovery = await settle(recovered);
  assert.ok(recovery.outbox_id);
  assert.deepEqual(await settle(recovered), recovery);
  assert.equal((await state(recovered)).notices, 1);
  console.log("Reservation first, paid replay and concurrent callback OK");

  const changed = await seed();
  const other = randomUUID();
  await sql`INSERT INTO reservations(id) VALUES (${other})`;
  await assert.rejects(race(changed, other), /binding changed/);
  assert.equal((await state(changed)).status, "pending");
  assert.equal((await state(changed)).is_deposit_paid, false);
  assert.equal((await state({ ...changed, reservation: other })).is_deposit_paid, false);
  assert.equal((await state(changed)).notices, 0);
  for (const status of ["cancelled", "expired", "failed"]) {
    const refused = await seed(status);
    const initial = await state(refused);
    await assert.rejects(settle(refused), /not confirmable/);
    assert.deepEqual(await state(refused), initial);
  }
  console.log("Reassigned and non-confirmable payments unchanged");

  const conflict = await seed();
  const original = await state(conflict);
  await sql`INSERT INTO line_pay_notification_outbox(payment_id, reservation_id, event_key, event_type, payload)
            VALUES (${locked.id}, ${locked.reservation}, ${"linepay:payment-confirmed:" + conflict.id}, 'payment_confirmed', '{}')`;
  await assert.rejects(settle(conflict), /notification binding/);
  assert.deepEqual(await state(conflict), original);
  console.log("Inconsistent notification binding refused atomically");

  const broken = await seed();
  const initial = await state(broken);
  await sql`ALTER TABLE line_pay_notification_outbox ADD CONSTRAINT synthetic_failure CHECK (false) NOT VALID`;
  await assert.rejects(settle(broken), { code: "23514" });
  assert.deepEqual(await state(broken), initial);
  await sql`ALTER TABLE line_pay_notification_outbox DROP CONSTRAINT synthetic_failure`;
  await sql.begin(async rollback => {
    await rollback.unsafe(before.definition);
    const removed = await rollback`DELETE FROM schema_migrations
      WHERE version = '20261213-line-pay-reservation-lock-order'
        AND name = 'migration-line-pay-reservation-lock-order.sql' RETURNING version`;
    assert.equal(removed.length, 1);
  });
  assert.deepEqual(await metadata(), before);
  console.log("Atomic failure and restoration of original function OK");
}

let started = false;
try {
  run("initdb", ["-D", data, "--auth-local=peer", "--auth-host=reject", "-E", "UTF8", "--no-sync"]);
  run("pg_ctl", ["-D", data, "-l", root + "/db.log", "-o", "-c listen_addresses='' -k " + root, "-w", "start"]);
  started = true;
  await exercise();
} finally {
  await sql.end({ timeout: 2 });
  if (started) run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
  rmSync(root, { recursive: true });
}
