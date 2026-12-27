INSERT INTO roles(id,name,description,rank,is_system) VALUES ('pending','승인 대기','승인 심사 대기 중인 회원',5,1);
UPDATE roles SET name='승인 회원' WHERE id='member';
UPDATE roles SET name='운영진 확인 교사' WHERE id='verified_teacher';
INSERT INTO permissions(id,category,description) VALUES
  ('member:approve','member','회원 승인 심사'),
  ('community:bookmark','community','스크랩과 묶음 관리'),
  ('content:review','admin','제출된 콘텐츠 심사'),
  ('content:publish_direct','community','검토 없이 즉시 공개');
INSERT INTO role_permissions VALUES ('pending','post:read'),('pending','community:report');
INSERT INTO role_permissions
SELECT r.id,p.id FROM roles r CROSS JOIN permissions p
WHERE (r.rank>=5 AND p.id='community:bookmark')
   OR (r.rank>=20 AND p.id='content:publish_direct')
   OR (r.rank>=50 AND p.id IN ('member:approve','content:review'));

ALTER TABLE users ADD COLUMN approved_at TEXT;
ALTER TABLE users ADD COLUMN approval_source TEXT;
ALTER TABLE users ADD COLUMN studio_links_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE approval_requests (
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
CREATE UNIQUE INDEX approval_submitted ON approval_requests(user_id) WHERE status='submitted';
CREATE INDEX approval_history ON approval_requests(user_id,created_at DESC);
CREATE INDEX approval_queue ON approval_requests(status,created_at);
CREATE TABLE system_flags (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE notifications (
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
CREATE INDEX notifications_unread ON notifications(user_id,read_at,last_event_at DESC);
CREATE INDEX notifications_group ON notifications(user_id,group_key,created_at DESC);
CREATE TABLE notification_preferences (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  PRIMARY KEY(user_id,kind)
);
CREATE TABLE notice_broadcasts (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  announce_rev INTEGER NOT NULL,
  month_kst TEXT NOT NULL,
  sent_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY(post_id,announce_rev)
);
CREATE INDEX broadcasts_month ON notice_broadcasts(month_kst,sent_at);
CREATE TABLE rate_limits (
  bucket TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(bucket,key_hash,window_start)
);
CREATE INDEX rate_expiry ON rate_limits(window_start);
CREATE TABLE idempotency_keys (
  user_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  request_id TEXT NOT NULL,
  body_hash TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  response_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(user_id,operation,request_id)
);
CREATE INDEX idempotency_expiry ON idempotency_keys(expires_at);
