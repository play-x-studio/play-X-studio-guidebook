import { divisionGuidebookPartItem } from '../../../../../atlas/server/division-members.mjs'

export function onRequest(context) {
  return divisionGuidebookPartItem(context)
}
