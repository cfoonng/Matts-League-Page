<script>
    // Home page Power Rankings: week N = going into week N's games. Everything comes from
    // static/data/power_rankings.json, made by the Sleeper Website Updater notebook (power score,
    // over/under adjustment and the playoff / draft order ranking). If the current week hasn't
    // been uploaded yet, the newest uploaded week is shown.
    import Button, { Group, Label } from '@smui/button';
    import DataTable, { Head, Body, Row, Cell } from '@smui/data-table';
    import LinearProgress from '@smui/linear-progress';
    import { getLeagueRosters, getLeagueTeamManagers, getLeagueData, getNflState, waitForAll } from '$lib/utils/helper';
    import { getMedianRecords, recordText } from '$lib/utils/helperFunctions/medianRecords';
    import { gotoManager } from '$lib/utils/helperFunctions/universalFunctions';
    import PowerChart from './PowerChart.svelte';

    const VIEWS = [['rank', 'Power Rank'], ['score', 'Power Score']];

    let view = $state('rank');          // Power Rank / Power Score (the Week 1 column follows it)
    let powerData = $state(null);       // power_rankings.json (null if it isn't uploaded)
    // the league's playoff weeks come from the JSON (the notebook reads them from Sleeper)
    let SCORE_WEEKS = $derived(powerData?.scoreWeeks?.length ? powerData.scoreWeeks : [15, 16, 17]);
    let FINAL_WEEK = $derived(SCORE_WEEKS[SCORE_WEEKS.length - 1] + 1);   // "Final" entry once the championship is over
    let rostersData = $state(null);
    let leagueTeamManagers = $state(null);
    let leagueData = $state(null);
    let nflState = $state(null);
    let loadError = $state(false);
    let medianRecords = $state(null);   // head-to-head / vs median split (median leagues only)

    $effect(() => {
        waitForAll(
            fetch('/data/power_rankings.json', { cache: 'no-cache' })
                .then(res => res.ok ? res.json() : null)
                .catch(() => null),
            getLeagueRosters(),
            getLeagueTeamManagers(),
            getLeagueData(),
            getNflState(),
        )
            .then(([power, rosters, managers, league, state]) => {
                powerData = power;
                rostersData = rosters;
                leagueTeamManagers = managers;
                leagueData = league;
                nflState = state;
            })
            .catch(() => loadError = true);
        // game against the median: records shown as "9-4 (8-5 med)"
        getMedianRecords().then(r => medianRecords = r).catch(() => {});
    });

    // the week being ranked right now (going into that week's games): 1 before the season,
    // 17 at the latest, Final once the season is over
    let currentWeek = $derived.by(() => {
        if(!nflState || !leagueData) return null;
        if(leagueData.status == 'complete') return FINAL_WEEK;
        if(nflState.season_type == 'regular') return Math.min(Math.max(Number(nflState.week) || 1, 1), SCORE_WEEKS[SCORE_WEEKS.length - 1]);
        if(nflState.season_type == 'post') return SCORE_WEEKS[SCORE_WEEKS.length - 1];
        return 1;
    });

    // weeks from the JSON (only if it's for this season)
    let weeks = $derived(powerData && leagueData && Number(powerData.season) == Number(leagueData.season)
        ? (powerData.weeks || []).slice().sort((a, b) => a.week - b.week)
        : []);
    // this week's entry, or the newest one uploaded if this week isn't there yet
    let current = $derived.by(() => {
        if(currentWeek === null || !weeks.length) return null;
        return weeks.find(w => w.week == currentWeek)
            || [...weeks].reverse().find(w => w.week < currentWeek)
            || weeks[weeks.length - 1];
    });
    // the most recent JSON week before this one (for the arrows), and week 1
    let previous = $derived(current ? [...weeks].reverse().find(w => w.week < current.week) || null : null);
    let firstWeek = $derived(weeks.find(w => w.week == 1) || (current?.week == 1 ? current : null));

    const byRoster = (entry) => Object.fromEntries((entry?.teams || []).map(t => [t.rosterID, t]));
    let previousByRoster = $derived(byRoster(previous));
    let firstWeekByRoster = $derived(byRoster(firstWeek));

    let rows = $derived((current?.teams || []).slice().sort((a, b) => a.rank - b.rank).map(t => ({
        ...t,
        // spots moved since the last ranking (positive = moved up); none in week 1
        change: current.week > 1 && previousByRoster[t.rosterID] ? previousByRoster[t.rosterID].rank - t.rank : null,
        pre: firstWeekByRoster[t.rosterID] || null,
    })));

    // live record from Sleeper
    const recordFor = (row) => {
        const s = rostersData?.rosters?.[row.rosterID]?.settings;
        return s ? recordText(s, medianRecords?.[row.rosterID]) : '';
    };

    const userFor = (row) => leagueTeamManagers?.users?.[row.managerID];
    const nameFor = (row) => userFor(row)?.display_name || row.team || '';
    const avatarFor = (row) => {
        const user = userFor(row);
        return user?.avatar ? `https://sleepercdn.com/avatars/thumbs/${user.avatar}` : null;
    };
    const goto = (row) => gotoManager({leagueTeamManagers, managerID: row.managerID, rosterID: row.rosterID});

    const fmt = (n) => (n == null ? '–' : Number(n).toFixed(2));

    let chartWeeks = $derived(weeks);
</script>

