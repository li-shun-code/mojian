use crate::types::UpdateState;
use futures_util::StreamExt;
use regex::Regex;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

const GITHUB_API_LATEST_URL: &str = "https://api.github.com/repos/li-shun-code/mojian/releases/latest";
const GITHUB_WEB_LATEST_URL: &str = "https://github.com/li-shun-code/mojian/releases/latest";
const GITHUB_REPO_DOWNLOAD_BASE: &str = "https://github.com/li-shun-code/mojian/releases/download";
const GITHUB_REPO_TAG_BASE: &str = "https://github.com/li-shun-code/mojian/releases/tag";

#[derive(Clone, Default)]
pub struct UpdaterState {
    inner: Arc<Mutex<UpdaterInner>>,
}

#[derive(Clone)]
struct PendingDownload {
    version: String,
    asset_name: String,
    download_url: String,
    notes: Option<String>,
    published_at: Option<String>,
    release_url: Option<String>,
}

#[derive(Default)]
struct UpdaterInner {
    state: UpdateStateRaw,
    pending_download: Option<PendingDownload>,
    downloaded_path: Option<PathBuf>,
    downloaded_version: Option<String>,
    in_flight: bool,
}

#[derive(Clone)]
struct UpdateStateRaw {
    status: String,
    current_version: Option<String>,
    version: Option<String>,
    notes: Option<String>,
    published_at: Option<String>,
    release_url: Option<String>,
    percent: Option<f64>,
    error: Option<String>,
}

impl Default for UpdateStateRaw {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            current_version: Some(env!("CARGO_PKG_VERSION").to_string()),
            version: None,
            notes: None,
            published_at: None,
            release_url: None,
            percent: None,
            error: None,
        }
    }
}

impl From<UpdateStateRaw> for UpdateState {
    fn from(raw: UpdateStateRaw) -> Self {
        Self {
            status: raw.status,
            current_version: raw.current_version,
            version: raw.version,
            notes: raw.notes,
            published_at: raw.published_at,
            release_url: raw.release_url,
            percent: raw.percent,
            error: raw.error,
        }
    }
}

