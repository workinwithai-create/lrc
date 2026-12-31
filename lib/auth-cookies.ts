// Hub login writes a parent-domain session. Older preview sign-ins could also
// leave a host-only copy under the same name. Never log or forward its value.
export function sessionCookieNames(header: string | null, projectUrl: string) {
  const key = 'sb-' + new URL(projectUrl).hostname.split('.')[0] + '-auth-token';
  return (header || '').split(';').map(pair => pair.split('=', 1)[0].trim())
    .filter(name => name === key || (name.startsWith(key + '.') && /^\d+$/.test(name.slice(key.length + 1))));
}

export function hasDuplicateSession(names: string[]) {
  return new Set(names).size < names.length ||
    (names.some(name => name.endsWith('-auth-token')) && names.some(name => name.endsWith('.0')));
}
