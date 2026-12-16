// Leagues with Sleeper's "game against the league median" setting: every regular season week
// each team also gets a W/L/T against that week's median score (the top half of scores win).
// Sleeper's own records lump both games together; these helpers split them into
// head-to-head and vs-median, worked out from the weekly matchups.

import { leagueID } from '$lib/utils/leagueInfo';
import { getLeagueData } from './leagueData';

/** true if the league (that season) plays a game against the median */
export const hasMedianGame = (leagueData) => Number(leagueData?.settings?.league_average_match) == 1;

/** median of a list of numbers (average of the middle two for an even count) */
export const medianOf = (values) => {
    const v = values.filter(x => x != null && !isNaN(x)).map(Number).sort((a, b) => a - b);
    if(!v.length) return null;
    const mid = Math.floor(v.length / 2);
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

/** 'W' / 'L' / 'T' for a score against a median */
export const vsMedian = (points, median) => points > median ? 'W' : points < median ? 'L' : 'T';

const blank = () => ({w: 0, l: 0, t: 0});
const add = (rec, result) => { rec[result == 'W' ? 'w' : result == 'L' ? 'l' : 't']++; };

const cache = {};

/**
 * Head-to-head and vs-median records for every roster, from the regular season weeks played.
 * Returns null if the league doesn't play a median game.
 * @returns {Promise<null | {[rosterID]: {h2h: {w,l,t}, median: {w,l,t}}}>}
 */
export const getMedianRecords = async (queryLeagueID = leagueID) => {
    if(cache[queryLeagueID]) return cache[queryLeagueID];
    const promise = (async () => {
        const leagueData = await getLeagueData(queryLeagueID);
        if(!hasMedianGame(leagueData)) return null;
        const lastRegWeek = parseInt(leagueData.settings.playoff_week_start) - 1;
        const played = leagueData.status == 'complete' || leagueData.status == 'post_season'
            ? lastRegWeek
            : Math.min(lastRegWeek, parseInt(leagueData.settings.last_scored_leg) || 0);

        const weeks = await Promise.all(Array.from({length: played}, (_, i) =>
            fetch(`https://api.sleeper.app/v1/league/${queryLeagueID}/matchups/${i + 1}`, {compress: true})
                .then(res => res.json()).catch(() => [])));

        const records = {};
        const recordOf = (rid) => records[rid] || (records[rid] = {h2h: blank(), median: blank()});
        for(const week of weeks) {
            if(!Array.isArray(week) || !week.length) continue;
            const pointsOf = (m) => Number(m.custom_points ?? m.points) || 0;
            const median = medianOf(week.map(pointsOf));
            const games = {};
            for(const m of week) {
                add(recordOf(m.roster_id).median, vsMedian(pointsOf(m), median));
                if(m.matchup_id != null) (games[m.matchup_id] = games[m.matchup_id] || []).push(m);
            }
            for(const pair of Object.values(games)) {
                if(pair.length != 2) continue;
                const [a, b] = pair;
                const pa = pointsOf(a), pb = pointsOf(b);
                add(recordOf(a.roster_id).h2h, pa > pb ? 'W' : pa < pb ? 'L' : 'T');
                add(recordOf(b.roster_id).h2h, pb > pa ? 'W' : pb < pa ? 'L' : 'T');
            }
        }
        return records;
    })();
    cache[queryLeagueID] = promise;
    promise.catch(() => { delete cache[queryLeagueID]; });
    return promise;
};

const fmt = (r) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;

/**
 * Record text for one team: "9-4 (8-5 med)" in a median league, plain "9-4" otherwise.
 * @param {Object} settings  the roster's Sleeper settings (used when there's no median game)
 * @param {Object|null} split  that roster's entry from getMedianRecords (or null)
 */
export const recordText = (settings, split) => {
    if(split) return `${fmt(split.h2h)} (${fmt(split.median)} med)`;
    if(!settings) return '';
    return fmt({w: settings.wins || 0, l: settings.losses || 0, t: settings.ties || 0});
};
