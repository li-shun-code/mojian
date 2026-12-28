use crate::types::{
    FileNode, TextSearchOptions, WorkspaceFileEntry, WorkspaceImageAsset,
    WorkspaceSearchResponse, WorkspaceSearchResult,
};
use regex::{Regex, RegexBuilder};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const MARKDOWN_EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "mkdn", "mkd"];
const SKIP_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "dist",
    "out",
    ".next",
    "build",
    "__pycache__",
    ".venv",
    "venv",
];
const MAX_WORKSPACE_FILES: usize = 2000;
const MAX_SEARCH_RESULTS: usize = 300;
const IMAGE_EXTENSIONS: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "svg", "avif"];

pub fn is_markdown_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| MARKDOWN_EXTENSIONS.contains(&ext.to_lowercase().as_str()))
        .unwrap_or(false)
}

pub fn list_workspace_tree(root: &Path) -> Vec<FileNode> {
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut dirs = Vec::new();
    let mut files = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }
        if path.is_dir() {
            let children = list_workspace_tree(&path);
            dirs.push(FileNode {
                name,
                path: path.to_string_lossy().to_string(),
                kind: "directory".to_string(),
                children: Some(children),
            });
        } else if is_markdown_path(&path) {
            files.push(FileNode {
                name,
                path: path.to_string_lossy().to_string(),
                kind: "file".to_string(),
                children: None,
            });
        }
    }

    dirs.sort_by_key(|a| a.name.to_lowercase());
    files.sort_by_key(|a| a.name.to_lowercase());
    dirs.extend(files);
    dirs
}

pub fn list_workspace_assets(root: &Path) -> Result<Vec<WorkspaceImageAsset>, String> {
    if !root.is_dir() {
        return Err("工作区必须是文件夹".to_string());
    }

    let assets_dir = root.join("assets");
    let assets_metadata = match fs::symlink_metadata(&assets_dir) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.to_string()),
    };
    if !assets_metadata.is_dir() {
        return Ok(Vec::new());
    }

    fn collect_assets(
        root: &Path,
        directory: &Path,
        out: &mut Vec<WorkspaceImageAsset>,
    ) -> Result<(), String> {
        for entry in fs::read_dir(directory).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            let path = entry.path();
            let file_type = entry.file_type().map_err(|error| error.to_string())?;
            if file_type.is_dir() {
                collect_assets(root, &path, out)?;
            } else if file_type.is_file()
                && path
                    .extension()
                    .and_then(|extension| extension.to_str())
                    .map(|extension| IMAGE_EXTENSIONS.contains(&extension.to_lowercase().as_str()))
                    .unwrap_or(false)
            {
                let relative_path = path
                    .strip_prefix(root)
                    .map_err(|error| error.to_string())?
                    .to_string_lossy()
                    .replace('\\', "/");
                out.push(WorkspaceImageAsset {
                    name: entry.file_name().to_string_lossy().to_string(),
                    path: path.to_string_lossy().to_string(),
                    relative_path,
                });
            }
        }
        Ok(())
    }

    let mut assets = Vec::new();
    collect_assets(root, &assets_dir, &mut assets)?;
    assets.sort_by(|left, right| {
        left.relative_path
            .to_lowercase()
            .cmp(&right.relative_path.to_lowercase())
    });
    Ok(assets)
}

pub fn list_workspace_all_files(root: &Path) -> Result<Vec<WorkspaceFileEntry>, String> {
    if !root.is_dir() {
        return Err("工作区必须是文件夹".to_string());
    }

    fn collect_all(root: &Path, dir: &Path, out: &mut Vec<WorkspaceFileEntry>) {
        if out.len() >= MAX_WORKSPACE_FILES {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        let mut sorted: Vec<_> = entries.flatten().collect();
        sorted.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());

        for entry in sorted {
            if out.len() >= MAX_WORKSPACE_FILES {
                return;
            }
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if file_type.is_dir() {
                if name.starts_with('.') || SKIP_DIRS.contains(&name.as_str()) {
                    continue;
                }
                collect_all(root, &path, out);
            } else if file_type.is_file() {
                let relative_path = path
                    .strip_prefix(root)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .replace('\\', "/");
                out.push(WorkspaceFileEntry {
                    name,
                    path: path.to_string_lossy().to_string(),
                    relative_path,
                });
            }
        }
    }

    let mut files = Vec::new();
    collect_all(root, root, &mut files);
    files.sort_by_key(|a| a.relative_path.to_lowercase());
    Ok(files)
}

