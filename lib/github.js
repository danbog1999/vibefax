// P300: your open pull requests, through the gh tool you are already signed in to.
import { clean } from './clean.js'

const QUERY = `query {
  mine: search(query: "is:pr is:open author:@me archived:false sort:updated-desc", type: ISSUE, first: 12) {
    nodes { ... on PullRequest { number isDraft reviewDecision repository { name } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } }
  }
  review: search(query: "is:pr is:open review-requested:@me archived:false", type: ISSUE, first: 1) { issueCount }
}`

// Fixed arguments, no shell: nothing from a session ever reaches this command line.
export const ARGS = ['api', 'graphql', '-f', 'query=' + QUERY]

function state(pr) {
  const checks = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state
  if (pr.isDraft) return 'draft'
  if (checks === 'FAILURE' || checks === 'ERROR') return 'failed'
  if (pr.reviewDecision === 'CHANGES_REQUESTED') return 'changes'
  if (checks === 'PENDING' || checks === 'EXPECTED') return 'running'
  return pr.reviewDecision === 'APPROVED' ? 'approved' : 'review'
}

// What gh printed, or null.
export function parsePulls(stdout) {
  let data
  try {
    data = JSON.parse(stdout).data
  } catch {
    return null
  }
  if (!Array.isArray(data?.mine?.nodes) || !Number.isInteger(data?.review?.issueCount)) return null
  return {
    review: data.review.issueCount,
    mine: data.mine.nodes.filter((n) => Number.isInteger(n?.number)).map((n) => ({ repo: clean(n.repository?.name, 60), number: n.number, state: state(n) })),
  }
}

const STATES = ['draft', 'failed', 'changes', 'running', 'approved', 'review']

export function readPulls(raw, now) {
  const mine = (Array.isArray(raw?.mine) ? raw.mine : []).slice(0, 12)
    .filter((p) => Number.isInteger(p?.number) && STATES.includes(p.state)).map((p) => ({ repo: clean(p.repo, 60), number: p.number, state: p.state }))
  return {
    at: Number.isFinite(raw?.at) ? Math.min(raw.at, now) : 0, review: Number.isInteger(raw?.review) ? Math.min(999, Math.max(0, raw.review)) : 0,
    mine, error: ['gh', 'ghAuth', 'ghFail'].includes(raw?.error) ? raw.error : null,
  }
}
