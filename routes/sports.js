const express = require('express');
const axios = require('axios');

const router = express.Router();
const sports = {
  nfl: 'football',
  nba: 'basketball',
  nhl: 'hockey',
  mlb: 'baseball'
};
const cache = new Map();
const cacheTtlMs = 5 * 60 * 1000;
const maxCacheEntries = 256;
const maxCacheBytes = 32 * 1024 * 1024;
let cacheBytes = 0;

function deleteCached(key) {
  const entry = cache.get(key);
  if (entry) {
    cacheBytes -= entry.bytes;
    cache.delete(key);
  }
}

async function fetchTeam(req, res, roster) {
  const { league, teamId } = req.params;
  const season = req.query.season;
  if (!Object.prototype.hasOwnProperty.call(sports, league) || !/^[1-9]\d{0,9}$/.test(teamId)) {
    return res.status(400).json({ message: 'Invalid league or team ID' });
  }
  if (season !== undefined && (roster || typeof season !== 'string' || !/^[1-9]\d{3}$/.test(season))) {
    return res.status(400).json({ message: 'Invalid season' });
  }
  if (Object.keys(req.query).some(key => key !== 'season')) {
    return res.status(400).json({ message: 'Unsupported query parameter' });
  }

  const key = `${league}:${teamId}:${roster ? 'roster' : 'details'}:${season || ''}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json(cached.data);
  }
  if (cached) deleteCached(key);

  const url = `https://site.api.espn.com/apis/site/v2/sports/${sports[league]}/${league}/teams/${teamId}${roster ? '/roster' : ''}`;
  try {
    const response = await axios.get(url, {
      params: season ? { season } : undefined,
      timeout: 10000,
      maxRedirects: 0,
      maxContentLength: 8 * 1024 * 1024
    });
    const data = response.data;
    if (!data || typeof data !== 'object' || (roster
      ? !Array.isArray(data.athletes)
      : !data.team || typeof data.team !== 'object' || Array.isArray(data.team))) {
      throw new Error('Invalid ESPN response');
    }
    const bytes = Buffer.byteLength(JSON.stringify(data));
    if (bytes <= maxCacheBytes) {
      deleteCached(key);
      while (cache.size >= maxCacheEntries || cacheBytes + bytes > maxCacheBytes) {
        deleteCached(cache.keys().next().value);
      }
      cache.set(key, { data, bytes, expiresAt: Date.now() + cacheTtlMs });
      cacheBytes += bytes;
    }
    return res.json(data);
  } catch (error) {
    console.error(`ESPN ${roster ? 'roster' : 'team'} request failed for ${league}/${teamId}:`, error.message);
    if (error.response?.status === 404) {
      return res.status(404).json({ message: 'Team or roster not found' });
    }
    return res.status(502).json({ message: 'Unable to retrieve data from ESPN' });
  }
}

router.get('/:league/teams/:teamId', (req, res) => fetchTeam(req, res, false));
router.get('/:league/teams/:teamId/roster', (req, res) => fetchTeam(req, res, true));

module.exports = router;
