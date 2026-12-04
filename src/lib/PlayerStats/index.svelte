<script>
    // Player Stats page: player scoring records from the league's own weekly Sleeper data
    // (regular season, every rostered player, league scoring). Nothing needs uploading.
    import Button, { Group, Label } from '@smui/button';
    import DataTable, { Head, Body, Row, Cell } from '@smui/data-table';
    import LinearProgress from '@smui/linear-progress';
    import { getLeagueRecords, getLeagueTeamManagers, getLeagueRosters, getNflState, loadPlayers, waitForAll, leagueID } from '$lib/utils/helper';
    import { renderManagerNames } from '$lib/utils/helperFunctions/universalFunctions';
    import { POSITIONS, allPlayerGames, seasonTotals, filterBy, topN } from './playerStatsMath';
    import { findMoves, summarizeMoves } from './startBenchMath';
    import { loadPlayoffWeeks } from '$lib/RingOfHonor/ringPlayoffs';
    import { JIT_GROUPS, loadAcquisitions, draftLabel, acquisitionLabel, jitRows } from './jitMath';

    const TOP_N = 10;

    let lineupWeeks = $state(null);
    let lineupSlots = $state({});
    let players = $state(null);
    let leagueTeamManagers = $state(null);
    let loadError = $state(null);

    // each section has its own 'allTime' or year choice
    // null = the newest season (the default); 'allTime' or a year once a button is clicked
    let display = $state('allTime');       // Player Records tables
    let moveDisplay = $state('allTime');   // Start/Bench This MF
    let jitDisplay = $state('allTime');    // JIT Tracker (All-Time = most recent season)
    let position = $state('ALL');
    // Player Records: which games count
    const GAME_TYPES = [['combined', 'Combined'], ['regular', 'Regular Season'], ['playoffs', 'Playoffs']];
    let gameType = $state('combined');

    const hasPlayerPoints = (records) =>
        records?.regularSeasonData?.lineupWeeks?.some(w => w.playersPoints);

    $effect(() => {
        waitForAll(getLeagueRecords(false), loadPlayers(null), getLeagueTeamManagers())
            .then(async ([records, playersInfo, managers]) => {
                players = playersInfo.players;
                leagueTeamManagers = managers;
                // older saved records don't have every player's points yet: rebuild them
                if(records.stale || !hasPlayerPoints(records)) {
                    if(hasPlayerPoints(records)) lineupWeeks = records.regularSeasonData.lineupWeeks;
                    records = await getLeagueRecords(true);
                }
                lineupSlots = records.regularSeasonData?.lineupSlots || {};
                lineupWeeks = records.regularSeasonData?.lineupWeeks || [];
            })
            .catch(err => loadError = err?.message || 'Something went wrong');
    });

    // playoff games (winners bracket) for Single Game Performances
    let playoffWeeks = $state([]);
    $effect(() => {
        loadPlayoffWeeks(leagueID)
            .then(entries => playoffWeeks = (entries || []).filter(e => e.playersPoints))
            .catch(() => playoffWeeks = []);
    });

    let games = $derived(lineupWeeks ? allPlayerGames(lineupWeeks) : []);
    let seasons = $derived(seasonTotals(games));
    let years = $derived([...new Set(games.map(g => g.year))].sort((a, b) => b - a));

    const positionOf = (pid) => players?.[pid]?.pos;

    // the newest season until a button is clicked
    $effect(() => {
        if(years.length) {
            if(display === null) display = years[0];
            if(moveDisplay === null) moveDisplay = years[0];
        }
    });

    let playoffGames = $derived(allPlayerGames(playoffWeeks).map(g => ({...g, playoff: true})));
    // Career shows every season too; only the scoring records table changes (career totals)
    let allSeasons = $derived(display == 'allTime' || display == 'career');
    let selectedYear = $derived(allSeasons ? null : display);
    // games picked by the Combined / Regular Season / Playoffs buttons
    let allGames = $derived(gameType == 'regular' ? games : gameType == 'playoffs' ? playoffGames : [...games, ...playoffGames]);
    let pickedSeasons = $derived(gameType == 'regular' ? seasons : seasonTotals(allGames));
    let seasonRows = $derived(topN(filterBy(pickedSeasons, {year: selectedYear, position, positionOf}), TOP_N));
    // Career: starter points per player + manager across every season of the league
    let careerRows = $derived.by(() => {
        if(display != 'career') return [];
        const grouped = {};
        for(const g of filterBy(allGames.filter(g => g.started), {year: null, position, positionOf})) {
            const key = `${g.pid}~${ownerKey(g.rosterID, g.year)}`;
            const c = grouped[key] || (grouped[key] = {pid: g.pid, pts: 0, games: 0, years: new Set(), rosterID: g.rosterID, year: g.year});
            c.pts += g.pts;
            c.games++;
            c.years.add(Number(g.year));
            if(g.year > c.year) { c.year = g.year; c.rosterID = g.rosterID; }   // manager name as of his latest season there
        }
        return topN(Object.values(grouped), TOP_N);
    });
    // '25, '26 or '23-'26 style list of seasons
    const yearSpan = (years) => {
        const ys = [...years].sort((a, b) => a - b);
        const parts = [];
        for(let i = 0; i < ys.length; i++) {
            let j = i;
            while(j + 1 < ys.length && ys[j + 1] == ys[j] + 1) j++;
            const short = (y) => `'${String(y).slice(-2)}`;
            parts.push(i == j ? short(ys[i]) : `${short(ys[i])}-${short(ys[j])}`);
            i = j;
        }
        return parts.join(', ');
    };
    let gameTypeNote = $derived(gameType == 'regular' ? 'Regular season' : gameType == 'playoffs' ? 'Playoffs' : 'Regular season and playoffs');
    let gameRows = $derived(topN(filterBy(allGames.filter(g => g.started), {year: selectedYear, position, positionOf}), TOP_N));
    let benchGameRows = $derived(topN(filterBy(allGames.filter(g => !g.started), {year: selectedYear, position, positionOf}), TOP_N));


    const playerName = (pid) => {
        const p = players?.[pid];
        if(!p) return pid;
        return [p.fn, p.ln].filter(Boolean).join(' ') || pid;
    };

    // manager username(s) for a roster in a given season (current season if year is null)
    const teamName = (rosterID, year = null) => {
        if(!rosterID || !leagueTeamManagers) return 'FA';
        try {
            return renderManagerNames(leagueTeamManagers, rosterID, year);
        } catch(e) {
            return '';
        }
    };

    // the manager he played for that season; null if he was on more than one roster
    // whoever had him most recently that season
    const seasonManager = (row) => teamName(row.rosterIDs[row.rosterIDs.length - 1], row.year);

    // Sleeper headshot (team logo for defenses), same images the Rosters page uses
    const playerPhoto = (pid) => positionOf(pid) == 'DEF'
        ? `background-image: url(https://sleepercdn.com/images/team_logos/nfl/${String(pid).toLowerCase()}.png)`
        : `background-image: url(https://sleepercdn.com/content/nfl/players/thumb/${pid}.jpg), url(https://sleepercdn.com/images/v2/icons/player_default.webp)`;

    // split at the first space, e.g. "Ja'Marr Chase" -> ["Ja'Marr", "Chase"], "Amon-Ra St. Brown" -> ["Amon-Ra", "St. Brown"]
    const splitName = (text) => {
        const i = (text || '').indexOf(' ');
        return i < 0 ? [text, ''] : [text.slice(0, i), text.slice(i + 1)];
    };

    const fmt = (n) => (Math.round(n * 100) / 100).toFixed(2);

    // ---- Start/Bench This MF (season / all-time only, no position filter) ----
    let moves = $derived(lineupWeeks && players ? findMoves(lineupWeeks, lineupSlots, positionOf) : {starts: [], benches: []});
    let moveYear = $derived(moveDisplay == 'allTime' ? null : moveDisplay);
    let startRows = $derived(summarizeMoves(moves.starts, {allTime: moveDisplay == 'allTime', year: moveYear}).slice(0, TOP_N));
    let benchRows = $derived(summarizeMoves(moves.benches, {allTime: moveDisplay == 'allTime', year: moveYear}).slice(0, TOP_N));

    // all-time rows are per manager; season rows are per roster
    const moveManager = (row) => row.managerID
        ? (leagueTeamManagers?.users?.[row.managerID]?.display_name || '')
        : teamName(row.rosterID, row.year);

    // ---- JIT Tracker (season / All-Time = most recent season; no position filter) ----
    let jitGroup = $state(0);           // experience: 0 rookie, 1 2nd year, 2 3rd year
    let acquisitions = $state(null);
    let acqError = $state(false);
    let currentRosters = $state(null);
    let refSeason = $state(null);       // season Sleeper's years of experience refer to

    $effect(() => {
        waitForAll(getLeagueRosters(), getNflState())
            .then(([rosterData, nflState]) => {
                currentRosters = rosterData?.rosters || {};
                refSeason = Number(nflState?.season);
            })
            .catch(() => { currentRosters = {}; });
        loadAcquisitions(leagueID)
            .then(data => acquisitions = data)
            .catch(() => acqError = true);
    });

    let jitSeason = $derived(jitDisplay == 'allTime' ? years[0] : jitDisplay);
    let jitRowsShown = $derived(players && refSeason && jitSeason ? jitRows({
        seasons, games, players,
        season: jitSeason,
        exp: jitGroup,
        refSeason,
        currentRosters,
        isCurrentSeason: jitSeason == years[0],
        limit: TOP_N,
    }) : []);
    const acqText = (fn) => acqError ? '—' : (acquisitions ? fn() : '...');

    // ---- Most Games Missed (from games_missed.json, made by the current-season notebook) ----
    let missedData = $state(null);
    $effect(() => {
        fetch('/data/games_missed.json')
            .then(res => res.ok ? res.json() : null)
            .then(data => missedData = data)
            .catch(() => missedData = null);
    });
    // who owned a roster in a season (so All-Time can add up a player's misses per manager)
    const ownerKey = (rosterID, year) => {
        const managers = leagueTeamManagers?.teamManagersMap?.[year]?.[rosterID]?.managers;
        return managers?.length ? [...managers].sort().join('|') : `roster${rosterID}`;
    };
    let missedRows = $derived.by(() => {
        if(gameType == 'playoffs') return [];   // games missed is regular season only
        let rows = (missedData?.rows || [])
            .filter(r => selectedYear === null || r.year == selectedYear)
            .filter(r => position == 'ALL' || positionOf(r.pid) == position);
        if(allSeasons) {
            // one row per player + manager, all seasons added together
            const grouped = {};
            for(const r of rows) {
                const key = `${r.pid}~${ownerKey(r.rosterID, r.year)}`;
                const g = grouped[key] || (grouped[key] = {pid: r.pid, missed: 0, rosterID: r.rosterID, year: r.year});
                g.missed += r.missed;
                if(r.year > g.year) { g.year = r.year; g.rosterID = r.rosterID; }   // name as of his latest season there
            }
            rows = Object.values(grouped);
        }
        return rows.slice().sort((a, b) => (b.missed - a.missed) || (b.year - a.year)).slice(0, TOP_N);
    });
    let missedTitle = $derived(allSeasons ? 'All-Time Most Games Missed' : `${display} Most Games Missed`);

    // All-Time title follows the Combined / Regular Season / Playoffs buttons
    let seasonKind = $derived(gameType == 'regular' ? 'Regular Season' : gameType == 'playoffs' ? 'Playoffs' : 'Single Season');
    let seasonTitle = $derived(display == 'career' ? `All-Time Career Scoring Records` : display == 'allTime' ? `All-Time ${seasonKind} Scoring Records` : `${display} Season Leaders`);
    let gameTitle = $derived(allSeasons ? 'All-Time Single Game Performances' : `${display} Single Game Performances`);
    let benchTitle = $derived(allSeasons ? 'All-Time Best Bench Performances' : `${display} Best Bench Performances`);
    let posLabel = $derived(position == 'ALL' ? '' : ` (${position})`);
