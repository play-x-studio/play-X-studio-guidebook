import { divisionCollections } from '../../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionCollections(context)
}
