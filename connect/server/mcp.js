// MCP over HTTP (Streamable HTTP): one POST, one JSON answer. The server keeps nothing between requests and never speaks
// first, so it opens no event stream (GET is refused, as the protocol allows). It is reached only behind the sign-in
// (worker.js): ctx.props says who is asking.
import { answer } from "../../lib/mcp-core.js";
import { TOOLS, INSTRUCTIONS, callTool } from "./tools.js";
import { isAllowed } from "./signin.js";

export const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const MAX = 2_000_000;
const rpcError = (status, code, message) => Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status });

export default {
  async fetch(request, env, ctx) {
    // taken off the list after signing in: refused from the next call on
    if (!isAllowed(env, ctx.props?.id) || !ctx.auth?.scope?.includes("kuron")) return rpcError(403, -32001, "this account may not use this kuron");
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
    const asked = request.headers.get("mcp-protocol-version");
    if (asked && !VERSIONS.includes(asked)) return rpcError(400, -32000, "unsupported protocol version: " + asked.slice(0, 40));
    const body = await request.text();
    if (body.length > MAX) return rpcError(413, -32600, "the request is too large");
    let msg;
    try { msg = JSON.parse(body); } catch { return rpcError(400, -32700, "the request is not JSON"); }
    const origin = new URL(request.url).origin;
    const at = { db: env.DB, owner: ctx.props.id, now: () => new Date(), link: (id) => `${origin}/s/${id}` };
    const server = { name: "kuron", version: "0.1.0", instructions: INSTRUCTIONS, versions: VERSIONS, tools: TOOLS, call: (name, args) => callTool(at, name, args) };
    const list = Array.isArray(msg) ? msg : [msg];
    if (!list.length || list.length > 20 || list.some((m) => !m || typeof m !== "object" || Array.isArray(m))) return rpcError(400, -32600, "not a JSON-RPC message");
    const out = [];
    for (const m of list) if (m.method) { const r = await answer(m, server); if (r) out.push(r); }
    if (!out.length) return new Response(null, { status: 202 });
    return Response.json(Array.isArray(msg) ? out : out[0], { headers: { "cache-control": "no-store" } });
  },
};
