import { divisionBookmarks } from '../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionBookmarks(context)
}
