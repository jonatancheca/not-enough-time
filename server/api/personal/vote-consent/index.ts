import { openPersonalVoteConsent, startPersonalVoteConsent } from '../../../utils/personalVote'

// Keep links and forms from already-open players working after an update.
export default defineEventHandler((event) => {
  if (!event.context.personalOrigin) throw createError({ statusCode: 404 })
  if (event.method === 'GET') return openPersonalVoteConsent(event, getQuery(event).launch)
  if (event.method === 'POST') return startPersonalVoteConsent(event)
  throw createError({ statusCode: 405 })
})
