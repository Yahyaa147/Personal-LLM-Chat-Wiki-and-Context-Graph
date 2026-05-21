use std::fs;
use std::path::PathBuf;
use std::process::Command;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value as JsonValue};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_sql::{DbInstances, DbPool};

const DATABASE_FILE_NAME: &str = "context_graph.sqlite";
const SETTINGS_FILE_NAME: &str = "settings.json";
const GEMINI_EMBEDDING_MODEL: &str = "gemini-embedding-001";
const DEFAULT_RAG_ANSWER_MODEL: &str = "gemini-3.1-flash-lite";

#[derive(Debug, Deserialize)]
struct SqlTransactionStatement {
    query: String,
    values: Vec<JsonValue>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StoredAppSettings {
    theme: String,
    #[serde(default = "default_rag_answer_model")]
    rag_answer_model: String,
    #[serde(default = "default_rag_rerank_mode")]
    rag_rerank_mode: String,
    #[serde(default)]
    gemini_api_key: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveAppSettingsInput {
    theme: Option<String>,
    rag_answer_model: Option<String>,
    rag_rerank_mode: Option<String>,
    gemini_api_key: Option<String>,
    #[serde(default)]
    clear_gemini_api_key: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PublicAppSettings {
    theme: String,
    rag_answer_model: String,
    rag_rerank_mode: String,
    has_gemini_api_key: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LocalDataInfo {
    database_path: String,
    database_size_bytes: u64,
    settings_path: String,
    can_open_database_folder: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GeminiGenerateResponse {
    text: String,
    usage: Option<GeminiUsage>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GeminiUsage {
    input_tokens: Option<u64>,
    output_tokens: Option<u64>,
    total_tokens: Option<u64>,
}

#[tauri::command]
fn read_local_text_file(path: String) -> Result<String, String> {
    let metadata =
        fs::metadata(&path).map_err(|error| format!("Could not inspect file: {error}"))?;

    if !metadata.is_file() {
        return Err("Selected path is not a file.".to_string());
    }

    fs::read_to_string(&path).map_err(|error| {
    format!("Could not read file as UTF-8 text. Claude exports should be JSON text files. Details: {error}")
  })
}

#[tauri::command]
fn load_app_settings(app: AppHandle) -> Result<PublicAppSettings, String> {
    Ok(public_settings(&load_stored_settings(&app)?))
}

#[tauri::command]
fn save_app_settings(
    app: AppHandle,
    settings: SaveAppSettingsInput,
) -> Result<PublicAppSettings, String> {
    let mut stored = load_stored_settings(&app)?;

    if let Some(theme) = settings.theme {
        stored.theme = theme;
    }

    if let Some(model) = settings.rag_answer_model {
        stored.rag_answer_model = model;
    }

    if let Some(mode) = settings.rag_rerank_mode {
        stored.rag_rerank_mode = mode;
    }

    if settings.clear_gemini_api_key {
        stored.gemini_api_key = None;
    } else if let Some(api_key) = settings.gemini_api_key {
        let trimmed = api_key.trim().to_string();
        if !trimmed.is_empty() {
            stored.gemini_api_key = Some(trimmed);
        }
    }

    let stored = normalize_settings(stored);
    let path = settings_path(&app)?;
    let parent = path
        .parent()
        .ok_or_else(|| "Could not resolve settings directory.".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create settings directory: {error}"))?;

    let text = serde_json::to_string_pretty(&stored)
        .map_err(|error| format!("Could not serialize settings: {error}"))?;
    fs::write(path, text).map_err(|error| format!("Could not save settings: {error}"))?;
    Ok(public_settings(&stored))
}

#[tauri::command]
fn get_local_data_info(app: AppHandle) -> Result<LocalDataInfo, String> {
    let database_path = database_path(&app)?;
    let settings_path = settings_path(&app)?;
    let database_size_bytes = fs::metadata(&database_path)
        .map(|metadata| metadata.len())
        .unwrap_or(0);

    Ok(LocalDataInfo {
        database_path: database_path.to_string_lossy().to_string(),
        database_size_bytes,
        settings_path: settings_path.to_string_lossy().to_string(),
        can_open_database_folder: true,
    })
}

#[tauri::command]
fn open_database_folder(app: AppHandle) -> Result<(), String> {
    let folder = app_data_dir(&app)?;

    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("explorer");
        command.arg(&folder);
        command
    };

    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(&folder);
        command
    };

    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(&folder);
        command
    };

    command
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open database folder: {error}"))
}

#[tauri::command]
fn gemini_has_api_key(app: AppHandle) -> Result<bool, String> {
    Ok(load_stored_settings(&app)?.gemini_api_key.is_some())
}

#[tauri::command]
async fn gemini_test_connection(app: AppHandle) -> Result<(), String> {
    let _ = gemini_embed_texts(app, vec!["Context Graph connection test".to_string()]).await?;
    Ok(())
}

#[tauri::command]
async fn gemini_embed_texts(app: AppHandle, texts: Vec<String>) -> Result<Vec<Vec<f32>>, String> {
    if texts.is_empty() {
        return Ok(Vec::new());
    }

    let api_key = gemini_api_key(&app)?;
    let client = reqwest::Client::new();
    let url = format!(
    "https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_EMBEDDING_MODEL}:batchEmbedContents"
  );
    let requests: Vec<JsonValue> = texts
        .iter()
        .map(|text| {
            json!({
              "model": format!("models/{GEMINI_EMBEDDING_MODEL}"),
              "content": {
                "parts": [{ "text": text }]
              }
            })
        })
        .collect();

    let response = client
        .post(url)
        .header("x-goog-api-key", api_key)
        .json(&json!({ "requests": requests }))
        .send()
        .await
        .map_err(|error| format!("Could not reach Gemini embeddings API: {error}"))?;

    let status = response.status();
    let body: JsonValue = response
        .json()
        .await
        .map_err(|error| format!("Could not read Gemini embeddings response: {error}"))?;

    if !status.is_success() {
        return Err(gemini_error_message(
            &body,
            "Gemini embeddings request failed.",
        ));
    }

    let embeddings = body
        .get("embeddings")
        .and_then(JsonValue::as_array)
        .ok_or_else(|| "Gemini embeddings response did not include embeddings.".to_string())?;

    embeddings
        .iter()
        .map(|embedding| {
            embedding
                .get("values")
                .and_then(JsonValue::as_array)
                .ok_or_else(|| "Gemini embedding did not include vector values.".to_string())?
                .iter()
                .map(|value| {
                    value.as_f64().map(|number| number as f32).ok_or_else(|| {
                        "Gemini embedding vector contained a non-number.".to_string()
                    })
                })
                .collect()
        })
        .collect()
}

#[tauri::command]
async fn gemini_generate_answer(
    app: AppHandle,
    prompt: String,
    model: String,
) -> Result<GeminiGenerateResponse, String> {
    let model = normalize_rag_answer_model(&model);
    let api_key = gemini_api_key(&app)?;
    let client = reqwest::Client::new();
    let url =
        format!("https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent");
    let mut generation_config = json!({
      "temperature": 0.2,
      "maxOutputTokens": 900
    });

    if model == "gemini-3.1-flash-lite" {
        generation_config["thinkingConfig"] = json!({
          "thinkingLevel": "minimal"
        });
    }

    let response = client
        .post(url)
        .header("x-goog-api-key", api_key)
        .json(&json!({
          "contents": [{
            "role": "user",
            "parts": [{ "text": prompt }]
          }],
          "generationConfig": generation_config
        }))
        .send()
        .await
        .map_err(|error| format!("Could not reach Gemini generation API: {error}"))?;

    let status = response.status();
    let body: JsonValue = response
        .json()
        .await
        .map_err(|error| format!("Could not read Gemini generation response: {error}"))?;

    if !status.is_success() {
        return Err(gemini_error_message(
            &body,
            "Gemini generation request failed.",
        ));
    }

    let text = body
        .get("candidates")
        .and_then(JsonValue::as_array)
        .and_then(|candidates| candidates.first())
        .and_then(|candidate| candidate.get("content"))
        .and_then(|content| content.get("parts"))
        .and_then(JsonValue::as_array)
        .map(|parts| {
            parts
                .iter()
                .filter_map(|part| part.get("text").and_then(JsonValue::as_str))
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default();

    let usage = body.get("usageMetadata").map(|usage| GeminiUsage {
        input_tokens: usage.get("promptTokenCount").and_then(JsonValue::as_u64),
        output_tokens: usage
            .get("candidatesTokenCount")
            .and_then(JsonValue::as_u64),
        total_tokens: usage.get("totalTokenCount").and_then(JsonValue::as_u64),
    });

    Ok(GeminiGenerateResponse { text, usage })
}

#[tauri::command]
async fn execute_sqlite_transaction(
    db: String,
    statements: Vec<SqlTransactionStatement>,
    db_instances: State<'_, DbInstances>,
) -> Result<(), String> {
    let instances = db_instances.0.read().await;
    let pool = match instances.get(&db) {
        Some(DbPool::Sqlite(pool)) => pool.clone(),
        None => return Err(format!("Database is not loaded: {db}")),
    };
    drop(instances);

    let mut transaction = pool
        .begin()
        .await
        .map_err(|error| format!("Could not start SQLite transaction: {error}"))?;

    for statement in statements {
        let mut query = sqlx::query(&statement.query);

        for value in statement.values {
            if value.is_null() {
                query = query.bind(None::<JsonValue>);
            } else if value.is_string() {
                query = query.bind(value.as_str().unwrap_or_default().to_owned());
            } else if let Some(number) = value.as_number() {
                query = query.bind(number.as_f64().unwrap_or_default());
            } else {
                query = query.bind(value);
            }
        }

        if let Err(error) = query.execute(&mut *transaction).await {
            let original_error = error.to_string();

            if let Err(rollback_error) = transaction.rollback().await {
                eprintln!("Failed to roll back SQLite transaction: {rollback_error}");
            }

            return Err(original_error);
        }
    }

    transaction
        .commit()
        .await
        .map_err(|error| format!("Could not commit SQLite transaction: {error}"))
}

fn app_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let path = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not resolve app data directory: {error}"))?;
    fs::create_dir_all(&path)
        .map_err(|error| format!("Could not create app data directory: {error}"))?;
    Ok(path)
}

fn database_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join(DATABASE_FILE_NAME))
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_dir(app)?.join(SETTINGS_FILE_NAME))
}

fn load_stored_settings(app: &AppHandle) -> Result<StoredAppSettings, String> {
    let path = settings_path(app)?;

    if !path.exists() {
        return Ok(default_settings());
    }

    let text =
        fs::read_to_string(&path).map_err(|error| format!("Could not read settings: {error}"))?;
    let settings =
        serde_json::from_str::<StoredAppSettings>(&text).unwrap_or_else(|_| default_settings());
    Ok(normalize_settings(settings))
}

fn default_settings() -> StoredAppSettings {
    StoredAppSettings {
        theme: "system".to_string(),
        rag_answer_model: default_rag_answer_model(),
        rag_rerank_mode: default_rag_rerank_mode(),
        gemini_api_key: None,
    }
}

fn default_rag_answer_model() -> String {
    DEFAULT_RAG_ANSWER_MODEL.to_string()
}

fn default_rag_rerank_mode() -> String {
    "local".to_string()
}

fn normalize_settings(mut settings: StoredAppSettings) -> StoredAppSettings {
    if !matches!(settings.theme.as_str(), "light" | "dark" | "system") {
        settings.theme = "system".to_string();
    }

    settings.rag_answer_model = normalize_rag_answer_model(&settings.rag_answer_model);
    settings.rag_rerank_mode = normalize_rag_rerank_mode(&settings.rag_rerank_mode);
    settings.gemini_api_key = settings.gemini_api_key.and_then(|api_key| {
        let trimmed = api_key.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    });

    settings
}

fn normalize_rag_answer_model(model: &str) -> String {
    match model {
        "gemini-3.1-flash-lite" | "gemini-2.5-flash" => model.to_string(),
        "gemini-2.5-flash-lite" => DEFAULT_RAG_ANSWER_MODEL.to_string(),
        _ => DEFAULT_RAG_ANSWER_MODEL.to_string(),
    }
}

fn normalize_rag_rerank_mode(mode: &str) -> String {
    match mode {
        "local" | "gemini" => mode.to_string(),
        _ => default_rag_rerank_mode(),
    }
}

fn public_settings(settings: &StoredAppSettings) -> PublicAppSettings {
    PublicAppSettings {
        theme: settings.theme.clone(),
        rag_answer_model: settings.rag_answer_model.clone(),
        rag_rerank_mode: settings.rag_rerank_mode.clone(),
        has_gemini_api_key: settings.gemini_api_key.is_some(),
    }
}

fn gemini_api_key(app: &AppHandle) -> Result<String, String> {
    load_stored_settings(app)?
        .gemini_api_key
        .ok_or_else(|| "Add a Gemini API key in Settings before using RAG.".to_string())
}

fn gemini_error_message(body: &JsonValue, fallback: &str) -> String {
    let provider_message = body
        .get("error")
        .and_then(|error| error.get("message"))
        .and_then(JsonValue::as_str)
        .unwrap_or("");

    let provider_status = body
        .get("error")
        .and_then(|error| error.get("status"))
        .and_then(JsonValue::as_str)
        .unwrap_or("");

    let provider_code = body
        .get("error")
        .and_then(|error| error.get("code"))
        .and_then(JsonValue::as_i64);

    let quota_limited = provider_code == Some(429)
        || provider_status == "RESOURCE_EXHAUSTED"
        || provider_message.to_lowercase().contains("quota")
        || provider_message.to_lowercase().contains("rate limit");

    if quota_limited {
        return if provider_message.is_empty() {
            format!("{fallback} Gemini quota or rate limit was exceeded. Wait for quota to reset, reduce the graph scope, switch the reranker to Local, or check Gemini billing and rate limits.")
        } else {
            format!("{fallback} Gemini quota or rate limit was exceeded. Wait for quota to reset, reduce the graph scope, switch the reranker to Local, or check Gemini billing and rate limits. Details: {provider_message}")
        };
    }

    if provider_message.is_empty() {
        fallback.to_string()
    } else {
        format!("{fallback} {provider_message}")
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            read_local_text_file,
            load_app_settings,
            save_app_settings,
            get_local_data_info,
            open_database_folder,
            gemini_has_api_key,
            gemini_test_connection,
            gemini_embed_texts,
            gemini_generate_answer,
            execute_sqlite_transaction
        ])
        .run(tauri::generate_context!())
        .expect("error while running Context Graph");
}
