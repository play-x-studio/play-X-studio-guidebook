import { divisionNotifications } from '../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionNotifications(context)
}
