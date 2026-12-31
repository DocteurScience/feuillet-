//! Lecture et écriture des documents, arborescence et images.

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

pub type Res<T> = Result<T, String>;
pub const MARKDOWN: [&str; 6] = ["md", "markdown", "mdown", "mkd", "mkdn", "txt"];
pub const IMAGES: [&str; 9] = ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"];

fn err(path: &Path, e: std::io::Error) -> String {
    format!("{} : {e}", path.display())
}

pub fn has_ext(path: &Path, list: &[&str]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| list.contains(&e.to_ascii_lowercase().as_str()))
}

/// Ce qu'il faut retenir du fichier pour l'enregistrer comme on l'a trouvé.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Default)]
pub struct Format {
    pub bom: bool,
    pub crlf: bool,
}

#[derive(Serialize, Debug)]
pub struct Document {
    pub path: String,
    pub text: String,
    pub format: Format,
    pub mtime: f64,
}

fn mtime(path: &Path) -> f64 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0.0, |d| (d.as_micros() as f64) / 1000.0)
}

pub fn decode(bytes: Vec<u8>) -> Res<(String, Format)> {
    let text = String::from_utf8(bytes).map_err(|_| "encoding".to_string())?;
    let bom = text.starts_with('\u{feff}');
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    let crlf = text.matches("\r\n").count() * 2 > text.matches('\n').count();
    Ok((text.replace("\r\n", "\n"), Format { bom, crlf }))
}

pub fn encode(text: &str, format: Format) -> Vec<u8> {
    let mut out = String::with_capacity(text.len() + 3);
    if format.bom {
        out.push('\u{feff}');
    }
    if format.crlf {
        out.push_str(&text.replace('\n', "\r\n"));
    } else {
        out.push_str(text);
    }
    out.into_bytes()
}

/// Écrit d'abord à côté puis renomme : une coupure ne laisse jamais un fichier tronqué.
/// Certains dossiers (portail de documents) refusent le renommage : on écrit alors directement.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Res<()> {
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let name = target.file_name().ok_or("nom de fichier manquant")?;
    let tmp = target.with_file_name(format!(".{}.{}.tmp", name.to_string_lossy(), std::process::id()));
    let attempt = (|| {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(bytes)?;
        if let Ok(meta) = fs::metadata(&target) {
            f.set_permissions(fs::Permissions::from_mode(meta.permissions().mode()))?;
        }
        f.sync_all()?;
        fs::rename(&tmp, &target)
    })();
    if attempt.is_ok() {
        return Ok(());
    }
    let _ = fs::remove_file(&tmp);
    fs::write(&target, bytes).map_err(|e| err(&target, e))
}

#[tauri::command(async)]
pub fn read_document(path: PathBuf) -> Res<Document> {
    let path = fs::canonicalize(&path).map_err(|e| err(&path, e))?;
    let meta = fs::metadata(&path).map_err(|e| err(&path, e))?;
    if !meta.is_file() {
        return Err("notfile".into());
    }
    if meta.len() > 50_000_000 {
        return Err("toolarge".into());
    }
    let stamp = mtime(&path);
    let (text, format) = decode(fs::read(&path).map_err(|e| err(&path, e))?)?;
    Ok(Document { path: path.to_string_lossy().into_owned(), text, format, mtime: stamp })
}

/// `expected` : date connue du fichier. S'il a changé entre-temps, on refuse avec « conflict ».
#[tauri::command(async)]
pub fn write_document(path: PathBuf, text: String, format: Format, expected: Option<f64>) -> Res<f64> {
    if let Some(known) = expected
        && path.exists()
        && (mtime(&path) - known).abs() > 1.0
    {
        return Err("conflict".into());
    }
    write_atomic(&path, &encode(&text, format))?;
    Ok(mtime(&path))
}

/// 0 si le fichier n'existe plus.
#[tauri::command(async)]
pub fn modified(path: PathBuf) -> f64 {
    mtime(&path)
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub dir: bool,
}

#[tauri::command(async)]
pub fn list_dir(path: PathBuf) -> Res<Vec<Entry>> {
    let mut out: Vec<Entry> = fs::read_dir(&path)
        .map_err(|e| err(&path, e))?
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let p = e.path();
            let dir = p.is_dir();
            (!name.starts_with('.') && (dir || has_ext(&p, &MARKDOWN)))
                .then(|| Entry { name, path: p.to_string_lossy().into_owned(), dir })
        })
        .collect();
    out.sort_by_cached_key(|e| (!e.dir, e.name.to_lowercase()));
    out.truncate(5000);
    Ok(out)
}

fn valid_name(name: &str) -> Res<()> {
    if name.is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\0') {
        return Err("badname".into());
    }
    Ok(())
}

