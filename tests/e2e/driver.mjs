// Pilote WebDriver minimal pour l'application réelle (WebKitWebDriver, paquet webkit2gtk-driver).
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const PORT = 4450;
export const K = { ctrl: "\uE009", shift: "\uE008", alt: "\uE00A", enter: "\uE007", tab: "\uE004", esc: "\uE00C", left: "\uE012", up: "\uE013", right: "\uE014", down: "\uE015", home: "\uE011", end: "\uE010", back: "\uE003", f8: "\uE038" };

export async function startDriver(env) {
  const proc = spawn("WebKitWebDriver", [`--port=${PORT}`], { env: { ...process.env, ...env, TAURI_WEBVIEW_AUTOMATION: "true", TAURI_AUTOMATION: "true" }, stdio: "ignore" });
  for (let i = 0; i < 50; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/status`).then((r) => r.ok, () => false)) return proc;
    await sleep(100);
  }
  throw new Error("WebKitWebDriver ne répond pas");
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, body) {
  const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, body: body && JSON.stringify(body) });
  const { value } = await r.json();
  if (!r.ok) throw new Error(`${path}: ${value.error} ${value.message}`);
  return value;
}

export class App {
  static async open(binary, args = []) {
    const app = new App();
    const s = await call("POST", "/session", { capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary, args } } } });
    app.base = `/session/${s.sessionId}`;
    await app.until("return !!window.feuillet && document.title.includes('Feuillet')");
    await sleep(300);
    return app;
  }
  js(script, ...args) { return call("POST", `${this.base}/execute/sync`, { script, args }); }
  async until(script, ms = 8000) {
    const end = Date.now() + ms;
    for (;;) {
      const v = await this.js(script).catch(() => null);
      if (v) return v;
      if (Date.now() > end) throw new Error(`Attente dépassée : ${script}`);
      await sleep(60);
    }
  }
  /** Touches successives ; un tableau est un accord, par ex. [K.ctrl, "b"]. */
  async keys(...seq) {
    const actions = [];
    for (const s of seq) {
      if (Array.isArray(s)) {
        for (const k of s) actions.push({ type: "keyDown", value: k });
        for (const k of [...s].reverse()) actions.push({ type: "keyUp", value: k });
      } else for (const c of s) actions.push({ type: "keyDown", value: c }, { type: "keyUp", value: c });
    }
    await call("POST", `${this.base}/actions`, { actions: [{ type: "key", id: "k", actions }] });
    await sleep(60);
  }
  async click(x, y, { ctrl = false } = {}) {
    if (ctrl) await call("POST", `${this.base}/actions`, { actions: [{ type: "key", id: "k", actions: [{ type: "keyDown", value: K.ctrl }] }] });
    await call("POST", `${this.base}/actions`, { actions: [{ type: "pointer", id: "m", parameters: { pointerType: "mouse" }, actions: [{ type: "pointerMove", x: Math.round(x), y: Math.round(y) }, { type: "pointerDown", button: 0 }, { type: "pointerUp", button: 0 }] }] });
    if (ctrl) await call("DELETE", `${this.base}/actions`);
    await sleep(80);
  }
  async clickOn(selector) {
    const [x, y] = await this.js("const r=document.querySelector(arguments[0]).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]", selector);
    await this.click(x, y);
  }
  text() { return this.js("return feuillet.view.state.doc.toString()"); }
  head() { return this.js("return feuillet.view.state.selection.main.head"); }
  async set(text, cursor = text.length) {
    await this.js("feuillet.load(arguments[0], null, {bom:false,crlf:false}, null); feuillet.view.dispatch({selection:{anchor:arguments[1]}}); feuillet.view.focus()", text, cursor);
    await sleep(150);
  }
  async shot(file) { writeFileSync(file, Buffer.from(await call("GET", `${this.base}/screenshot`), "base64")); }
  close() { return call("DELETE", this.base).catch(() => {}); }
}
