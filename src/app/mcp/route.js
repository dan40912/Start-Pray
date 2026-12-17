import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateMcpOwner, MCP_SCOPES, readMcpConfig } from "@/lib/mcp-owner-auth";
import { createPrayerMcp, PRAYER_TOOL_SCOPES } from "@/lib/mcp-prayer-tools";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const maxBodySize = 24 * 1024;

async function readBody(request) {
  if (Number(request.headers.get("content-length")) > maxBodySize) {
    throw Object.assign(new Error("Request body is too large."), { status: 413 });
  }
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing request body.");

  let size = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBodySize) {
      await reader.cancel();
      throw Object.assign(new Error("Request body is too large."), { status: 413 });
    }
    chunks.push(value);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid MCP request.");
  return body;
}

function scopeChallenge(config, scope) {
  return `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${config.metadata}"`;
}

async function handle(request) {
  let config;
  try {
    config = readMcpConfig();
  } catch {
    return new Response(null, { status: 503 });
  }
  if (!config) return new Response(null, { status: 404 });

  const origin = request.headers.get("origin");
  if (request.headers.get("host") !== config.host || (origin && !config.allowedOrigins.has(origin))) {
    return Response.json({ error: "Untrusted host or origin." }, { status: 403 });
  }

  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin" });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Expose-Headers", "WWW-Authenticate, MCP-Protocol-Version");
  }
  if (request.method === "OPTIONS") {
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, MCP-Protocol-Version");
    return new Response(null, { status: 204, headers });
  }

  try {
    const auth = await authenticateMcpOwner(request, config);
    if (!auth) {
      const tokenProvided = request.headers.has("authorization");
      const challenge = tokenProvided ? 'Bearer error="invalid_token"' : "Bearer";
      headers.set("WWW-Authenticate", `${challenge}${tokenProvided ? "," : ""} resource_metadata="${config.metadata}"`);
      return new Response(null, { status: 401, headers });
    }
    if (!Object.values(MCP_SCOPES).some((scope) => auth.scopes.has(scope))) {
      headers.set("WWW-Authenticate", scopeChallenge(config, MCP_SCOPES.read));
      return new Response(null, { status: 403, headers });
    }
    if (request.method !== "POST") {
      headers.set("Allow", "POST, OPTIONS");
      return new Response(null, { status: 405, headers });
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return Response.json({ error: "Use application/json." }, { status: 415, headers });
    }
    let body;
    try {
      body = await readBody(request);
    } catch (error) {
      const status = error.status || 400;
      return Response.json({ jsonrpc: "2.0", id: null, error: {
        code: status === 413 ? -32600 : -32700,
        message: status === 413 ? "Request body is too large." : "Invalid JSON-RPC request.",
      } }, { status, headers });
    }

    if (body.method === "tools/call") {
      const scope = PRAYER_TOOL_SCOPES.get(body.params?.name);
      if (scope && !auth.scopes.has(scope)) {
        headers.set("WWW-Authenticate", scopeChallenge(config, scope));
        return new Response(null, { status: 403, headers });
      }
    }

    const server = createPrayerMcp({ ...auth, origin: config.origin });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      const response = await transport.handleRequest(request, { parsedBody: body });
      const responseHeaders = new Headers(response.headers);
      headers.forEach((value, key) => responseHeaders.set(key, value));
      return new Response(response.body, { status: response.status, headers: responseHeaders });
    } finally {
      await server.close();
    }
  } catch {
    console.error("[start-pray-mcp] Request could not be completed.");
    return new Response(null, { status: 503, headers });
  }
}

export { handle as GET, handle as POST, handle as DELETE, handle as OPTIONS };
