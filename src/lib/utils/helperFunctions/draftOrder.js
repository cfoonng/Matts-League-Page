// Draft order "as it stands", using the same rules as the power rankings:
//   - Playoff teams finish by playoff result: champion, runner-up, 3rd place game winner,
//     3rd place game loser, 5th place game winner, 5th place game loser.
//   - Non-playoff teams finish by regular season MaxPF so far (highest MaxPF = 7th).
//   - Draft order is the reverse: last place picks 1st, the champion picks last.
// Playoff teams/seeds are today's standings (record, then points for). Playoff games that
// have been played use the real winner; the rest go to the team with the higher projected
// MaxPF that week (best possible lineup from Sleeper's projections), higher seed on a tie.

import { bestLineup } from '$lib/PlayerStats/startBenchMath';

const NON_SLOTS = ['BN', 'IR', 'TAXI'];

/** weeks a playoff round covers (rounds are 1-based) */
const roundWeeks = (settings, round, numRounds) => {
    const start = parseInt(settings.playoff_week_start);
    const type = parseInt(settings.playoff_round_type) || 0;   // 0: 1 week/round, 1: 2-week final, 2: 2 weeks/round
    const per = (r) => (type == 2 || (type == 1 && r == numRounds)) ? 2 : 1;
    let week = start;
    for(let r = 1; r < round; r++) week += per(r);
    return Array.from({length: per(round)}, (_, i) => week + i);
};

/**
 * @param {Object} o
 * @param {Object} o.leagueData   Sleeper league object
 * @param {Object} o.rosters      {rosterID: roster} (from getLeagueRosters)
 * @param {Object} o.players      players file (positions + weekly projections wi[week].p)
 * @param {Object[]} o.bracket    Sleeper winners_bracket (may be empty)
 * @param {Object} o.matchups     {week: [matchup rows]} for the regular season weeks played
 * @returns {string[]} roster IDs in draft order (pick 1 first)
 */
