import { fail } from '../../atlas/server/auth.mjs'
import { ask } from '../../atlas/server/ask.mjs'

export function onRequest(context) {
  if (!context.data?.guideVerified) return fail(403, 'guide_required', '가이드북을 다시 열어 주십시오.')
  return ask(context)
}
