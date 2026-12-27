import { postGameLinkReport } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return postGameLinkReport(context)
}
