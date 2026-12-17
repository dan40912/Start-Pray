import { readMcpConfig, MCP_SCOPES } from "@/lib/mcp-owner-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  let config;
  try {
    config = readMcpConfig();
  } catch {
    return new Response(null, { status: 503 });
  }
  if (!config) return new Response(null, { status: 404 });
  return Response.json({
    resource: config.resource,
    authorization_servers: [config.issuer],
    scopes_supported: Object.values(MCP_SCOPES),
    bearer_methods_supported: ["header"],
    resource_name: "Start Pray",
  }, { headers: { "Cache-Control": "no-store" } });
}
