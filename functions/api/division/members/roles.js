import { divisionMemberRoles } from '../../../../atlas/server/division-members.mjs'

export function onRequest(context) {
  return divisionMemberRoles(context)
}
