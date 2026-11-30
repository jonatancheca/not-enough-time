import { openPersonalVoteConsent } from '../../../utils/personalVote'

export default defineEventHandler((event) => openPersonalVoteConsent(event, getRouterParam(event, 'launch')))
