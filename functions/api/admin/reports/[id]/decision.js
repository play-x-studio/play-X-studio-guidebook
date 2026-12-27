import { adminReportDecision } from '../../../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminReportDecision(context)
}
