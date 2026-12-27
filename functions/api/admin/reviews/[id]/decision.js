import { adminReviews } from '../../../../../atlas/server/admin.mjs'

export function onRequest(context) {
  return adminReviews(context)
}
