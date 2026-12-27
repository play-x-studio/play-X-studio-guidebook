import { divisionNotificationPrefs } from '../../../atlas/server/division.mjs'

export function onRequest(context) {
  return divisionNotificationPrefs(context)
}
