import { divisionMe } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return divisionMe(context)
}
