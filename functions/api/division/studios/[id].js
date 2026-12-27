import { divisionStudio } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return divisionStudio(context)
}
