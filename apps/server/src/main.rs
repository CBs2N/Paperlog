use axum::{
    async_trait,
    body::Bytes,
    extract::{
        rejection::{BytesRejection, JsonRejection, QueryRejection},
        ws::{Message, WebSocket, WebSocketUpgrade},
        DefaultBodyLimit, FromRequestParts, Path, Query, State,
    },
    http::{
        header::{AUTHORIZATION, CONTENT_TYPE},
        request::Parts,
        HeaderMap, HeaderName, HeaderValue, Method, StatusCode,
    },
    response::{IntoResponse, Response},
    routing::{get, post, put},
    Json, Router,
};
use base64::{
    engine::general_purpose::{STANDARD as BASE64_STANDARD, URL_SAFE_NO_PAD},
    Engine as _,
};
use paperlog_core::VaultEnrollment;
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::{
    sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow},
    Row, SqlitePool,
};
use std::{
    collections::HashMap,
    env, io,
    path::{Path as FsPath, PathBuf},
    str::FromStr,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use subtle::ConstantTimeEq;
use tokio::{fs, net::TcpListener, sync::broadcast};
use tower_http::cors::{AllowOrigin, CorsLayer};
use uuid::Uuid;

const DEFAULT_KDF_ITERATIONS: u32 = 310_000;
const SESSION_SECONDS: i64 = 30 * 24 * 60 * 60;
const MAX_JSON_BODY: usize = 2 * 1024 * 1024;
const MAX_ATTACHMENT_BODY: usize = 25 * 1024 * 1024;
const NONCE_HEADER: &str = "x-paperlog-nonce";
const MIME_HEADER: &str = "x-paperlog-mime";
/// 密码最小长度（按字符计，不按字节）。
const MIN_PASSWORD_CHARS: usize = 8;
/// 同一账号在窗口期内允许的登录失败次数，超过则暂时拒绝。
const LOGIN_FAILURE_LIMIT: u32 = 8;
/// 登录失败计数窗口（秒）。
const LOGIN_FAILURE_WINDOW_SECONDS: i64 = 15 * 60;

#[derive(Clone)]
struct AppState {
    db: SqlitePool,
    attachment_root: Arc<PathBuf>,
    changes: broadcast::Sender<ChangeNotice>,
    login_failures: Arc<std::sync::Mutex<HashMap<String, LoginFailure>>>,
}

/// 某个账号的登录失败计数。
#[derive(Clone, Copy)]
struct LoginFailure {
    count: u32,
    window_start: i64,
}

#[derive(Clone)]
struct ChangeNotice {
    user_id: String,
    server_seq: i64,
    change_id: String,
}

#[derive(Debug)]
struct ApiError {
    status: StatusCode,
    code: &'static str,
    message: Option<String>,
    current: Option<EncryptedEntry>,
}

impl ApiError {
    fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: Some(message.into()),
            current: None,
        }
    }

    fn invalid(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "INVALID_REQUEST", message)
    }

    fn unauthorized() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "UNAUTHORIZED", "authentication required")
    }

    fn forbidden() -> Self {
        Self::new(StatusCode::FORBIDDEN, "FORBIDDEN", "forbidden")
    }

    fn not_found() -> Self {
        Self::new(StatusCode::NOT_FOUND, "NOT_FOUND", "resource not found")
    }

    fn too_large() -> Self {
        Self::new(StatusCode::PAYLOAD_TOO_LARGE, "TOO_LARGE", "request body is too large")
    }

    fn email_exists() -> Self {
        Self::new(StatusCode::CONFLICT, "EMAIL_EXISTS", "email is already registered")
    }

    fn version_conflict(current: EncryptedEntry) -> Self {
        Self {
            status: StatusCode::CONFLICT,
            code: "VERSION_CONFLICT",
            message: None,
            current: Some(current),
        }
    }

    fn internal(error: impl std::fmt::Display) -> Self {
        tracing::error!(error = %error, "request failed");
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            code: "INTERNAL_ERROR",
            message: None,
            current: None,
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let mut body = json!({ "error": self.code });
        if let Some(message) = self.message {
            body["message"] = json!(message);
        }
        if let Some(current) = self.current {
            body["current"] = json!(current);
        }
        (self.status, Json(body)).into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> Self {
        Self::internal(error)
    }
}

