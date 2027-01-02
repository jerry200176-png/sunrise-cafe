import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// #461: applies scripts/backup/backup-ro-role.sql to a throwaway PostgreSQL as a Supabase-like `postgres`
// (not a superuser; CREATEROLE + BYPASSRLS), then dumps as backup_ro the way the weekly backup does.
const root = process.cwd();
const pgRoot = "/usr/lib/postgresql";
const version = existsSync(pgRoot) ? readdirSync(pgRoot).filter((v) => existsSync(join(pgRoot, v, "bin/initdb"))).sort((a, b) => Number(b) - Number(a))[0] : undefined;
const asPg = [...(process.getuid?.() === 0 ? ["/usr/sbin/runuser", "-u", "postgres", "--"] : []), "/usr/bin/env", `PATH=${pgRoot}/${version}/bin:/usr/bin:/bin`];
const read = (name: string) => readFileSync(join(root, "scripts/backup", name), "utf8");

const SETUP = `CREATE ROLE app LOGIN CREATEROLE CREATEDB BYPASSRLS; CREATE ROLE anon; CREATE ROLE other_owner;
GRANT CREATE ON SCHEMA public TO app WITH GRANT OPTION; GRANT USAGE ON SCHEMA public TO app WITH GRANT OPTION;`;
const TABLES = `CREATE TABLE branches (id serial PRIMARY KEY, name text);
CREATE TABLE rooms (id int PRIMARY KEY);
CREATE TABLE reservations (id serial PRIMARY KEY, customer text);
CREATE TABLE orders (id int PRIMARY KEY);
CREATE TABLE order_items (id int PRIMARY KEY);
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY none_visible ON reservations FOR SELECT TO anon USING (false);
INSERT INTO branches (name) VALUES ('b'); INSERT INTO rooms VALUES (1); INSERT INTO orders VALUES (1);
INSERT INTO reservations (customer) SELECT 'SYNTHETIC-' || g FROM generate_series(1, 300) g;`;

// Skipping is fine on a laptop without PostgreSQL, never in CI (restore-proof.test.ts asserts it exists there).
describe.skipIf(!version)("backup_ro role", () => {
  let base = "";
  const run = (user: string, tool: string, args: string[], input?: string | Buffer) =>
    spawnSync(asPg[0], [...asPg.slice(1), tool, "-h", base, "-U", user, "-d", "postgres", ...args], { cwd: "/", input, maxBuffer: 1 << 26 });
  const psql = (user: string, text: string) => run(user, "psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-f", "-"], text);
  const ok = (user: string, text: string) => {
    const r = psql(user, text);
    expect(r.status, String(r.stderr)).toBe(0);
    return String(r.stdout).trim();
  };
  // Same flags as scripts/pre-migration-backup.sh.
  const dump = () => run("backup_ro", "pg_dump", ["--schema=public", "--format=custom", "--compress=6", "--no-password"]);
  const prove = (archive: Buffer) =>
    String(spawnSync(asPg[0], [...asPg.slice(1), "bash", "-c", read("prove-restore.sh")], { cwd: "/", input: archive }).stdout).trim();

  beforeAll(() => {
    base = execFileSync(asPg[0], [...asPg.slice(1), "mktemp", "-d", "/tmp/ro-role-XXXXXX"], { cwd: "/" }).toString().trim();
    const ctl = (...a: string[]) => execFileSync(asPg[0], [...asPg.slice(1), ...a], { cwd: "/", stdio: "ignore" });
    ctl("initdb", "-D", `${base}/data`, "-U", "postgres", "-A", "trust", "--no-locale", "-E", "UTF8");
    ctl("pg_ctl", "-D", `${base}/data`, "-w", "-l", "/dev/null", "-o", `-c listen_addresses= -c unix_socket_directories=${base} -c fsync=off`, "start");
    ok("postgres", SETUP);
    ok("app", TABLES);
    ok("app", read("backup-ro-role.sql"));
  }, 60_000);

  afterAll(() => {
    if (!base) return;
    spawnSync(asPg[0], [...asPg.slice(1), "pg_ctl", "-D", `${base}/data`, "-m", "immediate", "stop"], { cwd: "/" });
    rmSync(base, { recursive: true, force: true });
  });

  it("dumps every row, including row-level-security tables, and the dump restores", () => {
    const r = dump();
    expect(r.status, String(r.stderr)).toBe(0);
    expect(prove(r.stdout)).toBe("restored=yes tables=5/5 rows_match=yes reservations=300 rooms=1 branches=1 orders=1 order_items=0");
  });

  it("cannot write, even after switching the read-only default off", () => {
    for (const statement of [
      "INSERT INTO rooms VALUES (9)",
      "UPDATE reservations SET customer = 'x'",
      "DELETE FROM reservations",
      "TRUNCATE reservations",
      "SELECT nextval('reservations_id_seq')",
      "CREATE TABLE t (id int)",
      "DROP TABLE rooms",
      "CREATE ROLE sneaky",
    ]) {
      const r = psql("backup_ro", `SET default_transaction_read_only = off; ${statement};`);
      expect(r.status, statement).not.toBe(0);
      expect(String(r.stderr), statement).toMatch(/permission denied|must be owner/);
    }
  });

  it("running the script again fails instead of changing an existing role", () => {
    expect(String(psql("app", read("backup-ro-role.sql")).stderr)).toContain("already exists");
  });

  it("fails loudly, never partially, when a row-level-security table would be filtered", () => {
    ok("postgres", "ALTER ROLE backup_ro NOBYPASSRLS");
    const r = dump();
    ok("postgres", "ALTER ROLE backup_ro BYPASSRLS");
    expect(r.status).not.toBe(0);
    expect(String(r.stderr)).toContain("row-level security");
  });

  it("includes tables the owner creates later, and fails loudly on a table it cannot read", () => {
    ok("app", "CREATE TABLE later (id serial PRIMARY KEY); INSERT INTO later DEFAULT VALUES;");
    expect(dump().status).toBe(0);
    ok("postgres", "CREATE TABLE stranger (id int); ALTER TABLE stranger OWNER TO other_owner;");
    const r = dump();
    ok("postgres", "DROP TABLE stranger");
    expect(r.status).not.toBe(0);
    expect(String(r.stderr)).toContain("permission denied");
  });

  it("rollback removes the role", () => {
    ok("app", read("backup-ro-role.rollback.sql"));
    expect(ok("postgres", "SELECT count(*) FROM pg_roles WHERE rolname = 'backup_ro'")).toBe("0");
  });
});
