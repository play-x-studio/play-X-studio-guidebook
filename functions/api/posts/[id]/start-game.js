import { postStartGame } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return postStartGame(context)
}
