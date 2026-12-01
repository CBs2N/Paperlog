CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
    token_hash BLOB PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

CREATE TABLE vaults (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    kdf_salt TEXT NOT NULL,
    kdf_iterations INTEGER NOT NULL,
    password_wrapped_key TEXT NOT NULL,
    recovery_salt TEXT NOT NULL,
    recovery_wrapped_key TEXT NOT NULL
);

CREATE TABLE entries (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    change_id TEXT NOT NULL,
    ciphertext TEXT NOT NULL,
    nonce TEXT NOT NULL,
    deleted INTEGER NOT NULL,
    client_updated_at TEXT NOT NULL,
    server_seq INTEGER NOT NULL,
    PRIMARY KEY(user_id, id),
    UNIQUE(user_id, change_id),
    UNIQUE(user_id, server_seq)
);
CREATE INDEX entries_user_seq_idx ON entries(user_id, server_seq);

CREATE TABLE attachments (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL,
    nonce TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    is_thumb INTEGER NOT NULL,
    path TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, id, is_thumb)
);