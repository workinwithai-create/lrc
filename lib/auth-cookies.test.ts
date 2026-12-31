import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hasDuplicateSession, sessionCookieNames } from './auth-cookies.ts';
import { safeNextPath } from './wwa-auth.ts';

describe('Browser session recovery', () => {
  const project = 'https://identity.example.test';
  const key = 'sb-identity-auth-token';
  it('recognizes a stale host copy even when both sessions are chunked', () => {
    const names = sessionCookieNames(key+'.0=a; '+key+'.1=b; '+key+'.0=c', project);
    assert.equal(hasDuplicateSession(names), true);
    assert.equal(hasDuplicateSession([key, key+'.0']), true);
    assert.equal(hasDuplicateSession([key+'.0', key+'.1']), false);
  });
  it('leaves code verifiers, unrelated app sessions and preferences alone', () => {
    assert.deepEqual(sessionCookieNames(
      'sb-other-auth-token=abc; theme=sun; '+key+'-code-verifier=x; '+key+'.0=a; '+key+'.junk=x', project
    ), [key+'.0']);
    assert.deepEqual(sessionCookieNames(null, project), []);
  });
  it('preserves the requested song and avoids sign-in loops or off-site returns', () => {
    assert.equal(safeNextPath('/editor/song?tab=video'), '/editor/song?tab=video');
    for (const path of ['//other.test','/\\\\other.test','/login','/signup','/auth/wwa-bridge','/a/../login']) {
      assert.equal(safeNextPath(path), '/dashboard');
    }
  });
});
