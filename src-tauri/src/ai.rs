use crate::storage::{get_writing_memory, load_stored_settings, save_writing_memory};
use crate::types::{AiCitation, AiRequest, AiStreamEvent};
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::{watch, Mutex};

#[derive(Clone, Default)]
pub struct AiCancelRegistry {
    tokens: Arc<Mutex<HashMap<String, watch::Sender<bool>>>>,
}

impl AiCancelRegistry {
    pub async fn register(&self, request_id: &str) -> watch::Receiver<bool> {
        let (tx, rx) = watch::channel(false);
        self.tokens.lock().await.insert(request_id.to_string(), tx);
        rx
    }

    pub async fn cancel(&self, request_id: &str) {
        if let Some(tx) = self.tokens.lock().await.remove(request_id) {
            let _ = tx.send(true);
        }
    }

    pub async fn remove(&self, request_id: &str) {
        self.tokens.lock().await.remove(request_id);
    }
}

fn build_system_prompt(operation: &str, writing_memory: &str, doc_title: &str) -> String {
    let mut parts = vec![format!(
        "你是 Mojian（墨笺）内置的 AI 文档助手，正在协助处理文档《{doc_title}》。请使用清晰、准确的中文（除非用户要求其他语言）回复。"
    )];
    if !writing_memory.trim().is_empty() {
        parts.push(format!("用户写作偏好记忆：\n{}", writing_memory.trim()));
    }
    let op_hint = match operation {
        "polish" => "请润色用户选中的文本，保持原意并提升表达流畅度与专业性，直接输出修改后的文本。",
        "expand" => "请扩写用户选中的文本，补充合理的细节与论证，直接输出扩写后的文本。",
        "shorten" => "请精简压缩用户选中的文本，保留核心信息，直接输出精简后的文本。",
        "translate" => "请翻译用户选中的文本（中英互译），直接输出译文。",
        "proofread" => "请校对并修正用户选中文本中的错别字、语法与标点问题，直接输出修正后的文本。",
        "continue" => "请顺承当前文档语境继续撰写后续内容，直接输出续写内容。",
        "summarize" => "请对当前文档内容进行结构化摘要。",
        "rewrite" => "请按用户要求改写当前文档，直接输出完整的改写后 Markdown。",
        _ => "请结合文档上下文准确回答用户的问题。",
    };
    parts.push(op_hint.to_string());
    parts.join("\n\n")
}

