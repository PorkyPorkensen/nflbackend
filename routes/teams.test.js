const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const axios = require('axios');
const teamsRouter = require('./teams');

function standings(year) {
  return {
    season: { year },
    children: ['American Football Conference', 'National Football Conference'].map((name, conference) => ({
      name,
      standings: {
        entries: Array.from({ length: 8 }, (_, index) => ({
          team: { id: String(conference * 10 + index + 1), displayName: `Team ${index}`, logos: [] },
          stats: [{ name: 'playoffSeed', value: 8 - index }]
        }))
      }
    }))
  };
}

test('playoff teams use requested ESPN season and reject unavailable seeds', async (t) => {
  const app = express();
  app.use('/api/teams', teamsRouter);
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/teams/playoffs`;
  let responseData = standings(2026);
  const mock = t.mock.method(axios, 'get', async () => ({ data: responseData }));

  const response = await fetch(`${base}/2026`);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(mock.mock.calls[0].arguments[1].params.season, '2026');
  assert.deepEqual(data.afc_teams.map(team => team.playoffSeed), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(data.total_playoff_teams, 14);
  assert.equal(data.data_source, 'ESPN standings');

  responseData = standings(2025);
  assert.equal((await fetch(`${base}/2026`)).status, 502);
  responseData = standings(2026);
  responseData.children[0].standings.entries[0].stats[0].value = 1;
  assert.equal((await fetch(`${base}/2026`)).status, 502);
  assert.equal((await fetch(`${base}/invalid`)).status, 400);
});
