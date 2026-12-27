import { adminAudit } from '../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminAudit(context)
}
