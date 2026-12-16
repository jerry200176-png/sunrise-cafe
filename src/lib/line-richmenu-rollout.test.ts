import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API, DATA_API, richMenuDefinition } from "./line-richmenu";
import { daanMenu, DAAN_ART_SHA256 } from "./line-richmenu-rollout";

const ORIGINAL = "richmenu-" + "1".repeat(32);
const NEW = "richmenu-" + "2".repeat(32);
const OTHER = "richmenu-" + "3".repeat(32);
const DEFAULT = API + "/user/all/richmenu";
const ART = "https://reserve.sunrisecafes.com/line/richmenu-daan.png";
const bytes = readFileSync("public/line/richmenu-daan.png");
const token = "test-customer";
const png = () => new Response(new Uint8Array(bytes));

function fakeLine() {
  const state = {
    active: ORIGINAL as string | null,
    label: "昇咖啡 x 大安店",
    menu: {} as Record<string, unknown>,
    writes: [] as string[],
    fail: "",
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method !== "GET") state.writes.push(method + " " + url);
    if (url === ART) {
      expect(init?.headers).toBeUndefined();
      return state.fail === "asset" ? new Response("stale") : png();
    }
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer " + token);
    if (url === API + "/info") return Response.json({ userId: "synthetic", displayName: state.label, basicId: "@test" });
    if (url === DEFAULT && method === "GET") {
      if (state.fail === "auth") return new Response("untrusted", { status: 401 });
      return state.active ? Response.json({ richMenuId: state.active }) : new Response("", { status: 404 });
    }
    if (url === DEFAULT && method === "DELETE") { state.active = null; return new Response(); }
    if (url === API + "/richmenu" && method === "POST") {
      state.menu = JSON.parse(String(init?.body));
      return Response.json({ richMenuId: NEW });
    }
    if (url === API + "/richmenu/" + ORIGINAL && method === "GET") {
      return Response.json({ richMenuId: ORIGINAL, name: state.fail === "unknown" ? "manual" : "sunrise-main" });
    }
    if (url === API + "/richmenu/" + NEW && method === "GET") {
      return Response.json({ richMenuId: NEW, ...state.menu, ...(state.fail === "actions" ? { areas: [] } : {}) });
    }
    if (url === DATA_API + "/richmenu/" + NEW + "/content") {
      if (method === "POST") {
        expect(Buffer.from(init?.body as ArrayBuffer).equals(bytes)).toBe(true);
        return state.fail === "upload" ? new Response("private", { status: 400 }) : new Response();
      }
      if (state.fail === "race") state.active = OTHER;
      return state.fail === "bytes" ? new Response("wrong image") : png();
    }
    if (method === "DELETE" && url === API + "/richmenu/" + NEW) return new Response();
    if (method === "POST" && [DEFAULT + "/" + NEW, DEFAULT + "/" + ORIGINAL].includes(url)) {
      state.active = url.split("/").at(-1)!;
      if (state.fail === "lost") throw new Error("timeout after switch");
      return new Response();
    }
    throw new Error("Unexpected LINE request");
  }));
  return state;
}

let state: ReturnType<typeof fakeLine>;
const status = () => daanMenu(token, "inspect-daan");
beforeEach(() => { state = fakeLine(); });
afterEach(() => vi.unstubAllGlobals());

describe("大安店預設選單", () => {
  it("pins the approved PNG, dimensions, size and four actual hit regions", () => {
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(DAAN_ART_SHA256);
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.length).toBeLessThan(1_000_000);
    expect({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }).toEqual(richMenuDefinition().size);
  });

  it("recognizes the documented account but never a different account with similar branding", async () => {
    expect((await status()).kind).toBe("original");
    for (const other of ["昇咖啡 x 大安店 員工", "昇咖啡 x 同德店", "昇咖啡大安店", "大安店"]) {
      state.label = other;
      await expect(status()).rejects.toThrow("Account not verified");
    }
    expect(state.writes).toEqual([]);
  });

  it("inspects without writing, switches once, reads back and restores the original without deleting it", async () => {
    const before = await status();
    expect(before.kind).toBe("original");
    expect(state.writes).toEqual([]);
    const release = await daanMenu(token, "publish-daan", before.version);
    expect(state.menu.areas).toEqual(richMenuDefinition().areas);
    expect(state.active).toBe(NEW);
    expect(await status()).toMatchObject({ verified: true, version: release.version });
    expect((await daanMenu(token, "publish-daan", release.version)).changed).toBe(false);
    expect(state.writes).toHaveLength(3);
    await daanMenu(token, "restore-daan", release.version);
    expect(state.active).toBe(ORIGINAL);
    expect(state.writes.filter((s) => s.includes("DELETE"))).toEqual([]);
    expect(state.writes.some((s) => /message|\/user\/U/.test(s))).toBe(false);
  });

  it("returns to no API override when the old account used the LINE manager", async () => {
    state.active = null;
    const release = await daanMenu(token, "publish-daan", (await status()).version);
    await daanMenu(token, "restore-daan", release.version);
    expect(state.active).toBeNull();
    expect(state.writes.at(-1)).toBe("DELETE " + DEFAULT);
  });

  it.each(["auth", "unknown", "account", "version", "asset"])("refuses before creating a draft on %s", async (fault) => {
    const { version } = await status();
    state.fail = fault;
    if (fault === "account") state.label = "昇咖啡 其他店";
    await expect(daanMenu(token, "publish-daan", fault === "version" ? "old" : version)).rejects.toThrow();
    expect(state.writes).toEqual([]);
  });

  it.each(["upload", "bytes", "actions", "race"])("never switches on %s failure", async (fault) => {
    const { version } = await status();
    state.fail = fault;
    await expect(daanMenu(token, "publish-daan", version)).rejects.toThrow();
    expect(state.active).toBe(fault === "race" ? OTHER : ORIGINAL);
    expect(state.writes.some((s) => s.includes(DEFAULT) || s.includes(ORIGINAL))).toBe(false);
    if (fault !== "race") expect(state.writes.at(-1)).toBe("DELETE " + API + "/richmenu/" + NEW);
  });

  it("never removes either menu after losing the response to the activation request", async () => {
    state.fail = "lost";
    await expect(daanMenu(token, "publish-daan", (await status()).version)).rejects.toThrow();
    expect((await status()).verified).toBe(true);
    expect(state.writes.some((s) => s.includes("DELETE"))).toBe(false);
  });
});
