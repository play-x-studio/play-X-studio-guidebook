-- 게임 분과 연수 자료·시리즈 진도 · 게임 콘텐츠 배포 6축 파셋·링크 제보·실행 집계 · 아이디어 연결 · 공개 작업실 대표작
CREATE TABLE IF NOT EXISTS training_materials (
  post_id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  difficulty TEXT NOT NULL DEFAULT 'basic' CHECK (difficulty IN ('basic', 'mid', 'advanced')),
  duration_min INTEGER NOT NULL DEFAULT 0 CHECK (duration_min >= 0 AND duration_min <= 600),
  target_audience TEXT NOT NULL DEFAULT '',
  series_key TEXT NOT NULL DEFAULT '',
  series_title TEXT NOT NULL DEFAULT '',
  sort_index INTEGER NOT NULL DEFAULT 0,
  external_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS training_series_idx ON training_materials(series_key, sort_index, post_id) WHERE series_key != '';

CREATE TABLE IF NOT EXISTS training_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, post_id)
);

CREATE TABLE IF NOT EXISTS game_contents (
  post_id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  summary TEXT NOT NULL DEFAULT '',
  play_url TEXT NOT NULL DEFAULT '',
  canonical_url_hash TEXT NOT NULL DEFAULT '',
  license TEXT NOT NULL DEFAULT 'cc-by-nc-4.0',
  thumb_asset_id TEXT REFERENCES post_attachments(id) ON DELETE SET NULL,
  student_login_required INTEGER NOT NULL DEFAULT 0 CHECK (student_login_required IN (0, 1)),
  collects_personal_data INTEGER NOT NULL DEFAULT 0 CHECK (collects_personal_data IN (0, 1)),
  has_ads INTEGER NOT NULL DEFAULT 0 CHECK (has_ads IN (0, 1)),
  self_check_json TEXT NOT NULL DEFAULT '[]',
  link_rev INTEGER NOT NULL DEFAULT 1 CHECK (link_rev >= 1),
  link_status TEXT NOT NULL DEFAULT 'ok' CHECK (link_status IN ('ok', 'broken')),
  broken_at TEXT,
  link_hidden_at TEXT,
  link_decision_id TEXT,
  launch_count INTEGER NOT NULL DEFAULT 0 CHECK (launch_count >= 0),
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS game_contents_broken ON game_contents(link_status, broken_at) WHERE link_status = 'broken';

CREATE TABLE IF NOT EXISTS game_url_registry (
  canonical_url_hash TEXT PRIMARY KEY,
  post_id TEXT NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_screenshots (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  revision_version INTEGER NOT NULL DEFAULT 1,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 6),
  asset_id TEXT NOT NULL REFERENCES post_attachments(id) ON DELETE CASCADE,
  caption TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (post_id, revision_version, slot)
);

CREATE TABLE IF NOT EXISTS game_facets (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  axis TEXT NOT NULL CHECK (axis IN ('sl', 'gr', 'ge', 'sb', 'us', 'en')),
  value TEXT NOT NULL,
  PRIMARY KEY (post_id, axis, value)
);
CREATE INDEX IF NOT EXISTS game_facets_axis ON game_facets(axis, value, post_id);

CREATE TABLE IF NOT EXISTS game_link_reports (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  link_rev INTEGER NOT NULL,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('dead', 'login_required', 'ads_payment', 'mismatch', 'other')),
  note TEXT NOT NULL DEFAULT '',
  reported_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS game_link_reports_post ON game_link_reports(post_id, link_rev, reporter_id, reported_at DESC);

CREATE TABLE IF NOT EXISTS game_launch_events (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  viewer_hash TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (post_id, viewer_hash, day)
);
CREATE INDEX IF NOT EXISTS game_launch_events_day ON game_launch_events(post_id, day);

CREATE TABLE IF NOT EXISTS idea_games (
  idea_post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  game_post_id TEXT NOT NULL UNIQUE REFERENCES posts(id) ON DELETE CASCADE,
  creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (idea_post_id, game_post_id)
);
CREATE INDEX IF NOT EXISTS idea_games_creator ON idea_games(idea_post_id, creator_id);

CREATE TABLE IF NOT EXISTS studio_features (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 3),
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, slot),
  UNIQUE (user_id, post_id)
);
