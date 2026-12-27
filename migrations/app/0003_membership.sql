-- 기존 회원 및 학습 기록은 보존합니다. 과거 세션은 신규 권한을 얻지 않습니다.
ALTER TABLE user_sessions ADD COLUMN access_scope TEXT NOT NULL DEFAULT 'legacy'
  CHECK(access_scope IN ('legacy','limited','guide'));
ALTER TABLE user_state ADD COLUMN level_selected_at TEXT;
CREATE TABLE media_removals (
  r2_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE oauth_attempts (
  state_hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL
);
CREATE INDEX oauth_attempts_expiry ON oauth_attempts(expires_at);
CREATE TABLE pending_identities (
  token_hash TEXT PRIMARY KEY, subject TEXT NOT NULL, email TEXT NOT NULL,
  expires_at TEXT NOT NULL, intent TEXT NOT NULL CHECK(intent IN ('login','apply'))
);
CREATE INDEX pending_identities_expiry ON pending_identities(expires_at);
CREATE TABLE memberships (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','suspended')),
  version INTEGER NOT NULL DEFAULT 1,
  round INTEGER NOT NULL DEFAULT 1,
  imported INTEGER NOT NULL DEFAULT 0 CHECK(imported IN (0,1)),
  terms_version TEXT NOT NULL, privacy_version TEXT NOT NULL, applied_at TEXT NOT NULL,
  decided_at TEXT, actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL DEFAULT '', decision_id TEXT UNIQUE,
  expires_at TEXT
);
CREATE INDEX membership_queue ON memberships(status,applied_at,user_id);
CREATE INDEX membership_expiry ON memberships(expires_at);
CREATE TABLE studio_masters (
  slot INTEGER PRIMARY KEY CHECK(slot IN (1,2)),
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  subject TEXT NOT NULL UNIQUE, bound_at TEXT NOT NULL
);
INSERT INTO permissions(id,category,description) VALUES('member:approve','member','분과 가입 승인·반려');
INSERT INTO role_permissions(role_id,permission_id) VALUES('super_admin','member:approve');

-- 실제 전이와 감사 기록은 같은 SQL 문장 안에서 성공하거나 함께 취소됩니다.
CREATE TRIGGER membership_decision AFTER UPDATE OF status ON memberships
WHEN NEW.decision_id IS NOT NULL AND OLD.status != NEW.status
BEGIN
  INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,reason,before_json,after_json,created_at)
  VALUES(NEW.decision_id,NEW.actor_id,
    CASE NEW.status WHEN 'rejected' THEN 'reject' WHEN 'suspended' THEN 'suspend'
      ELSE CASE OLD.status WHEN 'pending' THEN 'approve' ELSE 'restore' END END,
    'user',NEW.user_id,NEW.reason,json_object('status',OLD.status,'version',OLD.version),
    json_object('status',NEW.status,'version',NEW.version),NEW.decided_at);
  DELETE FROM user_sessions WHERE user_id=NEW.user_id AND
    (NEW.status IN ('rejected','suspended') OR OLD.status='suspended' OR access_scope!='limited');
END;
CREATE TRIGGER studio_master_bound AFTER INSERT ON studio_masters
BEGIN
  UPDATE users SET role_id='super_admin' WHERE id=NEW.user_id;
  DELETE FROM user_sessions WHERE user_id=NEW.user_id;
  INSERT INTO admin_profiles(user_id,title,granted_at,updated_at)
    VALUES(NEW.user_id,'분과 운영자',NEW.bound_at,NEW.bound_at)
    ON CONFLICT(user_id) DO UPDATE SET title=excluded.title,updated_at=excluded.updated_at
      WHERE admin_profiles.is_active=1;
  INSERT INTO admin_audit_logs(id,actor_user_id,action,target_type,target_id,created_at)
    VALUES('master-' || NEW.slot,NEW.user_id,'bind_master','user',NEW.user_id,NEW.bound_at);
END;
CREATE TRIGGER membership_removed AFTER DELETE ON memberships
BEGIN
  DELETE FROM user_sessions WHERE user_id=OLD.user_id;
  DELETE FROM users WHERE id=OLD.user_id AND OLD.imported=0 AND OLD.status IN ('pending','rejected')
    AND NOT EXISTS(SELECT 1 FROM user_state WHERE user_id=OLD.user_id);
END;
