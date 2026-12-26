import type { Block } from "./custom-pages-guide";

// Help for people who run a league: every admin screen, in the order you'd use them (Mike, Dec 26). Pure data; the page draws it.
// The pictures are real screens of a made-up league, in public/help/admin, light and dark. When a screen changes a lot, take its picture
// again: tools/help-shots/README.md.

export type AdminBlock =
  | Exclude<Block, { code: string }>
  /** Pictures side by side: [file, what it shows] */
  | { shots: [ShotName, string][] };
export type AdminSection = { id: string; title: string; blocks: AdminBlock[] };

/** Each picture's height, at 390 wide */
export const SHOTS = {
  activity: 320,
  admins: 770,
  "change-night": 900,
  checker: 760,
  dashboard: 740,
  generate: 900,
  "import-season": 760,
  "league-scorecards": 690,
  "league-standings": 720,
  message: 560,
  "new-season": 720,
  pages: 560,
  players: 560,
  privacy: 470,
  public: 800,
  "ref-card": 800,
  refs: 430,
  "schedule-games": 520,
  scores: 820,
  season: 1120,
  "season-dates": 620,
  "season-playoffs": 1040,
  "season-refs": 700,
  "season-venues": 520,
  team: 760,
  teams: 560,
  venues: 460,
} as const;
export type ShotName = keyof typeof SHOTS;

export const INTRO =
  "Every admin screen: what it's for, and when you'd use it. The pictures show a made-up league. Your changes save as you make them, except where you see a Save button.";

