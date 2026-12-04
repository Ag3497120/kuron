import { describePage, ticketPrompt, checkCode, countLines } from "./assemble.js";

export async function buildTickets(design, { write, check, onEvent = () => {}, attempts = 3, signal } = {}) {
  const pageSummary = describePage(design.page);
  const accepted = [];
  const skipped = [];
  for (const ticket of design.tickets) {
    let failure = null;
    let passed = false;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (signal && signal.aborted) {
        const err = new Error("The build was stopped");
        err.name = "AbortError";
        throw err;
      }
      onEvent({ type: "attempt", ticket: ticket.name, attempt });
      const earlier = accepted.map((a) => a.ticket);
      const prompt = ticketPrompt({ ticket, earlier, pageSummary, ...(failure ? { failure } : {}) });
      let code;
      try {
        code = await write(prompt);
      } catch (e) {
        if (e && e.name === "AbortError") throw e;
        const message = "the model gave no answer: " + (e && e.message ? e.message : String(e));
        failure = { message, code: "" };
        onEvent({ type: "failed", ticket: ticket.name, attempt, message });
        continue;
      }
      if (typeof code === "string") code = code.trim();
      const problem = checkCode(code, ticket.name);
      if (problem !== null) {
        failure = { message: problem, code };
        onEvent({ type: "failed", ticket: ticket.name, attempt, message: problem });
        continue;
      }
      let result;
      try {
        result = await check({ page: design.page, functions: [...accepted.map((a) => a.code), code], checks: ticket.checks });
      } catch (e) {
        result = { ok: false, message: "the checks could not run: " + (e && e.message ? e.message : String(e)) };
      }
      if (result && result.ok) {
        accepted.push({ ticket, code });
        onEvent({ type: "passed", ticket: ticket.name, attempt, lines: countLines(code) });
        passed = true;
        break;
      }
      const message = result && result.message ? result.message : "the checks failed";
      failure = { message, code };
      onEvent({ type: "failed", ticket: ticket.name, attempt, message });
    }
    if (!passed) {
      skipped.push(ticket.name);
      onEvent({ type: "skipped", ticket: ticket.name });
    }
  }
  const functions = accepted.map((a) => a.code);
  const passedNames = accepted.map((a) => a.ticket.name);
  return {
    functions,
    passed: passedNames,
    skipped,
    startPassed: passedNames.includes(design.start),
    lines: functions.reduce((sum, c) => sum + countLines(c), 0),
  };
}
