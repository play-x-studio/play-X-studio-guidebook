import { divisionMembersDirectory } from '../../../../atlas/server/division-members.mjs'

export function onRequest(context) {
  return divisionMembersDirectory(context)
}