export const SECTIONS: AdminSection[] = [
  {
    id: "start",
    title: "Your first season, start to finish",
    blocks: [
      {
        steps: [
          "Add the parks or gyms you play at under **Venues**.",
          "Open **League settings**: your sport, your time zone, and how ties are broken. Turn on **Scorecards** there and pick who enters scores.",
          "Add your refs under **Referees**. No refs? Turn off **This league has refs** in League settings.",
          "Choose **+ New season**. It starts private, so nobody sees it until you're ready.",
          "On the season's page, go through **Settings** (game days), **Venues** (places and times), **Teams** and **Referees**.",
          "Open **Schedule**, press **Generate**, look it over, then **Save schedule**.",
          "Check that **Scorecards** is on in the season's settings, so refs or captains get a link to enter scores.",
          "Press **Make public** and share the **View schedule** link.",
        ],
      },
      "Already partway through a season? Use **+ Import season** instead, and bring in its teams, games and scores from a spreadsheet.",
    ],
  },
  {
    id: "levels",
    title: "Organization, league, season",
    blocks: [
      {
        head: ["Level", "What lives there"],
        rows: [
          ["**Organization**", "Your name and logo, admins, players, venues, privacy and pages"],
          ["**League**", "The rules every season starts with: sport, scores, tiebreakers, refs, playoffs"],
          ["**Season**", "One season's dates, teams, schedule and scores"],
        ],
      },
      "A season follows its league's settings until you change one there. **Same as the league** puts it back. Two things are copied when a season starts, so later changes to the league don't reach it: its venues, and the Scorecards on/off switch.",
      "Most organizations run one league, so both are on the same dashboard. If you run several, see the end of this page.",
    ],
  },
  {
    id: "dashboard",
    title: "Your dashboard",
    blocks: [
      "Each tile opens a screen and sums up what's in it. Your seasons are listed at the bottom, with **+ New season** and **+ Import season**.",
      {
        shots: [
          ["dashboard", "The organization's dashboard"],
          ["admins", "Admins"],
        ],
      },
      "**Make private** hides the whole organization from the public. **Public page** shows what visitors see.",
      {
        head: ["Admins", "What they can do"],
        rows: [
          ["**Owner**", "Everything, and add or remove admins. There's always at least one"],
          ["**Admin**", "Everything except managing admins"],
        ],
      },
      "Type someone's email to add them. If they don't have an account yet, they get an invite.",
    ],
  },
  {
    id: "organization",
    title: "Organization settings",
    blocks: [
      "Your logo, contact rules, privacy, social links and sponsors.",
      { shots: [["privacy", "Who can see players' names and contact info"]] },
      {
        list: [
          "**Player contact info:** whether players need a phone number, an email or both.",
          "**Privacy:** what captains see, and whether public pages show last names. Phone numbers and emails never show on a public page.",
          "**Player info fields:** your own extra questions, like shirt size. They show on a player's card and work as filters.",
          "**Sponsors:** logos at the bottom of your public pages. A league or a season can have its own.",
          "**Web address:** it's set when you start. Type another one and press **Request to change** if you need to; old links keep working.",
        ],
      },
    ],
  },
  {
    id: "venues",
    title: "Venues",
    blocks: [
      "Every park or gym you play at, with its courts or fields under **Places to play**. A short nickname, like RP, keeps schedules easy to read.",
      { shots: [["venues", "A venue, with its nickname and address"]] },
      "The eye hides a venue, so it can't be picked for anything new. It stays where it's already picked.",
    ],
  },
  {
    id: "players",
    title: "Players",
    blocks: [
      "Everyone who plays, across all your seasons. Tap a picture, or the initials, for their contact info, photo and teams.",
      { shots: [["players", "The Players page"]] },
      {
        list: [
          "**Import players** adds or updates many at once from a spreadsheet. You see every change before it saves.",
          "**Import photos** matches pictures to players by their file names.",
          "**Merge & fix** combines two entries for the same person.",
          "**Export players** downloads the list. Change it, then import it again to update everyone.",
          "**Inactive** players can't be added to a new season.",
        ],
      },
    ],
  },
  {
    id: "league",
    title: "League settings",
    blocks: [
      "The rules each season starts with.",
      {
        shots: [
          ["league-scorecards", "Who gets a scorecard, and when"],
          ["league-standings", "How teams are ranked, and the standings columns"],
        ],
      },
      {
        list: [
          "**Who gets a scorecard** is also who enters scores. A ref's score is final. A captain's or player's goes to the other team to check.",
          "**When it goes out** and **Remind them** are sliders. Reminders never go out between 9 PM and 8 AM.",
          "**Ranking order:** the first rule ranks the teams, and the next ones split teams that are tied. Drag them, or use the arrows.",
          "**Standings columns:** what the public table shows, left to right.",
          "**Regular season match format:** play every set, or best of 3, 5 and so on.",
        ],
      },
    ],
  },
  {
    id: "refs",
    title: "Referees",
    blocks: [
      "The league's list of refs. Pick from your players or add someone new, with a phone number, and an email if you have one, so scorecards reach them.",
      {
        shots: [
          ["refs", "The league's refs"],
          ["season-refs", "In a season: who refs where"],
        ],
      },
      {
        list: [
          "In a season, set the ref for each venue once. They stay there every night.",
          "Someone's away? Swap them for one night, one venue or one game under **Upcoming nights**.",
          "**Mark inactive** pauses a ref. The trash can takes them off the league; games they already reffed keep their name.",
        ],
      },
    ],
  },
  {
    id: "new-season",
    title: "Starting a season",
    blocks: [
      "Start fresh from your league's settings, or copy another season or a template: its settings, venues, times, game days and brackets. Teams, games and sponsors aren't copied.",
      {
        shots: [
          ["new-season", "New season"],
          ["import-season", "Import a season"],
        ],
      },
      "**Import season** reads a spreadsheet of games, and one of rosters if you have it. It asks about any name it isn't sure of, and shows you everything before it saves.",
      "**Season templates**, on your dashboard, keep a setup you use again and again. **Save as template** on a season makes one from it.",
    ],
  },
  {
    id: "season",
    title: "A season's page",
    blocks: [
      "Everything for one season. Something that needs you shows in amber on its tile, like a player with no contact info or a disputed score.",
      { shots: [["season", "A season's page"]] },
      {
        head: ["Button", "What it does"],
        rows: [
          ["**View schedule**", "Opens the season's public page"],
          ["**Make private**", "Hides the season from everyone but admins"],
          ["**Send scorecards now**", "Sends refs their link by hand, if one didn't arrive or a sub is filling in"],
          ["**Save as template**", "Keeps this setup for new seasons"],
        ],
      },
    ],
  },
  {
    id: "season-setup",
    title: "Dates, venues and times",
    blocks: [
      {
        shots: [
          ["season-dates", "Season settings: dates"],
          ["season-venues", "Season venues: places and times"],
        ],
      },
      {
        list: [
          "**Settings:** the first day, how many weeks, and which days you play. **Skipped dates** are holidays; they don't use up a week.",
          "**Venues:** pick where this season plays and when games start.",
          "**Divisions**, in Settings, split a season into groups, each with its own standings.",
          "Scorecards, standings and the match format follow League settings, and can be changed here for one season.",
        ],
      },
    ],
  },
  {
    id: "teams",
    title: "Teams",
    blocks: [
      "Add teams one at a time, or many from a spreadsheet.",
      {
        shots: [
          ["teams", "The season's teams"],
          ["team", "One team"],
        ],
      },
      "On a team, choose its color and add players. Tap the star to make someone a captain; a team can have more than one.",
    ],
  },
  {
    id: "schedule",
    title: "The schedule",
    blocks: [
      "**Generate** builds the whole schedule: fair times, venues and opponents, with no team in two places at once. **Improve** keeps working on the one you have.",
      {
        shots: [
          ["generate", "How the schedule gets made"],
          ["schedule-games", "The games, by night"],
        ],
      },
      {
        list: [
          "**Rule order** says what matters most to you, like even times over even venues.",
          "**Team conflicts** keeps two teams from playing at the same time, for someone who's on both.",
          "The **lock** keeps a game where it is when you generate again. Games with a score never move.",
          "**Edit** changes a game's time, venue or teams. **Swap** trades places between two games.",
          "Nothing changes for your teams until you press **Save schedule**.",
        ],
      },
      { shots: [["checker", "The Schedule checker: amber means uneven"]] },
      "The **Schedule checker** counts how often each team plays each opponent, time and venue. Here, one team always plays on Court 1.",
    ],
  },
  {
    id: "playoffs",
    title: "Playoffs",
    blocks: [
      "Set up your usual brackets once, on the league's **Playoffs** page. Each season starts with them and picks its own dates.",
      { shots: [["season-playoffs", "A season's playoff bracket"]] },
      {
        list: [
          "**Type:** out after one loss, or after two.",
          "**Seeds:** which place in the standings goes where. A seed can also be another bracket's winner.",
          "**When:** pick the nights and start times, and the games are placed for you.",
          "**Fill** puts the real teams in, on the season's page once the regular season is over. After that, winners move on by themselves.",
        ],
      },
    ],
  },
  {
    id: "game-night",
    title: "Game nights: scorecards",
    blocks: [
      "With **Scorecards** on, each ref, or captain or player if you chose them, gets a link before their first game. It opens their games for the night, with no login.",
      { shots: [["ref-card", "What a ref sees"]] },
      {
        list: [
          "Scores open 5 minutes before the game.",
          "A ref's score saves by itself once every set that's needed is filled in. The standings and brackets update right away.",
          "Captains and players press **Save**, and the other team is asked to check it.",
          "**Score any game** lets a ref cover for another ref.",
          "If a score is still missing later, they get one reminder.",
          "Links stop working after a week, unless you choose another number of days.",
        ],
      },
    ],
  },
  {
    id: "scores",
    title: "Scores and disputes",
    blocks: [
      "Enter or fix any score yourself, mark a forfeit, or call a game off. The nights still missing scores are easy to spot.",
      { shots: [["scores", "Scores, with a dispute at the top"]] },
      {
        list: [
          "Anyone can press **Not right?** on a finished game and say what the score should be. You get an email, and it shows here.",
          "**Approve** changes the score. **Deny** keeps it. Until you choose, the score stays as it is.",
          "**Exhibition** games show up everywhere but don't count in the standings.",
          "When captains or players enter scores, you can copy or email their links from here. Refs' links are on the season's **Referees** page.",
        ],
      },
    ],
  },
  {
    id: "changes",
    title: "Rainouts and messages",
    blocks: [
      {
        shots: [
          ["change-night", "Change a night"],
          ["message", "Send a message"],
        ],
      },
      "**Change a night** moves or cancels everything on one night: to another date, back a week (every later week moves too), or to the end of the regular season. Playoff nights can move, but not be cancelled. It writes a message to the players for you, and you can change it before it goes.",
      "**Send a message** reaches one team, or everyone in the season, and the refs too if you tick the box. Replies don't come back to you, so say how to reach you.",
    ],
  },
  {
    id: "public",
    title: "What everyone else sees",
    blocks: [
      "The public page has the schedule, standings, teams and brackets. Reload it for the latest scores. Nobody needs an account.",
      {
        shots: [
          ["public", "A season's public page"],
          ["pages", "Pages: your own rules, champions and more"],
        ],
      },
      {
        list: [
          "Players can add their team's games to their phone's calendar from its team page.",
          "Admins also see **Add score** or **Edit score** on each game. Visitors don't.",
          "**Pages** adds anything else, like rules or past champions. The **Custom pages** guide shows how.",
        ],
      },
    ],
  },
  {
    id: "after",
    title: "When a season ends",
    blocks: [
      "A season moves to **Past seasons** a month after it ends, or when you archive it yourself. A public season's standings and scores stay up, and its score links stop working.",
      { shots: [["activity", "Activity: who changed what"]] },
      "**Activity** lists what admins changed and when, and the scores refs and captains entered.",
    ],
  },
  {
    id: "several",
    title: "Running several leagues",
    blocks: [
      "Turn on **Multiple leagues** in Organization settings. Each league then gets its own dashboard, web address, settings and seasons, and they share your players and venues.",
      {
        list: [
          "A league can have its own admins, who run only that league, along with the players you share.",
          "**League templates** start a new league from one you already set up.",
        ],
      },
    ],
  },
];
