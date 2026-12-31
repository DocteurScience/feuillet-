// Essais de bout en bout sur l'application réelle.
//   npm run build -- --mode e2e && (cd src-tauri && cargo build --features tauri/custom-protocol)
//   xvfb-run -a dbus-run-session npm run test:e2e
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App, K, sleep, startDriver } from "./driver.mjs";

const binary = process.env.FEUILLET_BIN ?? new URL("../../src-tauri/target/debug/feuillet", import.meta.url).pathname;
const out = new URL("./out/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const home = mkdtempSync(join(tmpdir(), "feuillet-"));
const env = { HOME: home, XDG_CONFIG_HOME: join(home, "config"), XDG_DATA_HOME: join(home, "data"), LANG: process.env.FEUILLET_LANG ?? "C.UTF-8", LC_ALL: process.env.FEUILLET_LANG ?? "C.UTF-8", LANGUAGE: "" };
const settings = join(home, "config/io.github.DocteurScience.Feuillet");
mkdirSync(settings, { recursive: true });
writeFileSync(join(settings, "settings.json"), '{"language":"fr","theme":"paper"}');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const visible = (app) => app.js("return feuillet.view.contentDOM.innerText");
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC";

test("la frappe se met en forme et les symboles se cachent", async (a) => {
  await a.set("");
  await a.keys("# Titre", K.enter, K.enter, "du **gras** et ==vif== ici");
  assert.equal(await a.text(), "# Titre\n\ndu **gras** et ==vif== ici");
  assert.match(await visible(a), /^Titre\n+du gras et vif ici/);
  assert.equal(await a.js("return document.querySelectorAll('.md-h1,.md-strong,.md-highlight').length"), 3);
  await a.js("feuillet.view.dispatch({selection:{anchor:14}})");
  assert.match(await visible(a), /\*\*gras\*\*/);
});

test("raccourcis de mise en forme", async (a) => {
  await a.set("un mot");
  await a.keys([K.ctrl, K.shift, K.left], [K.ctrl, "b"]);
  assert.equal(await a.text(), "un **mot**");
  await a.keys([K.ctrl, "b"]);
  assert.equal(await a.text(), "un mot");
  await a.keys([K.ctrl, "2"]);
  assert.equal(await a.text(), "## un mot");
  await a.keys([K.ctrl, "0"], [K.ctrl, "z"]);
  assert.equal(await a.text(), "## un mot");
});

test("listes : Entrée continue, Tab décale, case à cocher", async (a) => {
  await a.set("");
  await a.keys("1. un", K.enter, "deux", K.enter, K.tab, "sous", K.enter, [K.shift, K.tab], "trois");
  assert.equal(await a.text(), "1. un\n2. deux\n   1. sous\n3. trois");
  await a.set("- [ ] faire\n\nfin");
  await a.clickOn(".md-task");
  assert.equal(await a.text(), "- [x] faire\n\nfin");
});

test("tableau : saisie, navigation, ajout de ligne, annulation", async (a) => {
  await a.set("avant\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\naprès", 0);
  await a.keys(K.down, K.down);
  assert.equal(await a.js("return document.activeElement.dataset.row + document.activeElement.dataset.col"), "00");
  await a.keys("x", K.tab, K.tab, K.tab, "|", K.tab, "neuf");
  const rows = (await a.text()).split("\n").slice(2, -2).map((l) => l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim()));
  assert.deepEqual(rows, [["ax", "b"], ["---", ":-:"], ["1", "2\\|"], ["neuf", ""]]);
  await a.keys([K.ctrl, "z"], [K.ctrl, "z"], [K.ctrl, "z"], [K.ctrl, "z"], [K.ctrl, "z"]);
  assert.equal(await a.text(), "avant\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\naprès");
  await a.keys(K.esc, "Z");
  assert.match(await a.text(), /Z/);
});

test("tableau : la présentation des autres cellules est conservée", async (a) => {
  const src = "|a|  b  |\n|-|-|\n|1|2|\n\nfin";
  await a.set(src);
  await a.clickOn('.md-table td[data-col="1"]');
  await a.keys("3");
  assert.equal(await a.text(), src.replace("|1|2|", "|1|23|"));
});

test("insertion d'un tableau par le menu", async (a) => {
  await a.set("texte");
  await a.keys([K.ctrl, "t"], K.enter);
  await sleep(200);
  await a.keys("A");
  assert.match(await a.text(), /^texte\n\n\| A\s+\|\s+\|\s+\|\n\| --- \| --- \| --- \|\n/);
});

