import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { daanCustomerAccount } from "@/lib/line-account-audit";
import { API, DAAN_MENU_PREFIX, DATA_API, line, RICH_MENU_NAME, richMenuDefinition } from "@/lib/line-richmenu";
import { BOOKING_ORIGIN } from "@/lib/public-site";

export const DAAN_ART_SHA256 = "41f3952729797cb456a868a8a39a7ee8ed844aa0da80158f406bd20f6e037170";
const DEFAULT = API + "/user/all/richmenu";
const EMPTY = "none";

function digest(bytes: string | ArrayBuffer) {
  return createHash("sha256").update(typeof bytes === "string" ? bytes : new Uint8Array(bytes)).digest("hex");
}

function menuId(id: unknown): string {
  if (typeof id !== "string" || !/^richmenu-[a-f0-9]{32}$/.test(id)) throw new Error("Invalid menu reference");
  return id;
}

async function current(token: string): Promise<string> {
  const response = await fetch(DEFAULT, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", redirect: "error",
  });
  // No API default. A menu set in LINE Official Account Manager remains intact.
  if (response.status === 404) return EMPTY;
  if (!response.ok) throw new Error("Default unavailable");
  return menuId((await response.json()).richMenuId);
}

async function inspect(token: string, id: string) {
  if (id === EMPTY) return { kind: "none", verified: false, previous: null } as const;
  const menu = await (await line(token, "GET", API + "/richmenu/" + menuId(id))).json();
  if (menu.richMenuId !== id || typeof menu.name !== "string") throw new Error("Invalid response");
  if (menu.name === RICH_MENU_NAME) return { kind: "original", verified: false, previous: null } as const;
  if (!menu.name.startsWith(DAAN_MENU_PREFIX)) throw new Error("Unmanaged menu");
  // The internal name stores the previous API default. No user data or credentials are stored.
  const ref = menu.name.slice(DAAN_MENU_PREFIX.length);
  const previous = ref === EMPTY ? EMPTY : menuId(ref);
  const expected = richMenuDefinition();
  const image = await line(token, "GET", `${DATA_API}/richmenu/${id}/content`);
  const verified = menu.selected === expected.selected && menu.chatBarText === expected.chatBarText &&
    isDeepStrictEqual(menu.size, expected.size) && isDeepStrictEqual(menu.areas, expected.areas) &&
    digest(await image.arrayBuffer()) === DAAN_ART_SHA256;
  return { kind: "daan", verified, previous } as const;
}

async function prepare(token: string, previous: string) {
  const image = await fetch(BOOKING_ORIGIN + "/line/richmenu-daan.png", { cache: "no-store", redirect: "error" });
  if (!image.ok) throw new Error("Image unavailable");
  const bytes = await image.arrayBuffer();
  if (digest(bytes) !== DAAN_ART_SHA256) throw new Error("Stale image");
  const body = JSON.stringify({ ...richMenuDefinition(), name: DAAN_MENU_PREFIX + previous });
  const created = await line(token, "POST", API + "/richmenu", body);
  const id = menuId((await created.json()).richMenuId);
  if (id === previous) throw new Error("Unexpected menu");
  try {
    await line(token, "POST", `${DATA_API}/richmenu/${id}/content`, bytes, "image/png");
    const check = await inspect(token, id);
    if (!check.verified || check.previous !== previous) throw new Error("Upload mismatch");
    return id;
  } catch (error) {
    // Only this newly created, never-linked draft can be discarded.
    await line(token, "DELETE", API + "/richmenu/" + id).catch(() => {});
    throw error;
  }
}

export type DaanAction = "inspect-daan" | "publish-daan" | "restore-daan";

/** Owner-only, default customer account only. Never touch a per-user menu or a branch token. */
export async function daanMenu(token: string, action: DaanAction, expectedVersion?: string) {
  const account = await daanCustomerAccount(token);
  if (!account) throw new Error("Account not verified");
  const before = await current(token);
  const versionOf = (id: string) => digest(account + ":" + id);
  const version = versionOf(before);
  const active = await inspect(token, before);
  if (action === "inspect-daan") {
    return { kind: active.kind, verified: active.verified, version, changed: false };
  }
  if (version !== expectedVersion) throw new Error("Recheck default");

  let target: string;
  if (action === "restore-daan") {
    if (active.kind !== "daan") throw new Error("No previous menu");
    target = active.previous;
    if (target !== EMPTY && (await inspect(token, target)).kind !== "original") throw new Error("Unknown previous menu");
  } else {
    if (active.verified) return { kind: active.kind, verified: true, version, changed: false };
    if (active.kind === "daan") throw new Error("Investigate existing menu");
    target = await prepare(token, before);
  }
  // Check again after uploading. Never delete a potentially active menu on timeout.
  if (await current(token) !== before) throw new Error("Default changed");
  if (target === EMPTY) await line(token, "DELETE", DEFAULT);
  else await line(token, "POST", DEFAULT + "/" + target);
  return { version: versionOf(target), changed: true };
}