#[tauri::command(async)]
pub fn create_entry(parent: PathBuf, name: String, dir: bool) -> Res<String> {
    valid_name(&name)?;
    let mut path = parent.join(&name);
    if dir {
        fs::create_dir(&path).map_err(|e| err(&path, e))?;
    } else {
        if !has_ext(&path, &MARKDOWN) {
            path = parent.join(format!("{name}.md"));
        }
        fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|e| err(&path, e))?;
    }
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn rename_entry(path: PathBuf, name: String) -> Res<String> {
    valid_name(&name)?;
    let to = path.with_file_name(&name);
    if to.exists() {
        return Err("exists".into());
    }
    fs::rename(&path, &to).map_err(|e| err(&path, e))?;
    Ok(to.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn trash_entry(path: PathBuf) -> Res<()> {
    use gtk::gio::prelude::FileExt;
    gtk::gio::File::for_path(&path).trash(gtk::gio::Cancellable::NONE).map_err(|e| e.to_string())
}

/// Range une image dans `assets/` à côté du document et renvoie son chemin relatif.
#[tauri::command(async)]
pub fn save_image(document: PathBuf, name: String, data: String) -> Res<String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| e.to_string())?;
    let dir = document.parent().ok_or("dossier manquant")?.join("assets");
    let name = Path::new(&name).file_name().and_then(|n| n.to_str()).unwrap_or("image.png").to_string();
    if !has_ext(Path::new(&name), &IMAGES) {
        return Err("notimage".into());
    }
    fs::create_dir_all(&dir).map_err(|e| err(&dir, e))?;
    let (stem, ext) = name.rsplit_once('.').unwrap_or((&name, "png"));
    for n in 0..10_000 {
        let file = if n == 0 { name.clone() } else { format!("{stem}-{n}.{ext}") };
        let path = dir.join(&file);
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut f) => {
                f.write_all(&bytes).map_err(|e| err(&path, e))?;
                return Ok(format!("assets/{file}"));
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(err(&path, e)),
        }
    }
    Err("exists".into())
}

pub fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        _ => "image/png",
    }
}

pub fn read_image(path: &Path) -> Res<Vec<u8>> {
    if !has_ext(path, &IMAGES) || !path.is_file() {
        return Err("notimage".into());
    }
    fs::read(path).map_err(|e| err(path, e))
}

#[tauri::command(async)]
pub fn image_data(path: PathBuf) -> Res<String> {
    use base64::Engine;
    let bytes = read_image(&path)?;
    Ok(format!("data:{};base64,{}", mime(&path), base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_bytes_identical() {
        for src in ["a\nb\n", "a\r\nb\r\n", "\u{feff}é\r\nx", "", "sans fin", "a\n\n\n"] {
            let (text, format) = decode(src.as_bytes().to_vec()).unwrap();
            assert!(!text.contains("\r\n"));
            assert_eq!(encode(&text, format), src.as_bytes());
        }
        assert_eq!(decode(vec![0xe9, 0x20]).unwrap_err(), "encoding");
    }

    #[test]
    fn saves_through_symlink_and_keeps_mode() {
        let d = tempfile::tempdir().unwrap();
        let real = d.path().join("réel.md");
        let link = d.path().join("lien.md");
        fs::write(&real, "avant").unwrap();
        fs::set_permissions(&real, fs::Permissions::from_mode(0o640)).unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let doc = read_document(link.clone()).unwrap();
        write_document(link.clone(), "après".into(), doc.format, Some(doc.mtime)).unwrap();
        assert!(fs::symlink_metadata(&link).unwrap().is_symlink());
        assert_eq!(fs::read_to_string(&real).unwrap(), "après");
        assert_eq!(fs::metadata(&real).unwrap().permissions().mode() & 0o777, 0o640);
        assert_eq!(fs::read_dir(d.path()).unwrap().count(), 2);
    }

    #[test]
    fn refuses_to_overwrite_external_change() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.md");
        fs::write(&p, "un").unwrap();
        assert_eq!(write_document(p.clone(), "x".into(), Format::default(), Some(12.0)).unwrap_err(), "conflict");
        assert_eq!(fs::read_to_string(&p).unwrap(), "un");
        write_document(p.clone(), "x".into(), Format::default(), None).unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "x");
    }

    #[test]
    fn tree_and_images() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path().to_path_buf();
        create_entry(root.clone(), "Zèbre".into(), true).unwrap();
        let doc = create_entry(root.clone(), "note".into(), false).unwrap();
        assert!(doc.ends_with("note.md"));
        fs::write(root.join("photo.png"), "").unwrap();
        fs::write(root.join(".caché.md"), "").unwrap();
        let names: Vec<_> = list_dir(root.clone()).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["Zèbre", "note.md"]);
        assert!(create_entry(root.clone(), "../x".into(), false).is_err());
        let a = save_image(doc.clone().into(), "a.png".into(), "AAAA".into()).unwrap();
        let b = save_image(doc.clone().into(), "a.png".into(), "AAAA".into()).unwrap();
        assert_eq!((a.as_str(), b.as_str()), ("assets/a.png", "assets/a-1.png"));
        assert!(save_image(doc.into(), "../../x.sh".into(), "AAAA".into()).is_err());
    }
}