fn build_search_regex(query: &str, options: &TextSearchOptions) -> Result<Regex, String> {
    let mut pattern = if options.use_regex {
        query.to_string()
    } else {
        regex::escape(query)
    };
    if options.whole_word {
        pattern = format!(r"\b(?:{pattern})\b");
    }
    RegexBuilder::new(&pattern)
        .case_insensitive(!options.case_sensitive)
        .build()
        .map_err(|e| e.to_string())
}

fn collect_markdown_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }
        if path.is_dir() {
            collect_markdown_files(&path, out);
        } else if is_markdown_path(&path) {
            out.push(path);
        }
    }
}

pub fn search_workspace_files(
    root: &Path,
    query: &str,
    options: &TextSearchOptions,
) -> Result<WorkspaceSearchResponse, String> {
    if query.trim().is_empty() {
        return Ok(WorkspaceSearchResponse {
            results: Vec::new(),
            total: 0,
            truncated: false,
        });
    }

    let regex = build_search_regex(query, options)?;
    let mut files = Vec::new();
    collect_markdown_files(root, &mut files);
    files.sort();

    let mut results = Vec::new();
    let mut truncated = false;

    for file_path in files {
        let Ok(content) = fs::read_to_string(&file_path) else {
            continue;
        };
        let relative = file_path
            .strip_prefix(root)
            .unwrap_or(&file_path)
            .to_string_lossy()
            .replace('\\', "/");

        for (line_idx, line) in content.lines().enumerate() {
            for mat in regex.find_iter(line) {
                if results.len() >= MAX_SEARCH_RESULTS {
                    truncated = true;
                    return Ok(WorkspaceSearchResponse {
                        total: results.len(),
                        results,
                        truncated,
                    });
                }
                let match_text = mat.as_str().to_string();
                let column = line[..mat.start()].chars().count() + 1;
                let char_start = line[..mat.start()].chars().count();
                let chars: Vec<char> = line.chars().collect();
                let excerpt_start = char_start.saturating_sub(28);
                let excerpt_end = (char_start + match_text.chars().count() + 44).min(chars.len());
                let excerpt: String = chars[excerpt_start..excerpt_end].iter().collect();
                let match_start = char_start - excerpt_start;

                results.push(WorkspaceSearchResult {
                    path: file_path.to_string_lossy().to_string(),
                    relative_path: relative.clone(),
                    line: line_idx + 1,
                    column,
                    excerpt,
                    match_start,
                    match_text,
                });
            }
        }
    }

    Ok(WorkspaceSearchResponse {
        total: results.len(),
        results,
        truncated,
    })
}

pub fn resolve_relative_path(base_dir: &str, target: &str) -> Option<String> {
    let base = PathBuf::from(base_dir);
    let candidate = if Path::new(target).is_absolute() {
        PathBuf::from(target)
    } else {
        base.join(target)
    };
    let canonical = fs::canonicalize(&candidate).ok()?;
    let raw = canonical.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        return Some(format!(r"\\{stripped}"));
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        return Some(stripped.to_string());
    }
    Some(raw)
}

pub fn find_markdown_arg(args: &[String], cwd: Option<&str>) -> Option<PathBuf> {
    let raw = args
        .iter()
        .skip(1)
        .find(|arg| !arg.starts_with('-') && is_markdown_path(Path::new(arg)))?;
    let base = cwd.filter(|dir| !dir.is_empty()).unwrap_or(".");
    if let Some(resolved) = resolve_relative_path(base, raw) {
        return Some(PathBuf::from(resolved));
    }
    let path = PathBuf::from(raw);
    if path.is_absolute() {
        Some(path)
    } else if let Some(dir) = cwd.filter(|dir| !dir.is_empty()) {
        Some(Path::new(dir).join(path))
    } else {
        Some(path)
    }
}

