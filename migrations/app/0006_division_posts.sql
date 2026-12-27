-- 게임 분과 게시글 버전·pm1 본문·2단 고정·심사 리비전·초안·댓글 반응·스크랩 묶음·10초 삭제 되돌리기
ALTER TABLE posts ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE posts ADD COLUMN content_format TEXT NOT NULL DEFAULT 'plain' CHECK(content_format IN ('plain','pm1'));
ALTER TABLE posts ADD COLUMN content_json TEXT;
ALTER TABLE posts ADD COLUMN pin_level INTEGER NOT NULL DEFAULT 0 CHECK(pin_level IN (0,1,2));
ALTER TABLE posts ADD COLUMN pin_until TEXT;
ALTER TABLE posts ADD COLUMN announce_rev INTEGER NOT NULL DEFAULT 1;
ALTER TABLE posts ADD COLUMN source_post_id TEXT REFERENCES posts(id) ON DELETE SET NULL;
ALTER TABLE posts ADD COLUMN review_status TEXT NOT NULL DEFAULT 'none' CHECK(review_status IN ('none','pending','approved','rejected'));
ALTER TABLE posts ADD COLUMN active_revision INTEGER;
ALTER TABLE posts ADD COLUMN bookmark_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN accepted_comment_id TEXT;
ALTER TABLE posts ADD COLUMN content_edited_at TEXT;
ALTER TABLE posts ADD COLUMN last_activity_at TEXT;
UPDATE posts SET pin_level=1 WHERE is_pinned=1;
UPDATE posts SET bookmark_count=(SELECT count(*) FROM post_reactions WHERE post_id=posts.id AND kind='bookmark');
CREATE UNIQUE INDEX IF NOT EXISTS notice_required ON posts(board_id) WHERE board_id='notice' AND status='published' AND pin_level=2;
CREATE INDEX IF NOT EXISTS division_feed ON posts(board_id,status,pin_level DESC,created_at DESC,id DESC);
ALTER TABLE comments ADD COLUMN content_edited_at TEXT;

CREATE TABLE IF NOT EXISTS notice_reads (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  announce_rev INTEGER NOT NULL DEFAULT 1,
  read_at TEXT NOT NULL,
  PRIMARY KEY(user_id,post_id)
);

CREATE TABLE IF NOT EXISTS post_revisions (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  base_version INTEGER,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  content_format TEXT NOT NULL DEFAULT 'plain',
  content TEXT NOT NULL DEFAULT '',
  content_json TEXT,
  meta_json TEXT NOT NULL DEFAULT '{}',
  attachment_ids_json TEXT NOT NULL DEFAULT '[]',
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','approved','rejected')),
  reason_code TEXT NOT NULL DEFAULT '',
  decision_id TEXT,
  submitted_at TEXT NOT NULL,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  PRIMARY KEY(post_id,version)
);
CREATE UNIQUE INDEX IF NOT EXISTS revision_pending ON post_revisions(post_id) WHERE review_status='pending';
CREATE INDEX IF NOT EXISTS revision_queue ON post_revisions(review_status,submitted_at,post_id);

CREATE TABLE IF NOT EXISTS post_drafts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT,
  draft_key TEXT NOT NULL,
  base_version INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  body_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(user_id,draft_key)
);

CREATE TABLE IF NOT EXISTS comment_reactions (
  comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind='like'),
  created_at TEXT NOT NULL,
  PRIMARY KEY(comment_id,user_id,kind)
);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS collections_owner ON collections(user_id,sort_order);

CREATE TABLE IF NOT EXISTS collection_items (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY(collection_id,post_id)
);

CREATE TABLE IF NOT EXISTS soft_delete_undo (
  post_id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prev_status TEXT NOT NULL,
  prev_version INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);
