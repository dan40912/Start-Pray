import { createRemoteJWKSet, jwtVerify } from "jose";
import { ensureActiveCustomer } from "@/lib/customer-access";

export const MCP_SCOPES = {
  read: "prayers:read",
  reply: "prayers:reply",
  create: "prayers:create",
};

const keySets = new Map();
const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

function readUrl(value, allowLoopback) {
  const url = new URL(value);
  const local = allowLoopback && url.protocol === "http:" && loopbackHosts.has(url.hostname);
  if ((!local && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid MCP OAuth URL.");
  }
  return url;
}

export function readMcpConfig(env = process.env) {
  if (env.MCP_ENABLED !== "true") return null;
  const origin = readUrl(env.MCP_ORIGIN, true);
  if (origin.pathname !== "/") throw new Error("MCP_ORIGIN must be an origin.");
  const local = loopbackHosts.has(origin.hostname);
  const issuer = env.MCP_OAUTH_ISSUER;
  readUrl(issuer, local);
  const jwks = readUrl(env.MCP_OAUTH_JWKS_URL, local);
  const { MCP_OAUTH_OWNER_SUB: subject, MCP_OAUTH_CLIENT_ID: clientId, MCP_OWNER_USER_ID: ownerId } = env;
  if (![subject, clientId, ownerId].every((value) => value && value === value.trim())) {
    throw new Error("Incomplete MCP owner binding.");
  }
  const allowedOrigins = new Set([origin.origin]);
  for (const value of (env.MCP_ALLOWED_ORIGINS || "").split(",").map((entry) => entry.trim()).filter(Boolean)) {
    const url = readUrl(value, local);
    if (url.pathname !== "/") throw new Error("MCP_ALLOWED_ORIGINS must contain origins.");
    allowedOrigins.add(url.origin);
  }
  return {
    origin: origin.origin,
    host: origin.host,
    resource: `${origin.origin}/mcp`,
    metadata: `${origin.origin}/.well-known/oauth-protected-resource/mcp`,
    issuer, jwks, subject, clientId, ownerId, allowedOrigins,
  };
}

export async function authenticateMcpOwner(request, config) {
  const authorization = request.headers.get("authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_.-]+)$/i.exec(authorization);
  if (!match || match[1].length > 8192) return null;

  const keyUrl = config.jwks.href;
  if (!keySets.has(keyUrl)) keySets.set(keyUrl, createRemoteJWKSet(config.jwks));
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(match[1], keySets.get(keyUrl), {
      algorithms: ["RS256"],
      issuer: config.issuer,
      audience: config.resource,
      subject: config.subject,
      requiredClaims: ["exp", "iat"],
      maxTokenAge: "15 minutes",
    }));
  } catch {
    return null;
  }

  const clients = [claims.client_id, claims.azp].filter((value) => value !== undefined);
  if (!clients.length || clients.some((value) => value !== config.clientId)) return null;
  const scope = claims.scope ?? claims.scp;
  const scopes = new Set(typeof scope === "string" ? scope.split(/\s+/) : Array.isArray(scope) ? scope : []);
  try {
    const user = await ensureActiveCustomer(config.ownerId);
    return { member: { userId: user.id, sessionVersion: user.sessionVersion }, scopes };
  } catch (error) {
    if (error.code === "ACCOUNT_BLOCKED" || error.code === "UNAUTHENTICATED") return null;
    throw error;
  }
}
