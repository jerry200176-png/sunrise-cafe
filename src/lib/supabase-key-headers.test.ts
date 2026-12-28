import { describe, expect, it } from "vitest";
import { supabaseKeyHeaders } from "./supabase-key-headers";

describe("supabaseKeyHeaders", () => {
  it("legacy JWT key: sends apikey and Bearer", () => {
    expect(supabaseKeyHeaders("eyJfake.legacy.key")).toEqual({
      apikey: "eyJfake.legacy.key",
      Authorization: "Bearer eyJfake.legacy.key",
    });
  });
  it("new secret key: apikey only, never Bearer", () => {
    expect(supabaseKeyHeaders("sb_secret_fake")).toEqual({ apikey: "sb_secret_fake" });
  });
  it("new publishable key with a signed-in user keeps the user's Bearer", () => {
    expect(supabaseKeyHeaders("sb_publishable_fake", "user.jwt.value")).toEqual({
      apikey: "sb_publishable_fake",
      Authorization: "Bearer user.jwt.value",
    });
  });
});
