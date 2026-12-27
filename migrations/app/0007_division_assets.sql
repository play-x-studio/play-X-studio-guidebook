-- 게임 분과 3단계 R2 스트리밍 업로드 · 25MiB 자료팩 · 보안 검사 · 다운로드/조회 집계 · R2 삭제 재시도 원장
CREATE TABLE post_attachments_v2 (
  id TEXT PRIMARY KEY,
  post_id TEXT REFERENCES posts(id) ON DELETE CASCADE,
  uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  r2_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'thumb', 'doc', 'pack', 'file')),
  purpose TEXT NOT NULL DEFAULT 'attachment' CHECK (purpose IN ('attachment', 'inline', 'thumb', 'screenshot', 'pack')),
  revision_version INTEGER,
  comment_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL DEFAULT '',
  scan_status TEXT NOT NULL DEFAULT 'clean' CHECK (scan_status IN ('pending', 'clean', 'blocked')),
  scan_flags_json TEXT NOT NULL DEFAULT '[]',
  download_count INTEGER NOT NULL DEFAULT 0 CHECK (download_count >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'attached', 'deleted')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT INTO post_attachments_v2 (
  id, post_id, uploader_id, r2_key, original_name, mime_type, size_bytes, kind, status, created_at
)
SELECT id, post_id, uploader_id, r2_key, original_name, mime_type, size_bytes, kind, status, created_at
FROM post_attachments;

DROP TABLE post_attachments;
ALTER TABLE post_attachments_v2 RENAME TO post_attachments;

CREATE INDEX post_attachments_post ON post_attachments(post_id, status);
CREATE INDEX post_attachments_uploader ON post_attachments(uploader_id, status, created_at DESC);
CREATE INDEX post_attachments_comment ON post_attachments(comment_id) WHERE comment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS upload_intents (
  id TEXT PRIMARY KEY,
  uploader_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  board_id TEXT NOT NULL DEFAULT 'free',
  purpose TEXT NOT NULL DEFAULT 'attachment' CHECK (purpose IN ('attachment', 'inline', 'thumb', 'screenshot', 'pack')),
  kind TEXT NOT NULL CHECK (kind IN ('image', 'thumb', 'doc', 'pack', 'file')),
  r2_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  expected_size INTEGER NOT NULL CHECK (expected_size > 0 AND expected_size <= 26214400),
  uploaded_size INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'uploaded', 'completed', 'failed', 'expired')),
  attachment_id TEXT REFERENCES post_attachments(id) ON DELETE SET NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS upload_intents_owner ON upload_intents(uploader_id, created_at DESC);
CREATE INDEX IF NOT EXISTS upload_intents_expires ON upload_intents(status, expires_at);

CREATE TABLE IF NOT EXISTS download_events (
  attachment_id TEXT NOT NULL REFERENCES post_attachments(id) ON DELETE CASCADE,
  viewer_hash TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (attachment_id, viewer_hash, day)
);

CREATE TABLE IF NOT EXISTS post_view_events (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  viewer_hash TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, viewer_hash, day)
);

CREATE TABLE IF NOT EXISTS r2_delete_queue (
  r2_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
