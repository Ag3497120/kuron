// kuron connect: kuron as a connector for Claude (a remote MCP server on Cloudflare Workers).
//   /mcp                      the tools (server/tools.js), only with a token from the sign-in below
//   /authorize, /callback     Claude's sign-in: consent, then GitHub (server/signin.js)
//   /oauth/token, /.well-known/…   answered by Cloudflare's OAuth library
//   /, /s/<stage>             the person's own page for a stage, signed in with GitHub (server/view.js)
// It calls no model and holds no Anthropic key: the model is the Claude the person is talking to.
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import mcp from "./server/mcp.js";
import { authorize, callback, viewCallback, page } from "./server/signin.js";
import { view } from "./server/view.js";

const site = {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/authorize") return authorize(request, env);
    if (path === "/callback") return callback(request, env);
    if (path === "/callback/view") return viewCallback(request, env);
    return view(request, env);
  },
};
let provider = null;
const make = (origin) => new OAuthProvider({
  apiRoute: "/mcp", apiHandler: mcp, defaultHandler: site,
  authorizeEndpoint: "/authorize", tokenEndpoint: "/oauth/token",
  scopesSupported: ["kuron", "offline_access"], requiredScopes: ["kuron"],
  resourceMetadata: { resource: origin + "/mcp", authorization_servers: [origin], resource_name: "kuron" },
  clientIdMetadataDocumentEnabled: true, // Claude says who it is with a document it publishes; nobody else can register
  refreshTokenIdleTTL: 60 * 86400,       // stays connected while it is used, ends after 60 quiet days
});
export default {
  fetch(request, env, ctx) {
    const need = ["PUBLIC_ORIGIN", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "SESSION_SECRET", "ALLOWED_GITHUB_IDS"].filter((k) => !String(env[k] || "").trim());
    if (need.length) return page(503, "準備中です", `<p>まだ入っていない設定: ${need.join(", ")}</p>`);
    provider ||= make(env.PUBLIC_ORIGIN);
    return provider.fetch(request, env, ctx);
  },
};
