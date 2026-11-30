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
    let tsx = check_binary("tsx", "--version");
    map.insert(
        "typescript".into(),
        if tsx.available { tsx } else { check_binary("ts-node", "--version") },
    );
    let py = check_binary("python", "--version");
    map.insert(
        "python".into(),
        if py.available { py } else { check_binary("python3", "--version") },
    );
    map.insert("rust".into(), check_binary("rustc", "--version"));
    map.insert("go".into(), check_binary("go", "version"));
    map.insert("java".into(), check_binary("java", "-version"));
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
        Some(r) if !r.enabled => {
            return ExecutionResult {
                execution_id: request.execution_id,
                stdout: String::new(),
                stderr: String::new(),
                exit_code: None,
                duration_ms: 0,
                timed_out: false,
                error: Some(format!("{} 执行器已在设置中禁用", r.name)),
            };
        }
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

    let clean_ext = clean_extension(&ext);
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

    let cmd_str = build_command_string(&tpl, &script_path, &out_bin);

    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("cmd");
        c.raw_arg("/C");
        c.raw_arg(format!("\"{cmd_str}\""));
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
            let stdout_pipe = child.stdout.take();
            let stderr_pipe = child.stderr.take();
            let timeout = tokio::time::sleep(Duration::from_secs(15));
            tokio::pin!(timeout);

            tokio::select! {
                _ = &mut timeout => {
                    kill_process_tree(&mut child).await;
                    let (stdout, stderr_raw) = drain_pipes(stdout_pipe, stderr_pipe).await;
                    let stderr = if stderr_raw.is_empty() {
                        "执行超时（15 秒）".to_string()
                    } else {
                        format!("{stderr_raw}\n执行超时（15 秒）")
                    };
                    ExecutionResult {
                        execution_id: request.execution_id.clone(),
                        stdout,
                        stderr,
                        exit_code: None,
                        duration_ms: started.elapsed().as_millis() as u64,
                        timed_out: true,
                        error: Some("执行超时".to_string()),
                    }
                }
                _ = cancel_rx.changed() => {
                    kill_process_tree(&mut child).await;
                    let (stdout, stderr_raw) = drain_pipes(stdout_pipe, stderr_pipe).await;
                    let stderr = if stderr_raw.is_empty() {
                        "已取消执行".to_string()
                    } else {
                        format!("{stderr_raw}\n已取消执行")
                    };
                    ExecutionResult {
                        execution_id: request.execution_id.clone(),
                        stdout,
                        stderr,
                        exit_code: None,
                        duration_ms: started.elapsed().as_millis() as u64,
                        timed_out: false,
                        error: Some("已取消".to_string()),
                    }
                }
                status = child.wait() => {
                    let (stdout, stderr) = drain_pipes(stdout_pipe, stderr_pipe).await;
                    match status {
                        Ok(exit) => ExecutionResult {
                            execution_id: request.execution_id.clone(),
                            stdout,
                            stderr,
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

fn decode_process_output(bytes: &[u8]) -> String {
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    #[cfg(target_os = "windows")]
    {
        let (decoded, _, had_errors) = encoding_rs::GBK.decode(bytes);
        if !had_errors {
            return decoded.into_owned();
        }
    }
    String::from_utf8_lossy(bytes).to_string()
}

async fn drain_pipes(
    stdout_pipe: Option<tokio::process::ChildStdout>,
    stderr_pipe: Option<tokio::process::ChildStderr>,
) -> (String, String) {
    let mut stdout_buf = Vec::new();
    let mut stderr_buf = Vec::new();
    if let Some(mut out) = stdout_pipe {
        let _ = tokio::time::timeout(Duration::from_millis(200), out.read_to_end(&mut stdout_buf)).await;
    }
    if let Some(mut err) = stderr_pipe {
        let _ = tokio::time::timeout(Duration::from_millis(200), err.read_to_end(&mut stderr_buf)).await;
    }
    (decode_process_output(&stdout_buf), decode_process_output(&stderr_buf))
}

async fn kill_process_tree(child: &mut tokio::process::Child) {
    #[cfg(target_os = "windows")]
    if let Some(pid) = child.id() {
        use std::os::windows::process::CommandExt;
        let mut killer = std::process::Command::new("taskkill");
        killer.args(["/F", "/T", "/PID", &pid.to_string()]);
        killer.creation_flags(0x08000000);
        let _ = killer.output();
    }
    let _ = child.kill().await;
}

fn clean_extension(ext: &str) -> &str {
    ext.trim_start_matches('.')
}

fn replace_placeholder(tpl: &str, token: &str, value: &str) -> String {
    let double_quoted = format!("\"{token}\"");
    let single_quoted = format!("'{token}'");
    if tpl.contains(&double_quoted) || tpl.contains(&single_quoted) {
        tpl.replace(token, value)
    } else {
        tpl.replace(token, &format!("\"{value}\""))
    }
}

fn build_command_string(tpl: &str, script_path: &std::path::Path, out_bin: &std::path::Path) -> String {
    let script_str = script_path.display().to_string();
    let out_str = out_bin.display().to_string();
    let dir_str = script_path
        .parent()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|| ".".to_string());
    let mut cmd_str = replace_placeholder(tpl, "{file}", &script_str);
    cmd_str = replace_placeholder(&cmd_str, "{out}", &out_str);
    cmd_str = replace_placeholder(&cmd_str, "{bin}", &out_str);
    cmd_str = replace_placeholder(&cmd_str, "{dir}", &dir_str);
    cmd_str
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn trims_leading_dots_from_extension() {
        assert_eq!(clean_extension(".py"), "py");
        assert_eq!(clean_extension("..ts"), "ts");
        assert_eq!(clean_extension("rs"), "rs");
    }

    #[test]
    fn preserves_existing_quotes_around_file_placeholder() {
        let script = Path::new("C:\\Temp\\snippet.py");
        let out = Path::new("C:\\Temp\\snippet.exe");
        let cmd = build_command_string("python -u \"{file}\"", script, out);
        assert_eq!(cmd, "python -u \"C:\\Temp\\snippet.py\"");
    }

    #[test]
    fn adds_quotes_when_file_placeholder_is_unquoted() {
        let script = Path::new("/tmp/snippet.js");
        let out = Path::new("/tmp/snippet");
        let cmd = build_command_string("node {file}", script, out);
        assert_eq!(cmd, "node \"/tmp/snippet.js\"");
    }

    #[test]
    fn replaces_out_placeholder_without_double_quoting() {
        let script = Path::new("/tmp/snippet.c");
        let out = Path::new("/tmp/snippet");
        let cmd = build_command_string("gcc \"{file}\" -o \"{out}\" && \"{out}\"", script, out);
        assert_eq!(
            cmd,
            "gcc \"/tmp/snippet.c\" -o \"/tmp/snippet\" && \"/tmp/snippet\""
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_cmd_raw_arg_preserves_quoted_script_path() {
        use std::os::windows::process::CommandExt;
        let temp_dir = std::env::temp_dir().join(format!("mojian-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let script = temp_dir.join("hello world.cmd");
        std::fs::write(&script, "@echo off\r\necho OK_QUOTED_PATH\r\n").unwrap();

        let out_bin = temp_dir.join("snippet.exe");
        let cmd_str = build_command_string("\"{file}\"", &script, &out_bin);
        let output = std::process::Command::new("cmd")
            .raw_arg("/C")
            .raw_arg(format!("\"{cmd_str}\""))
            .creation_flags(0x08000000)
            .output()
            .unwrap();

        let _ = std::fs::remove_dir_all(&temp_dir);
        assert!(output.status.success(), "stderr: {}", String::from_utf8_lossy(&output.stderr));
        assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "OK_QUOTED_PATH");
    }

    #[tokio::test]
    async fn execute_code_snippet_runs_node_if_available() {
        let envs = detect_all_environments();
        if !envs.get("javascript").is_some_and(|e| e.available) {
            return;
        }
        let result = execute_code_snippet(
            RunnerCancelRegistry::default(),
            ExecutionRequest {
                execution_id: format!("test-{}", uuid::Uuid::new_v4()),
                language: "javascript".to_string(),
                code: "console.log('OK_RUNNER_EXEC')".to_string(),
                working_directory: None,
                document_path: None,
            },
        )
        .await;
        assert_eq!(result.exit_code, Some(0), "stderr: {}", result.stderr);
        assert_eq!(result.stdout.trim(), "OK_RUNNER_EXEC");
    }
}
