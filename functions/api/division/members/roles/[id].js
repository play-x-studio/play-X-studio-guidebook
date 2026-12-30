import { divisionMemberRoleItem } from '../../../../../atlas/server/division-members.mjs'

export function onRequest(context) {
  return divisionMemberRoleItem(context)
}
