export type RobotsRules = { disallow: RegExp[] };

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}${anchored ? '$' : ''}`);
}

/** Reads the `User-agent: *` group only; other groups are ignored. */
export function parseRobots(text: string): RobotsRules {
  const disallow: RegExp[] = [];
  let agents: string[] = [];
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      agents = lastWasAgent ? [...agents, value.toLowerCase()] : [value.toLowerCase()];
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (field === 'disallow' && agents.includes('*') && value) {
      disallow.push(patternToRegExp(value));
    }
  }
  return { disallow };
}

export function isAllowed(rules: RobotsRules, pathAndQuery: string): boolean {
  return !rules.disallow.some((re) => re.test(pathAndQuery));
}
