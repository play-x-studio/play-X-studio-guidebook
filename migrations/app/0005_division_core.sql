-- 게임 분과 권한 확장 · 알림 · 공지 방송 · 속도 제한 · 멱등성 · 5개 분과 게시판 전환 (0003_membership · 0004_studio_grades 이후 적용)
INSERT OR IGNORE INTO roles(id,name,description,rank,is_system)
VALUES ('pending','승인 대기','승인 심사 대기 중인 회원',5,1);

INSERT OR IGNORE INTO permissions(id,category,description) VALUES
  ('member:approve','member','회원 승인 심사'),
  ('community:bookmark','community','스크랩과 묶음 관리'),
  ('content:review','admin','제출된 콘텐츠 심사'),
  ('content:publish_direct','community','검토 없이 즉시 공개');

INSERT OR IGNORE INTO role_permissions(role_id,permission_id) VALUES
  ('pending','post:read'),
  ('pending','community:report'),
  ('pending','community:bookmark');

INSERT OR IGNORE INTO role_permissions(role_id,permission_id)
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE (r.rank>=5 AND p.id='community:bookmark')
   OR (r.rank>=20 AND p.id='content:publish_direct')
   OR (r.rank>=50 AND p.id IN ('member:approve','content:review'));

ALTER TABLE users ADD COLUMN approved_at TEXT;
ALTER TABLE users ADD COLUMN approval_source TEXT;
ALTER TABLE users ADD COLUMN studio_links_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS system_flags (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('submitted','approved','rejected','withdrawn')),
  school_level TEXT NOT NULL DEFAULT '',
  subject_grade TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  rules_version TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'self',
  decision_id TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS approval_submitted ON approval_requests(user_id) WHERE status='submitted';
CREATE INDEX IF NOT EXISTS approval_history ON approval_requests(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS approval_queue ON approval_requests(status,created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  ref_type TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL DEFAULT '',
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  event_key TEXT,
  group_key TEXT,
  group_count INTEGER NOT NULL DEFAULT 1,
  payload_json TEXT NOT NULL DEFAULT '{}',
  read_at TEXT,
  created_at TEXT NOT NULL,
  last_event_at TEXT NOT NULL,
  UNIQUE(user_id,event_key)
);
CREATE INDEX IF NOT EXISTS notifications_unread ON notifications(user_id,read_at,last_event_at DESC);
CREATE INDEX IF NOT EXISTS notifications_group ON notifications(user_id,group_key,created_at DESC);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY(user_id,kind)
);

CREATE TABLE IF NOT EXISTS notice_broadcasts (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  announce_rev INTEGER NOT NULL,
  month_kst TEXT NOT NULL,
  sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY(post_id,announce_rev)
);
CREATE INDEX IF NOT EXISTS broadcasts_month ON notice_broadcasts(month_kst,sent_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(bucket,key_hash,window_start)
);
CREATE INDEX IF NOT EXISTS rate_expiry ON rate_limits(window_start);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  request_id TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(user_id,operation,request_id)
);
CREATE INDEX IF NOT EXISTS idempotency_expiry ON idempotency_keys(expires_at);

ALTER TABLE posts ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN is_legacy INTEGER NOT NULL DEFAULT 0;
ALTER TABLE boards ADD COLUMN comment_min_rank INTEGER NOT NULL DEFAULT 10;
ALTER TABLE boards ADD COLUMN categories_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE boards ADD COLUMN requires_review INTEGER NOT NULL DEFAULT 0;

UPDATE boards SET read_min_rank=0,write_min_rank=50,comment_min_rank=10,
  categories_json='["update","ops","event","check"]' WHERE id='notice';
UPDATE boards SET name='자유 게시판',read_min_rank=5,write_min_rank=10,comment_min_rank=10,
  categories_json='["question","tips","share","talk"]' WHERE id='free';
UPDATE boards SET name='게임 콘텐츠 배포',read_min_rank=0,write_min_rank=10,comment_min_rank=10,
  requires_review=1,sort_order=5 WHERE id='showcase';
INSERT OR IGNORE INTO boards(id,name,read_min_rank,write_min_rank,comment_min_rank,sort_order,requires_review,categories_json)
VALUES ('ideas','아이디어 공유',5,10,10,3,0,'[]'),
       ('training','연수 자료',0,10,10,4,1,'["slides","pack","curriculum","review","links"]');

UPDATE posts SET board_id='free',category='tips' WHERE board_id='tips';
UPDATE boards SET is_active=0 WHERE id='tips';
UPDATE posts SET is_legacy=1 WHERE board_id='showcase';
INSERT OR IGNORE INTO system_flags(key,value,updated_at)
SELECT 'division_cutover_at',stamp,stamp FROM (SELECT strftime('%Y-%m-%dT%H:%M:%SZ','now') AS stamp);
