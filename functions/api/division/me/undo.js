import { divisionMeUndo } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return divisionMeUndo(context)
}
