export const tabs = [
    {
        icon: 'home',
        label: 'Home',
        dest: '/',
        key: 'home',
    },
    {
        icon: 'military_tech',
        label: 'Team Stats',
        dest: '/records',
        key: 'records',
    },
    {
        icon: 'emoji_events',
        label: 'Records',
        dest: '/league-records',
        key: 'league_records',
    },
    {
        icon: 'sports_football',
        label: 'Player Stats',
        dest: '/player-stats',
        key: 'player_stats',
    },
    {
        icon: 'article',
        label: 'Blog',
        dest: '/blog',
        key: 'blog',
    },
    {
        icon: 'view_comfy',
        label: 'League Info',
        nest: true,
        key: 'league_info',
        children: [
            {
                icon: 'storage',
                label: 'Rosters',
                dest: '/rosters',
            },
            {
                icon: 'scoreboard',
                label: 'Matchups',
                dest: '/matchups',
            },
            {
                icon: 'swap_horiz',
                label: 'Trades & Waivers',
                dest: '/transactions',
            },
            {
                icon: 'groups',
                label: 'Managers',
                dest: '/managers',
            },
            {
                icon: 'local_fire_department',
                label: 'Rivalry',
                dest: '/rivalry',
            },
            {
                icon: 'leaderboard',
                label: 'Standings',
                dest: '/standings',
            },
            {
                icon: 'view_comfy',
                label: 'Drafts',
                dest: '/drafts',
            },
            {
                icon: 'emoji_events',
                label: 'Trophy Room',
                dest: '/awards',
            },
        ]
    },
    {
        icon: 'workspace_premium',
        label: 'Ring of Honor',
        dest: '/ring-of-honor',
        key: 'ring_of_honor',
    },
];
