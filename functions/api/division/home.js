import { divisionHome } from '../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionHome(context)
}