impl From<io::Error> for ApiError {
    fn from(error: io::Error) -> Self {
        Self::internal(error)
    }
}

#[derive(Clone)]
struct AuthUser {
    id: String,
    email: String,
    token_hash: Vec<u8>,
}

#[async_trait]
impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .filter(|value| !value.is_empty())
            .ok_or_else(ApiError::unauthorized)?;
        authenticate_token(state, token).await
    }
}

#[derive(Debug, Deserialize)]
struct RegisterRequest {
    email: String,
    password: String,
    enrollment: VaultEnrollment,
}

#[derive(Debug, Deserialize)]
struct LoginRequest {
    email: String,
    password: String,
}

#[derive(Debug, Serialize)]
struct UserView {
    id: String,
    email: String,
}

#[derive(Debug, Serialize)]
struct AuthResponse {
    token: String,
    user: UserView,
    vault: VaultEnrollment,
}

#[derive(Debug, Serialize)]
struct MeResponse {
    user: UserView,
    vault: VaultEnrollment,
}

#[derive(Debug, Deserialize)]
struct PutEntryRequest {
    base_version: i64,
    change_id: String,
    client_id: String,
    ciphertext: String,
    nonce: String,
    deleted: bool,
    client_updated_at: String,
}

#[derive(Debug, Clone, Serialize)]
struct EncryptedEntry {
    id: String,
    version: i64,
    change_id: String,
    ciphertext: String,
    nonce: String,
    deleted: bool,
    client_updated_at: String,
    server_seq: i64,
}

#[derive(Debug, Serialize)]
struct EntryResponse {
    entry: EncryptedEntry,
}

#[derive(Debug, Deserialize)]
struct SinceQuery {
    since: Option<i64>,
}

#[derive(Debug, Serialize)]
struct EntriesResponse {
    server_time: i64,
    changes: Vec<EncryptedEntry>,
}

#[derive(Debug, Deserialize)]
struct AttachmentQuery {
    thumb: Option<bool>,
}

#[derive(Debug, Serialize)]
struct AttachmentResponse {
    id: String,
    thumb: bool,
    size: usize,
}

#[derive(Debug, Deserialize)]
struct WsQuery {
    token: String,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "paperlog_server=info,tower_http=warn".into()),
        )
        .init();

    let database_url = env::var("PAPERLOG_DATABASE_URL")
        .or_else(|_| env::var("DATABASE_URL"))
        .unwrap_or_else(|_| "sqlite://data/paperlog.db".to_owned());
    create_database_parent(&database_url)?;
    let options = SqliteConnectOptions::from_str(&database_url)?
        .create_if_missing(true)
        .foreign_keys(true)
        .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
        .busy_timeout(std::time::Duration::from_secs(15));
    let db = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;
    sqlx::migrate!("./migrations").run(&db).await?;

    let attachment_root = env::var_os("PAPERLOG_ATTACHMENT_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("data/attachments"));
    fs::create_dir_all(&attachment_root).await?;
    let (changes, _) = broadcast::channel(256);
    let state = AppState {
        db,
        attachment_root: Arc::new(attachment_root),
        changes,
        login_failures: Arc::new(std::sync::Mutex::new(HashMap::new())),
    };

    let nonce_header = HeaderName::from_static(NONCE_HEADER);
    let mime_header = HeaderName::from_static(MIME_HEADER);
    let cors = build_cors(nonce_header, mime_header);

    let app = Router::new()
        .route("/api/health", get(health))
        .route(
            "/api/auth/register",
            post(register).layer(DefaultBodyLimit::max(MAX_JSON_BODY)),
        )
        .route(
            "/api/auth/login",
            post(login).layer(DefaultBodyLimit::max(MAX_JSON_BODY)),
        )
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/me", get(me))
        .route("/api/entries", get(list_entries))
        .route(
            "/api/entries/:id",
            put(put_entry).layer(DefaultBodyLimit::max(MAX_JSON_BODY)),
        )
        .route(
            "/api/attachments/:id",
            put(put_attachment)
                .get(get_attachment)
                .layer(DefaultBodyLimit::max(MAX_ATTACHMENT_BODY)),
        )
        .route("/api/ws", get(websocket))
        .with_state(state)
        .layer(cors);

    let bind_addr = env::var("PAPERLOG_BIND")
        .unwrap_or_else(|_| "127.0.0.1".to_owned());
    let bind_port = env::var("PAPERLOG_PORT")
        .unwrap_or_else(|_| "8787".to_owned());
    let listener = TcpListener::bind(format!("{bind_addr}:{bind_port}")).await?;
    tracing::info!("Paperlog API listening on http://{bind_addr}:{bind_port}");
    axum::serve(listener, app).await?;
    Ok(())
}

