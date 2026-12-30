-- 게임 분과 「프로필 및 역할」(#division/members) 관계형 스키마
-- 부모 정본: users (0011_profile_onboarding.sql의 school_name/school_level/avatar_data 자동 연계)

CREATE TABLE IF NOT EXISTS division_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  position_title TEXT NOT NULL DEFAULT '',
  grade_label TEXT NOT NULL DEFAULT '',
  career_text TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS division_profile_links (
  user_id TEXT NOT NULL REFERENCES division_profiles(user_id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('youtube', 'instagram', 'naver_blog', 'indischool')),
  url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, platform)
);
CREATE INDEX IF NOT EXISTS division_profile_links_user ON division_profile_links(user_id, sort_order);

CREATE TABLE IF NOT EXISTS division_roles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  trainable_topics TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS division_roles_order ON division_roles(sort_order ASC, created_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS guidebook_parts (
  id TEXT PRIMARY KEY,
  part_group TEXT NOT NULL,
  tab_slug TEXT NOT NULL DEFAULT '',
  tab_name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS guidebook_parts_order ON guidebook_parts(sort_order ASC, created_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS guidebook_part_assignees (
  part_id TEXT NOT NULL REFERENCES guidebook_parts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (part_id, user_id)
);
CREATE INDEX IF NOT EXISTS guidebook_part_assignees_user ON guidebook_part_assignees(user_id, part_id);

-- 실제 가이드북 목차(atlas/site/content/tree.mjs) 4묶음 · 9분야 초기 시드
INSERT OR IGNORE INTO guidebook_parts (id, part_group, tab_slug, tab_name, sort_order) VALUES
  ('part-basics', '만드는 순서', 'basics', '바이브 코딩 6단계', 1),
  ('part-design', '게임 만들기', 'design', '게임 설계', 2),
  ('part-mechanics', '게임 만들기', 'mechanics', '게임 기능 구현', 3),
  ('part-art', '게임 만들기', 'art', '그림·모델·소리', 4),
  ('part-engine', '도구 고르기', 'engine', '엔진과 라이브러리', 5),
  ('part-frontend', '도구 고르기', 'frontend', '프런트엔드', 6),
  ('part-platform', '도구 고르기', 'platform', '웹·앱 플랫폼', 7),
  ('part-backend', '저장과 공개', 'backend', '백엔드·데이터', 8),
  ('part-deploy', '저장과 공개', 'deploy', '배포와 호스팅', 9);
