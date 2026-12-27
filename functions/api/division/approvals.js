import { divisionApprovals } from '../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionApprovals(context)
}
