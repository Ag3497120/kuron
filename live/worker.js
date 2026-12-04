import { route } from "./server/router.js";
import { makeCallModel } from "./server/model.js";

export default { fetch(request, env, ctx) {
  return route(request, env, { fetch: (url, init) => fetch(url, init), now: () => new Date(), waitUntil: (p) => ctx.waitUntil(p), callModel: makeCallModel(env) });
} };
