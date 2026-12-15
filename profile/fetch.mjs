import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN: skipping fetch (cards will show sample data).');
  process.exit(0);
}

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors || json));
  return json.data;
}

const login = cfg.username;
const base = await gql(
  `query($login:String!){ user(login:$login){
    createdAt followers{totalCount}
    pullRequests{totalCount} issues{totalCount}
    repositories(ownerAffiliations:OWNER,isFork:false,first:100){
      totalCount
      nodes{ stargazerCount languages(first:10,orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name } } } }
    }
    contributionsCollection{ contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount } } } }
  } }`,
  { login },
);
const u = base.user;

// all-time commits: one aliased query per year since the account was created
const first = new Date(u.createdAt).getUTCFullYear();
const last = new Date().getUTCFullYear();
let q = '';
for (let y = first; y <= last; y++) {
  q += `y${y}: contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){ totalCommitContributions restrictedContributionsCount }\n`;
}
const years = (await gql(`query($login:String!){ user(login:$login){ ${q} } }`, { login })).user;
let commits = 0;
for (const k of Object.keys(years)) commits += years[k].totalCommitContributions + years[k].restrictedContributionsCount;

const stars = u.repositories.nodes.reduce((a, r) => a + r.stargazerCount, 0);
const langs = {};
for (const r of u.repositories.nodes) for (const e of r.languages.edges) langs[e.node.name] = (langs[e.node.name] || 0) + e.size;

const days = u.contributionsCollection.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
const out = {
  fetchedAt: new Date().toISOString(),
  commits,
  prs: u.pullRequests.totalCount,
  issues: u.issues.totalCount,
  stars,
  repos: u.repositories.totalCount,
  followers: u.followers.totalCount,
  total: u.contributionsCollection.contributionCalendar.totalContributions,
  languages: langs,
  days,
};
mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
writeFileSync(new URL('./data/github.json', import.meta.url), JSON.stringify(out));
console.log(`Fetched: ${commits} commits, ${out.prs} PRs, ${out.issues} issues, ${stars} stars, ${out.repos} repos, ${days.length} days.`);
