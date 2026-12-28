// One turn of the designer as Claude Code prints it (`claude -p --output-format stream-json`), read line by line: what it
// said, the tools it called, the work it gave to agents (ultracode), the models that answered, and what the turn used.
//
// A turn can hold more than one answer. A workflow runs in the background: claude says that it has started one, and when
// the workflow is done it answers again by itself, so init and result come once for each answer. Only the end of the
// process ends the turn, and only the last result counts. (As claude 2.1.352 prints it; the stand-in of the tests,
// test/fixtures/fake-claude.mjs, plays the same lines.)
import { claudeSaid } from "../llm.js";
import { otherModels } from "../model-name.js";

// How far a task, or an agent of a workflow, is: claude's words and the ones kept here. A word not listed stays as it is.
const STATES = { pending: "running", running: "running", start: "running", completed: "completed", done: "completed", failed: "failed", error: "failed", killed: "stopped", stopped: "stopped" };
const stateOf = (word) => (word == null ? "running" : (STATES[word] ?? String(word)));
const open = (x) => x.state === "running" || x.state === "waiting";
const seconds = (ms) => Math.round(ms / 100) / 10;
const brief = (input) => {
  const s = JSON.stringify(input ?? {});
  return s.length > 160 ? s.slice(0, 157) + "…" : s;
};

const USED = { in: "inputTokens", out: "outputTokens", cacheRead: "cacheReadInputTokens", cacheWrite: "cacheCreationInputTokens", cost: "costUSD" };
const sum = (list, name) => list.reduce((n, x) => n + (x?.[name] || 0), 0);
// { in, out, cacheRead, cacheWrite, cost } over all models of some tables such as modelUsage
const over = (tables) => Object.fromEntries(Object.entries(USED).map(([k, name]) => [k, sum(tables.flatMap((t) => Object.values(t || {})), name)]));
const NEW_SESSION = { cost: 0, tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 } };
// What a turn used, from its results, every agent included. Each result says what was used since the one before it
// (model_usage_since_last_result): the turn's own is their sum, whatever came before in the session. A claude that does not
// say it gives totals of the whole session, the same in each result of a turn (total_cost_usd, modelUsage), and the turn's
// own is what they grew by since the turn before. before: the totals as they stood then; its tokens are null when they
// were not kept (a conversation from before 2026-12-22), and that turn's are counted by usage, which leaves the agents out.
// late: what the totals grew by beyond the turn's own. A turn that was cut off gives no result (the person stopped it, the
// app was closed), so what it had used is first told by the totals of the next one.
export function turnUsage(results, before = NEW_SESSION) {
  const last = results.at(-1), { cost: priced, ...counted } = over([last.modelUsage]);
  const session = { cost: last.total_cost_usd || 0, tokens: Object.keys(last.modelUsage || {}).length ? counted : null };
  const since = results.map((r) => r.model_usage_since_last_result), grew = (now, was) => Math.max(0, now - was);
  if (since.every(Boolean)) {
    const own = over(since), more = (k) => (session.tokens && before.tokens ? grew(counted[k], before.tokens[k] + own[k]) : 0);
    return { own, session, late: { ...Object.fromEntries(Object.keys(counted).map((k) => [k, more(k)])), cost: grew(session.cost, before.cost + own.cost) } };
  }
  const usage = results.map((r) => r.usage);
  const own = session.tokens && before.tokens
    ? Object.fromEntries(Object.keys(counted).map((k) => [k, grew(counted[k], before.tokens[k])]))
    : { in: sum(usage, "input_tokens"), out: sum(usage, "output_tokens"), cacheRead: sum(usage, "cache_read_input_tokens"), cacheWrite: sum(usage, "cache_creation_input_tokens") };
  return { own: { ...own, cost: grew(session.cost, before.cost) }, session, late: { ...NEW_SESSION.tokens, cost: 0 } };
}

