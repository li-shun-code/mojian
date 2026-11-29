use crate::types::UpdateState;
use futures_util::StreamExt;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use tokio::sync::Mutex;

const GITHUB_LATEST_URL: &str = "https://api.github.com/repos/li-shun-code/mojian/releases/latest";

#[derive(Clone, Default)]
pub struct UpdaterState {
    inner: Arc<Mutex<UpdaterInner>>,
}

#[derive(Default)]
struct UpdaterInner {
    state: UpdateStateRaw,
    downloaded_path: Option<PathBuf>,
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

impl UpdaterState {
    pub async fn get_state(&self) -> UpdateState {
        self.inner.lock().await.state.clone().into()
    }

    async fn set_state(&self, app: &AppHandle, next: UpdateStateRaw) -> UpdateState {
        self.inner.lock().await.state = next.clone();
        let public: UpdateState = next.into();
        let _ = app.emit("update-state", public.clone());
        public
    }

    pub async fn check_and_download(&self, app: AppHandle) -> UpdateState {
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

        let resp = match client.get(GITHUB_LATEST_URL).send().await {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            error: Some(format!("检查更新失败：HTTP {}", r.status())),
                            ..Default::default()
                        },
                    )
                    .await;
            }
            Err(e) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            error: Some(format!("网络请求失败：{e}")),
                            ..Default::default()
                        },
                    )
                    .await;
            }
        };

        let release: Value = match resp.json().await {
            Ok(v) => v,
            Err(e) => {
                return self
                    .set_state(
                        &app,
                        UpdateStateRaw {
                            status: "error".to_string(),
                            error: Some(format!("解析版本信息失败：{e}")),
                            ..Default::default()
                        },
                    )
                    .await;
            }
        };

        let tag_name = release
            .get("tag_name")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let remote_version = tag_name.trim_start_matches(['v', 'V']).to_string();

        if remote_version.is_empty() || !is_newer_version(&remote_version, current_version) {
            return self
                .set_state(
                    &app,
                    UpdateStateRaw {
                        status: "not-available".to_string(),
                        version: if remote_version.is_empty() {
                            None
                        } else {
                            Some(remote_version)
                        },
                        ..Default::default()
                    },
                )
                .await;
        }

        let assets = release
            .get("assets")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();

        let Some((asset_name, download_url)) = pick_installer_asset(&assets) else {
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
            updater.inner.lock().await.downloaded_path = Some(target_path);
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
        }
        #[cfg(target_os = "macos")]
        {
            std::process::Command::new("open")
                .arg(&path)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
        app.exit(0);
        Ok(())
    }
}
