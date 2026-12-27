import { divisionDrafts } from '../../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionDrafts(context)
}
