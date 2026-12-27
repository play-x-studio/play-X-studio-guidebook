import { adminMembers } from '../../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminMembers(context)
}
