<?php

/*
| MEGAWERK_EDITION=demo: a public try-out. Anyone can sign up and look around, within these limits, and everything a
| team made is deleted after a while (demo:wipe, daily). Mail stays among the people on the demo, and nothing is shared
| with the whole internet. Installs with another edition ignore this file.
*/
return [

    // A team, its people and everything they made are deleted this many days after signing up.
    'days' => (int) env('MEGAWERK_DEMO_DAYS', 14),

    // Teams at the same time; after that, sign-ups wait until older ones are wiped.
    'teams' => (int) env('MEGAWERK_DEMO_TEAMS', 200),

    // People per team, invitations included.
    'members' => (int) env('MEGAWERK_DEMO_MEMBERS', 5),

    // Bytes per person, and for everyone together (the server's disk).
    'storage' => (int) env('MEGAWERK_DEMO_STORAGE', 250 * 1024 ** 2),
    'total_storage' => (int) env('MEGAWERK_DEMO_TOTAL_STORAGE', 10 * 1024 ** 3),

    // Meetings: minutes each, people in each, and how many at the same time.
    'meeting_minutes' => (int) env('MEGAWERK_DEMO_MEETING_MINUTES', 30),
    'meeting_people' => (int) env('MEGAWERK_DEMO_MEETING_PEOPLE', 6),
    'meetings' => (int) env('MEGAWERK_DEMO_MEETINGS', 5),

];
