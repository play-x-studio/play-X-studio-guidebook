import { postAcceptedAnswer } from '../../../../atlas/server/posts.mjs'

export function onRequest(context) {
  return postAcceptedAnswer(context)
}
