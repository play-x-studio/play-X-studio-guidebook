import { divisionSearch } from '../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionSearch(context)
}
