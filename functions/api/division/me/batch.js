import { divisionMeBatch } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return divisionMeBatch(context)
}
