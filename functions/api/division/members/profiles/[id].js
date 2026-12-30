import { divisionMemberProfileItem } from '../../../../../atlas/server/division-members.mjs'

export function onRequest(context) {
  return divisionMemberProfileItem(context)
}
