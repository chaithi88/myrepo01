import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isValidParentDeepLink,
  parseParentDeepLink,
  PARENT_DEEP_LINK_SCHEME,
} from '../src/linking/deepLink';

describe('parseParentDeepLink', () => {
  it('accepts rideguard-parent://today (host-as-route)', () => {
    const r = parseParentDeepLink('rideguard-parent://today');
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.scheme, PARENT_DEEP_LINK_SCHEME);
      assert.equal(r.route, 'today');
    }
  });

  it('accepts rideguard-parent:///signin path form', () => {
    const r = parseParentDeepLink('rideguard-parent:///signin');
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.route, 'signin');
  });

  it('accepts invitation with id', () => {
    const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const r = parseParentDeepLink(`rideguard-parent://invitation/${id}`);
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.route, 'invitation');
      assert.equal(r.invitationId, id);
    }
  });

  it('rejects empty / null', () => {
    assert.equal(parseParentDeepLink('').ok, false);
    assert.equal(parseParentDeepLink(null).ok, false);
    assert.equal(isValidParentDeepLink(undefined), false);
  });

  it('rejects foreign schemes (http/https)', () => {
    const http = parseParentDeepLink('https://evil.example/today');
    assert.equal(http.ok, false);
    if (!http.ok) assert.equal(http.reason, 'foreign_scheme');

    const custom = parseParentDeepLink('otherapp://today');
    assert.equal(custom.ok, false);
    if (!custom.ok) assert.equal(custom.reason, 'foreign_scheme');
  });

  it('rejects foreign hosts on rideguard-parent scheme', () => {
    const r = parseParentDeepLink('rideguard-parent://evil.example/today');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, 'foreign_host');
  });

  it('rejects unknown routes', () => {
    const r = parseParentDeepLink('rideguard-parent://pickup-bay');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, 'unknown_route');
  });

  it('rejects invitation without valid id', () => {
    const missing = parseParentDeepLink('rideguard-parent://invitation');
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.reason, 'invalid_invitation_id');

    const bad = parseParentDeepLink('rideguard-parent://invitation/!!');
    assert.equal(bad.ok, false);
  });

  it('rejects extra path segments on today', () => {
    const r = parseParentDeepLink('rideguard-parent://today/extra');
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, 'malformed_path');
  });
});
