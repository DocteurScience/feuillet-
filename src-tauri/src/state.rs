//! Réglages, et brouillons de secours des documents non enregistrés.

use crate::files::{Res, write_atomic};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

fn settings_path(app: &AppHandle) -> Res<PathBuf> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

#[tauri::command(async)]
pub fn load_settings(app: AppHandle) -> serde_json::Value {
    settings_path(&app)
        .ok()
        .and_then(|p| fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(serde_json::json!({}))
}

#[tauri::command(async)]
pub fn save_settings(app: AppHandle, settings: serde_json::Value) -> Res<()> {
    let bytes = serde_json::to_vec_pretty(&settings).map_err(|e| e.to_string())?;
    write_atomic(&settings_path(&app)?, &bytes)?;
    app.emit("settings", settings).map_err(|e| e.to_string())
}

/// Feuille de style personnelle, facultative : `custom.css` dans le dossier de réglages.
#[tauri::command(async)]
pub fn custom_css(app: AppHandle) -> String {
    settings_path(&app).ok().and_then(|p| fs::read_to_string(p.with_file_name("custom.css")).ok()).unwrap_or_default()
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Draft {
    pub path: Option<String>,
    pub text: String,
    pub format: crate::files::Format,
}

/// Brouillons ouverts par cette instance. Le verrou tient tant que l'instance vit :
/// un brouillon sans verrou vient donc d'un arrêt brutal.
#[derive(Default)]
pub struct Drafts(Mutex<HashMap<String, (PathBuf, File)>>);

fn lock_file(json: &Path) -> PathBuf {
    json.with_extension("lock")
}

impl Drafts {
    pub fn save(&self, dir: &Path, label: &str, draft: &Draft) -> Res<()> {
        let mut map = self.0.lock().unwrap();
        if !map.contains_key(label) {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
            let json = dir.join(format!("{now}-{label}.json"));
            let lock = File::create(lock_file(&json)).map_err(|e| e.to_string())?;
            lock.try_lock().map_err(|e| e.to_string())?;
            map.insert(label.into(), (json, lock));
        }
        write_atomic(&map[label].0, &serde_json::to_vec(draft).map_err(|e| e.to_string())?)
    }

    pub fn clear(&self, label: &str) {
        if let Some((json, _lock)) = self.0.lock().unwrap().remove(label) {
            let _ = fs::remove_file(&json);
            let _ = fs::remove_file(lock_file(&json));
        }
    }
}

pub fn orphans(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else { return vec![] };
    let mut out: Vec<PathBuf> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .filter(|p| File::open(lock_file(p)).map_or(true, |f| f.try_lock().is_ok()))
        .collect();
    out.sort();
    out
}

pub fn drafts_dir(app: &AppHandle) -> Res<PathBuf> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("drafts"))
}

#[tauri::command(async)]
pub fn save_draft(app: AppHandle, window: WebviewWindow, drafts: State<Drafts>, draft: Draft) -> Res<()> {
    drafts.save(&drafts_dir(&app)?, window.label(), &draft)
}

#[tauri::command(async)]
pub fn clear_draft(window: WebviewWindow, drafts: State<Drafts>) {
    drafts.clear(window.label());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drafts_survive_a_crash_only() {
        let d = tempfile::tempdir().unwrap();
        let draft = Draft { path: None, text: "é".into(), format: Default::default() };
        let live = Drafts::default();
        live.save(d.path(), "w1", &draft).unwrap();
        live.save(d.path(), "w2", &draft).unwrap();
        assert!(orphans(d.path()).is_empty(), "instance encore ouverte");
        live.clear("w2");
        drop(live); // arrêt brutal
        let left = orphans(d.path());
        assert_eq!(left.len(), 1);
        assert_eq!(serde_json::from_slice::<Draft>(&fs::read(&left[0]).unwrap()).unwrap(), draft);
    }
}
