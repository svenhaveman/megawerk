import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appFor, freeName, isAppStart, isMeeting, isSignedOut, opensOutside, serverAddress } from '../src/routes.js';

const server = 'https://work.example.com';

test('a page belongs to its app', () => {
    assert.equal(appFor(`${server}/mail?thread=1`, server), 'mail');
    assert.equal(appFor(`${server}/docs/01abc`, server), 'docs');
    assert.equal(appFor(`${server}/admin/users`, server), 'settings');
    assert.equal(appFor(`${server}/login`, server), null);
    assert.equal(appFor(`${server}/mailing`, server), null);
    assert.equal(appFor('https://work.example.com.evil.test/mail', server), null);
    assert.equal(appFor('http://work.example.com/mail', server), null);
});

test('signed out: the home page and the sign-in page, on this server only', () => {
    assert.ok(isSignedOut(`${server}/`, server));
    assert.ok(isSignedOut(`${server}/login`, server));
    assert.ok(!isSignedOut(`${server}/two-factor-challenge`, server));
    assert.ok(!isSignedOut('https://sso.example.net/login', server));
});

test('only an app’s own start page needs no loading', () => {
    assert.ok(isAppStart(`${server}/calendar`));
    assert.ok(!isAppStart(`${server}/calendar?date=2026-12-24`));
    assert.ok(!isAppStart(`${server}/docs/01abc`));
});

test('meetings', () => {
    assert.ok(isMeeting(`${server}/meet/abc-defg-hij`));
    assert.ok(!isMeeting(`${server}/meet`));
});

test('only web, mail and phone links leave the app', () => {
    assert.ok(opensOutside('https://example.com'));
    assert.ok(opensOutside('mailto:ada@example.com'));
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'ms-word:ofe|u|x', 'nonsense']) assert.ok(!opensOutside(url), url);
});

test('a server’s address', () => {
    assert.equal(serverAddress(' Work.Example.com '), 'https://work.example.com');
    assert.equal(serverAddress('https://work.example.com/drive?x=1'), 'https://work.example.com');
    assert.equal(serverAddress('http://127.0.0.1:8002'), 'http://127.0.0.1:8002');
    for (const typed of ['', 'http://work.example.com', 'https://ada:secret@work.example.com', 'ftp://work.example.com', 'https://']) {
        assert.throws(() => serverAddress(typed), Error, typed);
    }
});

test('downloads never replace a file', () => {
    const taken = new Set(['Report.pdf', 'Report (1).pdf', '.env']);
    assert.equal(
        freeName('Report.pdf', (name) => taken.has(name)),
        'Report (2).pdf',
    );
    assert.equal(
        freeName('.env', (name) => taken.has(name)),
        '.env (1)',
    );
    assert.equal(
        freeName('New.txt', (name) => taken.has(name)),
        'New.txt',
    );
});
