import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { UnauthorizedError } from "@modelcontextprotocol/sdk/client/auth.js";
import { PrismaClient } from "@prisma/client";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const local = new Set(["127.0.0.1", "localhost", "[::1]"]);
const source = new URL(process.env.DATABASE_URL);
assert(local.has(source.hostname), "The MCP fixture must use a loopback MySQL server.");
const databaseName = `startpray_mcp_qa_${Date.now()}`;
const target = new URL(source);
target.pathname = `/${databaseName}`;
const admin = new PrismaClient({ datasourceUrl: source.href });
const db = new PrismaClient({ datasourceUrl: target.href });
const scopes = ["prayers:read", "prayers:reply", "prayers:create"];
const subject = "fixture-owner";
const clientId = "start-pray-local-fixture";
const redirect = "http://127.0.0.1:49152/oauth/callback";
const state = randomUUID();
const codes = new Map();
const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
const jwk = { ...await exportJWK(publicKey), alg: "RS256", kid: "fixture" };

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

const portReservation = createServer();
const appOrigin = await listen(portReservation);
await new Promise((resolve) => portReservation.close(resolve));
const resource = `${appOrigin}/mcp`;

function sendJson(response, body, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

async function token(overrides = {}, expires = "5m") {
  return new SignJWT({
    iss: issuer, sub: subject, aud: resource, client_id: clientId, scope: scopes.join(" "),
    ...overrides,
  })
    .setProtectedHeader({ alg: "RS256", kid: "fixture", typ: "at+jwt" })
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(privateKey);
}

// Test-only authorization server on an ephemeral loopback port. It represents
// an already-authenticated fixture account and never ships with Start Pray.
const oauth = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, issuer);
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      return sendJson(response, {
        issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`, response_types_supported: ["code"],
        grant_types_supported: ["authorization_code"], code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"], scopes_supported: scopes,
      });
    }
    if (url.pathname === "/jwks") return sendJson(response, { keys: [jwk] });
    if (url.pathname === "/authorize") {
      const params = url.searchParams;
      assert.equal(params.get("client_id"), clientId);
      assert.equal(params.get("redirect_uri"), redirect);
      assert.equal(params.get("resource"), resource);
      assert.equal(params.get("response_type"), "code");
      assert.equal(params.get("code_challenge_method"), "S256");
      assert.equal(params.get("state"), state);
      const challenge = params.get("code_challenge");
      assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
      const code = randomUUID();
      codes.set(code, challenge);
      const callback = new URL(redirect);
      callback.searchParams.set("code", code);
      callback.searchParams.set("state", state);
      response.writeHead(302, { Location: callback.href }).end();
      return;
    }
    if (url.pathname === "/token" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const params = new URLSearchParams(body);
      const code = params.get("code");
      const challenge = codes.get(code);
      assert.equal(params.get("grant_type"), "authorization_code");
      assert.equal(params.get("client_id"), clientId);
      assert.equal(params.get("redirect_uri"), redirect);
      assert.equal(params.get("resource"), resource);
      assert(challenge);
      assert.equal(createHash("sha256").update(params.get("code_verifier")).digest("base64url"), challenge);
      codes.delete(code);
      return sendJson(response, { access_token: await token(), token_type: "Bearer", expires_in: 300 });
    }
    sendJson(response, { error: "not_found" }, 404);
  } catch (error) {
    console.error("Fixture OAuth request failed:", error.message);
    sendJson(response, { error: "invalid_grant" }, 400);
  }
});
const issuer = await listen(oauth);

function prismaCommand(env, ...args) {
  const result = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", ...args], { env, stdio: "pipe" });
  if (result.status !== 0) throw new Error(`Fixture Prisma command failed: ${args.join(" ")}`);
}

async function waitUntilReady() {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      if ((await fetch(`${appOrigin}/api/hello`)).ok) return;
    } catch { /* Wait for Next.js to listen. */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("MCP fixture server did not start.");
}

let createdDatabase = false;
let application;
let client;
const directory = await mkdtemp(join(tmpdir(), "start-pray-mcp-"));
const schema = join(directory, "schema.prisma");
try {
  await admin.$executeRawUnsafe(`CREATE DATABASE \`${databaseName}\``);
  createdDatabase = true;
  const env = { ...process.env, DATABASE_URL: target.href };
  // Start from the schema just before the MCP migration to exercise the SQL.
  const baseline = (await readFile("prisma/schema.prisma", "utf8"))
    .replace(/model McpWrite \{[\s\S]*?\n\}\r?\n\r?\n/, "")
    .replace(/(model PrayerResponse \{[\s\S]*?\bmessage\s+String)\s+@db\.Text/, "$1");
  await writeFile(schema, baseline);
  prismaCommand(env, "db", "push", "--skip-generate", "--schema", schema);
  prismaCommand(env, "db", "execute", "--schema", schema, "--file",
    "prisma/migrations/20261217000100_add_mcp_writes/migration.sql");

  const owner = await db.user.create({ data: {
    email: "owner@example.test", createdAt: new Date("2025-01-01T00:00:00Z"),
  } });
  const other = await db.user.create({ data: { email: "other@example.test" } });
  const category = await db.homePrayerCategory.create({ data: { name: "測試分類", slug: "fixture" } });
  const seed = (title, flags = {}) => db.homePrayerCard.create({ data: {
    slug: randomUUID(), title, description: "這是測試代禱。", image: "", tags: [], meta: [],
    detailsHref: "", categoryId: category.id, ownerId: other.id, ...flags,
  } });
  const visible = await seed("Fixture public prayer");
  const hidden = await Promise.all([
    seed("Fixture private prayer", { isPrivate: true }),
    seed("Fixture blocked prayer", { isBlocked: true }),
    seed("Fixture pending prayer", { needsReview: true }),
  ]);

  application = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", new URL(appOrigin).port], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...env, NEXT_BUILD_DIR: ".next/mcp-local-qa", MCP_ENABLED: "true",
      MCP_ORIGIN: appOrigin, MCP_OAUTH_ISSUER: issuer, MCP_OAUTH_JWKS_URL: `${issuer}/jwks`,
      MCP_OAUTH_OWNER_SUB: subject, MCP_OAUTH_CLIENT_ID: clientId, MCP_OWNER_USER_ID: owner.id,
      MCP_ALLOWED_ORIGINS: "", RESEND_API_KEY: "", MAIL_FROM: "", ANALYTICS_ENABLED: "false",
    },
  });
  await waitUntilReady();
  const metadata = await fetch(`${appOrigin}/.well-known/oauth-protected-resource/mcp`);
  assert.equal(metadata.status, 200);
  assert.equal((await metadata.json()).resource, resource);
  const rpc = (method, params, accessToken, extraHeaders = {}) => fetch(resource, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Accept: "application/json, text/event-stream",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}), ...extraHeaders,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const denied = await rpc("tools/list");
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get("www-authenticate"), /oauth-protected-resource\/mcp/);

  let authorizationUrl;
  let verifier;
  let tokens;
  const authProvider = {
    redirectUrl: redirect,
    clientMetadata: {
      client_name: "Start Pray local QA", redirect_uris: [redirect],
      grant_types: ["authorization_code"], response_types: ["code"],
      token_endpoint_auth_method: "none", scope: scopes.join(" "),
    },
    clientInformation: () => ({ client_id: clientId, issuer }),
    state: () => state,
    tokens: () => tokens,
    saveTokens: (value) => { tokens = value; },
    redirectToAuthorization: (value) => { authorizationUrl = value; },
    saveCodeVerifier: (value) => { verifier = value; },
    codeVerifier: () => verifier,
  };
  const transport = new StreamableHTTPClientTransport(new URL(resource), { authProvider });
  const identity = { name: "Start Pray local QA", version: "1.0.0" };
  await assert.rejects(new Client(identity).connect(transport), UnauthorizedError);
  const authorization = await fetch(authorizationUrl, { redirect: "manual" });
  assert.equal(authorization.status, 302);
  const callback = new URL(authorization.headers.get("location"));
  assert.equal(callback.searchParams.get("state"), state);
  await transport.finishAuth(callback.searchParams.get("code"));
  assert(tokens?.access_token);
  client = new Client(identity);
  await client.connect(new StreamableHTTPClientTransport(new URL(resource), { authProvider }));
  assert.equal((await client.listTools()).tools.length, 4);
  const call = (name, args) => client.callTool({ name, arguments: args });

  const listed = await call("list_latest_prayers", {});
  assert.deepEqual(listed.structuredContent.prayers.map((card) => card.id), [visible.id]);
  for (const card of hidden) {
    assert((await call("get_prayer", { prayer_id: card.id })).isError);
    assert((await call("reply_to_prayer", {
      prayer_id: card.id, message: "這則內容不應收到回應。", request_id: randomUUID(),
    })).isError);
  }
  assert.equal((await rpc("tools/list", undefined, await token({ sub: "different-owner" }))).status, 401);
  assert.equal((await rpc("tools/list", undefined, await token({ aud: "https://other.example.test/mcp" }))).status, 401);
  assert.equal((await rpc("tools/list", undefined, await token({ client_id: "other-client" }))).status, 401);
  assert.equal((await rpc("tools/list", undefined, await token({}, 1))).status, 401);
  assert.equal((await rpc("tools/list", undefined, tokens.access_token, { Origin: "https://other.example.test" })).status, 403);
  const scopeDenied = await rpc("tools/call", { name: "create_prayer" }, await token({ scope: scopes[0] }));
  assert.equal(scopeDenied.status, 403);
  assert.match(scopeDenied.headers.get("www-authenticate"), /insufficient_scope.*prayers:create/);

  const reply = {
    prayer_id: visible.id, message: "願你和家人有平安，願你們在困難中得到安慰。".repeat(16),
    request_id: randomUUID(),
  };
  const firstReply = await call("reply_to_prayer", reply);
  const repeatedReply = await call("reply_to_prayer", reply);
  assert.equal(firstReply.structuredContent?.status, "published", JSON.stringify(firstReply));
  assert.deepEqual(firstReply.structuredContent, repeatedReply.structuredContent);
  assert.equal(await db.prayerResponse.count({ where: { homeCardId: visible.id, responderId: owner.id } }), 1);
  const refreshed = await call("get_prayer", { prayer_id: visible.id });
  assert.equal(refreshed.structuredContent.responses[0].message, reply.message);
  const tooSoon = await call("reply_to_prayer", { ...reply, request_id: randomUUID() });
  assert.equal(tooSoon.structuredContent?.status, 429);

  const request = {
    title: "願家人平安也能聽見彼此的需要".repeat(3), description: "請為家人禱告。",
    category_slug: category.slug, request_id: randomUUID(),
  };
  const created = await call("create_prayer", request);
  assert.equal(created.structuredContent?.status, "private", JSON.stringify(created));
  assert.deepEqual((await call("create_prayer", request)).structuredContent, created.structuredContent);
  assert((await call("create_prayer", { ...request, description: "改用相同請求編號" })).isError);
  assert((await call("get_prayer", { prayer_id: created.structuredContent.prayer_id })).isError);
  const publicRequest = { ...request, request_id: randomUUID(), visibility: "public" };
  const [publicA, publicB] = await Promise.all([
    call("create_prayer", publicRequest), call("create_prayer", publicRequest),
  ]);
  assert.equal(publicA.structuredContent?.status, "published", JSON.stringify(publicA));
  assert.deepEqual(publicA.structuredContent, publicB.structuredContent);
  assert.equal(await db.mcpWrite.count(), 3);
  assert.equal(await db.homePrayerCard.count({ where: { ownerId: owner.id } }), 2);
  const siteResponse = await fetch(`${appOrigin}/api/home-cards?sort=recent`);
  assert.equal(siteResponse.status, 200);
  const siteCards = await siteResponse.json();
  assert(siteCards.some((card) => card.id === publicA.structuredContent.prayer_id));
  assert(!siteCards.some((card) => card.id === created.structuredContent.prayer_id));
  await db.user.update({ where: { id: owner.id }, data: { isBlocked: true } });
  assert.equal((await rpc("tools/list", undefined, tokens.access_token)).status, 401);
  console.log("Passed: OAuth discovery and PKCE, owner lock, scope checks, private filtering, read, reply and create, and duplicate retry handling.");
} finally {
  await client?.close().catch(() => {});
  if (application && application.exitCode === null) {
    // Next dev forks a server process. Terminate this fixture process tree.
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(application.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      application.kill();
    }
  }
  oauth.closeAllConnections();
  oauth.close();
  await db.$disconnect();
  if (createdDatabase && /^startpray_mcp_qa_[0-9]+$/.test(databaseName)) {
    await admin.$executeRawUnsafe(`DROP DATABASE \`${databaseName}\``);
  }
  await admin.$disconnect();
  await unlink(schema).catch(() => {});
  await rmdir(directory).catch(() => {});
}
