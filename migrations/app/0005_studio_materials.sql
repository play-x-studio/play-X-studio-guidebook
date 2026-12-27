-- 분과 자료실은 분과원 이상만 열람·작성합니다. 개인 게시판의 보관 범위는 바꾸지 않습니다.
INSERT INTO boards(id, name, description, read_min_rank, write_min_rank, sort_order)
VALUES ('studio', '분과 자료실', '분과에서 만든 콘텐츠와 아이디어를 공유합니다. 게시한 자료와 첨부파일은 기한 없이 보관합니다.', 20, 20, 5);

-- 소속은 작성자의 현재 등급과 무관합니다. 숨긴 자료도 보존하며 임시 글과 삭제한 자료는 제외합니다.
CREATE VIEW studio_material_files AS
SELECT a.id, a.r2_key
FROM post_attachments a JOIN posts p ON p.id=a.post_id
WHERE p.board_id='studio' AND p.status IN ('published','hidden') AND a.status='attached';

-- 탈퇴 또는 정리 코드가 회귀하더라도 게시된 자료의 첨부 연결을 일괄 삭제할 수 없습니다.
CREATE TRIGGER protect_studio_files BEFORE DELETE ON post_attachments
WHEN EXISTS (SELECT 1 FROM studio_material_files WHERE id=OLD.id)
BEGIN
  SELECT RAISE(ABORT,'studio material is still attached');
END;
