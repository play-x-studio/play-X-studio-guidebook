import { divisionMeFeatures } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return divisionMeFeatures(context)
}
