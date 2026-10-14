import "server-only";

// Same default as the Flutter app (lib/utils/config.dart API_BASE_URL).
const DEFAULT_API_BASE_URL = "https://u0o3w9ciwh.execute-api.us-east-1.amazonaws.com";

export interface ServerConfig {
  apiBaseUrl: string;
  authRequired: boolean;
  secureCookies: boolean;
}

export function serverConfig(): ServerConfig {
  const raw = (process.env.STREAMWATCH_API_BASE_URL ?? DEFAULT_API_BASE_URL).trim();
  const apiBaseUrl = raw.replace(/\/+$/, "");
  const url = new URL(apiBaseUrl);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("STREAMWATCH_API_BASE_URL must use https (http is allowed only for localhost)");
  }
  return {
    apiBaseUrl,
    authRequired: (process.env.STREAMWATCH_AUTH_REQUIRED ?? "true").toLowerCase() !== "false",
    secureCookies: process.env.NODE_ENV === "production",
  };
}