struct ReleaseMetadata {
    version: String,
    asset: Option<(String, String)>,
    notes: Option<String>,
    published_at: Option<String>,
    release_url: Option<String>,
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let cleaned = v.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split(['-', '+']).next().unwrap_or("");
    let mut parts = core.split('.');
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

fn is_newer_version(remote: &str, current: &str) -> bool {
    parse_semver(remote) > parse_semver(current)
}

fn pick_installer_asset(assets: &[Value]) -> Option<(String, String)> {
    let preferred_suffixes: &[&str] = if cfg!(target_os = "windows") {
        &["-setup.exe", "Setup.exe", ".msi"]
    } else if cfg!(target_os = "macos") {
        &[".dmg", ".app.tar.gz"]
    } else {
        &[".AppImage", ".deb"]
    };

    for suffix in preferred_suffixes {
        for asset in assets {
            let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let url = asset
                .get("browser_download_url")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if !url.is_empty() && name.to_lowercase().ends_with(&suffix.to_lowercase()) {
                return Some((name.to_string(), url.to_string()));
            }
        }
    }
    None
}

fn fallback_asset_for_version(version: &str) -> Option<(String, String)> {
    let tag = format!("v{version}");
    if cfg!(target_os = "windows") {
        let name = format!("Mojian_{version}_x64-setup.exe");
        let url = format!("{GITHUB_REPO_DOWNLOAD_BASE}/{tag}/{name}");
        Some((name, url))
    } else if cfg!(target_os = "macos") {
        let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" };
        let name = format!("Mojian_{version}_{arch}.dmg");
        let url = format!("{GITHUB_REPO_DOWNLOAD_BASE}/{tag}/{name}");
        Some((name, url))
    } else {
        None
    }
}

fn non_empty_trimmed(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn decode_basic_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
}

fn extract_release_notes_from_html(html: &str) -> Option<String> {
    let body_marker = "class=\"markdown-body";
    let start_idx = html.find(body_marker)?;
    let content_start = html[start_idx..].find('>')? + start_idx + 1;
    let slice = &html[content_start..];
    // Stop before closing the release body container if nested divs are balanced, or before Box-footer / details
    let end_idx = slice
        .find("</div>")
        .unwrap_or_else(|| slice.len().min(16_000));
    let raw_fragment = &slice[..end_idx];

    let normalized = raw_fragment
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
        .replace("</li>", "\n")
        .replace("</p>", "\n")
        .replace("</h2>", "\n")
        .replace("</h3>", "\n")
        .replace("</h4>", "\n")
        .replace("<li>", "- ")
        .replace("<h2>", "## ")
        .replace("<h3>", "### ")
        .replace("<h4>", "#### ");

    let tag_re = Regex::new(r"<[^>]+>").ok()?;
    let stripped = tag_re.replace_all(&normalized, "");
    let decoded = decode_basic_html_entities(&stripped);

    let lines: Vec<&str> = decoded
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    if lines.is_empty() {
        None
    } else {
        Some(lines.join("\n"))
    }
}

async fn resolve_latest_release(client: &reqwest::Client) -> Result<ReleaseMetadata, String> {
    // Tier 1: GitHub Releases API (provides exact asset filenames, release notes body, and timestamps)
    if let Ok(resp) = client
        .get(GITHUB_API_LATEST_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
    {
        if resp.status().is_success() {
            if let Ok(release) = resp.json::<Value>().await {
                let tag = release.get("tag_name").and_then(|v| v.as_str()).unwrap_or("");
                let version = tag.trim_start_matches(['v', 'V']).to_string();
                if !version.is_empty() {
                    let assets = release
                        .get("assets")
                        .and_then(|v| v.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let picked = pick_installer_asset(&assets).or_else(|| fallback_asset_for_version(&version));
                    let notes = non_empty_trimmed(release.get("body").and_then(|v| v.as_str()));
                    let published_at = non_empty_trimmed(release.get("published_at").and_then(|v| v.as_str()));
                    let release_url = non_empty_trimmed(release.get("html_url").and_then(|v| v.as_str()))
                        .or_else(|| Some(format!("{GITHUB_REPO_TAG_BASE}/v{version}")));
                    return Ok(ReleaseMetadata {
                        version,
                        asset: picked,
                        notes,
                        published_at,
                        release_url,
                    });
                }
            }
        }
    }

    // Tier 2: Web redirect fallback (no GitHub API 60/hr IP rate-limit!)
    let web_resp = client
        .get(GITHUB_WEB_LATEST_URL)
        .send()
        .await
        .map_err(|e| format!("无法连接 GitHub Releases：{e}"))?;

    let status = web_resp.status();
    let final_url = web_resp.url().as_str().to_string();
    if let Some(tag_part) = final_url.split("/releases/tag/").nth(1) {
        let tag = tag_part.split(['?', '#', '/']).next().unwrap_or("");
        let version = tag.trim_start_matches(['v', 'V']).to_string();
        if !version.is_empty() {
            let asset = fallback_asset_for_version(&version);
            let html = web_resp.text().await.unwrap_or_default();
            let notes = extract_release_notes_from_html(&html);
            return Ok(ReleaseMetadata {
                version,
                asset,
                notes,
                published_at: None,
                release_url: Some(final_url),
            });
        }
    }

    Err(format!("未能解析最新版本号（响应状态：{status}）"))
}

fn build_http_client(current_version: &str) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(format!("Mojian/{current_version}"))
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("初始化更新客户端失败：{e}"))
}

#[cfg(target_os = "windows")]
fn launch_windows_installer(path: &std::path::Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut std::ffi::c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    fn to_wide(value: &std::ffi::OsStr) -> Vec<u16> {
        value.encode_wide().chain(std::iter::once(0)).collect()
    }

    let verb = to_wide(std::ffi::OsStr::new("open"));
    let file = to_wide(path.as_os_str());
    // Use passive update mode with automatic app relaunch after installation completes.
    let params = to_wide(std::ffi::OsStr::new("/P /UPDATE /R"));
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            params.as_ptr(),
            std::ptr::null(),
            1,
        )
    };
    if result <= 32 {
        return Err(format!("启动安装程序失败（ShellExecute 错误码：{result}）"));
    }
    Ok(())
}

impl UpdaterState {
    pub async fn get_state(&self) -> UpdateState {
        self.inner.lock().await.state.clone().into()
    }

    async fn set_state(&self, app: &AppHandle, next: UpdateStateRaw) -> UpdateState {
        {
            let mut inner = self.inner.lock().await;
            inner.state = next.clone();
            if matches!(
                next.status.as_str(),
                "available" | "not-available" | "error" | "unsupported" | "downloaded"
            ) {
                inner.in_flight = false;
            }
        }
        let public: UpdateState = next.into();
        let _ = app.emit("update-state", public.clone());
        public
    }

