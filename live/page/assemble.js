export function describePage(pageHtml) {
  const doc = new DOMParser().parseFromString(pageHtml, "text/html");
  const lines = [];
  const elements = doc.querySelectorAll("[id]");
  const count = Math.min(elements.length, 40);
  for (let i = 0; i < count; i++) {
    const el = elements[i];
    const id = el.getAttribute("id");
    const tag = el.tagName.toLowerCase();
    let extra = "";
    let label = "";
    if (tag === "input") {
      extra = " type=" + (el.getAttribute("type") || "text");
      if (el.hasAttribute("value")) extra += " value=" + JSON.stringify(el.getAttribute("value"));
      if (el.hasAttribute("placeholder")) extra += " placeholder=" + JSON.stringify(el.getAttribute("placeholder"));
      label = "";
    } else if (tag === "textarea") {
      if (el.hasAttribute("placeholder")) extra = " placeholder=" + JSON.stringify(el.getAttribute("placeholder"));
      label = "";
    } else if (tag === "select") {
      extra = "";
      const options = el.querySelectorAll("option");
      const texts = [];
      for (let j = 0; j < options.length; j++) texts.push(options[j].textContent.trim());
      label = texts.join(", ");
    } else {
      extra = "";
      label = el.textContent.replace(/\s+/g, " ").trim();
    }
    if (label.length > 40) label = label.slice(0, 40);
    let line = "#" + id + " <" + tag;
    if (extra) line += extra;
    line += ">";
    if (label) line += " " + JSON.stringify(label);
    lines.push(line);
  }
  if (lines.length === 0) return "(no elements with an id)";
  return lines.join("\n");
}

export function ticketPrompt({ ticket, earlier, pageSummary, failure }) {
  const lines = ["Page elements:", pageSummary, "", "Earlier functions you can call:"];
  if (!earlier || earlier.length === 0) {
    lines.push("none");
  } else {
    for (const fn of earlier) {
      lines.push("- " + fn.name + "(" + fn.params.join(", ") + "): " + firstSentence(fn.spec));
    }
  }
  lines.push("", "Write: function " + ticket.name + "(" + ticket.params.join(", ") + ")", "What it does:", ticket.spec, "", "Checks it must pass:");
  ticket.checks.forEach((c, i) => lines.push((i + 1) + ". " + c));
  let out = lines.join("\n");
  if (failure) {
    out += "\n\nYour last answer failed: " + failure.message + "\nYour last answer was:\n" + failure.code + "\nWrite the function again, fixed.";
  }
  return out;
}

function firstSentence(s) {
  const m = /^[\s\S]*?(。|[.!?](?=\s|$))/.exec(s);
  return (m ? m[0] : s).trim().slice(0, 160);
}

export function checkCode(code, name) {
  if (typeof code !== "string" || code.trim() === "") return "the answer was empty";
  if (/^\s*(import|export)\b/m.test(code)) return "the code must not use import or export";
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("function\\s+" + escaped + "\\s*\\(");
  if (!re.test(code)) return "the answer must declare function " + name + "(...)";
  try {
    new Function(code);
  } catch (e) {
    return "the code does not parse: " + e.message;
  }
  return null;
}

export function buildDoc({ page, scripts }) {
  const insert = scripts.map((s) => "<script>\n" + s.replace(/<\/script/gi, "<\\/script") + "\n</script>").join("\n");
  const idx = page.toLowerCase().lastIndexOf("</body>");
  if (idx === -1) return page + insert;
  return page.slice(0, idx) + insert + page.slice(idx);
}

export function buildApp({ page, functions, start }) {
  return buildDoc({ page, scripts: [...functions, "try { " + start + "(); } catch (e) { console.error(e); }"] });
}

export function countLines(code) {
  return code.split("\n").filter((l) => l.trim() !== "").length;
}
