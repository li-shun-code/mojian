use crate::types::{
    AiSettings, AppSettings, DocumentThemeSummary, DocumentVersion,
    DocumentVersionSummary, ImportedDocumentTheme, RecoverySnapshot, RunnerDefinition,
    StoredAiSettings, StoredSettings,
};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn app_data_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("mojian");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn hash_key(input: &str) -> String {
    let mut hash: u64 = 14695981039346656037;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(1099511628211);
    }
    format!("{hash:016x}")
}

fn default_runners() -> HashMap<String, RunnerDefinition> {
    let mut map = HashMap::new();
    let presets = [
        ("javascript", "Node.js (JavaScript)", "javascript", "js", "node {file}"),
        ("typescript", "TypeScript (tsx/ts-node)", "typescript", "ts", "npx tsx {file}"),
        ("python", "Python", "python", "py", "python {file}"),
        ("rust", "Rust", "rust", "rs", "rustc {file} -o {out} && {out}"),
        ("go", "Go", "go", "go", "go run {file}"),
        ("bash", "Bash", "bash", "sh", "bash {file}"),
        ("powershell", "PowerShell", "powershell", "ps1", "powershell -ExecutionPolicy Bypass -File {file}"),
    ];
    for (id, name, lang, ext, tpl) in presets {
        map.insert(
            id.to_string(),
            RunnerDefinition {
                id: id.to_string(),
                name: name.to_string(),
                language: lang.to_string(),
                extension: ext.to_string(),
                command_template: tpl.to_string(),
                enabled: true,
                detected_path: None,
                detected_version: None,
            },
        );
    }
    map
}

pub fn load_stored_settings() -> StoredSettings {
    let path = app_data_dir().join("settings.json");
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<StoredSettings>(&raw) {
            for (k, v) in default_runners() {
                parsed.runners.entry(k).or_insert(v);
            }
            return parsed;
        }
    }
    StoredSettings {
        runners: default_runners(),
        ai: StoredAiSettings {
            base_url: "https://api.openai.com/v1".to_string(),
            model: "gpt-4o-mini".to_string(),
            api_key: String::new(),
        },
    }
}

