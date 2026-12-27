-- 기존 5개 분과 탭을 그대로 사용합니다. 통합 전 만든 빈 자료실은 표시하지 않습니다.
UPDATE boards SET is_active=0 WHERE id='studio'
  AND NOT EXISTS(SELECT 1 FROM posts WHERE board_id='studio');
DROP TRIGGER IF EXISTS protect_studio_files;
DROP VIEW IF EXISTS studio_material_files;

-- 등급·계정과 분리합니다. 비공개로 바뀐 글, 심사 중인 첫 제출 및 공개 글의 수정안도 포함합니다.
CREATE VIEW studio_material_files AS
SELECT a.id, a.r2_key
FROM post_attachments a JOIN posts p ON p.id=a.post_id
WHERE p.board_id IN ('ideas','training','showcase','notice','studio')
  AND p.status!='deleted' AND a.status!='deleted'
  AND (
    (a.status='attached' AND (p.status IN ('published','hidden') OR p.review_status='pending'))
    OR EXISTS (
      SELECT 1 FROM post_revisions r, json_each(r.attachment_ids_json) j
      WHERE r.post_id=p.id AND r.review_status IN ('approved','pending') AND j.value=a.id
    )
  );

-- 탈퇴 처리와 자동 정리가 게시된 자료를 물리적으로 삭제하지 못하게 합니다.
-- 운영자나 작성자의 명시적 삭제는 기존 상태 변경 절차를 따릅니다.
CREATE TRIGGER protect_studio_files BEFORE DELETE ON post_attachments
WHEN EXISTS (SELECT 1 FROM studio_material_files WHERE id=OLD.id)
BEGIN
  SELECT RAISE(ABORT,'studio material is still attached');
END;

CREATE TRIGGER protect_division_posts BEFORE DELETE ON posts
WHEN OLD.board_id IN ('ideas','training','showcase','notice','studio')
  AND (OLD.status IN ('published','hidden') OR OLD.review_status='pending')
BEGIN
  SELECT RAISE(ABORT,'division post is still published or under review');
END;