pub fn copy_asset_to_workspace(source_path: &str, workspace_root: &str) -> Result<String, String> {
    let source = Path::new(source_path);
    let assets_dir = Path::new(workspace_root).join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| e.to_string())?;
    let file_name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("asset.png");
    let mut dest = assets_dir.join(file_name);
    if dest.exists() {
        let stem = source.file_stem().and_then(|s| s.to_str()).unwrap_or("asset");
        let ext = source.extension().and_then(|e| e.to_str()).unwrap_or("png");
        let ts = crate::storage::now_millis();
        dest = assets_dir.join(format!("{stem}-{ts}.{ext}"));
    }
    fs::copy(source, &dest).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().to_string())
}

pub fn open_external_url(url: &str) -> bool {
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", url])
            .spawn()
            .is_ok()
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(url).spawn().is_ok()
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open").arg(url).spawn().is_ok()
    }
}

pub fn show_path_in_folder(file_path: &str) {
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("explorer")
            .args(["/select,", file_path])
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("open").args(["-R", file_path]).spawn();
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Some(parent) = Path::new(file_path).parent() {
            let _ = Command::new("xdg-open").arg(parent).spawn();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_relative_path_strips_windows_unc_prefix() {
        let cwd = std::env::current_dir().unwrap();
        let resolved = resolve_relative_path(
            &cwd.to_string_lossy(),
            "Cargo.toml",
        );
        if let Some(path) = resolved {
            assert!(!path.starts_with(r"\\?\"), "unexpected UNC prefix: {path}");
        }
    }

    #[test]
    fn lists_only_images_inside_the_workspace_assets_directory() {
        let root = std::env::temp_dir().join(format!("mojian-assets-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let assets = root.join("assets");
        let nested = assets.join("nested");
        fs::create_dir_all(&nested).unwrap();
        fs::write(assets.join("cover.png"), b"image").unwrap();
        fs::write(nested.join("diagram.svg"), b"<svg />").unwrap();
        fs::write(assets.join("readme.md"), b"# assets").unwrap();
        fs::write(root.join("outside.png"), b"not an asset").unwrap();

        let listed = list_workspace_assets(&root).unwrap();

        assert_eq!(
            listed
                .iter()
                .map(|asset| asset.relative_path.as_str())
                .collect::<Vec<_>>(),
            vec!["assets/cover.png", "assets/nested/diagram.svg"]
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn find_markdown_arg_skips_flags_and_canonicalizes_relative_paths() {
        let root = std::env::temp_dir().join(format!("mojian-cli-arg-{}", std::process::id()));
        let nested = root.join("notes");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&nested).unwrap();
        let file = nested.join("same.md");
        fs::write(&file, "# Same").unwrap();

        let root_str = root.to_string_lossy().to_string();
        let from_relative = find_markdown_arg(
            &[
                "mojian".to_string(),
                "--remote-debugging-port=9223".to_string(),
                "readme.txt".to_string(),
                "notes/../notes/same.md".to_string(),
            ],
            Some(&root_str),
        )
        .unwrap();
        let from_absolute = find_markdown_arg(
            &[
                "mojian".to_string(),
                file.to_string_lossy().to_string(),
            ],
            None,
        )
        .unwrap();

        assert_eq!(from_relative, from_absolute);
        assert!(!from_relative.to_string_lossy().starts_with(r"\\?\"));
        assert!(find_markdown_arg(&["mojian".to_string(), "--flag".to_string()], Some(&root_str)).is_none());

        let missing = find_markdown_arg(
            &["mojian".to_string(), "missing.md".to_string()],
            Some(&root_str),
        )
        .unwrap();
        assert_eq!(missing, root.join("missing.md"));

        let _ = fs::remove_dir_all(root);
    }
}
