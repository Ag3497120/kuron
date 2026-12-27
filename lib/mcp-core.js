// What an MCP server answers, whatever carries the messages: standard input and output (lib/mcp.js) or HTTP
// (connect/server/mcp.js). It knows nothing about kuron's hands: it lists the tools it is given and forwards each call
// to `call(name, args)`. Plain JavaScript, no Node APIs.

// One JSON-RPC message in, its answer out (null: a notification, nothing to answer).
// versions: the protocol versions this carrier speaks, newest first; without it, whatever the client asks for is echoed.
export async function answer(msg, { name = "kuron", version = "0.1.0", instructions = "", versions = null, tools, call }) {
  const { id, method, params } = msg;
  if (id === undefined) return null;
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  try {
    if (method === "initialize") {
      const asked = params?.protocolVersion;
      const protocolVersion = versions ? (versions.includes(asked) ? asked : versions[0]) : asked || "2025-06-18";
      return ok({ protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version }, ...(instructions ? { instructions } : {}) });
    }
    if (method === "tools/list") return ok({ tools: tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.input, ...(t.annotations ? { annotations: t.annotations } : {}) })) });
    if (method === "tools/call") {
      const r = await call(params.name, params.arguments || {});
      return ok({ content: r.content, isError: !!r.isError });
    }
    if (method === "ping") return ok({});
    return { jsonrpc: "2.0", id, error: { code: -32601, message: "unknown method " + method } };
  } catch (e) { return ok({ content: [{ type: "text", text: "error: " + e.message }], isError: true }) }
}
