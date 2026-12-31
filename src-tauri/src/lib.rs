//! Feuillet : éditeur Markdown. L'interface (dossier `src/` à la racine) appelle ces commandes.

mod desktop;
mod files;
mod state;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Ce qu'une nouvelle fenêtre doit afficher à son démarrage.
#[derive(serde::Serialize, Default, Clone)]
struct Startup {
    path: Option<PathBuf>,
    folder: Option<PathBuf>,
    draft: Option<state::Draft>,
    #[serde(skip)]
    draft_file: Option<PathBuf>,
}

#[derive(Default)]
struct Startups(Mutex<HashMap<String, Startup>>);

static NEXT: AtomicUsize = AtomicUsize::new(1);

fn open_window(app: &AppHandle, startup: Startup) -> tauri::Result<()> {
    let label = format!("doc-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    app.state::<Startups>().0.lock().unwrap().insert(label.clone(), startup);
    let window = WebviewWindowBuilder::new(app, &label, WebviewUrl::default())
        .title("Feuillet")
        .inner_size(1100.0, 780.0)
        .min_inner_size(420.0, 320.0)
        // Affichée par l'interface une fois le thème et le texte en place.
        .visible(false)
        .build()?;
    window.with_webview(|w| {
        use webkit2gtk::{WebContextExt, WebViewExt};
        if let Some(cx) = w.inner().context() {
            cx.set_spell_checking_enabled(true);
            let system = gtk::glib::language_names();
            let mut langs: Vec<&str> = system.iter().map(|s| s.as_str()).filter(|s| s.len() == 5).collect();
            for l in ["fr_FR", "en_US"] {
                if !langs.contains(&l) {
                    langs.push(l);
                }
            }
            cx.set_spell_checking_languages(&langs);
        }
    })
}

#[tauri::command]
fn startup(window: WebviewWindow, startups: State<Startups>) -> Startup {
    startups.0.lock().unwrap().get(window.label()).cloned().unwrap_or_default()
}

/// L'interface a repris le document : une relecture de la page repart de zéro,
/// et le brouillon d'origine peut être effacé.
#[tauri::command(async)]
fn startup_done(window: WebviewWindow, startups: State<Startups>) {
    if let Some(file) = startups.0.lock().unwrap().remove(window.label()).and_then(|s| s.draft_file) {
        let _ = std::fs::remove_file(file.with_extension("lock"));
        let _ = std::fs::remove_file(file);
    }
}

#[tauri::command(async)]
fn new_window(app: AppHandle, path: Option<PathBuf>, folder: Option<PathBuf>) -> Result<(), String> {
    open_window(&app, Startup { path, folder, ..Default::default() }).map_err(|e| e.to_string())
}

fn image_response(uri: &tauri::http::Uri) -> tauri::http::Response<Vec<u8>> {
    let path = percent_encoding::percent_decode_str(uri.path()).decode_utf8_lossy().into_owned();
    let path = PathBuf::from(path);
    let (status, mime, body) = match files::read_image(&path) {
        Ok(b) => (200, files::mime(&path), b),
        Err(_) => (404, "text/plain", vec![]),
    };
    tauri::http::Response::builder().status(status).header("Content-Type", mime).header("Cache-Control", "no-cache").body(body).unwrap()
}

pub fn run() {
    let args: Vec<PathBuf> = std::env::args_os()
        .skip(1)
        .filter(|a| !a.to_string_lossy().starts_with('-'))
        .map(PathBuf::from)
        .map(|p| std::path::absolute(&p).unwrap_or(p))
        .collect();
    tauri::Builder::default()
        .manage(Startups::default())
        .manage(state::Drafts::default())
        .register_asynchronous_uri_scheme_protocol("docimg", |_cx, request, responder| {
            std::thread::spawn(move || responder.respond(image_response(request.uri())));
        })
        .invoke_handler(tauri::generate_handler![
            startup,
            startup_done,
            new_window,
            files::read_document,
            files::write_document,
            files::modified,
            files::list_dir,
            files::create_entry,
            files::rename_entry,
            files::trash_entry,
            files::save_image,
            files::image_data,
            state::load_settings,
            state::save_settings,
            state::custom_css,
            state::save_draft,
            state::clear_draft,
            desktop::pick,
            desktop::open_external,
            desktop::print_html,
        ])
        .setup(move |app| {
            let app = app.handle();
            let mut opened = false;
            for file in state::orphans(&state::drafts_dir(app)?) {
                let Some(draft) = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()) else { continue };
                open_window(app, Startup { draft: Some(draft), draft_file: Some(file), ..Default::default() })?;
                opened = true;
            }
            for p in args {
                let s = if p.is_dir() { Startup { folder: Some(p), ..Default::default() } } else { Startup { path: Some(p), ..Default::default() } };
                open_window(app, s)?;
                opened = true;
            }
            if !opened {
                open_window(app, Startup::default())?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("impossible de démarrer Feuillet");
}
