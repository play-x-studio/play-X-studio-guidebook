import { divisionGuidebookParts } from '../../../../atlas/server/division-members.mjs'

export function onRequest(context) {
  return divisionGuidebookParts(context)
}
