import { handleMembership } from '../../../../atlas/server/membership.mjs'

export function onRequest(context) {
  return handleMembership(context)
}