<style>
    .powerRank {
        width: 100%;
        max-width: 1200px;
        margin: 2em auto;
    }

    /* table and graph side by side (stacked on narrow screens) */
    .powerRow {
        display: flex;
        flex-wrap: wrap;
        gap: 2em;
        justify-content: center;
        align-items: flex-start;
    }

    .tablePanel {
        flex: 0 1 560px;
        min-width: 0;
    }

    .chartPanel {
        flex: 1 1 480px;
        min-width: 0;
        max-width: 640px;
        box-shadow: 0px 3px 3px -2px var(--boxShadowOne), 0px 3px 4px 0px var(--boxShadowTwo), 0px 1px 8px 0px var(--boxShadowThree);
        border-radius: 4px;
        overflow: hidden;
    }

    .chartHeader {
        background-color: var(--headerPrimary);
        text-align: center;
        padding: 10px 8px;
        font-weight: 500;
    }

    .chartBody {
        padding: 6px 8px 8px;
    }

    .buttonHolder {
        text-align: center;
        margin: 0 0 1.2em;
    }

    .tableScroll {
        overflow-x: auto;
    }

    :global(.powerTable) {
        width: 100%;
        box-shadow: 0px 3px 3px -2px var(--boxShadowOne), 0px 3px 4px 0px var(--boxShadowTwo), 0px 1px 8px 0px var(--boxShadowThree);
    }

    :global(.powerTable .powerHeader) {
        background-color: var(--headerPrimary);
        text-align: center;
    }

    :global(.powerTable td),
    :global(.powerTable th) {
        text-align: center;
        /* tight columns so the table fits next to the graph */
        padding: 4px 8px;
    }

    .subTitle {
        display: block;
        font-style: italic;
        font-size: 0.8em;
        color: var(--g999);
    }

    .rankCell {
        white-space: nowrap;
    }

    .move {
        font-size: 0.8em;
        margin-left: 6px;
    }

    .up { color: #2e9e44; }
    .down { color: #d23f3f; }
    .same { color: var(--g999); }

    .managerCell {
        display: flex;
        align-items: center;
        cursor: pointer;
        white-space: nowrap;
        text-align: left;
    }

    .avatar {
        height: 30px;
        width: 30px;
        border-radius: 50%;
        margin-right: 8px;
        border: 0.25px solid #777;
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

    @media (max-width: 600px) {
        .avatar {
            display: none;
        }
    }

    /* shrink the table on phones */
    @media (max-width: 510px) {
        :global(.powerTable th),
        :global(.powerTable td) {
            font-size: 0.8em;
            padding: 1px 10px;
        }
    }

    @media (max-width: 400px) {
        :global(.powerTable th),
        :global(.powerTable td) {
            font-size: 0.65em;
            padding: 1px 6px;
        }
    }

    @media (max-width: 300px) {
        :global(.powerTable th),
        :global(.powerTable td) {
            font-size: 0.5em;
            padding: 1px 3px;
        }
    }
</style>

<div class="powerRank">
    {#if loadError}
        <p class="message">Couldn't load the power rankings.</p>
    {:else if !rostersData}
        <div class="loading">
            <p>Loading power rankings...</p>
            <LinearProgress indeterminate />
        </div>
    {:else if !current}
        <p class="message">No power rankings uploaded for this season yet.</p>
    {:else}
        <div class="buttonHolder">
            <Group variant="outlined">
                {#each VIEWS as [key, label]}
                    <Button class="selectionButtons" onclick={() => view = key} variant={view == key ? 'raised' : 'outlined'}>
                        <Label>{label}</Label>
                    </Button>
                {/each}
            </Group>
        </div>

        <div class="powerRow">
        <div class="tablePanel">
        <div class="tableScroll">
            <DataTable class="powerTable">
                <Head>
                    <Row>
                        <Cell class="header powerHeader" colspan=5>
                            Power Rankings
                            <span class="subTitle">{current.label}</span>
                        </Cell>
                    </Row>
                    <Row>
                        <Cell class="header"></Cell>
                        <Cell class="header">Manager</Cell>
                        <Cell class="header">Record</Cell>
                        <Cell class="header">Power<br />Score</Cell>
                        <Cell class="header">Week 1<br />{view == 'rank' ? 'Rank' : 'Score'}</Cell>
                    </Row>
                </Head>
                <Body>
                    {#each rows as row}
                        <Row>
                            <Cell>
                                <span class="rankCell">
                                    {row.rank}
                                    {#if row.change > 0}
                                        <span class="move up" title="Up {row.change} since {previous.label}">▲{row.change}</span>
                                    {:else if row.change < 0}
                                        <span class="move down" title="Down {-row.change} since {previous.label}">▼{-row.change}</span>
                                    {:else if row.change === 0}
                                        <span class="move same">–</span>
                                    {/if}
                                </span>
                            </Cell>
                            <Cell>
                                <div class="managerCell" onclick={() => goto(row)}>
                                    {#if avatarFor(row)}
                                        <img class="avatar" alt="manager avatar" src={avatarFor(row)} />
                                    {/if}
                                    <span>{nameFor(row)}</span>
                                </div>
                            </Cell>
                            <Cell>{recordFor(row)}</Cell>
                            <Cell>{fmt(row.score)}</Cell>
                            <Cell>{row.pre ? (view == 'rank' ? row.pre.rank : fmt(row.pre.score)) : '–'}</Cell>
                        </Row>
                    {/each}
                </Body>
            </DataTable>
        </div>
        </div>

        <!-- graph: power rank or power score by week -->
        <div class="chartPanel">
            <div class="chartHeader">
                Power {view == 'rank' ? 'Rank' : 'Score'} by Week
                <span class="subTitle">Hover or tap a line to highlight a team</span>
            </div>
            <div class="chartBody">
                <PowerChart weeks={chartWeeks} {view} nameFor={nameFor} />
            </div>
        </div>
        </div>
    {/if}
</div>
