const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const axios = require('axios');
const sportsRouter = require('./sports');

test('proxies and caches season-specific team details and rosters', async (t) => {
  const app = express();
  app.use('/api/sports', sportsRouter);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/sports`;
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const mock = t.mock.method(axios, 'get', async url => ({
    data: url.endsWith('/roster') ? { athletes: [{ id: '1' }] } : { team: { id: '42' } }
  }));

  const first = await fetch(`${base}/nfl/teams/42?season=2026`);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { team: { id: '42' } });
  assert.equal(mock.mock.calls[0].arguments[0], 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/42');
  assert.deepEqual(mock.mock.calls[0].arguments[1].params, { season: '2026' });
  assert.equal(mock.mock.calls[0].arguments[1].maxRedirects, 0);

  await fetch(`${base}/nfl/teams/42?season=2026`);
  assert.equal(mock.mock.callCount(), 1);
  now += 5 * 60 * 1000 + 1;
  await fetch(`${base}/nfl/teams/42?season=2026`);
  assert.equal(mock.mock.callCount(), 2);
  await fetch(`${base}/nfl/teams/42?season=2025`);
  assert.equal(mock.mock.callCount(), 3);

  const roster = await fetch(`${base}/nba/teams/42/roster`);
  assert.deepEqual(await roster.json(), { athletes: [{ id: '1' }] });
  assert.equal(mock.mock.calls[3].arguments[0], 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/42/roster');
});

test('rejects invalid requests and does not cache upstream failures', async (t) => {
  const app = express();
  app.use('/api/sports', sportsRouter);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/sports`;
  let upstream = { data: {} };
  const mock = t.mock.method(axios, 'get', async () => {
    if (upstream instanceof Error) throw upstream;
    return upstream;
  });

  for (const path of ['/golf/teams/1', '/nfl/teams/abc', '/nfl/teams/1?season=2026&season=2025', '/nfl/teams/1?season=abc', '/nfl/teams/1?url=example', '/nfl/teams/1/roster?season=2026']) {
    assert.equal((await fetch(base + path)).status, 400, path);
  }
  assert.equal(mock.mock.callCount(), 0);

  assert.equal((await fetch(`${base}/mlb/teams/43`)).status, 502);
  upstream = { data: { team: { id: '43' } } };
  assert.equal((await fetch(`${base}/mlb/teams/43`)).status, 200);
  assert.equal(mock.mock.callCount(), 2);

  const notFound = new Error('not found');
  notFound.response = { status: 404 };
  upstream = notFound;
  assert.equal((await fetch(`${base}/nhl/teams/44`)).status, 404);
  upstream = new Error('timeout');
  assert.equal((await fetch(`${base}/nhl/teams/44`)).status, 502);
});
