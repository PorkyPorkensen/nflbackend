const express = require('express');
const router = express.Router();
const db = require('../config/database');
const axios = require('axios');

// GET /api/teams/playoffs/:year - Get season-specific playoff seeds from ESPN
router.get('/playoffs/:year', async (req, res) => {
  const { year } = req.params;
  if (!/^\d{4}$/.test(year)) {
    return res.status(400).json({ success: false, message: 'A valid season year is required' });
  }
  
  try {
    const response = await axios.get('https://site.web.api.espn.com/apis/v2/sports/football/nfl/standings', {
      params: { season: year },
      timeout: 10000
    });
    if (response.data?.season?.year !== Number(year) || !Array.isArray(response.data.children)) {
      throw new Error('ESPN returned invalid standings for the requested season');
    }
    const teams = response.data.children.flatMap(conference =>
      (conference.standings?.entries || []).map(entry => {
        const stat = name => entry.stats?.find(item => item.name === name)?.value;
        return {
          id: Number(entry.team.id),
          name: entry.team.displayName,
          location: entry.team.location,
          abbreviation: entry.team.abbreviation,
          logo: entry.team.logos?.[0]?.href,
          conference: conference.name,
          playoffSeed: stat('playoffSeed'),
          wins: stat('wins'),
          losses: stat('losses'),
          ties: stat('ties'),
          winPercent: stat('winPercent'),
          differential: stat('pointDifferential')
        };
      })
    );
    const getSeeds = conference => teams
      .filter(team => team.conference === conference && Number.isInteger(team.playoffSeed) && team.playoffSeed >= 1 && team.playoffSeed <= 7)
      .sort((a, b) => a.playoffSeed - b.playoffSeed);
    const afcTeams = getSeeds('American Football Conference');
    const nfcTeams = getSeeds('National Football Conference');
    if ([afcTeams, nfcTeams].some(group => group.length !== 7 || new Set(group.map(team => team.playoffSeed)).size !== 7)) {
      throw new Error('ESPN does not have a complete set of playoff seeds for this season');
    }
    const playoffTeams = [...afcTeams, ...nfcTeams];

    res.json({
      success: true,
      year: parseInt(year),
      playoff_teams: playoffTeams,
      afc_teams: afcTeams,
      nfc_teams: nfcTeams,
      total_playoff_teams: playoffTeams.length,
      data_source: 'ESPN standings'
    });
    
  } catch (error) {
    console.error('❌ Error fetching playoff teams:', error);
    res.status(502).json({
      success: false,
      message: 'Failed to fetch playoff teams',
      error: error.message
    });
  }
});

// GET /api/teams - Get all NFL teams from database  
router.get('/', async (req, res) => {
  try {
    const query = `
      SELECT 
        id, name, abbreviation, location, conference, division, playoff_seed, logo_url, primary_color, secondary_color
      FROM nfl_teams
      ORDER BY conference DESC, CASE WHEN playoff_seed IS NULL THEN 999 ELSE playoff_seed END ASC
    `;
    
    const result = await db.query(query);
    const teams = result.rows.map(team => ({
      id: team.id,
      name: team.name,
      location: team.location,
      abbreviation: team.abbreviation,
      logo: team.logo_url,
      conference: team.conference,
      conferenceAbbr: team.conference === 'American Football Conference' ? 'AFC' : 'NFC',
      division: team.division,
      playoffSeed: team.playoff_seed || 0,
      primaryColor: team.primary_color,
      secondaryColor: team.secondary_color
    }));

    res.json({
      success: true,
      teams: teams,
      total_teams: teams.length,
      data_source: 'PostgreSQL Database'
    });
    
  } catch (error) {
    console.error('Error fetching teams:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch teams',
      error: error.message
    });
  }
});

module.exports = router;