    pub async fn check_only(&self, app: AppHandle) -> UpdateState {
        {
            let mut inner = self.inner.lock().await;
            if inner.in_flight {
                return inner.state.clone().into();
            }
            inner.in_flight = true;
        }
        let current_version = env!("CARGO_PKG_VERSION").to_string();
        self.set_state(
            &app,
            UpdateStateRaw {
                status: "checking".to_string(),
                current_version: Some(current_version.clone()),
                ..Default::default()
            },
        )
        .await;

        let client = match build_http_client(&current_version) {
            Ok(c) => c,
            Err(err_msg) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            current_version: Some(current_version),
                            error: Some(err_msg),
                            ..Default::default()
                        },
                    )
                    .await;
            }
        };

        let meta = match resolve_latest_release(&client).await {
            Ok(result) => result,
            Err(err_msg) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            current_version: Some(current_version),
                            error: Some(err_msg),
                            ..Default::default()
                        },
                    )
                    .await;
            }
        };

        if !is_newer_version(&meta.version, &current_version) {
            {
                let mut inner = self.inner.lock().await;
                inner.pending_download = None;
            }
            return self
                .set_state(
                    &app,
                    UpdateStateRaw {
                        status: "not-available".to_string(),
                        current_version: Some(current_version),
                        version: Some(meta.version),
                        notes: meta.notes,
                        published_at: meta.published_at,
                        release_url: meta.release_url,
                        percent: None,
                        error: None,
                    },
                )
                .await;
        }

        let Some((asset_name, download_url)) = meta.asset else {
            return self
                .set_state(
                    &app,
                    UpdateStateRaw {
                        status: "error".to_string(),
                        current_version: Some(current_version),
                        version: Some(meta.version),
                        notes: meta.notes,
                        published_at: meta.published_at,
                        release_url: meta.release_url,
                        percent: None,
                        error: Some("发现新版本，但未找到当前平台的安装包".to_string()),
                    },
                )
                .await;
        };

        let already_downloaded = {
            let inner = self.inner.lock().await;
            inner.downloaded_version.as_deref() == Some(meta.version.as_str())
                && inner.downloaded_path.as_ref().is_some_and(|path| path.is_file())
        };

        if already_downloaded {
            return self
                .set_state(
                    &app,
                    UpdateStateRaw {
                        status: "downloaded".to_string(),
                        current_version: Some(current_version),
                        version: Some(meta.version),
                        notes: meta.notes,
                        published_at: meta.published_at,
                        release_url: meta.release_url,
                        percent: Some(100.0),
                        error: None,
                    },
                )
                .await;
        }

        {
            let mut inner = self.inner.lock().await;
            inner.pending_download = Some(PendingDownload {
                version: meta.version.clone(),
                asset_name,
                download_url,
                notes: meta.notes.clone(),
                published_at: meta.published_at.clone(),
                release_url: meta.release_url.clone(),
            });
        }

        self.set_state(
            &app,
            UpdateStateRaw {
                status: "available".to_string(),
                current_version: Some(current_version),
                version: Some(meta.version),
                notes: meta.notes,
                published_at: meta.published_at,
                release_url: meta.release_url,
                percent: None,
                error: None,
            },
        )
        .await
    }

    pub async fn start_download(&self, app: AppHandle) -> UpdateState {
        let pending = {
            let mut inner = self.inner.lock().await;
            if inner.in_flight {
                return inner.state.clone().into();
            }
            if inner.state.status == "downloaded"
                && inner.downloaded_path.as_ref().is_some_and(|path| path.is_file())
            {
                return inner.state.clone().into();
            }
            let Some(pending) = inner.pending_download.clone() else {
                drop(inner);
                let checked = self.check_only(app.clone()).await;
                if checked.status != "available" {
                    return checked;
                }
                let retry_pending = {
                    let mut inner2 = self.inner.lock().await;
                    let pending2 = inner2.pending_download.clone();
                    if pending2.is_some() {
                        inner2.in_flight = true;
                    }
                    pending2
                };
                return match retry_pending {
                    Some(item) => self.spawn_download(app, item).await,
                    None => self.get_state().await,
                };
            };
            inner.in_flight = true;
            pending
        };

        self.spawn_download(app, pending).await
    }

    async fn spawn_download(&self, app: AppHandle, pending: PendingDownload) -> UpdateState {
        let current_version = env!("CARGO_PKG_VERSION").to_string();
        let client = match build_http_client(&current_version) {
            Ok(c) => c,
            Err(err_msg) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            current_version: Some(current_version),
                            version: Some(pending.version),
                            notes: pending.notes,
                            published_at: pending.published_at,
                            release_url: pending.release_url,
                            percent: None,
                            error: Some(err_msg),
                        },
                    )
                    .await;
            }
        };

        let downloading_state = self
            .set_state(
                &app,
                UpdateStateRaw {
                    status: "downloading".to_string(),
                    current_version: Some(current_version.clone()),
                    version: Some(pending.version.clone()),
                    notes: pending.notes.clone(),
                    published_at: pending.published_at.clone(),
                    release_url: pending.release_url.clone(),
                    percent: Some(0.0),
                    error: None,
                },
            )
            .await;

        let updater = self.clone();
        let app_clone = app.clone();

        tokio::spawn(async move {
            let target_path = std::env::temp_dir().join(&pending.asset_name);
            let res = match client.get(&pending.download_url).send().await {
                Ok(r) if r.status().is_success() => r,
                Ok(r) => {
                    updater
                        .set_state(
                            &app_clone,
                            UpdateStateRaw {
                                status: "error".to_string(),
                                current_version: Some(current_version),
                                version: Some(pending.version),
                                notes: pending.notes,
                                published_at: pending.published_at,
                                release_url: pending.release_url,
                                percent: None,
                                error: Some(format!("下载安装包失败：HTTP {}", r.status())),
                            },
                        )
                        .await;
                    return;
                }
                Err(e) => {
                    updater
                        .set_state(
                            &app_clone,
                            UpdateStateRaw {
                                status: "error".to_string(),
                                current_version: Some(current_version),
                                version: Some(pending.version),
                                notes: pending.notes,
                                published_at: pending.published_at,
                                release_url: pending.release_url,
                                percent: None,
                                error: Some(format!("下载安装包失败：{e}")),
                            },
                        )
                        .await;
                    return;
                }
            };

            let total_bytes = res.content_length().unwrap_or(0);
            let mut file = match tokio::fs::File::create(&target_path).await {
                Ok(f) => f,
                Err(e) => {
                    updater
                        .set_state(
                            &app_clone,
                            UpdateStateRaw {
                                status: "error".to_string(),
                                current_version: Some(current_version),
                                version: Some(pending.version),
                                notes: pending.notes,
                                published_at: pending.published_at,
                                release_url: pending.release_url,
                                percent: None,
                                error: Some(format!("创建临时安装包失败：{e}")),
                            },
                        )
                        .await;
                    return;
                }
            };

            let mut stream = res.bytes_stream();
            let mut downloaded: u64 = 0;
            let mut last_percent: f64 = -1.0;

            while let Some(chunk) = stream.next().await {
                match chunk {
                    Ok(bytes) => {
                        if let Err(e) = file.write_all(&bytes).await {
                            updater
                                .set_state(
                                    &app_clone,
                                    UpdateStateRaw {
                                        status: "error".to_string(),
                                        current_version: Some(current_version),
                                        version: Some(pending.version),
                                        notes: pending.notes,
                                        published_at: pending.published_at,
                                        release_url: pending.release_url,
                                        percent: None,
                                        error: Some(format!("写入安装包失败：{e}")),
                                    },
                                )
                                .await;
                            return;
                        }
                        downloaded += bytes.len() as u64;
                        if total_bytes > 0 {
                            let pct = ((downloaded as f64 / total_bytes as f64) * 1000.0).round() / 10.0;
                            if (pct - last_percent).abs() >= 1.0 || pct >= 100.0 {
                                last_percent = pct;
                                updater
                                    .set_state(
                                        &app_clone,
                                        UpdateStateRaw {
                                            status: "downloading".to_string(),
                                            current_version: Some(current_version.clone()),
                                            version: Some(pending.version.clone()),
                                            notes: pending.notes.clone(),
                                            published_at: pending.published_at.clone(),
                                            release_url: pending.release_url.clone(),
                                            percent: Some(pct),
                                            error: None,
                                        },
                                    )
                                    .await;
                            }
                        }
                    }
                    Err(e) => {
                        updater
                            .set_state(
                                &app_clone,
                                UpdateStateRaw {
                                    status: "error".to_string(),
                                    current_version: Some(current_version),
                                    version: Some(pending.version),
                                    notes: pending.notes,
                                    published_at: pending.published_at,
                                    release_url: pending.release_url,
                                    percent: None,
                                    error: Some(format!("下载中断：{e}")),
                                },
                            )
                            .await;
                        return;
                    }
                }
            }

            let _ = file.flush().await;
            {
                let mut inner = updater.inner.lock().await;
                inner.downloaded_path = Some(target_path);
                inner.downloaded_version = Some(pending.version.clone());
                inner.in_flight = false;
            }
            updater
                .set_state(
                    &app_clone,
                    UpdateStateRaw {
                        status: "downloaded".to_string(),
                        current_version: Some(current_version),
                        version: Some(pending.version),
                        notes: pending.notes,
                        published_at: pending.published_at,
                        release_url: pending.release_url,
                        percent: Some(100.0),
                        error: None,
                    },
                )
                .await;
        });

        downloading_state
    }

    pub async fn install(&self, app: &AppHandle) -> Result<(), String> {
        let path = self
            .inner
            .lock()
            .await
            .downloaded_path
            .clone()
            .ok_or_else(|| "尚未下载更新安装包".to_string())?;

        #[cfg(target_os = "windows")]
        {
            launch_windows_installer(&path)?;
            app.exit(0);
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(&path)
                .spawn()
                .map_err(|e| e.to_string())?;
            if path.extension().and_then(|e| e.to_str()) != Some("dmg") {
                app.exit(0);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_semver_variants() {
        assert_eq!(parse_semver("0.10.8"), (0, 10, 8));
        assert_eq!(parse_semver("v1.2.3"), (1, 2, 3));
        assert_eq!(parse_semver("V2.0.1-beta.1+build5"), (2, 0, 1));
    }

    #[test]
    fn compares_newer_versions() {
        assert!(is_newer_version("v0.10.9", "0.10.8"));
        assert!(is_newer_version("1.0.0", "0.99.99"));
        assert!(!is_newer_version("0.10.8", "0.10.8"));
        assert!(!is_newer_version("0.10.7", "0.10.8"));
    }

    #[test]
    fn picks_installer_asset_for_current_platform() {
        let assets = vec![
            json!({
                "name": "Mojian_0.10.8_x64-setup.exe",
                "browser_download_url": "https://example.com/setup.exe"
            }),
            json!({
                "name": "Mojian_0.10.8_aarch64.dmg",
                "browser_download_url": "https://example.com/mac.dmg"
            }),
            json!({
                "name": "Mojian_0.10.8_amd64.AppImage",
                "browser_download_url": "https://example.com/linux.AppImage"
            }),
        ];

        let picked = pick_installer_asset(&assets).expect("should match current platform asset");
        if cfg!(target_os = "windows") {
            assert_eq!(picked.0, "Mojian_0.10.8_x64-setup.exe");
        } else if cfg!(target_os = "macos") {
            assert_eq!(picked.0, "Mojian_0.10.8_aarch64.dmg");
        } else {
            assert_eq!(picked.0, "Mojian_0.10.8_amd64.AppImage");
        }
    }

    #[test]
    fn builds_fallback_asset_url() {
        let fallback = fallback_asset_for_version("0.10.8");
        if cfg!(target_os = "windows") || cfg!(target_os = "macos") {
            let (name, url) = fallback.expect("fallback asset expected on win/mac");
            assert!(name.contains("0.10.8"));
            assert!(url.contains("/releases/download/v0.10.8/"));
        } else {
            assert!(fallback.is_none());
        }
    }

    #[test]
    fn extracts_release_notes_from_github_release_html() {
        let html = r#"
          <div data-pjax="true" data-test-selector="body-content" class="markdown-body my-3">
            <h3>更新内容</h3>
            <ul>
              <li>新增右侧只读文件预览抽屉 &amp; HTML 支持</li>
              <li>优化 Windows 安装向导页面</li>
            </ul>
          </div>
        "#;
        let notes = extract_release_notes_from_html(html).expect("notes should be extracted");
        assert!(notes.contains("### 更新内容"));
        assert!(notes.contains("- 新增右侧只读文件预览抽屉 & HTML 支持"));
        assert!(notes.contains("- 优化 Windows 安装向导页面"));
    }
}
