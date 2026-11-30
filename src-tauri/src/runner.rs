use crate::storage::load_stored_settings;
use crate::types::{EnvStatus, ExecutionRequest, ExecutionResult};
use std::collections::HashMap;
use std::fs;
use std::process::Stdio;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::{watch, Mutex};

#[derive(Clone, Default)]
pub struct RunnerCancelRegistry {
    tokens: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
}

impl RunnerCancelRegistry {
    pub async fn register(&self, id: &str) -> watch::Receiver<bool> {
        let (tx, rx) = watch::channel(false);
        self.tokens.lock().await.insert(id.to_string(), tx);
        rx
    }

    pub async fn cancel(&self, id: &str) -> bool {
        if let Some(tx) = self.tokens.lock().await.remove(id) {
            let _ = tx.send(true);
            true
        } else {
            false
        }
    }

    pub async fn remove(&self, id: &str) {
        self.tokens.lock().await.remove(id);
    }
}

fn check_binary(cmd: &str, version_arg: &str) -> EnvStatus {
    let mut c = std::process::Command::new(cmd);
    c.arg(version_arg);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    match c.output() {
        Ok(out) if out.status.success() => {
            let raw = String::from_utf8_lossy(&out.stdout);
            let line = raw.lines().next().unwrap_or("").trim().to_string();
            EnvStatus {
                available: true,
                path: Some(cmd.to_string()),
                version: if line.is_empty() { None } else { Some(line) },
            }
        }
        _ => EnvStatus {
            available: false,
            path: None,
            version: None,
        },
    }
}

pub fn detect_all_environments() -> HashMap<String, EnvStatus> {
    let mut map = HashMap::new();
    map.insert("javascript".into(), check_binary("node", "--version"));
    map.insert("typescript".into(), check_binary("node", "--version"));
    let py = check_binary("python", "--version");
    map.insert(
        "python".into(),
        if py.available { py } else { check_binary("python3", "--version") },
    );
    map.insert("rust".into(), check_binary("rustc", "--version"));
    map.insert("go".into(), check_binary("go", "version"));
    map.insert("bash".into(), check_binary("bash", "--version"));
    #[cfg(target_os = "windows")]
    map.insert("powershell".into(), check_binary("powershell", "-Command $PSVersionTable.PSVersion.ToString()"));
    map
}

