import { adminSummary } from '../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminSummary(context)
}
