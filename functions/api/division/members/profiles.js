import { divisionMemberProfiles } from '../../../../atlas/server/division-members.mjs'

export function onRequest(context) {
  return divisionMemberProfiles(context)
}
