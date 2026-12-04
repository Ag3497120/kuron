import { statusText, statsText, costText, fileName } from "./flow.js";

export function show(doc, name) {
  for (const el of doc.querySelectorAll(".panel")) {
    el.hidden = el.id !== "p-" + name;
  }
}

export function showError(doc, code, detail = "", retry = false) {
  const panel = doc.getElementById("p-error");
  const items = [...panel.querySelectorAll("[data-error]")];
  let matched = false;
  for (const el of items) {
    const codes = el.getAttribute("data-error").split(" ");
    const hit = codes.includes(code);
    if (hit) matched = true;
    el.hidden = !hit;
  }
  if (!matched) {
    for (const el of items) {
      el.hidden = el.getAttribute("data-error") !== "other";
    }
  }
  const detailEl = doc.getElementById("error-detail");
  detailEl.textContent = detail;
  detailEl.hidden = !detail;
  const retryEl = doc.getElementById("retry");
  retryEl.hidden = !retry;
  show(doc, "error");
}

export function count(doc) {
  const idea = doc.getElementById("idea");
  doc.getElementById("idea-count").textContent = idea.value.length + " / 400";
}

export function showTickets(doc, design) {
  show(doc, "building");
  doc.getElementById("b-title").textContent = design.title;
  doc.getElementById("b-summary").textContent = design.summary;
  const tickets = doc.getElementById("tickets");
  tickets.replaceChildren();
  for (const ticket of design.tickets) {
    const li = doc.createElement("li");
    li.textContent = ticket.name + " — waiting";
    tickets.appendChild(li);
  }
  return function onEvent(e) {
    const index = design.tickets.findIndex((t) => t.name === e.ticket);
    if (index === -1) return;
    const li = tickets.children[index];
    if (li) li.textContent = e.ticket + " — " + statusText(e);
  };
}

export function showDone(doc, { design, cost, result, html, url }) {
  doc.getElementById("d-title").textContent = design.title;
  doc.getElementById("stats").textContent = statsText(result, design);
  doc.getElementById("cost").textContent = costText(cost);
  doc.getElementById("start-note").hidden = result.startPassed;
  doc.getElementById("code").textContent = result.functions.join("\n\n");
  doc.getElementById("app").setAttribute("srcdoc", html);
  const download = doc.getElementById("download");
  download.setAttribute("href", url);
  download.setAttribute("download", fileName(design.title));
  show(doc, "done");
}
