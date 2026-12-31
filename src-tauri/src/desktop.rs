//! Sélecteurs de fichiers, ouverture de liens, impression et export PDF (GTK et WebKit).

use crate::files::Res;
use gtk::prelude::*;
use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::mpsc;
use tauri::{AppHandle, Manager, WebviewWindow};
use webkit2gtk::{LoadEvent, PrintOperation, PrintOperationExt, SettingsExt, WebViewExt};

/// Exécute `f` sur le fil de GTK et attend sa réponse.
fn on_main<T: Send + 'static>(app: &AppHandle, f: impl FnOnce(mpsc::Sender<T>) + Send + 'static) -> Res<T> {
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || f(tx)).map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())
}

/// `mode` : "open", "folder", "save" ou "image". Le sélecteur natif passe par les portails
/// du bureau quand l'application est dans un Flatpak ou un Snap.
#[tauri::command(async)]
pub fn pick(app: AppHandle, window: WebviewWindow, mode: String, title: String, suggested: Option<PathBuf>, filter: Option<(String, Vec<String>)>) -> Res<Option<String>> {
    let label = window.label().to_string();
    let main = app.clone();
    on_main(&app, move |tx| {
        let parent = main.get_webview_window(&label).and_then(|w| w.gtk_window().ok());
        let action = match mode.as_str() {
            "folder" => gtk::FileChooserAction::SelectFolder,
            "save" => gtk::FileChooserAction::Save,
            _ => gtk::FileChooserAction::Open,
        };
        let chooser = gtk::FileChooserNative::new(Some(&title), parent.as_ref(), action, None, None);
        chooser.set_do_overwrite_confirmation(true);
        if let Some(p) = suggested {
            if p.is_dir() {
                chooser.set_current_folder(&p);
            } else {
                if let Some(dir) = p.parent().filter(|d| d.is_dir()) {
                    chooser.set_current_folder(dir);
                }
                if mode == "save" && let Some(name) = p.file_name() {
                    chooser.set_current_name(&name.to_string_lossy());
                }
            }
        }
        if let Some((name, exts)) = filter {
            let f = gtk::FileFilter::new();
            f.set_name(Some(&name));
            for e in exts {
                f.add_pattern(&format!("*.{e}"));
                f.add_pattern(&format!("*.{}", e.to_uppercase()));
            }
            chooser.add_filter(f);
        }
        // `run` garde la boucle GTK active : les autres fenêtres restent utilisables.
        let answer = chooser.run();
        let path = (answer == gtk::ResponseType::Accept).then(|| chooser.filename()).flatten();
        let _ = tx.send(path.map(|p| p.to_string_lossy().into_owned()));
    })
}

/// Seuls les liens web, les adresses et les fichiers locaux non exécutables sont ouverts.
fn link_target(target: &str) -> Res<String> {
    let lower = target.to_ascii_lowercase();
    if ["http://", "https://", "mailto:"].iter().any(|s| lower.starts_with(s)) {
        return Ok(target.into());
    }
    let path = Path::new(target);
    let meta = path.metadata().map_err(|_| "notfound".to_string())?;
    use std::os::unix::fs::PermissionsExt;
    if meta.is_file() && (meta.permissions().mode() & 0o111 != 0 || path.extension().is_some_and(|e| e == "desktop")) {
        return Err("executable".into());
    }
    gtk::glib::filename_to_uri(path, None).map(|u| u.to_string()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn open_external(app: AppHandle, target: String) -> Res<()> {
    let uri = link_target(&target)?;
    on_main(&app, move |tx| {
        let r = gtk::gio::AppInfo::launch_default_for_uri(&uri, None::<&gtk::gio::AppLaunchContext>);
        let _ = tx.send(r.map_err(|e| e.to_string()));
    })?
}

/// GTK reconnaît son imprimante « vers un fichier » à son nom, qui dépend de la langue du système.
fn file_printer() -> String {
    use gtk::glib::translate::{ToGlibPtr, from_glib_none};
    unsafe { from_glib_none(gtk::glib::ffi::g_dgettext("gtk30".to_glib_none().0, "Print to File".to_glib_none().0)) }
}

/// Imprime un HTML déjà nettoyé ; vers `pdf` s'il est donné, sinon avec la boîte d'impression.
#[tauri::command(async)]
pub fn print_html(app: AppHandle, window: WebviewWindow, html: String, pdf: Option<PathBuf>) -> Res<()> {
    let label = window.label().to_string();
    let main = app.clone();
    on_main(&app, move |tx| {
        let parent = main.get_webview_window(&label).and_then(|w| w.gtk_window().ok());
        // Vue séparée, sans script ni accès aux commandes de l'application.
        let view = webkit2gtk::WebView::new();
        if let Some(s) = WebViewExt::settings(&view) {
            s.set_enable_javascript(false);
        }
        let holder = gtk::OffscreenWindow::new();
        holder.set_default_size(800, 1100);
        holder.add(&view);
        holder.show_all();
        let started = Rc::new(Cell::new(false));
        view.connect_load_changed(move |view, event| {
            if event != LoadEvent::Finished || started.replace(true) {
                return;
            }
            let op = PrintOperation::new(view);
            let page = gtk::PageSetup::new();
            page.set_paper_size(&gtk::PaperSize::new(Some("iso_a4")));
            for set in [gtk::PageSetup::set_top_margin, gtk::PageSetup::set_bottom_margin, gtk::PageSetup::set_left_margin, gtk::PageSetup::set_right_margin] {
                set(&page, 18.0, gtk::Unit::Mm);
            }
            op.set_page_setup(&page);
            let failure = Rc::new(std::cell::RefCell::new(None::<String>));
            let seen = failure.clone();
            op.connect_failed(move |_, e| *seen.borrow_mut() = Some(e.to_string()));
            // La vue et sa fenêtre vivent jusqu'à la fin de l'impression.
            let (holder, done) = (holder.clone(), tx.clone());
            op.connect_finished(move |_| {
                let _ = done.send(failure.borrow_mut().take().map_or(Ok(()), Err));
                let holder = holder.clone();
                gtk::glib::idle_add_local_once(move || unsafe { holder.destroy() });
            });
            match &pdf {
                Some(path) => {
                    let settings = gtk::PrintSettings::new();
                    settings.set("printer", Some(&file_printer()));
                    settings.set("output-file-format", Some("pdf"));
                    match gtk::glib::filename_to_uri(path, None) {
                        Ok(uri) => settings.set("output-uri", Some(uri.as_str())),
                        Err(e) => {
                            let _ = tx.send(Err(e.to_string()));
                            return;
                        }
                    }
                    op.set_print_settings(&settings);
                    op.print();
                }
                None => {
                    if op.run_dialog(parent.as_ref()) == webkit2gtk::PrintOperationResponse::Cancel {
                        let _ = tx.send(Ok(()));
                    }
                }
            }
        });
        view.load_html(&html, None);
    })?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_filtered() {
        assert!(link_target("https://typora.io").is_ok());
        assert!(link_target("javascript:alert(1)").is_err());
        assert_eq!(link_target("/bin/sh").unwrap_err(), "executable");
        assert!(link_target("/etc/hostname").unwrap().starts_with("file:///"));
    }
}