export const projectDraftOrder = ({leagueData, rosters, players, bracket, matchups = {}}) => {
    const settings = leagueData.settings;
    const slots = (leagueData.roster_positions || []).filter(s => !NON_SLOTS.includes(s));
    const positionOf = (pid) => players?.[pid]?.pos;
    const lastRegWeek = parseInt(settings.playoff_week_start) - 1;
    const scoredThrough = leagueData.status == 'complete' ? 99 : (parseInt(settings.last_scored_leg) || 0);
    const games = Array.isArray(bracket) ? bracket : [];
    const rosterIDs = Object.keys(rosters).map(String);

    // ---- regular season MaxPF so far (weeks already played) ----
    const maxPF = {};
    for(const rid of rosterIDs) maxPF[rid] = 0;
    for(let week = 1; week <= Math.min(lastRegWeek, scoredThrough); week++) {
        for(const row of matchups[week] || []) {
            const rid = String(row.roster_id);
            if(!(rid in maxPF)) continue;
            const points = {};
            for(const [pid, pts] of Object.entries(row.players_points || {})) points[pid] = Number(pts) || 0;
            maxPF[rid] += bestLineup(points, slots, positionOf).total;
        }
    }

    // ---- projected MaxPF for a playoff week: best lineup from Sleeper's projections ----
    const projCache = {};
    const projectedMaxPF = (rid, week) => {
        const key = `${rid}|${week}`;
        if(key in projCache) return projCache[key];
        const roster = rosters[rid] || {};
        const unavailable = new Set([...(roster.reserve || []), ...(roster.taxi || [])]);
        const points = {};
        for(const pid of roster.players || []) {
            if(!unavailable.has(pid)) points[pid] = Number(players?.[pid]?.wi?.[week]?.p) || 0;
        }
        return projCache[key] = bestLineup(points, slots, positionOf).total;
    };

    // ---- today's standings: record, then points for ----
    const standings = rosterIDs.map(rid => {
        const s = rosters[rid].settings || {};
        return {rid, wins: (s.wins || 0) + (s.ties || 0) / 2, pf: (s.fpts || 0) + (s.fpts_decimal || 0) / 100};
    }).sort((a, b) => b.wins - a.wins || b.pf - a.pf);
    const numPlayoff = Math.min(parseInt(settings.playoff_teams) || 6, standings.length);
    const seedOf = {};
    standings.forEach((t, i) => seedOf[t.rid] = i + 1);
    const playoffTeams = standings.slice(0, numPlayoff).map(t => t.rid);
    const missed = standings.slice(numPlayoff).map(t => t.rid);

    // ---- playoffs: real winner if Sleeper has one, otherwise projected MaxPF ----
    let size = 1;
    while(size < numPlayoff) size *= 2;
    const numRounds = Math.log2(size);
    const reseed = parseInt(settings.playoff_seed_type) == 1;

    const play = (a, b, round, place = null) => {
        const real = games.find(g => g.w != null && g.r == round &&
            [String(g.t1), String(g.t2)].sort().join() == [a, b].sort().join() &&
            (place == null || g.p == place));
        if(real) return String(real.w);
        const weeks = roundWeeks(settings, round, numRounds);
        const pa = weeks.reduce((s, w) => s + projectedMaxPF(a, w), 0);
        const pb = weeks.reduce((s, w) => s + projectedMaxPF(b, w), 0);
        if(pa != pb) return pa > pb ? a : b;
        return seedOf[a] < seedOf[b] ? a : b;
    };

    // standard bracket order, e.g. 8 -> [1,8,4,5,2,7,3,6]; seeds past numPlayoff are byes
    let order = [1];
    while(order.length < size) {
        const n = order.length * 2 + 1;
        order = order.flatMap(s => [s, n - s]);
    }
    let alive = order.map(s => s <= numPlayoff ? playoffTeams[s - 1] : null);
    const finish = [];                 // playoff finish, best first (filled from the bottom up)
    const earlyLosers = {};            // round -> losers before the semifinals
    let semiLosers = [];

    for(let round = 1; round <= numRounds; round++) {
        if(reseed && round > 1) {
            const left = alive.filter(Boolean).sort((a, b) => seedOf[a] - seedOf[b]);
            alive = [];
            for(let i = 0; i < left.length / 2; i++) alive.push(left[i], left[left.length - 1 - i]);
        }
        const next = [];
        for(let i = 0; i < alive.length; i += 2) {
            const [a, b] = [alive[i], alive[i + 1]];
            if(!a || !b) { next.push(a || b); continue; }   // bye
            const w = play(a, b, round);
            const l = w == a ? b : a;
            if(round == numRounds) finish.unshift(w, l);
            else if(round == numRounds - 1) semiLosers.push(l);
            else (earlyLosers[round] = earlyLosers[round] || []).push(l);
            next.push(w);
        }
        alive = next;
    }

    // 3rd place game
    if(semiLosers.length == 2) {
        const w = play(semiLosers[0], semiLosers[1], numRounds, 3);
        finish.push(w, w == semiLosers[0] ? semiLosers[1] : semiLosers[0]);
    } else {
        finish.push(...semiLosers);
    }
    // 5th place game (teams out in the first round), played alongside the semifinals
    for(let round = numRounds - 2; round >= 1; round--) {
        const losers = earlyLosers[round] || [];
        if(losers.length == 2) {
            const w = play(losers[0], losers[1], round + 1, 5);
            finish.push(w, w == losers[0] ? losers[1] : losers[0]);
        } else {
            finish.push(...losers.sort((a, b) => maxPF[b] - maxPF[a]));
        }
    }
    // non-playoff teams: highest MaxPF finishes 7th
    finish.push(...missed.sort((a, b) => maxPF[b] - maxPF[a]));

    return finish.reverse();          // last place picks first
};