</script>

<style>
    .playerStats {
        margin: 0 auto;
        width: 95%;
        max-width: 1200px;
    }

    h4 {
        text-align: center;
        margin: 2em 0 1em;
    }

    .buttonHolder {
        text-align: center;
        margin: 0 0 0.6em;
    }

    .tables {
        display: flex;
        flex-wrap: wrap;
        gap: 2em;
        justify-content: center;
        margin: 2em auto 4em;
    }

    /* two tables side by side; they only stack on narrow screens */
    .panel {
        flex: 1 1 380px;
        min-width: 0;
        max-width: 600px;
    }

    .tableScroll {
        overflow-x: auto;
    }

    /* two tables stacked in one column */
    .tableScroll + .tableScroll {
        margin-top: 2em;
    }


    :global(.playerTable) {
        width: 100%;
        box-shadow: 0px 3px 3px -2px var(--boxShadowOne), 0px 3px 4px 0px var(--boxShadowTwo), 0px 1px 8px 0px var(--boxShadowThree);
    }

    :global(.playerTable .tableHeader) {
        background-color: var(--headerPrimary);
        text-align: center;
    }


    .subTitle {
        display: block;
        font-style: italic;
        font-size: 0.8em;
        color: var(--g999);
    }

    .section {
        display: contents;
    }

    .jitPanel {
        width: 100%;
        max-width: 1200px;
        margin: 0 auto 4em;
    }

    .playerCell {
        display: flex;
        align-items: center;
    }

    .playerPhoto {
        flex: 0 0 auto;
        width: 36px;
        height: 36px;
        margin-right: 10px;
        border-radius: 50%;
        background-color: var(--fff);
        background-size: cover;
        background-position: center;
        border: 0.25px solid #777;
    }

    .pos {
        font-size: 0.8em;
        color: var(--g999);
        margin-left: 0.4em;
    }

    .message {
        text-align: center;
        color: var(--g999);
        margin: 2em 0;
    }

    .loading {
        width: 85%;
        max-width: 500px;
        margin: 80px auto;
    }

    @media (max-width: 540px) {
        :global(.buttonHolder .selectionButtons) {
            font-size: 0.6em;
            padding: 0 6px;
        }
    }

    /* shrink tables on phones (same steps as the Team Stats tables) */
    @media (max-width: 510px) {
        :global(.playerTable th),
        :global(.playerTable td) {
            font-size: 0.8em;
            padding: 1px 12px;
        }
        .playerPhoto {
            width: 30px;
            height: 30px;
            margin-right: 6px;
        }
    }

    @media (max-width: 460px) {
        :global(.playerTable th),
        :global(.playerTable td) {
            font-size: 0.6em;
            padding: 1px 8px;
        }
        .playerPhoto {
            width: 26px;
            height: 26px;
            margin-right: 6px;
        }
    }

    @media (max-width: 365px) {
        :global(.playerTable th),
        :global(.playerTable td) {
            font-size: 0.5em;
            padding: 1px 5px;
        }
        .playerPhoto {
            width: 22px;
            height: 22px;
            margin-right: 6px;
        }
    }

    @media (max-width: 265px) {
        :global(.playerTable th),
        :global(.playerTable td) {
            font-size: 0.4em;
            padding: 1px 3px;
        }
        .playerPhoto {
            width: 18px;
            height: 18px;
            margin-right: 6px;
        }
    }
