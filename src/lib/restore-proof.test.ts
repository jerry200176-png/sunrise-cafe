import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs the real proof against a real local PostgreSQL (GitHub's Ubuntu runners ship one) with a tiny made-up database.
const root = process.cwd();
const pgRoot = "/usr/lib/postgresql";
const version = existsSync(pgRoot) ? readdirSync(pgRoot).filter((v) => existsSync(join(pgRoot, v, "bin/initdb"))).sort((a, b) => Number(b) - Number(a))[0] : undefined;
const path = `${pgRoot}/${version}/bin:/usr/bin:/bin`;
// PostgreSQL refuses to run as root; a root sandbox uses the packaged postgres user.
const asPg = [...(process.getuid?.() === 0 ? ["/usr/sbin/runuser", "-u", "postgres", "--"] : []), "/usr/bin/env", `PATH=${path}`];

const FIXTURE = `
CREATE ROLE anon; CREATE ROLE service_role; CREATE ROLE app_owner;
CREATE EXTENSION btree_gist;
CREATE TABLE branches (id int PRIMARY KEY, name text);
CREATE TABLE rooms (id int PRIMARY KEY, branch_id int REFERENCES branches);
CREATE TABLE reservations (id int PRIMARY KEY, room_id int REFERENCES rooms, customer text, during int4range,
  EXCLUDE USING gist (room_id WITH =, during WITH &&));
CREATE TABLE orders (id int PRIMARY KEY, reservation_id int REFERENCES reservations);
CREATE TABLE order_items (id int PRIMARY KEY, order_id int REFERENCES orders);
CREATE TABLE "Odd" (note text);
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
CREATE POLICY p ON reservations FOR SELECT TO anon USING (true);
GRANT ALL ON reservations TO service_role; ALTER TABLE rooms OWNER TO app_owner;
CREATE PUBLICATION supabase_realtime FOR TABLE orders;
INSERT INTO branches VALUES (1, 'b'); INSERT INTO rooms VALUES (1, 1), (2, 1);
INSERT INTO reservations SELECT g, 1, 'SYNTHETIC-GUEST ' || md5(g::text) || md5((g * 7)::text), int4range(g, g + 1) FROM generate_series(1, 700) g;
INSERT INTO orders VALUES (1, 1), (2, 1), (3, 2);
INSERT INTO "Odd" VALUES (E'two\\nlines'), (E'\\\\.'), ('COPY public.fake (x) FROM stdin;');`;

describe("weekly backup restore proof", () => {
  // Skipping is fine on a laptop without PostgreSQL, never in CI.
  it.runIf(process.env.CI)("has a PostgreSQL to test with in CI", () => expect(version).toBeDefined());

  describe.skipIf(!version)("with a real PostgreSQL", () => {
    let base = "";
    const pg = (...args: string[]) => execFileSync(asPg[0], [...asPg.slice(1), ...args], { cwd: "/", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 });
    const sql = (db: string, text: string) => pg("psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", base, "-U", "postgres", "-d", db, "-c", text);
    const dump = (db: string, ...extra: string[]) => pg("pg_dump", "-h", base, "-U", "postgres", "-d", db, "--schema=public", "--format=custom", "--compress=6", ...extra);
    const dumps: Record<string, Buffer> = {};

    beforeAll(() => {
      base = pg("mktemp", "-d", "/tmp/proof-src-XXXXXX").toString().trim();
      pg("initdb", "-D", `${base}/data`, "-U", "postgres", "-A", "trust", "--no-locale", "-E", "UTF8");
      pg("pg_ctl", "-D", `${base}/data`, "-w", "-l", "/dev/null", "-o", `-c listen_addresses= -c unix_socket_directories=${base} -c fsync=off`, "start");
      sql("postgres", FIXTURE);
      dumps.good = dump("postgres");
      dumps.truncated = dumps.good.subarray(0, Math.floor(dumps.good.length * 0.6));
      dumps.data_missing = dump("postgres", "--exclude-table-data=order_items");
      sql("postgres", "DROP TABLE order_items");
      dumps.core_missing = dump("postgres");
    }, 60_000);

    afterAll(() => {
      if (!base) return;
      pg("pg_ctl", "-D", `${base}/data`, "-m", "immediate", "stop");
      rmSync(base, { recursive: true, force: true });
    });

    /** Whole backup script; only pg_dump (returns the fixture), age and the container are replaced. */
    function backup(name: string, env: Record<string, string> = {}) {
      const dir = mkdtempSync(join(tmpdir(), "proof-"));
      const out = join(dir, "out");
      const work = pg("mktemp", "-d", "/tmp/proof-work-XXXXXX").toString().trim();
      writeFileSync(join(dir, "fixture"), dumps[name]);
      writeFileSync(join(dir, "pg"), `#!/bin/bash\n[[ "$1" == sh ]] && exec cat "${dir}/fixture"\nexec env PATH="${path}" "$@"\n`);
      mkdirSync(join(dir, "bin"));
      writeFileSync(join(dir, "bin/age"), `#!/bin/bash\nprintf ciphertext >"$4"\n`);
      chmodSync(join(dir, "pg"), 0o755);
      chmodSync(join(dir, "bin/age"), 0o755);
      const res = spawnSync("bash", [join(root, "scripts/pre-migration-backup.sh"), "weekly"], {
        encoding: "utf8",
        cwd: "/",
        env: { PATH: `${dir}/bin:${process.env.PATH}`, SUPABASE_DB_URL: "postgresql://u:S3CR3T@h/db", BACKUP_AGE_RECIPIENT: "synthetic", BACKUP_OUT_DIR: out, PG_RUNNER: join(dir, "pg"), PROOF_RUNNER: [...asPg, `TMPDIR=${work}`].join(" "), PROVE_RESTORE: "1", GITHUB_OUTPUT: join(dir, "gh-output"), ...env } as unknown as NodeJS.ProcessEnv,
      });
      const all = res.stdout + res.stderr;
      // Holds for every case: nothing private is printed, no plaintext or database files stay behind.
      expect(all).not.toMatch(/SYNTHETIC-GUEST|S3CR3T/);
      expect(readdirSync(out).filter((f) => !f.endsWith(".dump.age") && f !== "manifest.json")).toEqual([]);
      expect(readdirSync(work)).toEqual([]);
      rmSync(work, { recursive: true });
      return { status: res.status, all, output: join(dir, "gh-output") };
    }

    it("passes a complete dump and prints only counts", () => {
      const r = backup("good");
      expect(r.all).toContain("restore proof OK: restored=yes tables=6/6 rows_match=yes reservations=700 rooms=2 branches=1 orders=3 order_items=0\n");
      expect(r.status).toBe(0);
    }, 60_000);

    it.each([
      ["truncated", "restore"],
      ["data_missing", "rows"],
      ["core_missing", "core_table_missing"],
    ])("fails on %s with one fixed line, keeping the ciphertext to upload", (name, stage) => {
      const r = backup(name);
      expect(r.status).toBe(1);
      expect(r.all).toContain(`(restore proof: restored=no stage=${stage})`);
      expect(readFileSync(r.output, "utf8")).toContain("artifact_path=");
    }, 60_000);

    it("fails when the throwaway database cannot run at all", () => {
      const r = backup("good", { PROOF_RUNNER: "false" });
      expect(r.status).toBe(1);
      expect(r.all).toContain("(restore proof: restored=no stage=runner)");
    });

    it("stops a stalled proof in time to keep the encrypted backup", () => {
      const dir = mkdtempSync(join(tmpdir(), "stall-"));
      writeFileSync(join(dir, "stall"), "#!/bin/bash\nexec sleep 30\n");
      chmodSync(join(dir, "stall"), 0o755);
      const r = backup("good", { PROOF_RUNNER: join(dir, "stall"), PROOF_TIMEOUT: "1" });
      expect(r.status).toBe(1);
      expect(r.all).toContain("(restore proof: restored=no stage=runner)");
      expect(readFileSync(r.output, "utf8")).toContain("artifact_path=");
    });

    it("fails when a restored table has a different number of rows", () => {
      const dir = mkdtempSync(join(tmpdir(), "rows-"));
      // Same proof, but the archive side counts one row more than was restored.
      writeFileSync(join(dir, "off-by-one"), `#!/bin/bash\nexec ${asPg.join(" ")} bash -c "\${3/print t, n;/print t, n + 1;}"\n`);
      chmodSync(join(dir, "off-by-one"), 0o755);
      const r = backup("good", { PROOF_RUNNER: join(dir, "off-by-one") });
      expect(r.status).toBe(1);
      expect(r.all).toContain("(restore proof: restored=no stage=rows)");
    }, 60_000);

    it("does not run for migrations", () => {
      const r = backup("truncated", { PROVE_RESTORE: "" });
      expect(r.status).toBe(0);
      expect(r.all).not.toContain("restore proof");
    });
  });

  it("is on for the weekly backup only, in an isolated container", () => {
    const read = (f: string) => readFileSync(join(root, f), "utf8");
    expect(read(".github/workflows/weekly-db-backup.yml")).toContain('PROVE_RESTORE: "1"');
    expect(read(".github/workflows/production-deploy-migrate.yml")).not.toContain("PROVE_RESTORE");
    expect(read("scripts/pre-migration-backup.sh")).toMatch(/docker run --rm -i --init --network none --log-driver none --read-only --tmpfs/);
  });
});