// asked: what the turn was started with, { model, effort, ultracode }. What comes is told at once: start() when the
// session is there, text(more), tool({ name, input }), task(one task as it now stands).
export function readTurn({ asked, start = () => {}, text = () => {}, tool = () => {}, task = () => {} }) {
  let said = "", deltas = false, took = null;
  const tools = [], models = new Set(), results = [], notes = [];
  const say = (more) => ((said += more), text(more));
  // the models that answered, and which of them are not the one asked for
  const who = (names) => {
    const other = otherModels(asked.model, names, took);
    return { models: names, ...(other.length ? { other } : {}) };
  };
  // (a message claude makes up itself, such as one that tells an error, is by no model)
  const answered = (names, ev) => { const m = ev.message?.model; if (m && m !== "<synthetic>") names.add(m) };

  /* the designer's agents: a workflow is one task with agents of its own, a single agent is a task by itself */
  const tasks = new Map();
  const inCall = new Map(); // the tool call that started an agent → the models that answered in it
  const answeredIn = (call) => inCall.get(call) ?? inCall.set(call, new Set()).get(call);
  const shown = ({ call, agents, ...t }) => ({
    ...t,
    ...(inCall.get(call)?.size ? who([...inCall.get(call)]) : {}),
    ...(agents.size ? { agents: [...agents.values()].map((a) => ({ ...a })) } : {}),
  });
  function onTask(ev) {
    // The end of work that this turn never saw going on is an earlier turn's. claude tells it first of all when a session
    // goes on after a turn that was cut off (reason: unfinished_at_resume); the reply that was cut off has that work.
    if (!tasks.has(ev.task_id) && /_(updated|notification)$/.test(ev.subtype)) return;
    const t = tasks.get(ev.task_id) ?? { id: ev.task_id, name: "", kind: "", state: "running", last: "", tokens: 0, tools: 0, seconds: 0, call: null, agents: new Map() };
    tasks.set(t.id, t);
    if (ev.tool_use_id) t.call = ev.tool_use_id;
    if (ev.subtype === "task_started") {
      t.name = String(ev.workflow_name || ev.description || "");
      t.kind = String(ev.task_type || "").replace(/^local_/, "");
    }
    if (ev.subtype === "task_progress") t.last = String(ev.description || ev.last_tool_name || t.last);
    if (ev.subtype === "task_updated" && ev.patch?.status) t.state = stateOf(ev.patch.status);
    if (ev.subtype === "task_notification" && ev.status) t.state = stateOf(ev.status);
    if (ev.usage) {
      t.tokens = ev.usage.total_tokens ?? t.tokens;
      t.tools = ev.usage.tool_uses ?? t.tools;
      if (ev.usage.duration_ms != null) t.seconds = seconds(ev.usage.duration_ms);
    }
    for (const a of ev.workflow_progress ?? []) {
      if (a.type !== "workflow_agent") continue;
      const state = stateOf(a.state);
      t.agents.set(a.index, {
        n: a.index,
        label: String(a.label ?? ""),
        phase: String(a.phaseTitle ?? ""),
        state: state === "running" && !a.startedAt ? "waiting" : state, // still waiting for its place
        ...(a.model ? who([a.model]) : {}),
        ...(a.tokens != null ? { tokens: a.tokens } : {}),
        ...(a.toolCalls != null ? { tools: a.toolCalls } : {}),
        ...(a.durationMs != null ? { seconds: seconds(a.durationMs) } : {}),
      });
    }
    task(shown(t));
  }

  const why = (ev) => (ev.api_refusal_category ? `（分類: ${ev.api_refusal_category}）` : "（理由は伝えられていません）");
  function line(l) {
    let ev;
    try {
      ev = JSON.parse(l) ?? {};
    } catch {
      return;
    }
    if (ev.type === "system") {
      if (ev.subtype === "init" && !took) {
        took = ev.model || asked.model;
        if (asked.ultracode && Array.isArray(ev.tools) && !ev.tools.includes("Workflow")) notes.push("ultracode を頼みましたが、この claude では使えませんでした（道具に Workflow がありません）");
        start();
      } else if (ev.subtype === "model_refusal_fallback" && ev.direction !== "revert" && ev.scope !== "local") {
        // claude says itself that it changed the model, and why, as far as it was told
        notes.push(`安全の判定で止まり、${ev.original_model} から ${ev.fallback_model} に切り替わって続けました` + why(ev));
      } else if (ev.subtype === "model_refusal_no_fallback") notes.push(`安全の判定で、${ev.original_model} は答えませんでした` + why(ev));
      else if (ev.subtype === "compact_boundary") notes.push(`会話が長くなり、Claude Code が前の部分を要約しました（${ev.compact_metadata?.pre_tokens ?? "?"} トークンの所で）。細かい決まりは、舞台とブリーフに残っている物が頼りです`);
      else if (/^task_(started|progress|updated|notification)$/.test(ev.subtype) && ev.task_id) onTask(ev);
    } else if (ev.parent_tool_use_id) {
      // what an agent says and does is its own, not the designer's: only which model it was is kept, with its task
      if (ev.type === "assistant") answered(answeredIn(ev.parent_tool_use_id), ev);
    } else if (ev.type === "stream_event") {
      const e = ev.event;
      if (e?.type === "content_block_delta" && e.delta?.type === "text_delta") {
        deltas = true;
        say(e.delta.text);
      } else if (e?.type === "message_start" && said && !said.endsWith("\n\n")) say("\n\n");
    } else if (ev.type === "assistant") {
      answered(models, ev);
      for (const b of ev.message?.content || []) {
        if (b.type === "tool_use") {
          const t = { name: String(b.name).replace(/^mcp__kuron__/, ""), input: brief(b.input) };
          tools.push(t);
          tool(t);
        } else if (b.type === "text" && !deltas && b.text) say((said ? "\n\n" : "") + b.text);
      }
    } else if (ev.type === "result") results.push(ev);
  }

  // The process has ended: what the conversation keeps of the turn, the session's totals for the next one and what they say
  // of earlier turns that were cut off (late, see turnUsage), both null when it gave no result. code: its exit code (null
  // when a signal ended it, 143 when claude answered SIGTERM itself); stopped: the person pressed stop; err: what it wrote
  // to standard error; before: see turnUsage; free: a model on this Mac costs nothing (Claude Code prices a model it does
  // not know as if it were one of its own); hands: the name of every hand that was called with this turn's key.
  function end({ code, stopped = false, err = "", before, free = false, hands = [] }) {
    // work that was still going on ended with the process; an agent that a workflow left open when it was done itself
    // ended in a way nobody told
    for (const t of tasks.values()) {
      if (open(t)) t.state = "stopped";
      for (const a of t.agents.values()) if (open(a)) a.state = t.state === "completed" ? "unknown" : "stopped";
    }
    const result = results.at(-1), used = result && turnUsage(results, before);
    const told = claudeSaid(err).split("\n").map((l) => l.trim()).filter(Boolean).slice(-3);
    let error = null;
    if (stopped || code === null || code === 143) error = "止めました";
    else if (!result) error = "返答がありませんでした";
    if (error) error += told.length ? ": " + told.join(" ").slice(0, 300) : "";
    else {
      if (result.is_error) error = String(result.result || "error").slice(0, 400);
      notes.push(...told.map((l) => "claude からの知らせ: " + l.slice(0, 300)));
    }
    // An agent has the hands of its designer, and only words keep it from them. What a workflow's agents call is in no line
    // here, so it is told by what is left of the calls the host counted once the designer's own are taken away.
    const own = {}, beyond = {};
    for (const t of tools) own[t.name] = (own[t.name] || 0) + 1;
    for (const h of hands) own[h] > 0 ? own[h]-- : (beyond[h] = (beyond[h] || 0) + 1);
    if (Object.keys(beyond).length) notes.push("設計役の言葉に出ていない kuron の手が呼ばれました（担当が使ったと見られます）: " + Object.entries(beyond).map(([h, n]) => h + (n > 1 ? " ×" + n : "")).join(", "));
    // places outside what it may read that it asked for and was refused: the person can add them
    const outside = [...new Set((result?.permission_denials || []).filter((d) => ["Read", "Glob", "Grep"].includes(d.tool_name)).map((d) => String(d.tool_input?.file_path || d.tool_input?.path || "")).filter(Boolean))].slice(0, 8);
    const late = used ? { ...used.late, ...(free ? { cost: 0 } : {}) } : null;
    if (late?.cost >= 0.0005) notes.push(`途中で終わった前の返答の分 $${late.cost.toFixed(3)} を、会話の合計に足しました`);
    return {
      reply: {
        text: said || String(result?.result || ""),
        tools,
        asked,
        // (the names in the session's totals are of every turn so far: when no line names a model, none is known)
        ...who([...models]),
        ...(tasks.size ? { tasks: [...tasks.values()].map(shown) } : {}),
        ...(used ? { usage: { ...used.own, ...(free ? { cost: 0 } : {}) } } : {}),
        ...(notes.length ? { notes: [...new Set(notes)] } : {}),
        ...(outside.length ? { outside } : {}),
        ...(error ? { error } : {}),
      },
      session: used?.session ?? null,
      late,
    };
  }
  return { line, end };
}
