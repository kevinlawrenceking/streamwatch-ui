import { afterEach, describe, expect, it, vi } from "vitest";

import { messageFromErrorBody } from "@/lib/httpFailure";
import { makeGetJson, upstreamFetch, UpstreamError } from "@/lib/server/upstream";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("messageFromErrorBody (Flutter HttpFailure parity)", () => {
  it("reads the podcast handler envelope {error: string}", () => {
    expect(messageFromErrorBody(500, '{"error":"Failed to list episodes"}')).toBe("Failed to list episodes");
  });
  it("reads the auth envelope {code, message}", () => {
    expect(messageFromErrorBody(403, '{"code":"ERR_FORBIDDEN","message":"admin access required"}')).toBe("admin access required");
  });
  it("reads nested {error: {code, message}}", () => {
    expect(messageFromErrorBody(400, '{"error":{"code":"X","message":"bad thing"}}')).toBe("bad thing");
  });
  it("falls back by status for empty or non-JSON bodies", () => {
    expect(messageFromErrorBody(401, "")).toBe("Unauthorized");
    expect(messageFromErrorBody(404, "404 page not found\n")).toBe("Not found");
    expect(messageFromErrorBody(418, "")).toBe("HTTP error 418");
  });
});

describe("upstream client", () => {
  it("sends the bearer token and query, and returns JSON on 200", async () => {
    vi.stubEnv("STREAMWATCH_API_BASE_URL", "https://api.example.test/");
    const fetchMock = vi.fn(async () => new Response('{"items":[],"total":0}', { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const data = await makeGetJson(upstreamFetch, "tok")<{ total: number }>("/api/v1/podcast-episodes", { page: "1", skip: undefined });
    expect(data.total).toBe(0);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.toString()).toBe("https://api.example.test/api/v1/podcast-episodes?page=1");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });

  it("maps a non-200 to UpstreamError with kind and server message", async () => {
    vi.stubEnv("STREAMWATCH_API_BASE_URL", "https://api.example.test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"code":"ERR_FORBIDDEN","message":"admin access required"}', { status: 403 })));
    await expect(makeGetJson(upstreamFetch, "tok")("/api/v1/podcast-episodes")).rejects.toMatchObject({
      status: 403,
      kind: "forbidden",
      message: "admin access required",
    });
  });

  it("maps a bare 401 to an unauthenticated error", async () => {
    vi.stubEnv("STREAMWATCH_API_BASE_URL", "https://api.example.test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 401 })));
    await expect(makeGetJson(upstreamFetch, "tok")("/api/v1/me")).rejects.toMatchObject({ status: 401, kind: "unauthenticated", message: "Unauthorized" });
  });

  it("maps network failure to a 502 network error", async () => {
    vi.stubEnv("STREAMWATCH_API_BASE_URL", "https://api.example.test");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const err = (await makeGetJson(upstreamFetch, null)("/api/v1/podcasts").catch((e: unknown) => e)) as UpstreamError;
    expect(err).toBeInstanceOf(UpstreamError);
    expect(err).toMatchObject({ status: 502, kind: "network" });
    expect(err.message).toMatch(/Unable to reach the StreamWatch API: fetch failed/);
  });

  it("rejects a non-JSON 200 rather than inventing data", async () => {
    vi.stubEnv("STREAMWATCH_API_BASE_URL", "https://api.example.test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>gateway</html>", { status: 200 })));
    await expect(makeGetJson(upstreamFetch, null)("/api/v1/podcasts")).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/non-JSON/) });
  });

  it("refuses a plain-http API base URL outside localhost", async () => {
    vi.stubEnv("STREAMWATCH_API_BASE_URL", "http://api.example.test");
    await expect(upstreamFetch("/api/v1/me")).rejects.toThrow(/must use https/);
  });
});