</style>

{#snippet yearPicker(current, pick, showAllTime = true, allTimeLabel = 'All-Time', showCareer = false)}
    <div class="buttonHolder">
        <Group variant="outlined">
            {#each years as year}
                <Button class="selectionButtons" onclick={() => pick(year)} variant="{current == year ? 'raised' : 'outlined'}">
                    <Label>{year}</Label>
                </Button>
            {/each}
            {#if showAllTime}
            <Button class="selectionButtons" onclick={() => pick('allTime')} variant="{current == 'allTime' ? 'raised' : 'outlined'}">
                <Label>{allTimeLabel}</Label>
            </Button>
            {/if}
            {#if showCareer}
            <Button class="selectionButtons" onclick={() => pick('career')} variant="{current == 'career' ? 'raised' : 'outlined'}">
                <Label>Career</Label>
            </Button>
            {/if}
        </Group>
    </div>
{/snippet}

<div class="playerStats">
    <h4>Player Records</h4>

    {#if loadError}
        <p class="message">Something went wrong: {loadError}</p>
    {:else if !lineupWeeks || !players}
        <div class="loading">
            <p>Loading player stats...</p>
            <LinearProgress indeterminate />
        </div>
    {:else}
        <!-- All-Time or a single season -->
        {@render yearPicker(display, (v) => display = v, true, 'All-Time', true)}

        <!-- which games count: Combined / Regular Season / Playoffs -->
        <div class="buttonHolder">
            <Group variant="outlined">
                {#each GAME_TYPES as [type, label]}
                    <Button class="selectionButtons" onclick={() => gameType = type} variant="{gameType == type ? 'raised' : 'outlined'}">
                        <Label>{label}</Label>
                    </Button>
                {/each}
            </Group>
        </div>

        <!-- position filter: two rows -->
        {#each [['ALL', 'QB', 'RB', 'WR'], ['TE', 'K', 'DEF']] as posRow}
            <div class="buttonHolder">
                <Group variant="outlined">
                    {#each posRow as pos}
                        <Button class="selectionButtons" onclick={() => position = pos} variant="{position == pos ? 'raised' : 'outlined'}">
                            <Label>{pos}</Label>
                        </Button>
                    {/each}
                </Group>
            </div>
        {/each}

        <div class="tables">
            <!-- left: best seasons (All-Time) or season leaders -->
            <div class="panel">
                <div class="tableScroll">
                {#if display == 'career'}
                <DataTable class="playerTable">
                    <Head>
                        <Row>
                            <Cell class="header tableHeader" colspan=6>
                                {seasonTitle}{posLabel}
                                <span class="subTitle">{gameTypeNote}, starter points for one manager across every season</span>
                            </Cell>
                        </Row>
                        <Row>
                            <Cell class="header"></Cell>
                            <Cell class="header">Player</Cell>
                            <Cell class="header">Manager</Cell>
                            <Cell class="header">Seasons</Cell>
                            <Cell class="header">Starts</Cell>
                            <Cell class="header">Total<br />Points</Cell>
                        </Row>
                    </Head>
                    <Body>
                        {#each careerRows as row, ix}
                            <Row>
                                <Cell>{ix + 1}</Cell>
                                <Cell>
                                    <div class="playerCell">
                                        <div class="playerPhoto" style={playerPhoto(row.pid)}></div>
                                        <span>{splitName(playerName(row.pid))[0]}{#if splitName(playerName(row.pid))[1]}<br />{splitName(playerName(row.pid))[1]}{/if}<span class="pos">{positionOf(row.pid) || ''}</span></span>
                                    </div>
                                </Cell>
                                <Cell>{teamName(row.rosterID, row.year)}</Cell>
                                <Cell>{yearSpan(row.years)}</Cell>
                                <Cell>{row.games}</Cell>
                                <Cell>{fmt(row.pts)}</Cell>
                            </Row>
                        {:else}
                            <Row><Cell colspan=6>No players yet.</Cell></Row>
                        {/each}
                    </Body>
                </DataTable>
                {:else}
                <DataTable class="playerTable">
                    <Head>
                        <Row>
                            <Cell class="header tableHeader" colspan={display == 'allTime' ? 5 : 4}>
                                {seasonTitle}{posLabel}
                                <span class="subTitle">{gameTypeNote}, points scored while on a roster in the league</span>
                            </Cell>
                        </Row>
                        <Row>
                            <Cell class="header"></Cell>
                            <Cell class="header">Player</Cell>
                            <Cell class="header">Manager</Cell>
                            {#if display == 'allTime'}
                                <Cell class="header">Year</Cell>
                            {/if}
                            <Cell class="header">Total<br />Points</Cell>
                        </Row>
                    </Head>
                    <Body>
                        {#each seasonRows as row, ix}
                            <Row>
                                <Cell>{ix + 1}</Cell>
                                <Cell>
                                    <div class="playerCell">
                                        <div class="playerPhoto" style={playerPhoto(row.pid)}></div>
                                        <span>{splitName(playerName(row.pid))[0]}{#if splitName(playerName(row.pid))[1]}<br />{splitName(playerName(row.pid))[1]}{/if}<span class="pos">{positionOf(row.pid) || ''}</span></span>
                                    </div>
                                </Cell>
                                <Cell>
                                    {seasonManager(row)}
                                </Cell>
                                {#if display == 'allTime'}
                                    <Cell>{row.year}</Cell>
                                {/if}
                                <Cell>{fmt(row.pts)}</Cell>
                            </Row>
                        {:else}
                            <Row><Cell colspan={display == 'allTime' ? 5 : 4}>No players yet.</Cell></Row>
                        {/each}
                    </Body>
                </DataTable>
                {/if}
                </div>

                <!-- below: most games missed (a season, or All-Time per player + manager) -->
                <div class="tableScroll stacked">
                <DataTable class="playerTable">
                    <Head>
                        <Row>
                            <Cell class="header tableHeader" colspan=4>
                                {missedTitle}{posLabel}
                                <span class="subTitle">Regular season games missed due to injury</span>
                            </Cell>
                        </Row>
                        <Row>
                            <Cell class="header"></Cell>
                            <Cell class="header">Player</Cell>
                            <Cell class="header">Manager</Cell>
                            <Cell class="header">Games<br />Missed</Cell>
                        </Row>
                    </Head>
                    <Body>
                        {#each missedRows as row, ix}
                            <Row>
                                <Cell>{ix + 1}</Cell>
                                <Cell>
                                    <div class="playerCell">
                                        <div class="playerPhoto" style={playerPhoto(row.pid)}></div>
                                        <span>{splitName(playerName(row.pid))[0]}{#if splitName(playerName(row.pid))[1]}<br />{splitName(playerName(row.pid))[1]}{/if}<span class="pos">{positionOf(row.pid) || ''}</span></span>
                                    </div>
                                </Cell>
                                <Cell>{teamName(row.rosterID, row.year)}</Cell>
                                <Cell>{row.missed}</Cell>
                            </Row>
                        {:else}
                            <Row><Cell colspan=4>{gameType == 'playoffs' ? 'Games missed only covers the regular season.' : missedData ? 'No missed games.' : 'Upload games_missed.json to static/data/ to fill this in.'}</Cell></Row>
                        {/each}
                    </Body>
                </DataTable>
                </div>
            </div>

            <!-- right: best single games (starts), then best bench games -->
            <div class="panel">
                {#each [[gameTitle, gameRows, `${gameTypeNote}, starters only`], [benchTitle, benchGameRows, `${gameTypeNote}, points left on the bench`]] as [title, rows, note]}
                <div class="tableScroll stacked">
                <DataTable class="playerTable">
                    <Head>
                        <Row>
                            <Cell class="header tableHeader" colspan=5>
                                {title}{posLabel}
                                <span class="subTitle">{note}</span>
                            </Cell>
                        </Row>
                        <Row>
                            <Cell class="header"></Cell>
                            <Cell class="header">Player</Cell>
                            <Cell class="header">Manager</Cell>
                            <Cell class="header">Year &amp;<br />Week</Cell>
                            <Cell class="header">Points</Cell>
                        </Row>
                    </Head>
                    <Body>
                        {#each rows as row, ix}
                            <Row>
                                <Cell>{ix + 1}</Cell>
                                <Cell>
                                    <div class="playerCell">
                                        <div class="playerPhoto" style={playerPhoto(row.pid)}></div>
                                        <span>{splitName(playerName(row.pid))[0]}{#if splitName(playerName(row.pid))[1]}<br />{splitName(playerName(row.pid))[1]}{/if}<span class="pos">{positionOf(row.pid) || ''}</span></span>
                                    </div>
                                </Cell>
                                <Cell>{teamName(row.rosterID, row.year)}</Cell>
                                <Cell>{row.year} Wk {row.week}</Cell>
                                <Cell>{fmt(row.pts)}</Cell>
                            </Row>
                        {:else}
                            <Row><Cell colspan=5>No games yet.</Cell></Row>
                        {/each}
                    </Body>
                </DataTable>
                </div>
                {/each}
            </div>
        </div>

        <!-- each section after the first gets its own blue box color -->
        <div class="section" style="--headerPrimary: var(--sectionTwo)">
        <h4>Start/Bench This MF</h4>
        {@render yearPicker(moveDisplay, (v) => moveDisplay = v, true, 'Career')}

        <div class="tables">
            {#each [['Start this MF', startRows, 'Games Benched', 'Bench players who frequently outscore starters'], ['Bench this MF', benchRows, 'Games Started', 'Starters who are frequently outscored by bench players']] as [title, moveRows, gamesLabel, note]}
                <div class="panel">
                    <div class="tableScroll">
                    <DataTable class="playerTable">
                        <Head>
                            <Row>
                                <Cell class="header tableHeader" colspan=6>
                                    {title} ({moveDisplay == 'allTime' ? 'Career' : moveDisplay})
                                    <span class="subTitle">{note}</span>
                                </Cell>
                            </Row>
                            <Row>
                                <Cell class="header"></Cell>
                                <Cell class="header">Player</Cell>
                                <Cell class="header">Manager</Cell>
                                <Cell class="header">Pts<br />Missed</Cell>
                                <Cell class="header">PPG<br />Missed</Cell>
                                <Cell class="header">{splitName(gamesLabel)[0]}<br />{splitName(gamesLabel)[1]}</Cell>
                            </Row>
                        </Head>
                        <Body>
                            {#each moveRows as row, ix}
                                <Row>
                                    <Cell>{ix + 1}</Cell>
                                    <Cell>
                                    <div class="playerCell">
                                        <div class="playerPhoto" style={playerPhoto(row.pid)}></div>
                                        <span>{splitName(playerName(row.pid))[0]}{#if splitName(playerName(row.pid))[1]}<br />{splitName(playerName(row.pid))[1]}{/if}<span class="pos">{positionOf(row.pid) || ''}</span></span>
                                    </div>
                                </Cell>
                                    <Cell>{moveManager(row)}</Cell>
                                    <Cell>{fmt(row.ptsMissed)}</Cell>
                                    <Cell>{fmt(row.ppgMissed)}</Cell>
                                    <Cell>{row.games}</Cell>
                                </Row>
                            {:else}
                                <Row><Cell colspan=6>None yet.</Cell></Row>
                            {/each}
                        </Body>
                    </DataTable>
                    </div>
                </div>
            {/each}
        </div>

        </div>

        <div class="section" style="--headerPrimary: var(--sectionThree)">
        <h4>JIT Tracker</h4>
        {@render yearPicker(jitDisplay == 'allTime' ? years[0] : jitDisplay, (v) => jitDisplay = v, false)}

        <div class="buttonHolder">
            <Group variant="outlined">
                {#each JIT_GROUPS as group}
                    <Button class="selectionButtons" onclick={() => jitGroup = group.exp} variant="{jitGroup == group.exp ? 'raised' : 'outlined'}">
                        <Label>{group.label}</Label>
                    </Button>
                {/each}
            </Group>
        </div>

        <div class="jitPanel">
            <div class="tableScroll">
            <DataTable class="playerTable">
                <Head>
                    <Row>
                        <Cell class="header tableHeader" colspan=8>
                            {JIT_GROUPS[jitGroup].label} Leaders ({jitSeason})
                        </Cell>
                    </Row>
                    <Row>
                        <Cell class="header"></Cell>
                        <Cell class="header">Player</Cell>
                        <Cell class="header">Team</Cell>
                        <Cell class="header">Total Season<br />Points</Cell>
                        <Cell class="header">Position<br />Rank</Cell>
                        <Cell class="header">Overall<br />Rank</Cell>
                        <Cell class="header">Draft</Cell>
                        <Cell class="header">Acquisition</Cell>
                    </Row>
                </Head>
                <Body>
                    {#each jitRowsShown as row, ix}
                        <Row>
                            <Cell>{ix + 1}</Cell>
                            <Cell>
                                <div class="playerCell">
                                    <div class="playerPhoto" style={playerPhoto(row.pid)}></div>
                                    <span>{splitName(playerName(row.pid))[0]}{#if splitName(playerName(row.pid))[1]}<br />{splitName(playerName(row.pid))[1]}{/if}<span class="pos">{positionOf(row.pid) || ''}</span></span>
                                </div>
                            </Cell>
                            <Cell>{teamName(row.rosterID, row.year)}</Cell>
                            <Cell>{fmt(row.pts)}</Cell>
                            <Cell>{row.posRank}</Cell>
                            <Cell>{row.overallRank}</Cell>
                            <Cell>{acqText(() => draftLabel(row.pid, row.year, acquisitions))}</Cell>
                            <Cell>{acqText(() => acquisitionLabel(row.pid, row.rosterID, row.year, acquisitions))}</Cell>
                        </Row>
                    {:else}
                        <Row><Cell colspan=8>{refSeason ? 'No players yet.' : 'Loading...'}</Cell></Row>
                    {/each}
                </Body>
            </DataTable>
            </div>
        </div>
        </div>
    {/if}
</div>
