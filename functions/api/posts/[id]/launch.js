import { postGameLaunch } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return postGameLaunch(context)
}
