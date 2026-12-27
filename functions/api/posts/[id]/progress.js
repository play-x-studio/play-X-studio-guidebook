import { postTrainingProgress } from '../../../../atlas/server/division-content.mjs'

export function onRequest(context) {
  return postTrainingProgress(context)
}
