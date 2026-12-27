import { fail } from '../../atlas/server/auth.mjs'
import { find } from '../../atlas/server/find.mjs'

export function onRequest(context) {
  if (!context.data?.guideVerified) return fail(403, 'guide_required', '가이드북을 다시 열어 주십시오.')
  return find(context)
}
