import { divisionWithdraw } from '../../../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionWithdraw(context)
}
