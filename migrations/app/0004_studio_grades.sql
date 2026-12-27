-- 기존 Google 회원·학습 상태와 역할 식별자를 보존합니다.
-- member는 승인 후 기본 등급이며, 이전 시스템의 moderator 권한은 위임에 사용하지 않습니다.
UPDATE roles SET name='게스트',description='가입 승인을 받은 교사' WHERE id='member';
UPDATE roles SET name='마스터' WHERE id='super_admin';
INSERT INTO roles(id,name,description,rank) VALUES
  ('division','분과원','마스터가 개별 지정한 분과원',20),
  ('admin','관리자','마스터가 배정한 회원 관리 기능만 사용',20);
INSERT INTO role_permissions(role_id,permission_id)
  SELECT r.id,p.permission_id FROM roles r CROSS JOIN role_permissions p
  WHERE r.id IN ('division','admin') AND p.role_id='member';
INSERT INTO role_permissions(role_id,permission_id) VALUES
  ('division','community:share_lesson'),('admin','community:share_lesson'),('admin','member:read_list');

-- 주소를 소스나 배포 파일에 두지 않습니다. 최초 본인 확인 뒤 Google subject를 studio_masters에 고정합니다.
CREATE TABLE studio_master_reservations (
  slot INTEGER PRIMARY KEY CHECK(slot IN (1,2)),
  email_digest TEXT NOT NULL UNIQUE CHECK(length(email_digest)=43),
  reserved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE studio_admin_grants (
  user_id TEXT NOT NULL REFERENCES memberships(user_id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) CHECK(
    permission_id IN ('member:approve','member:manage_status','admin:view_audit')),
  granted_by TEXT NOT NULL REFERENCES studio_masters(user_id),
  granted_at TEXT NOT NULL,
  PRIMARY KEY(user_id,permission_id)
) WITHOUT ROWID;
CREATE INDEX studio_grants_by_actor ON studio_admin_grants(granted_by);
CREATE INDEX studio_audit_member_time ON admin_audit_logs(target_type,target_id,created_at DESC);

-- 감사 행이 기록되는 동일한 SQL 문장 안에서 등급·기능·버전·기존 세션을 함께 변경합니다.
CREATE TRIGGER studio_apply_grade AFTER INSERT ON admin_audit_logs
WHEN NEW.action='grade'
BEGIN
  SELECT CASE WHEN NEW.target_type!='user' OR NEW.actor_user_id=NEW.target_id
    OR NOT EXISTS(SELECT 1 FROM studio_masters WHERE user_id=NEW.actor_user_id)
    OR NOT EXISTS(SELECT 1 FROM memberships WHERE user_id=NEW.target_id AND status='approved'
      AND version=json_extract(NEW.before_json,'$.version'))
    OR EXISTS(SELECT 1 FROM studio_masters WHERE user_id=NEW.target_id)
    OR coalesce(json_extract(NEW.after_json,'$.grade'),'') NOT IN ('guest','division','admin')
    OR coalesce(json_type(NEW.after_json,'$.grants'),'')!='array'
    OR ((json_extract(NEW.after_json,'$.grade')='admin')!=(json_array_length(NEW.after_json,'$.grants')>0))
    THEN RAISE(ABORT,'invalid grade change') END;
  UPDATE users SET role_id=CASE json_extract(NEW.after_json,'$.grade')
    WHEN 'guest' THEN 'member' ELSE json_extract(NEW.after_json,'$.grade') END,
    updated_at=NEW.created_at WHERE id=NEW.target_id;
  UPDATE memberships SET version=version+1 WHERE user_id=NEW.target_id;
  DELETE FROM studio_admin_grants WHERE user_id=NEW.target_id;
  INSERT INTO studio_admin_grants(user_id,permission_id,granted_by,granted_at)
    SELECT NEW.target_id,value,NEW.actor_user_id,NEW.created_at FROM json_each(NEW.after_json,'$.grants');
  DELETE FROM user_sessions WHERE user_id=NEW.target_id;
END;