test("formule et diagramme : aperçu, puis source au curseur", async (a) => {
  await a.set("x\n\n$$\na^2\n$$\n\n```mermaid\nflowchart LR\n A --> B\n```\n\ny", 0);
  await a.until("return document.querySelector('.md-diagram svg') && document.querySelector('.md-math-block .katex')");
  assert.doesNotMatch(await visible(a), /\$\$/);
  await a.keys(K.down, K.down);
  assert.equal(await a.head(), 3);
  assert.match(await visible(a), /\$\$/);
  assert.ok(await a.js("return !!document.querySelector('.md-math-block')"));
});

test("fichier : ouverture, enregistrement fidèle, conflit", async (a) => {
  const dir = join(home, "docs"), file = join(dir, "note.md");
  mkdirSync(dir);
  const src = "\uFEFFTitre\r\n=====\r\n\r\n*  a\r\n*  b   \r\n\r\n|x|\r\n|-|\r\n";
  writeFileSync(file, src);
  await a.js("return feuillet.openFile(arguments[0])", file);
  await a.keys([K.ctrl, K.end], "é", [K.ctrl, "s"]);
  await a.until("return !feuillet.doc.dirty");
  assert.equal(readFileSync(file, "utf8"), src + "é");
  await sleep(20);
  writeFileSync(file, "autre");
  await a.keys("z", [K.ctrl, "s"]);
  await a.until("return document.querySelector('dialog')");
  assert.equal(readFileSync(file, "utf8"), "autre");
  await a.js("document.querySelectorAll('dialog .buttons button')[1].click()");
  await a.until("return feuillet.view.state.doc.toString()==='autre'");
});

test("image locale affichée, collage d'image et de texte riche", async (a) => {
  const dir = join(home, "docs"), file = join(dir, "img é.md");
  writeFileSync(join(dir, "ma photo.png"), Buffer.from(PNG, "base64"));
  writeFileSync(file, "![p](<ma photo.png>)\n\n![non](rien.png)\n\nfin");
  await a.js("return feuillet.openFile(arguments[0])", file);
  await a.js("feuillet.view.dispatch({selection:{anchor:feuillet.view.state.doc.length}})");
  await a.until("return document.querySelector('.md-image img')?.naturalWidth === 10");
  await a.until("return document.querySelector('.md-image.broken')?.textContent.includes('non')");
  const paste = (kind, value) => a.js(`const d=new DataTransfer();
    if(arguments[0]==='image') d.items.add(new File([Uint8Array.from(atob(arguments[1]),c=>c.charCodeAt(0))],'image.png',{type:'image/png'}));
    else { d.setData('text/html',arguments[1]); d.setData('text/plain','brut'); }
    feuillet.view.contentDOM.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))`, kind, value);
  await paste("image", PNG);
  await a.until("return /assets\\/image-/.test(feuillet.view.state.doc.toString())");
  assert.equal(readdirSync(join(dir, "assets")).length, 1);
  await a.set("");
  await paste("html", "<h2>T</h2><ul><li>a <b>b</b></li><li>c</li></ul><script>alert(1)</script>");
  assert.equal(await a.text(), "## T\n\n- a **b**\n- c");
});

test("rien de dangereux ne s'exécute depuis un document", async (a) => {
  await a.set('<img src=x onerror="window.pwn=1"><script>window.pwn=1</script>\n\n| <img src=x onerror="window.pwn=1"> |\n|-|\n\n[a](javascript:window.pwn=1)\n');
  await a.js("feuillet.commands.get('edit.copyHtml').run()");
  await sleep(300);
  assert.equal(await a.js("return window.pwn ?? null"), null);
});

test("export HTML et PDF", async (a) => {
  const dir = join(home, "docs");
  await a.js("feuillet.commands.get('help.sample').run()");
  await a.until("return document.querySelector('.md-toc')");
  for (const kind of ["html", "pdf"]) {
    await a.js("window.done=null; feuillet.export(arguments[0], 'Essai', arguments[1]).then(()=>window.done='ok',(e)=>window.done=String(e))", kind, join(dir, `essai.${kind}`));
    assert.equal(await a.until("return window.done", 20000), "ok");
  }
  const html = readFileSync(join(dir, "essai.html"), "utf8");
  for (const part of ["<svg", 'class="katex', "data:font/woff2", 'class="toc"', "tok-keyword", "footnotes", "🎉"]) assert.ok(html.includes(part), part);
  assert.ok(!html.includes("<script"));
  assert.equal(readFileSync(join(dir, "essai.pdf")).subarray(0, 5).toString(), "%PDF-");
  writeFileSync(join(out, "essai.pdf"), readFileSync(join(dir, "essai.pdf")));
  writeFileSync(join(out, "essai.html"), html);
});