fn create_database_parent(database_url: &str) -> io::Result<()> {
    let Some(filename) = database_url.strip_prefix("sqlite://") else {
        return Ok(());
    };
    let filename = filename.split('?').next().unwrap_or(filename);
    if filename == ":memory:" || filename.is_empty() {
        return Ok(());
    }
    if let Some(parent) = FsPath::new(filename).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    Ok(())
}

async fn health() -> Json<serde_json::Value> {
    Json(json!({ "status": "ok" }))
}

async fn register(
    State(state): State<AppState>,
    payload: Result<Json<RegisterRequest>, JsonRejection>,
) -> Result<Json<AuthResponse>, ApiError> {
    let request = parse_json(payload)?;
    let email = normalize_email(&request.email)?;
    validate_password(&request.password)?;
    validate_enrollment(&request.enrollment)?;

    let password = request.password.clone();
    let password_hash = tokio::task::spawn_blocking(move || hash_password(&password))
        .await
        .map_err(ApiError::internal)?
        .map_err(ApiError::internal)?;
    let user_id = Uuid::new_v4().to_string();
    let token = generate_token();
    let token_hash = hash_token(&token);
    let now = unix_seconds();
    let mut transaction = state.db.begin().await?;

    let existing = sqlx::query_scalar::<_, String>("SELECT id FROM users WHERE email = ? COLLATE NOCASE")
        .bind(&email)
        .fetch_optional(&mut *transaction)
        .await?;
    if existing.is_some() {
        return Err(ApiError::email_exists());
    }

    let inserted = sqlx::query("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
        .bind(&user_id)
        .bind(&email)
        .bind(&password_hash)
        .bind(now)
        .execute(&mut *transaction)
        .await;
    if let Err(error) = inserted {
        if is_unique_violation(&error) {
            return Err(ApiError::email_exists());
        }
        return Err(error.into());
    }

    sqlx::query(
        "INSERT INTO vaults (user_id, kdf_salt, kdf_iterations, password_wrapped_key, recovery_salt, recovery_wrapped_key) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&user_id)
    .bind(&request.enrollment.kdf_salt)
    .bind(i64::from(request.enrollment.kdf_iterations))
    .bind(&request.enrollment.password_wrapped_key)
    .bind(&request.enrollment.recovery_salt)
    .bind(&request.enrollment.recovery_wrapped_key)
    .execute(&mut *transaction)
    .await?;
    sqlx::query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
        .bind(&token_hash)
        .bind(&user_id)
        .bind(now + SESSION_SECONDS)
        .execute(&mut *transaction)
        .await?;
    transaction.commit().await?;

    Ok(Json(AuthResponse {
        token,
        user: UserView {
            id: user_id,
            email,
        },
        vault: request.enrollment,
    }))
}

async fn login(
    State(state): State<AppState>,
    payload: Result<Json<LoginRequest>, JsonRejection>,
) -> Result<Json<AuthResponse>, ApiError> {
    let request = parse_json(payload)?;
    let email = normalize_email(&request.email)?;
    validate_password(&request.password)?;
    // 失败次数过多时暂时拒绝，避免针对单个账号的在线撞库。
    {
        let mut failures = state
            .login_failures
            .lock()
            .map_err(|_| ApiError::internal("login throttle state is poisoned"))?;
        if login_is_throttled(&mut failures, &email) {
            return Err(ApiError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "TOO_MANY_ATTEMPTS",
                "too many failed login attempts, try again later",
            ));
        }
    }
    let row = sqlx::query("SELECT id, email, password_hash FROM users WHERE email = ? COLLATE NOCASE")
        .bind(&email)
        .fetch_optional(&state.db)
        .await?;
    let Some(row) = row else {
        // 账号不存在同样计入失败次数，否则撞库可以绕过限速。
        if let Ok(mut failures) = state.login_failures.lock() {
            record_login_failure(&mut failures, &email);
        }
        return Err(ApiError::unauthorized());
    };
    let user_id: String = row.try_get("id")?;
    let stored_email: String = row.try_get("email")?;
    let password_hash: String = row.try_get("password_hash")?;
    let password = request.password;
    let valid = tokio::task::spawn_blocking(move || verify_password(&password, &password_hash))
        .await
        .map_err(ApiError::internal)?
        .map_err(ApiError::internal)?;
    if !valid {
        if let Ok(mut failures) = state.login_failures.lock() {
            record_login_failure(&mut failures, &email);
        }
        return Err(ApiError::unauthorized());
    }
    if let Ok(mut failures) = state.login_failures.lock() {
        clear_login_failures(&mut failures, &email);
    }

    let token = generate_token();
    let token_hash = hash_token(&token);
    sqlx::query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
        .bind(token_hash)
        .bind(&user_id)
        .bind(unix_seconds() + SESSION_SECONDS)
        .execute(&state.db)
        .await?;
    let vault = load_vault(&state.db, &user_id).await?;

    Ok(Json(AuthResponse {
        token,
        user: UserView {
            id: user_id,
            email: stored_email,
        },
        vault,
    }))
}

async fn logout(State(state): State<AppState>, auth: AuthUser) -> Result<StatusCode, ApiError> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = ? AND user_id = ?")
        .bind(auth.token_hash)
        .bind(auth.id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn me(State(state): State<AppState>, auth: AuthUser) -> Result<Json<MeResponse>, ApiError> {
    let vault = load_vault(&state.db, &auth.id).await?;
    Ok(Json(MeResponse {
        user: UserView {
            id: auth.id,
            email: auth.email,
        },
        vault,
    }))
}

async fn list_entries(
    State(state): State<AppState>,
    auth: AuthUser,
    query: Result<Query<SinceQuery>, QueryRejection>,
) -> Result<Json<EntriesResponse>, ApiError> {
    let since = parse_query(query)?.since.unwrap_or(0);
    if since < 0 {
        return Err(ApiError::invalid("since must be a non-negative integer"));
    }
    let rows = sqlx::query(
        "SELECT id, version, change_id, ciphertext, nonce, deleted, client_updated_at, server_seq FROM entries WHERE user_id = ? AND server_seq > ? ORDER BY server_seq ASC",
    )
    .bind(&auth.id)
    .bind(since)
    .fetch_all(&state.db)
    .await?;
    let changes = rows.iter().map(row_to_entry).collect::<Result<Vec<_>, _>>()?;
    Ok(Json(EntriesResponse {
        server_time: unix_millis(),
        changes,
    }))
}

async fn put_entry(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<String>,
    payload: Result<Json<PutEntryRequest>, JsonRejection>,
) -> Result<Json<EntryResponse>, ApiError> {
    let request = parse_json(payload)?;
    validate_entry(&id, &request)?;
    let mut transaction = state.db.begin().await?;

    if let Some(row) = sqlx::query(
        "SELECT id, version, change_id, ciphertext, nonce, deleted, client_updated_at, server_seq FROM entries WHERE user_id = ? AND change_id = ?",
    )
    .bind(&auth.id)
    .bind(&request.change_id)
    .fetch_optional(&mut *transaction)
    .await?
    {
        let entry = row_to_entry(&row)?;
        transaction.commit().await?;
        return Ok(Json(EntryResponse { entry }));
    }

    let current = sqlx::query(
        "SELECT id, version, change_id, ciphertext, nonce, deleted, client_updated_at, server_seq FROM entries WHERE user_id = ? AND id = ?",
    )
    .bind(&auth.id)
    .bind(&id)
    .fetch_optional(&mut *transaction)
    .await?
    .map(|row| row_to_entry(&row))
    .transpose()?;

    let next_version = match &current {
        Some(entry) => {
            if request.base_version != entry.version {
                return Err(ApiError::version_conflict(entry.clone()));
            }
            entry.version + 1
        }
        None => {
            if request.base_version != 0 {
                return Err(ApiError::not_found());
            }
            1
        }
    };
    let server_seq = sqlx::query_scalar::<_, i64>(
        "SELECT COALESCE(MAX(server_seq), 0) + 1 FROM entries WHERE user_id = ?",
    )
    .bind(&auth.id)
    .fetch_one(&mut *transaction)
    .await?;

    if current.is_some() {
        sqlx::query(
            "UPDATE entries SET version = ?, change_id = ?, ciphertext = ?, nonce = ?, deleted = ?, client_updated_at = ?, server_seq = ? WHERE user_id = ? AND id = ?",
        )
        .bind(next_version)
        .bind(&request.change_id)
        .bind(&request.ciphertext)
        .bind(&request.nonce)
        .bind(request.deleted)
        .bind(&request.client_updated_at)
        .bind(server_seq)
        .bind(&auth.id)
        .bind(&id)
        .execute(&mut *transaction)
        .await?;
    } else {
        sqlx::query(
            "INSERT INTO entries (user_id, id, version, change_id, ciphertext, nonce, deleted, client_updated_at, server_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&auth.id)
        .bind(&id)
        .bind(next_version)
        .bind(&request.change_id)
        .bind(&request.ciphertext)
        .bind(&request.nonce)
        .bind(request.deleted)
        .bind(&request.client_updated_at)
        .bind(server_seq)
        .execute(&mut *transaction)
        .await?;
    }

    let row = sqlx::query(
        "SELECT id, version, change_id, ciphertext, nonce, deleted, client_updated_at, server_seq FROM entries WHERE user_id = ? AND id = ?",
    )
    .bind(&auth.id)
    .bind(&id)
    .fetch_one(&mut *transaction)
    .await?;
    let entry = row_to_entry(&row)?;
    transaction.commit().await?;
    let _ = state.changes.send(ChangeNotice {
        user_id: auth.id,
        server_seq,
        change_id: request.change_id.clone(),
    });
    Ok(Json(EntryResponse { entry }))
}

async fn put_attachment(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<String>,
    Query(query): Query<AttachmentQuery>,
    headers: HeaderMap,
    payload: Result<Bytes, BytesRejection>,
) -> Result<Json<AttachmentResponse>, ApiError> {
    validate_id(&id)?;
    let thumb = query.thumb.unwrap_or(false);
    let body = parse_bytes(payload)?;
    if body.len() < 16 {
        return Err(ApiError::invalid("encrypted attachment is too short"));
    }
    validate_octet_stream(&headers)?;
    let nonce = required_header(&headers, NONCE_HEADER)?;
    let decoded_nonce = BASE64_STANDARD
        .decode(nonce)
        .map_err(|_| ApiError::invalid("X-Paperlog-Nonce must be padded Base64"))?;
    if decoded_nonce.len() != 12 {
        return Err(ApiError::invalid("X-Paperlog-Nonce must decode to 12 bytes"));
    }
    let mime = required_header(&headers, MIME_HEADER)?;
    if mime.len() > 255 {
        return Err(ApiError::invalid("X-Paperlog-Mime is too long"));
    }

    let existing = sqlx::query("SELECT path FROM attachments WHERE user_id = ? AND id = ? AND is_thumb = ?")
        .bind(&auth.id)
        .bind(&id)
        .bind(thumb)
        .fetch_optional(&state.db)
        .await?;
    if let Some(row) = existing {
        let path: String = row.try_get("path")?;
        if let Ok(existing_body) = fs::read(state.attachment_root.join(path)).await {
            if Sha256::digest(&existing_body) == Sha256::digest(&body) {
                return Ok(Json(AttachmentResponse {
                    id,
                    thumb,
                    size: body.len(),
                }));
            }
        }
    }

    let relative_path = format!(
        "{}/{}/{}.bin",
        auth.id,
        id,
        if thumb { "thumb" } else { "original" }
    );
    let absolute_path = state.attachment_root.join(&relative_path);
    if let Some(parent) = absolute_path.parent() {
        fs::create_dir_all(parent).await?;
    }
    fs::write(&absolute_path, &body).await?;
    sqlx::query(
        "INSERT INTO attachments (user_id, id, nonce, mime, size, is_thumb, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, id, is_thumb) DO UPDATE SET nonce = excluded.nonce, mime = excluded.mime, size = excluded.size, path = excluded.path, created_at = excluded.created_at",
    )
    .bind(&auth.id)
    .bind(&id)
    .bind(nonce)
    .bind(mime)
    .bind(body.len() as i64)
    .bind(thumb)
    .bind(&relative_path)
    .bind(unix_seconds())
    .execute(&state.db)
    .await?;

    Ok(Json(AttachmentResponse {
        id,
        thumb,
        size: body.len(),
    }))
}

async fn get_attachment(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<String>,
    Query(query): Query<AttachmentQuery>,
) -> Result<Response, ApiError> {
    validate_id(&id)?;
    let thumb = query.thumb.unwrap_or(false);
    let row = sqlx::query("SELECT nonce, mime, path FROM attachments WHERE user_id = ? AND id = ? AND is_thumb = ?")
        .bind(&auth.id)
        .bind(&id)
        .bind(thumb)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(ApiError::not_found)?;
    let nonce: String = row.try_get("nonce")?;
    let mime: String = row.try_get("mime")?;
    let path: String = row.try_get("path")?;
    let body = fs::read(state.attachment_root.join(path)).await?;
    let nonce_value = HeaderValue::from_str(&nonce).map_err(ApiError::internal)?;
    let mime_value = HeaderValue::from_str(&mime).map_err(ApiError::internal)?;
    let mut response = body.into_response();
    response.headers_mut().insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    response
        .headers_mut()
        .insert(HeaderName::from_static(NONCE_HEADER), nonce_value);
    response
        .headers_mut()
        .insert(HeaderName::from_static(MIME_HEADER), mime_value);
    Ok(response)
}

async fn websocket(
    State(state): State<AppState>,
    query: Result<Query<WsQuery>, QueryRejection>,
    upgrade: WebSocketUpgrade,
) -> Result<Response, ApiError> {
    let token = parse_query(query)?.token;
    let auth = authenticate_token(&state, &token).await?;
    Ok(upgrade.on_upgrade(move |socket| websocket_loop(socket, state, auth.id)))
}

async fn websocket_loop(mut socket: WebSocket, state: AppState, user_id: String) {
    let mut receiver = state.changes.subscribe();
    loop {
        match receiver.recv().await {
            Ok(notice) if notice.user_id == user_id => {
                let message = json!({
                    "type": "entries_changed",
                    "server_seq": notice.server_seq,
                    "change_id": notice.change_id,
                })
                .to_string();
                if socket.send(Message::Text(message)).await.is_err() {
                    break;
                }
            }
            Ok(_) => {}
            Err(broadcast::error::RecvError::Lagged(_)) => {}
            Err(broadcast::error::RecvError::Closed) => break,
        }
    }
}

async fn authenticate_token(state: &AppState, token: &str) -> Result<AuthUser, ApiError> {
    if token.len() > 512 {
        return Err(ApiError::unauthorized());
    }
    let token_hash = hash_token(token);
    let row = sqlx::query(
        "SELECT users.id, users.email FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?",
    )
    .bind(token_hash.clone())
    .bind(unix_seconds())
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(ApiError::unauthorized)?;
    Ok(AuthUser {
        id: row.try_get("id")?,
        email: row.try_get("email")?,
        token_hash,
    })
}

async fn load_vault(db: &SqlitePool, user_id: &str) -> Result<VaultEnrollment, ApiError> {
    let row = sqlx::query(
        "SELECT kdf_salt, kdf_iterations, password_wrapped_key, recovery_salt, recovery_wrapped_key FROM vaults WHERE user_id = ?",
    )
    .bind(user_id)
    .fetch_optional(db)
    .await?
    .ok_or_else(ApiError::not_found)?;
    Ok(VaultEnrollment {
        kdf_salt: row.try_get("kdf_salt")?,
        kdf_iterations: row.try_get::<i64, _>("kdf_iterations")? as u32,
        password_wrapped_key: row.try_get("password_wrapped_key")?,
        recovery_salt: row.try_get("recovery_salt")?,
        recovery_wrapped_key: row.try_get("recovery_wrapped_key")?,
    })
}

fn row_to_entry(row: &SqliteRow) -> Result<EncryptedEntry, sqlx::Error> {
    Ok(EncryptedEntry {
        id: row.try_get("id")?,
        version: row.try_get("version")?,
        change_id: row.try_get("change_id")?,
        ciphertext: row.try_get("ciphertext")?,
        nonce: row.try_get("nonce")?,
        deleted: row.try_get::<i64, _>("deleted")? != 0,
        client_updated_at: row.try_get("client_updated_at")?,
        server_seq: row.try_get("server_seq")?,
    })
}

fn validate_entry(id: &str, request: &PutEntryRequest) -> Result<(), ApiError> {
    validate_id(id)?;
    if request.base_version < 0 {
        return Err(ApiError::invalid("base_version must be non-negative"));
    }
    if request.change_id.is_empty() || request.change_id.len() > 128 {
        return Err(ApiError::invalid("change_id must contain 1 to 128 characters"));
    }
    if request.client_id.is_empty() || request.client_id.len() > 128 {
        return Err(ApiError::invalid("client_id must contain 1 to 128 characters"));
    }
    if request.client_updated_at.is_empty() || request.client_updated_at.len() > 64 {
        return Err(ApiError::invalid("client_updated_at must contain 1 to 64 characters"));
    }
    let ciphertext = BASE64_STANDARD
        .decode(&request.ciphertext)
        .map_err(|_| ApiError::invalid("ciphertext must be padded Base64"))?;
    if ciphertext.len() < 16 {
        return Err(ApiError::invalid("ciphertext must include an authentication tag"));
    }
    let nonce = BASE64_STANDARD
        .decode(&request.nonce)
        .map_err(|_| ApiError::invalid("nonce must be padded Base64"))?;
    if nonce.len() != 12 {
        return Err(ApiError::invalid("nonce must decode to 12 bytes"));
    }
    Ok(())
}

fn validate_id(id: &str) -> Result<(), ApiError> {
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    {
        return Err(ApiError::invalid("id contains unsupported characters"));
    }
    Ok(())
}

fn normalize_email(email: &str) -> Result<String, ApiError> {
    let email = email.trim().to_ascii_lowercase();
    if email.len() < 3
        || email.len() > 320
        || email.chars().any(char::is_whitespace)
        || email.matches('@').count() != 1
        || email.starts_with('@')
        || email.ends_with('@')
    {
        return Err(ApiError::invalid("email is invalid"));
    }
    Ok(email)
}

fn validate_password(password: &str) -> Result<(), ApiError> {
    let length = password.chars().count();
    if length < MIN_PASSWORD_CHARS || length > 1024 {
        return Err(ApiError::invalid(format!(
            "password must contain {MIN_PASSWORD_CHARS} to 1024 characters"
        )));
    }
    Ok(())
}

/// CORS 白名单。
///
/// 默认**不放行任何跨域来源**：API 只监听回环地址并由 Nginx 同源反向代理，
/// Web 端走同源 `/api` 路径，因此无需跨域。
/// 确需跨域访问时，用 `PAPERLOG_ALLOWED_ORIGINS` 指定逗号分隔的来源白名单。
fn build_cors(nonce_header: HeaderName, mime_header: HeaderName) -> CorsLayer {
    let allowed: Vec<HeaderValue> = env::var("PAPERLOG_ALLOWED_ORIGINS")
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .filter_map(|value| HeaderValue::from_str(value).ok())
        .collect();
    let origin = AllowOrigin::list(allowed);
    CorsLayer::new()
        .allow_origin(origin)
        .allow_methods([Method::GET, Method::POST, Method::PUT])
        .allow_headers([AUTHORIZATION, CONTENT_TYPE])
        .expose_headers([nonce_header, mime_header])
}

/// 登录失败计数：返回该账号当前是否已被暂时拒绝登录。
fn login_is_throttled(failures: &mut HashMap<String, LoginFailure>, email: &str) -> bool {
    let now = unix_seconds();
    failures.retain(|_, record| now.saturating_sub(record.window_start) < LOGIN_FAILURE_WINDOW_SECONDS);
    match failures.get(email) {
        Some(record) => record.count >= LOGIN_FAILURE_LIMIT,
        None => false,
    }
}

/// 记录一次登录失败；成功登录时调用 `clear_login_failures` 清除。
fn record_login_failure(failures: &mut HashMap<String, LoginFailure>, email: &str) {
    let now = unix_seconds();
    let record = failures
        .entry(email.to_owned())
        .or_insert(LoginFailure { count: 0, window_start: now });
    if now.saturating_sub(record.window_start) >= LOGIN_FAILURE_WINDOW_SECONDS {
        record.count = 0;
        record.window_start = now;
    }
    record.count = record.count.saturating_add(1);
}

fn clear_login_failures(failures: &mut HashMap<String, LoginFailure>, email: &str) {
    failures.remove(email);
}

fn validate_enrollment(enrollment: &VaultEnrollment) -> Result<(), ApiError> {
    if enrollment.kdf_iterations != DEFAULT_KDF_ITERATIONS {
        return Err(ApiError::invalid("kdf_iterations must be 310000"));
    }
    for value in [
        &enrollment.kdf_salt,
        &enrollment.password_wrapped_key,
        &enrollment.recovery_salt,
        &enrollment.recovery_wrapped_key,
    ] {
        if value.is_empty() || value.len() > 4096 || BASE64_STANDARD.decode(value).is_err() {
            return Err(ApiError::invalid("vault fields must be non-empty padded Base64"));
        }
    }
    Ok(())
}

fn validate_octet_stream(headers: &HeaderMap) -> Result<(), ApiError> {
    let valid = headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| value == "application/octet-stream")
        .unwrap_or(false);
    if !valid {
        return Err(ApiError::invalid("Content-Type must be application/octet-stream"));
    }
    Ok(())
}

fn required_header<'a>(headers: &'a HeaderMap, name: &str) -> Result<&'a str, ApiError> {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .filter(|value| !value.is_empty())
        .ok_or_else(|| ApiError::invalid(format!("{name} header is required")))
}

