import { adminApprovals } from '../../../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminApprovals(context)
}
