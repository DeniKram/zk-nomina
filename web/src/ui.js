// Tiny DOM helpers — no framework, so the whole app stays auditable.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const link = (href, text, extra = {}) => h("a", { href, target: "_blank", rel: "noopener", ...extra }, text);

/** Activity log component: log.add(text, kind) / log.el */
export function activityLog() {
  const el = h("ol", { class: "log" });
  const add = (text, kind = "") => {
    const t = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const li = h("li", { class: kind }, h("span", { class: "t" }, t), h("span", {}, text));
    el.append(li);
    return li;
  };
  return { el, add };
}

/** Runs an async action with a busy button and error reporting into a log. */
export async function busy(button, log, fn) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Working…";
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    log?.add(`Error: ${e.message || e}`, "err");
    if (!log) alert(e.message || e);
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
}

export const pill = (kind, text) => h("span", { class: `pill ${kind}` }, text);
export const redact = () => h("span", { class: "redact", title: "hidden from the verifier" });

export function download(blob, filename) {
  const a = h("a", { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a);
  a.click();
  a.remove();
}
