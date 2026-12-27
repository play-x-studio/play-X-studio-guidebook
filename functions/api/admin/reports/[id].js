import { adminReports } from '../../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminReports(context)
}