fn parse_json<T>(payload: Result<Json<T>, JsonRejection>) -> Result<T, ApiError> {
    payload.map(|Json(value)| value).map_err(|error| {
        if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
            ApiError::too_large()
        } else {
            ApiError::invalid(error.to_string())
        }
    })
}

fn parse_query<T>(query: Result<Query<T>, QueryRejection>) -> Result<T, ApiError> {
    query
        .map(|Query(value)| value)
        .map_err(|error| ApiError::invalid(error.to_string()))
}

fn parse_bytes(payload: Result<Bytes, BytesRejection>) -> Result<Bytes, ApiError> {
    payload.map_err(|error| {
        if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
            ApiError::too_large()
        } else {
            ApiError::invalid(error.to_string())
        }
    })
}

fn hash_password(password: &str) -> Result<String, String> {
    let mut salt = [0_u8; 16];
    OsRng.fill_bytes(&mut salt);
    let hash = paperlog_core::pbkdf2_sha256(password.as_bytes(), &salt, DEFAULT_KDF_ITERATIONS)
        .map_err(|error| error.to_string())?;
    Ok(format!(
        "{}${}",
        BASE64_STANDARD.encode(salt),
        BASE64_STANDARD.encode(hash)
    ))
}

fn verify_password(password: &str, encoded: &str) -> Result<bool, String> {
    let (salt, expected) = encoded
        .split_once('$')
        .ok_or_else(|| "stored password hash is malformed".to_owned())?;
    let salt = BASE64_STANDARD.decode(salt).map_err(|error| error.to_string())?;
    let expected = BASE64_STANDARD.decode(expected).map_err(|error| error.to_string())?;
    if expected.len() != 32 {
        return Err("stored password hash has an invalid length".to_owned());
    }
    let actual = paperlog_core::pbkdf2_sha256(password.as_bytes(), &salt, DEFAULT_KDF_ITERATIONS)
        .map_err(|error| error.to_string())?;
    Ok(bool::from(actual.as_slice().ct_eq(expected.as_slice())))
}

fn generate_token() -> String {
    let mut token = [0_u8; 32];
    OsRng.fill_bytes(&mut token);
    URL_SAFE_NO_PAD.encode(token)
}

fn hash_token(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

fn is_unique_violation(error: &sqlx::Error) -> bool {
    matches!(error, sqlx::Error::Database(database) if database.is_unique_violation())
}

fn unix_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn unix_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}