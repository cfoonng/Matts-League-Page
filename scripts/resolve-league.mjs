// Runs before every build (see "build" in package.json).
// Sleeper gives a league a new ID every season. This starts from the ID in
// src/lib/utils/leagueInfo.js and follows the league forward through each renewal: for the next
// season, it looks through the managers' leagues for one whose previous_league_id is the current
// league. The newest ID found is written to src/lib/utils/currentLeague.js, which the site uses.
// If anything goes wrong (Sleeper down, no network), it keeps the ID from leagueInfo.js.
import { readFileSync, writeFileSync } from 'node:fs';

const INFO = 'src/lib/utils/leagueInfo.js';
const OUT = 'src/lib/utils/currentLeague.js';
const API = 'https://api.sleeper.app/v1';

const getJSON = async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if(!res.ok) throw new Error(`${res.status} from ${url}`);
    return res.json();
};

const write = (id) => {
    writeFileSync(OUT,
        '// Made by scripts/resolve-league.mjs at build time: the newest season of the league.\n' +
        `export const resolvedLeagueID = ${id ? `"${id}"` : 'null'};\n`);
};

const main = async () => {
    const info = readFileSync(INFO, 'utf8');
    const base = (info.match(/baseLeagueID\s*=\s*["'](\d+)["']/) || [])[1];
    if(!base) {
        console.log('[league] no baseLeagueID in leagueInfo.js; nothing to do');
        return write(null);
    }
    let id = base;
    try {
        for(let hops = 0; hops < 10; hops++) {
            const league = await getJSON(`${API}/league/${id}`);
            const users = await getJSON(`${API}/league/${id}/users`) || [];
            const nextSeason = Number(league.season) + 1;
            let next = null;
            for(const u of users) {
                const leagues = await getJSON(`${API}/user/${u.user_id}/leagues/nfl/${nextSeason}`) || [];
                next = leagues.find(lg => String(lg.previous_league_id) == String(id));
                if(next) break;
            }
            if(!next) break;
            console.log(`[league] renewed for ${nextSeason}: ${id} -> ${next.league_id}`);
            id = String(next.league_id);
        }
    } catch(err) {
        console.log(`[league] couldn't check for renewals (${err.message}); using ${id}`);
    }
    console.log(`[league] using league ${id}`);
    write(id);
};

main().catch(err => {
    console.log(`[league] ${err.message}; using the ID from leagueInfo.js`);
    write(null);
});
