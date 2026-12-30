-- 기본 정보 1회 입력 완료 추적 및 NEIS 학교기본정보 연동 컬럼 (순수 추가형)
-- 기존 users.school_level CHECK('elementary','middle','high','other') 제약을 그대로 보존합니다.
ALTER TABLE users ADD COLUMN school_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN school_code TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN school_office_code TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN school_office_name TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN school_kind TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN school_source TEXT NOT NULL DEFAULT ''
  CHECK (school_source IN ('', 'neis', 'manual', 'none'));
ALTER TABLE users ADD COLUMN profile_completed_at TEXT;

CREATE INDEX IF NOT EXISTS users_school_code ON users(school_code) WHERE school_code != '';
