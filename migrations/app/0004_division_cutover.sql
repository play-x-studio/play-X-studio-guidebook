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
INSERT INTO boards(id,name,read_min_rank,write_min_rank,comment_min_rank,sort_order,requires_review,categories_json)
VALUES ('ideas','아이디어 공유',5,10,10,3,0,'[]'),
       ('training','연수 자료',0,10,10,4,1,'["slides","pack","curriculum","review","links"]');

UPDATE posts SET board_id='free',category='tips' WHERE board_id='tips';
UPDATE boards SET is_active=0 WHERE id='tips';
UPDATE posts SET is_legacy=1 WHERE board_id='showcase';
INSERT INTO system_flags(key,value,updated_at)
SELECT 'division_cutover_at',stamp,stamp FROM (SELECT strftime('%Y-%m-%dT%H:%M:%SZ','now') AS stamp);
UPDATE users SET role_id='pending' WHERE role_id='member';
