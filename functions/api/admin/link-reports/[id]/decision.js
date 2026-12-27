import { adminLinkReports } from '../../../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminLinkReports(context)
}