pub async fn run_ai_request(
    app: AppHandle,
    registry: AiCancelRegistry,
    request: AiRequest,
) -> Result<String, String> {
    let settings = load_stored_settings().ai;
    if settings.base_url.trim().is_empty() || settings.model.trim().is_empty() || settings.api_key.trim().is_empty() {
        return Err("请先在设置中配置 AI Base URL、模型和 API Key".to_string());
    }

    let request_id = request.request_id.clone();
    let mut cancel_rx = registry.register(&request_id).await;
    let memory = get_writing_memory();
    let system_prompt = build_system_prompt(&request.operation, &memory, &request.document_title);

    let mut messages = vec![json!({ "role": "system", "content": system_prompt })];
    for msg in &request.history {
        messages.push(json!({ "role": msg.role, "content": msg.content }));
    }

    let mut user_content = String::new();
    if let Some(sel) = &request.selection {
        user_content.push_str(&format!(
            "选中文本（第 {}-{} 行）：\n```\n{}\n```\n\n",
            sel.start_line, sel.end_line, sel.text
        ));
    } else if let Some(snapshot) = &request.document_snapshot {
        let truncated: String = snapshot.chars().take(18_000).collect();
        user_content.push_str(&format!("当前文档内容：\n```markdown\n{truncated}\n```\n\n"));
    }
    if !request.prompt.trim().is_empty() {
        user_content.push_str(&request.prompt);
    }
    messages.push(json!({ "role": "user", "content": user_content }));

    let endpoint = format!("{}/chat/completions", settings.base_url.trim_end_matches('/'));
    let body = json!({
        "model": settings.model,
        "messages": messages,
        "stream": true,
    });

    let app_clone = app.clone();
    let req_id_clone = request_id.clone();
    let api_key = settings.api_key.clone();

    tokio::spawn(async move {
        let client = reqwest::Client::new();
        let response = client
            .post(&endpoint)
            .bearer_auth(api_key)
            .json(&body)
            .send()
            .await;

        let res = match response {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => {
                let status = r.status();
                let text = r.text().await.unwrap_or_default();
                let _ = app_clone.emit(
                    "ai-stream",
                    AiStreamEvent::Error {
                        request_id: req_id_clone.clone(),
                        message: format!("AI 请求失败 ({status}): {text}"),
                    },
                );
                registry.remove(&req_id_clone).await;
                return;
            }
            Err(err) => {
                let _ = app_clone.emit(
                    "ai-stream",
                    AiStreamEvent::Error {
                        request_id: req_id_clone.clone(),
                        message: format!("网络请求失败: {err}"),
                    },
                );
                registry.remove(&req_id_clone).await;
                return;
            }
        };

        let mut stream = res.bytes_stream();
        let mut buffer = String::new();

        loop {
            tokio::select! {
                _ = cancel_rx.changed() => {
                    if *cancel_rx.borrow() {
                        break;
                    }
                }
                chunk = stream.next() => {
                    match chunk {
                        Some(Ok(bytes)) => {
                            buffer.push_str(&String::from_utf8_lossy(&bytes));
                            while let Some(pos) = buffer.find('\n') {
                                let line = buffer[..pos].trim().to_string();
                                buffer.drain(..=pos);
                                if let Some(data) = line.strip_prefix("data: ") {
                                    if data == "[DONE]" {
                                        let citations: Vec<AiCitation> = Vec::new();
                                        let _ = app_clone.emit(
                                            "ai-stream",
                                            AiStreamEvent::Done {
                                                request_id: req_id_clone.clone(),
                                                citations,
                                            },
                                        );
                                        registry.remove(&req_id_clone).await;
                                        return;
                                    }
                                    if let Ok(parsed) = serde_json::from_str::<Value>(data) {
                                        if let Some(delta) = parsed
                                            .pointer("/choices/0/delta/content")
                                            .and_then(|v| v.as_str())
                                        {
                                            if !delta.is_empty() {
                                                let _ = app_clone.emit(
                                                    "ai-stream",
                                                    AiStreamEvent::Delta {
                                                        request_id: req_id_clone.clone(),
                                                        text: delta.to_string(),
                                                    },
                                                );
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        Some(Err(err)) => {
                            let _ = app_clone.emit(
                                "ai-stream",
                                AiStreamEvent::Error {
                                    request_id: req_id_clone.clone(),
                                    message: err.to_string(),
                                },
                            );
                            registry.remove(&req_id_clone).await;
                            return;
                        }
                        None => break,
                    }
                }
            }
        }

        let _ = app_clone.emit(
            "ai-stream",
            AiStreamEvent::Done {
                request_id: req_id_clone.clone(),
                citations: Vec::new(),
            },
        );
        registry.remove(&req_id_clone).await;
    });

    Ok(request_id)
}

pub async fn learn_writing_memory_from_sample(sample: &str) -> Result<String, String> {
    let settings = load_stored_settings().ai;
    if settings.base_url.trim().is_empty() || settings.model.trim().is_empty() || settings.api_key.trim().is_empty() {
        return Err("请先配置 AI 模型与 API Key".to_string());
    }
    let endpoint = format!("{}/chat/completions", settings.base_url.trim_end_matches('/'));
    let existing = get_writing_memory();
    let prompt = format!(
        "请从以下范文中提炼作者的写作风格、语气、用词习惯和排版偏好（简明条目形式，不超过 300 字）。如果已有偏好记忆，请合并去重：\n\n已有记忆：\n{existing}\n\n新范文：\n{sample}"
    );
    let body = json!({
        "model": settings.model,
        "messages": [{ "role": "user", "content": prompt }],
    });
    let res = reqwest::Client::new()
        .post(&endpoint)
        .bearer_auth(settings.api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let json_val: Value = res.json().await.map_err(|e| e.to_string())?;
    let content = json_val
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if content.is_empty() {
        return Err("AI 未返回有效的写作偏好总结".to_string());
    }
    save_writing_memory(&content)?;
    Ok(content)
}
