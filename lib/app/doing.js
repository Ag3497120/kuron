// What the models are doing now, told only by the signs of life they really gave: the lines a claude prints while it works
// (`--output-format stream-json`), the pieces of a local model's reply, the hands it calls, what a check prints. Nothing
// here is guessed and nothing is called "stuck": a run that is silent says when it last gave a sign (last) and whether its
// process is still there (alive), and the person judges. The page says it in words (app/doing.js).
//
// A run's state, and what each comes from:
//   queued    waits for the one before it            starting  the process was started, no line of it yet
//   asked     the request is with the model, nothing of the answer has come
//   thinking  thinking blocks (n: tokens, as claude estimates them)
//   writing   the text of its answer (n: characters so far)
//   giving    it writes what it hands to a tool (name, n: characters so far)
//   using     the tool is at work (name, on: the first short word of its input)
//   agents    only its agents are still at work (agents: how many)
//   retry     the call to the model failed and is tried again (n of most, why, wait in ms)
//   compacting  claude shortens the conversation      reply   a piece of the reply came (a model that tells no more)
//   checking  the check's command runs
const short = (input) => { const v = Object.values(input && typeof input === "object" ? input : {}).find((x) => typeof x === "string" && x.trim()); return v ? (v.trim().length > 60 ? v.trim().slice(0, 59) + "…" : v.trim()) : "" };
const hand = (name) => String(name || "").replace(/^mcp__kuron__/, "");

export function createDoing({ tell = () => {}, now = Date.now, every = 500 } = {}) {
  const runs = new Map(), ended = [];
  let seq = 0, timer = null, told = 0;
  const view = () => ({ now: now(), runs: [...runs.values()].map((r) => ({ ...r.v, alive: r.alive ? !!r.alive() : null })), ended: ended.slice() });
  const say = () => { clearTimeout(timer); timer = null; told = now(); tell(view()) };
  // a new state is told at once; that a run goes on in the same state, twice a second at most
  const later = () => { if (!timer) { timer = setTimeout(say, Math.max(0, every - (now() - told))); timer.unref?.() } };

  // what: reply | press | check | job; alive(): whether its process is still there (left out when it has none of its own)
  function begin({ what, conv = null, title = "", model = "", state = "starting", alive = null, job = null }) {
    const at = now(), v = { id: ++seq, what, conv, title: String(title).slice(0, 80), model, began: at, last: at, since: at, state, signs: 0, ...(job ? { job } : {}) };
    const run = { v, alive }, tools = new Map(), agents = new Set(), seen = new Set();
    // what it did so far, by the names of the tools it called: said beside what it does now
    const did = (name, key) => { if (seen.has(key)) return; seen.add(key); (v.did ||= {})[name] = (v.did[name] || 0) + 1 };
    let block = null, over = false;
    runs.set(v.id, run);
    say();
    const sign = () => { v.last = now(); v.signs++ };
    function to(state, more = {}) {
      if (over) return;
      const same = v.state === state && (v.name ?? "") === (more.name ?? "");
      for (const k of ["name", "on", "n", "most", "why", "wait"]) delete v[k];
      Object.assign(v, { state }, more);
      if (same) return later();
      v.since = now();
      say();
    }
    const working = () => { const t = [...tools.values()].at(-1); t ? to("using", t) : to("asked") };
    const grow = (state, by, more = {}) => to(state, { ...more, n: (v.state === state && v.n ? v.n : 0) + by });
    // one line of a claude's stream-json; any other line is a sign of life and nothing more
    function line(l) {
      if (over) return;
      let ev = null;
      try { ev = typeof l === "string" ? JSON.parse(l) : l } catch {}
      sign();
      if (!ev || typeof ev !== "object") return later();
      if (ev.type === "system") {
        if (/^task_/.test(ev.subtype) && ev.task_id) {
          const done = ev.subtype === "task_notification" || /^(completed|failed|killed|stopped)$/.test(ev.patch?.status || "");
          done ? agents.delete(ev.task_id) : ev.subtype !== "task_updated" && agents.add(ev.task_id);
          if (agents.size) v.agents = agents.size; else delete v.agents;
          return v.state === "agents" && !agents.size ? to("asked") : later();
        }
        if (ev.subtype === "api_retry") return to("retry", { n: ev.attempt, most: ev.max_retries, why: String(ev.error_status ?? ev.error ?? ""), wait: ev.retry_delay_ms });
        if (ev.subtype === "thinking_tokens") return to("thinking", { n: ev.estimated_tokens });
        if (ev.subtype === "status" && ev.status === "compacting") return to("compacting");
        if (ev.subtype === "init" || (ev.subtype === "status" && ev.status === "requesting")) return v.state === "starting" || ev.subtype === "status" ? to("asked") : later();
        return later();
      }
      if (ev.parent_tool_use_id) return later(); // an agent's own work: it lives, and its row in the reply says the rest
      if (ev.type === "stream_event") {
        const e = ev.event || {}, d = e.delta || {};
        if (e.type === "content_block_start") {
          block = e.content_block?.type;
          if (block === "tool_use") return to("giving", { name: hand(e.content_block.name), n: 0 });
          if (/thinking/.test(block || "")) return to("thinking", v.state === "thinking" && v.n ? { n: v.n } : {});
          if (block === "text") return to("writing", { n: 0 });
        }
        if (d.type === "text_delta") return grow("writing", d.text.length);
        if (d.type === "input_json_delta") return grow("giving", String(d.partial_json || "").length, { name: v.name || "" });
        if (d.type === "thinking_delta") return v.state === "thinking" ? later() : to("thinking");
        return later();
      }
      if (ev.type === "assistant") {
        for (const b of ev.message?.content || []) if (b.type === "tool_use") did(hand(b.name), b.id ?? Symbol()), tools.set(b.id ?? hand(b.name), { name: hand(b.name), ...(short(b.input) ? { on: short(b.input) } : {}) });
        return tools.size ? working() : later();
      }
      if (ev.type === "user") {
        for (const b of Array.isArray(ev.message?.content) ? ev.message.content : []) if (b.type === "tool_result") tools.delete(b.tool_use_id);
        return working();
      }
      if (ev.type === "piece") return v.state === "checking" ? later() : to("reply");
      if (ev.type === "result") { tools.clear(); return agents.size ? to("agents") : later() }
      later();
    }
    return {
      id: v.id, line,
      state: (state, more) => (sign(), to(state, more)),
      // a hand called through the host: any model's sign of life, whether or not it prints lines
      hand(name, input) {
        if (over) return () => {};
        sign();
        // (a claude has already said that it calls this one: its own line of the answer comes a moment after the hand's end)
        const said = [...tools].find(([, t]) => t.name === name)?.[0], key = said ?? Symbol(name);
        if (!said) did(name, key), tools.set(key, { name, ...(short(input) ? { on: short(input) } : {}) });
        working();
        return () => { if (over) return; sign(); tools.delete(key) ? working() : later() };
      },
      steps(list) { v.steps = list; sign(); say() },
      behind(n) { if (n) v.behind = n; else delete v.behind; later() },
      // how: done | stopped | failed | needs (a job that waits for the designer) | next (it goes on as another run)
      end(how = "done") {
        if (over) return;
        over = true;
        runs.delete(v.id);
        if (how !== "next") { ended.unshift({ what: v.what, conv: v.conv, title: v.title, how, at: now(), ms: now() - v.began }); ended.length = Math.min(ended.length, 4) }
        say();
      },
    };
  }
  return { begin, view, close: () => clearTimeout(timer) };
}
