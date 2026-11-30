use crate::types::UpdateState;
use futures_util::StreamExt;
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

#[derive(Clone, Default)]
pub struct UpdaterState {
    inner: Arc<Mutex<UpdaterInner>>,
}

#[derive(Default)]
struct UpdaterInner {
    state: UpdateStateRaw,
    downloaded_path: Option<PathBuf>,
    in_flight: bool,
}

#[derive(Clone)]
struct UpdateStateRaw {
    status: String,
    version: Option<String>,
    percent: Option<f64>,
    error: Option<String>,
}

impl Default for UpdateStateRaw {
    fn default() -> Self {
        Self {
            status: "idle".to_string(),
            version: None,
            percent: None,
            error: None,
        }
    }
}

impl From<UpdateStateRaw> for UpdateState {
    fn from(raw: UpdateStateRaw) -> Self {
        Self {
            status: raw.status,
            version: raw.version,
            percent: raw.percent,
            error: raw.error,
        }
    }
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

async fn resolve_latest_release(client: &reqwest::Client) -> Result<(String, Option<(String, String)>), String> {
    // Tier 1: GitHub Releases API (provides exact asset filenames and download URLs)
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
                    return Ok((version, picked));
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

    let final_url = web_resp.url().as_str().to_string();
    if let Some(tag_part) = final_url.split("/releases/tag/").nth(1) {
        let tag = tag_part.split(['?', '#', '/']).next().unwrap_or("");
        let version = tag.trim_start_matches(['v', 'V']).to_string();
        if !version.is_empty() {
            let asset = fallback_asset_for_version(&version);
            return Ok((version, asset));
        }
    }

    Err(format!("未能解析最新版本号（响应状态：{}）", web_resp.status()))
}

impl UpdaterState {
    pub async fn get_state(&self) -> UpdateState {
        self.inner.lock().await.state.clone().into()
    }

    async fn set_state(&self, app: &AppHandle, next: UpdateStateRaw) -> UpdateState {
        {
            let mut inner = self.inner.lock().await;
            inner.state = next.clone();
            if matches!(next.status.as_str(), "not-available" | "error" | "unsupported" | "downloaded") {
                inner.in_flight = false;
            }
        }
        let public: UpdateState = next.into();
        let _ = app.emit("update-state", public.clone());
        public
    }

    pub async fn check_and_download(&self, app: AppHandle) -> UpdateState {
        {
            let mut inner = self.inner.lock().await;
            if inner.in_flight {
                return inner.state.clone().into();
            }
            inner.in_flight = true;
        }
        let current_version = env!("CARGO_PKG_VERSION");
        self.set_state(
            &app,
            UpdateStateRaw {
                status: "checking".to_string(),
                ..Default::default()
            },
        )
        .await;

        let client = reqwest::Client::builder()
            .user_agent(format!("Mojian/{current_version}"))
            .connect_timeout(Duration::from_secs(12))
            .timeout(Duration::from_secs(300))
            .build();

        let client = match client {
            Ok(c) => c,
            Err(e) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            error: Some(format!("初始化更新客户端失败：{e}")),
                            ..Default::default()
                        },
                    )
                    .await;
            }
        };

        let (remote_version, asset_opt) = match resolve_latest_release(&client).await {
            Ok(result) => result,
            Err(err_msg) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            error: Some(err_msg),
                            ..Default::default()
                        },
                    )
                    .await;
            }
        };

        if !is_newer_version(&remote_version, current_version) {
            return self
                .set_state(
                    &app,
                    UpdateStateRaw {
                        status: "not-available".to_string(),
                        version: Some(remote_version),
                        ..Default::default()
                    },
                )
                .await;
        }

        let Some((asset_name, download_url)) = asset_opt else {
            return self
                .set_state(
                    &app,
                    UpdateStateRaw {
                        status: "error".to_string(),
                        version: Some(remote_version),
                        error: Some("发现新版本，但未找到当前平台的安装包".to_string()),
                        ..Default::default()
                    },
                )
                .await;
        };

        let available_state = self
            .set_state(
                &app,
                UpdateStateRaw {
                    status: "available".to_string(),
                    version: Some(remote_version.clone()),
                    ..Default::default()
                },
            )
            .await;

        let updater = self.clone();
        let app_clone = app.clone();
        let version_clone = remote_version.clone();

        tokio::spawn(async move {
            let target_path = std::env::temp_dir().join(&asset_name);
            let dl_res = client.get(&download_url).send().await;
            let res = match dl_res {
                Ok(r) if r.status().is_success() => r,
                Ok(r) => {
                    updater
                        .set_state(
                            &app_clone,
                            UpdateStateRaw {
                                status: "error".to_string(),
                                version: Some(version_clone),
                                error: Some(format!("下载安装包失败：HTTP {}", r.status())),
                                ..Default::default()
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
                                version: Some(version_clone),
                                error: Some(format!("下载安装包失败：{e}")),
                                ..Default::default()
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
                                version: Some(version_clone),
                                error: Some(format!("创建临时安装包失败：{e}")),
                                ..Default::default()
                            },
                        )
                        .await;
                    return;
                }
            };

            let mut stream = res.bytes_stream();
            let mut downloaded: u64 = 0;
            let mut last_percent: f64 = -1.0;

            updater
                .set_state(
                    &app_clone,
                    UpdateStateRaw {
                        status: "downloading".to_string(),
                        version: Some(version_clone.clone()),
                        percent: Some(0.0),
                        error: None,
                    },
                )
                .await;

            while let Some(chunk) = stream.next().await {
                match chunk {
                    Ok(bytes) => {
                        if let Err(e) = file.write_all(&bytes).await {
                            updater
                                .set_state(
                                    &app_clone,
                                    UpdateStateRaw {
                                        status: "error".to_string(),
                                        version: Some(version_clone),
                                        error: Some(format!("写入安装包失败：{e}")),
                                        ..Default::default()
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
                                            version: Some(version_clone.clone()),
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
                                    version: Some(version_clone),
                                    error: Some(format!("下载中断：{e}")),
                                    ..Default::default()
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
                inner.in_flight = false;
            }
            updater
                .set_state(
                    &app_clone,
                    UpdateStateRaw {
                        status: "downloaded".to_string(),
                        version: Some(version_clone),
                        percent: Some(100.0),
                        error: None,
                    },
                )
                .await;
        });

        available_state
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
            std::process::Command::new(&path)
                .spawn()
                .map_err(|e| e.to_string())?;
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
}
