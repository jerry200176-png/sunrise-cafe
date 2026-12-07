import { afterEach, describe, expect, it, vi } from "vitest";
import {
  __resetMemoryRateLimitForTests,
  getRateLimitMode,
  guestRateLimitId,
  rateLimit,
} from "./rate-limit";

afterEach(() => {
  vi.unstubAllEnvs();
  __resetMemoryRateLimitForTests();
});

describe("guestRateLimitId", () => {
  it("without phone uses IP only", () => {
    expect(guestRateLimitId("1.2.3.4", null)).toBe("ip:1.2.3.4");
  });

  it("with phone includes stable hash", () => {
    const a = guestRateLimitId("1.2.3.4", "0912345678");
    const b = guestRateLimitId("1.2.3.4", "0912-345-678");
    expect(a).toBe(b);
    expect(a).toMatch(/^ip:1\.2\.3\.4:ph:[a-f0-9]{16}$/);
  });

  it("different phones produce different keys", () => {
    const a = guestRateLimitId("1.2.3.4", "0912345678");
    const b = guestRateLimitId("1.2.3.4", "0987654321");
    expect(a).not.toBe(b);
  });
});

describe("getRateLimitMode / memory enforce", () => {
  it("uses memory when Upstash unset (not fail-open)", () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", undefined);
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", undefined);
    vi.stubEnv("RATE_LIMIT_DISABLED", undefined);
    expect(getRateLimitMode()).toBe("memory");
  });

  it("memory limiter rejects after quota", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", undefined);
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", undefined);
    __resetMemoryRateLimitForTests();
    for (let i = 0; i < 5; i++) {
      const r = await rateLimit("ip:test-login", "login");
      expect(r.success).toBe(true);
      expect(r.mode).toBe("memory");
    }
    const blocked = await rateLimit("ip:test-login", "login");
    expect(blocked.success).toBe(false);
    expect(blocked.remaining).toBe(0);
  });
});

it("enforces the memory quota during Upstash timeouts and resumes using Redis when it responds", async () => {
  const limit = vi.fn().mockResolvedValue({
    success: true, limit: 0, remaining: 0, reset: 0, reason: "timeout",
  });
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://synthetic.invalid");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "synthetic-token");
  vi.resetModules();
  vi.doMock("@upstash/redis", () => ({ Redis: { fromEnv: () => ({}) } }));
  vi.doMock("@upstash/ratelimit", () => ({
    Ratelimit: class {
      static slidingWindow() { return {}; }
      limit = limit;
    },
  }));

  try {
    const { rateLimit: configuredRateLimit } = await import("./rate-limit");
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await configuredRateLimit("synthetic:login", "login");
      expect(result).toMatchObject({ success: true, limit: 5, mode: "memory" });
    }
    const blocked = await configuredRateLimit("synthetic:login", "login");
    expect(blocked).toMatchObject({ success: false, remaining: 0, mode: "memory" });

    limit.mockResolvedValueOnce({ success: false, limit: 5, remaining: 0, reset: 100, reason: "cacheBlock" });
    const deniedByRedis = await configuredRateLimit("synthetic:login", "login");
    expect(deniedByRedis).toMatchObject({ success: false, reset: 100, mode: "upstash" });

    limit.mockResolvedValueOnce({ success: true, limit: 5, remaining: 4, reset: 200 });
    const allowedByRedis = await configuredRateLimit("synthetic:login", "login");
    expect(allowedByRedis).toMatchObject({ success: true, remaining: 4, mode: "upstash" });
  } finally {
    vi.doUnmock("@upstash/ratelimit");
    vi.doUnmock("@upstash/redis");
    vi.resetModules();
  }
});