pub async fn execute_code_snippet(
    registry: RunnerCancelRegistry,
    request: ExecutionRequest,
) -> ExecutionResult {
    let started = Instant::now();
    let settings = load_stored_settings();
    let lang = request.language.to_lowercase();
    let runner = settings
        .runners
        .values()
        .find(|r| r.language.to_lowercase() == lang || r.id.to_lowercase() == lang);

    let (ext, tpl) = match runner {
        Some(r) => (r.extension.clone(), r.command_template.clone()),
        None => {
            return ExecutionResult {
                execution_id: request.execution_id,
                stdout: String::new(),
                stderr: String::new(),
                exit_code: None,
                duration_ms: 0,
                timed_out: false,
                error: Some(format!("不支持或未配置语言运行器: {}", request.language)),
            };
        }
    };

    let temp_dir = std::env::temp_dir().join(format!("mojian-run-{}", uuid::Uuid::new_v4()));
    if let Err(e) = fs::create_dir_all(&temp_dir) {
        return ExecutionResult {
            execution_id: request.execution_id,
            stdout: String::new(),
            stderr: String::new(),
            exit_code: None,
            duration_ms: 0,
            timed_out: false,
            error: Some(e.to_string()),
        };
    }

    let clean_ext = ext.trim_start_matches('.');
    let script_path = temp_dir.join(format!("snippet.{clean_ext}"));
    let out_bin = temp_dir.join(if cfg!(windows) { "snippet.exe" } else { "snippet" });
    if let Err(e) = fs::write(&script_path, &request.code) {
        let _ = fs::remove_dir_all(&temp_dir);
        return ExecutionResult {
            execution_id: request.execution_id,
            stdout: String::new(),
            stderr: String::new(),
            exit_code: None,
            duration_ms: 0,
            timed_out: false,
            error: Some(e.to_string()),
        };
    }

    let script_str = script_path.display().to_string();
    let out_str = out_bin.display().to_string();
    let mut cmd_str = if tpl.contains("\"{file}\"") || tpl.contains("'{file}'") {
        tpl.replace("{file}", &script_str)
    } else {
        tpl.replace("{file}", &format!("\"{script_str}\""))
    };
    cmd_str = if cmd_str.contains("\"{out}\"") || cmd_str.contains("'{out}'") {
        cmd_str.replace("{out}", &out_str)
    } else {
        cmd_str.replace("{out}", &format!("\"{out_str}\""))
    };

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("cmd");
        c.args(["/C", &cmd_str]);
        c.creation_flags(0x08000000);
        c
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = Command::new("sh");
        c.args(["-c", &cmd_str]);
        c
    };

    cmd.env("PYTHONIOENCODING", "utf-8");
    if let Some(wd) = request.working_directory.as_deref() {
        if !wd.is_empty() {
            cmd.current_dir(wd);
        }
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let mut cancel_rx = registry.register(&request.execution_id).await;

    let result = match cmd.spawn() {
        Ok(mut child) => {
            let mut stdout_pipe = child.stdout.take();
            let mut stderr_pipe = child.stderr.take();
            let timeout = tokio::time::sleep(Duration::from_secs(15));
            tokio::pin!(timeout);

            tokio::select! {
                _ = &mut timeout => {
                    let _ = child.kill().await;
                    ExecutionResult {
                        execution_id: request.execution_id.clone(),
                        stdout: String::new(),
                        stderr: "执行超时（15 秒）".to_string(),
                        exit_code: None,
                        duration_ms: started.elapsed().as_millis() as u64,
                        timed_out: true,
                        error: Some("执行超时".to_string()),
                    }
                }
                _ = cancel_rx.changed() => {
                    let _ = child.kill().await;
                    ExecutionResult {
                        execution_id: request.execution_id.clone(),
                        stdout: String::new(),
                        stderr: "已取消执行".to_string(),
                        exit_code: None,
                        duration_ms: started.elapsed().as_millis() as u64,
                        timed_out: false,
                        error: Some("已取消".to_string()),
                    }
                }
                status = child.wait() => {
                    let mut stdout_buf = Vec::new();
                    let mut stderr_buf = Vec::new();
                    if let Some(ref mut out) = stdout_pipe {
                        let _ = out.read_to_end(&mut stdout_buf).await;
                    }
                    if let Some(ref mut err) = stderr_pipe {
                        let _ = err.read_to_end(&mut stderr_buf).await;
                    }
                    match status {
                        Ok(exit) => ExecutionResult {
                            execution_id: request.execution_id.clone(),
                            stdout: String::from_utf8_lossy(&stdout_buf).to_string(),
                            stderr: String::from_utf8_lossy(&stderr_buf).to_string(),
                            exit_code: exit.code(),
                            duration_ms: started.elapsed().as_millis() as u64,
                            timed_out: false,
                            error: None,
                        },
                        Err(e) => ExecutionResult {
                            execution_id: request.execution_id.clone(),
                            stdout: String::new(),
                            stderr: String::new(),
                            exit_code: None,
                            duration_ms: started.elapsed().as_millis() as u64,
                            timed_out: false,
                            error: Some(e.to_string()),
                        }
                    }
                }
            }
        }
        Err(e) => ExecutionResult {
            execution_id: request.execution_id.clone(),
            stdout: String::new(),
            stderr: String::new(),
            exit_code: None,
            duration_ms: started.elapsed().as_millis() as u64,
            timed_out: false,
            error: Some(e.to_string()),
        },
    };

    registry.remove(&request.execution_id).await;
    let _ = fs::remove_dir_all(&temp_dir);
    result
}