test("panneau, thèmes, modes et menus", async (a) => {
  await a.js("feuillet.commands.get('help.sample').run()");
  await a.until("return document.querySelector('.md-toc')");
  await a.js("feuillet.change({sidebar:true, sidebarTab:'files', folder:arguments[0], theme:'night'})", join(home, "docs"));
  await a.until("return [...document.querySelectorAll('.files .name')].some(n=>n.textContent==='note.md')");
  await sleep(300);
  await a.shot(join(out, "nuit.png"));
  await a.keys(K.f8);
  assert.ok(await a.js("return document.querySelector('.cm-editor').classList.contains('focus-mode')"));
  await a.keys(K.f8, [K.ctrl, "/"]);
  assert.match(await visible(a), /\[TOC\]/);
  await a.keys([K.ctrl, "/"]);
  await a.js("feuillet.change({theme:'paper', sidebarTab:'outline'})");
  await a.clickOn("#menubar .top-wrap:nth-child(3) .top");
  await a.shot(join(out, "menu.png"));
  await a.keys(K.esc);
  assert.equal(await a.js("return document.querySelectorAll('#menubar .menu').length"), 0);
  await a.keys([K.ctrl, "f"]);
  await a.shot(join(out, "recherche.png"));
  await a.keys(K.esc);
});

test("très gros document : la frappe reste fluide", async (a) => {
  await a.set("## Section\n\nDu **texte** avec un [lien](https://x.fr) et `code`.\n\n- un\n- deux\n\n".repeat(12000), 0);
  await sleep(1500);
  const ms = await a.js(`const v=feuillet.view,t=performance.now();for(let i=0;i<20;i++){v.dispatch({changes:{from:14+i,insert:'a'},selection:{anchor:15+i}});v.contentDOM.offsetHeight}return (performance.now()-t)/20`);
  console.log(`    ${ms.toFixed(1)} ms par frappe pour ${Math.round((await a.text()).length / 1024)} Ko`);
  assert.ok(ms < 50, `${ms} ms`);
});

const driver = await startDriver(env);
let failed = 0;
const only = process.argv[2];
try {
  let app = await App.open(binary);
  for (const [name, fn] of tests) {
    if (only && !name.includes(only)) continue;
    try { await fn(app); console.log(`✓ ${name}`); } catch (e) {
      failed++;
      console.log(`✗ ${name}\n  ${e.stack}`);
      await app.shot(join(out, `echec-${failed}.png`)).catch(() => {});
      await app.js("document.querySelectorAll('dialog').forEach(d=>d.close())").catch(() => {});
    }
  }
  if (!only) {
    // Arrêt brutal : le brouillon revient au lancement suivant.
    await app.set("");
    await app.keys("texte jamais enregistré");
    await sleep(1900);
    const drafts = join(home, "data/io.github.DocteurScience.Feuillet/drafts");
    assert.equal(readdirSync(drafts).filter((f) => f.endsWith(".json")).length, 1);
    await app.close();
    await sleep(400);
    app = await App.open(binary);
    await app.until("return feuillet.view.state.doc.toString()==='texte jamais enregistré'");
    assert.equal(readdirSync(drafts).filter((f) => f.endsWith(".json")).length, 1);
    console.log("✓ récupération après un arrêt brutal");
    await app.close();
    rmSync(drafts, { recursive: true });
    // Fichier non UTF-8 : refusé, jamais modifié.
    const latin = join(home, "latin.md");
    writeFileSync(latin, Buffer.from([0xe9, 0x74, 0xe9]));
    app = await App.open(binary, [latin]);
    await app.until("return document.querySelector('.toast')?.textContent.includes('UTF-8')");
    assert.equal(await app.js("return feuillet.doc.path"), null);
    console.log("✓ fichier non UTF-8 refusé");
  }
  await app.close();
} catch (e) { failed++; console.log(e); } finally {
  driver.kill();
  rmSync(home, { recursive: true, force: true });
}
console.log(failed ? `${failed} échec(s)` : "Tout est bon");
process.exit(failed ? 1 : 0);