pub fn save_stored_settings(settings: &StoredSettings) -> Result<(), String> {
    let path = app_data_dir().join("settings.json");
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

pub fn to_public_settings(stored: &StoredSettings) -> AppSettings {
    AppSettings {
        runners: stored.runners.clone(),
        ai: AiSettings {
            base_url: stored.ai.base_url.clone(),
            model: stored.ai.model.clone(),
            api_key_configured: !stored.ai.api_key.trim().is_empty(),
        },
    }
}

pub fn write_recovery(snapshot: &RecoverySnapshot) -> Result<(), String> {
    let dir = app_data_dir().join("recovery");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(format!("{}.json", hash_key(&snapshot.path)));
    let json = serde_json::to_string(snapshot).map_err(|e| e.to_string())?;
    fs::write(file, json).map_err(|e| e.to_string())
}

pub fn read_recovery(doc_path: &str) -> Option<RecoverySnapshot> {
    let file = app_data_dir()
        .join("recovery")
        .join(format!("{}.json", hash_key(doc_path)));
    let raw = fs::read_to_string(file).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn clear_recovery(doc_path: &str) -> Result<(), String> {
    let file = app_data_dir()
        .join("recovery")
        .join(format!("{}.json", hash_key(doc_path)));
    if file.exists() {
        fs::remove_file(file).map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn save_document_version(doc_path: &str, markdown: &str, reason: &str) -> Result<(), String> {
    static VERSION_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let dir = app_data_dir().join("versions").join(hash_key(doc_path));
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let ts = now_millis();

    if reason == "auto" {
        if let Some(latest_summary) = list_document_versions(doc_path).into_iter().next() {
            if let Some(latest) = read_document_version(doc_path, &latest_summary.id) {
                if latest.markdown == markdown || ts.saturating_sub(latest.created_at) < 300_000 {
                    return Ok(());
                }
            }
        }
    }

    let seq = VERSION_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let id = format!("{ts}-{seq:04}");
    let preview: String = markdown
        .lines()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("")
        .chars()
        .take(80)
        .collect();
    let version = DocumentVersion {
        id: id.clone(),
        created_at: ts,
        reason: reason.to_string(),
        preview,
        markdown: markdown.to_string(),
    };
    let json = serde_json::to_string(&version).map_err(|e| e.to_string())?;
    fs::write(dir.join(format!("{id}.json")), json).map_err(|e| e.to_string())?;

    // Keep at most 30 versions per document to keep disk usage small
    if let Ok(entries) = fs::read_dir(&dir) {
        let mut files: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
        files.sort();
        if files.len() > 30 {
            for old in &files[..files.len() - 30] {
                let _ = fs::remove_file(old);
            }
        }
    }
    Ok(())
}

pub fn migrate_document_metadata(old_path: &str, new_path: &str) {
    let old_versions = app_data_dir().join("versions").join(hash_key(old_path));
    let new_versions = app_data_dir().join("versions").join(hash_key(new_path));
    if old_versions.exists() && !new_versions.exists() {
        let _ = fs::rename(&old_versions, &new_versions);
    }

    let old_recovery = app_data_dir()
        .join("recovery")
        .join(format!("{}.json", hash_key(old_path)));
    let new_recovery = app_data_dir()
        .join("recovery")
        .join(format!("{}.json", hash_key(new_path)));
    if old_recovery.exists() && !new_recovery.exists() {
        let _ = fs::rename(&old_recovery, &new_recovery);
    }
}

pub fn list_document_versions(doc_path: &str) -> Vec<DocumentVersionSummary> {
    let dir = app_data_dir().join("versions").join(hash_key(doc_path));
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        if let Ok(raw) = fs::read_to_string(entry.path()) {
            if let Ok(v) = serde_json::from_str::<DocumentVersion>(&raw) {
                list.push(DocumentVersionSummary {
                    id: v.id,
                    created_at: v.created_at,
                    reason: v.reason,
                    preview: v.preview,
                });
            }
        }
    }
    list.sort_by_key(|b| std::cmp::Reverse(b.created_at));
    list
}

pub fn read_document_version(doc_path: &str, id: &str) -> Option<DocumentVersion> {
    let file = app_data_dir()
        .join("versions")
        .join(hash_key(doc_path))
        .join(format!("{id}.json"));
    let raw = fs::read_to_string(file).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn import_theme_from_file(source: &Path) -> Result<ImportedDocumentTheme, String> {
    let css = fs::read_to_string(source).map_err(|e| e.to_string())?;
    let stem = source
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("custom")
        .to_string();
    let id = format!("custom-{}", hash_key(&stem));
    let dir = app_data_dir().join("themes");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let meta = serde_json::json!({ "id": id, "name": stem, "css": css });
    fs::write(dir.join(format!("{id}.json")), meta.to_string()).map_err(|e| e.to_string())?;
    Ok(ImportedDocumentTheme { id, name: stem, css })
}

pub fn list_imported_themes() -> Vec<DocumentThemeSummary> {
    let dir = app_data_dir().join("themes");
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut result = Vec::new();
    for entry in entries.flatten() {
        if let Ok(raw) = fs::read_to_string(entry.path()) {
            if let Ok(theme) = serde_json::from_str::<ImportedDocumentTheme>(&raw) {
                result.push(DocumentThemeSummary {
                    id: theme.id,
                    name: theme.name,
                });
            }
        }
    }
    result
}

pub fn read_imported_theme(id: &str) -> Option<String> {
    let file = app_data_dir().join("themes").join(format!("{id}.json"));
    let raw = fs::read_to_string(file).ok()?;
    let theme = serde_json::from_str::<ImportedDocumentTheme>(&raw).ok()?;
    Some(theme.css)
}

pub fn append_log(level: &str, message: &str, meta: Option<serde_json::Value>) {
    let dir = app_data_dir().join("logs");
    let _ = fs::create_dir_all(&dir);
    let line = serde_json::json!({
        "ts": now_millis(),
        "level": level,
        "message": message,
        "meta": meta,
    });
    if let Ok(mut file) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("mojian.log"))
    {
        use std::io::Write;
        let _ = writeln!(file, "{line}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn throttles_auto_versions_and_generates_unique_ids() {
        let unique_doc = format!(
            "E:/__mojian_test_missing__/{}/doc.md",
            uuid::Uuid::new_v4()
        );
        save_document_version(&unique_doc, "v1", "manual").unwrap();
        save_document_version(&unique_doc, "v2", "restore").unwrap();
        // Auto-save right after should be throttled (< 5 min)
        save_document_version(&unique_doc, "v3", "auto").unwrap();

        let list = list_document_versions(&unique_doc);
        assert_eq!(list.len(), 2);
        assert_ne!(list[0].id, list[1].id);

        let dir = app_data_dir().join("versions").join(hash_key(&unique_doc));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn migrates_version_history_on_rename() {
        let old_doc = format!("E:/__mojian_test_missing__/{}/old.md", uuid::Uuid::new_v4());
        let new_doc = format!("E:/__mojian_test_missing__/{}/new.md", uuid::Uuid::new_v4());
        save_document_version(&old_doc, "hello", "manual").unwrap();

        migrate_document_metadata(&old_doc, &new_doc);
        assert!(list_document_versions(&old_doc).is_empty());
        assert_eq!(list_document_versions(&new_doc).len(), 1);

        let dir = app_data_dir().join("versions").join(hash_key(&new_doc));
        let _ = fs::remove_dir_all(dir);
    }
}
