// 예약 실행 전용입니다. 외부 HTTP 요청으로 데이터를 정리할 수 없습니다.
import { purgeRemovedMedia, sweepExpired, isoAt } from './auth.mjs'

export default {
  async scheduled(controller, env) {
    const now = controller.scheduledTime
    const db = env.APP_DB
    await sweepExpired(db,now)
    // 반려는 재신청 여부와 관계없이 14일, 그 외 회원 조작 기록은 1년 보관합니다.
    // 과거 게시판 운영 로그 등 별도 기능의 기록에는 손대지 않습니다.
    const day = 86_400_000
    const results = await db.batch([
      db.prepare(`DELETE FROM admin_audit_logs WHERE id IN (SELECT id FROM admin_audit_logs
        WHERE target_type='user' AND action='reject' AND created_at<=?1 ORDER BY created_at LIMIT 128)`)
        .bind(isoAt(now-14*day)),
      db.prepare(`DELETE FROM admin_audit_logs WHERE id IN (SELECT id FROM admin_audit_logs
        WHERE target_type='user' AND action IN ('approve','suspend','restore','grade','bind_master')
        AND created_at<=?1 ORDER BY created_at LIMIT 128)`).bind(isoAt(now-365*day))
    ])
    await purgeRemovedMedia(env)
    const pending = await db.prepare('SELECT count(*) AS n FROM media_removals WHERE attempts>=?1').bind(3).first()
    console.log(JSON.stringify({expiredAudit:results.reduce((sum,r)=>sum+(r.meta?.changes||0),0),mediaRetries:pending.n}))
    if (pending.n) throw new Error('탈퇴 첨부파일 정리 재시도 확인 필요')
  }
}
