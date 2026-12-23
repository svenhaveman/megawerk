// Screenshots for the help pages (/help), taken from a demo instance with made-up content.
//
//   1. Build the demo database and start it (never your own data):  sh scripts/help-demo.sh
//   2. node scripts/help-screenshots.mjs   (uses your installed Chrome; set CHROME to its path elsewhere)
//
// Shots land in public/images/help/*.webp. Pass names to retake some: node scripts/help-screenshots.mjs drive mail-inbox
//
// The homepage's screenshots come from the same run, sharper and in their own folder:
//   SHOTS_OUT=public/images/home SHOTS_SIZE=1280x800 SHOTS_SCALE=2 node scripts/help-screenshots.mjs drive docs-editor …
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.HELP_BASE ?? 'http://127.0.0.1:8002';
const OUT = process.env.SHOTS_OUT ?? 'public/images/help';
const [WIDTH, HEIGHT] = (process.env.SHOTS_SIZE ?? '1440x900').split('x').map(Number);
const SCALE = Number(process.env.SHOTS_SCALE ?? 1);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const click = async (page, text) => {
    await page.locator(`::-p-text(${text})`).setTimeout(5000).click();
    await pause(500);
};
// A button by its aria-label (a real mouse click: menus open on pointer down), or else a tab or button by its text.
const label = async (page, name) => {
    const byLabel = await page.$(`[aria-label="${name}"]`);
    if (byLabel) {
        await byLabel.click();
    } else {
        await page.waitForFunction(
            (wanted) => {
                const element = [...document.querySelectorAll('[role=tab], button')].find((each) => each.textContent.trim().toLowerCase() === wanted.toLowerCase());
                if (!element) return false;
                element.click();
                return true;
            },
            { timeout: 8000 },
            name,
        );
    }
    await pause(700);
};
const keyboardOpen = async (page, ariaPrefix) => {
    await page.evaluate((prefix) => {
        const element = [...document.querySelectorAll('[role=button]')].find((each) => each.getAttribute('aria-label')?.startsWith(prefix));
        element?.focus();
        element?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    }, ariaPrefix);
    await pause(800);
};
const firstLink = async (page, selector) => {
    const href = await page.$eval(selector, (element) => element.getAttribute('href'));
    await page.goto(new URL(href, BASE).href, { waitUntil: 'networkidle0' });
    await pause(1200);
};

// [name, path, then (optional): what to do on the page before the shot]
const signedOut = [
    ['sign-in', '/login'],
    ['sign-up', '/register'],
    ['sign-in-sso', '/sso'],
];
const signedIn = [
    ['drive', '/drive'],
    ['drive-folder', '/drive', async (page) => {
        await page.locator('::-p-text(Marketing)').click({ count: 2 });
        await pause(1500);
    }],
    ['drive-details', '/drive', async (page) => {
        await page.locator('::-p-text(Budget 2026)').click();
        await label(page, 'View details');
        await pause(800);
    }],
    ['drive-share', '/drive', async (page) => {
        await label(page, 'Actions for Weekly team meeting');
        await page.locator('[role=menuitem] ::-p-text(Share)').click();
        await pause(1000);
    }],
    ['drive-new', '/drive', (page) => click(page, 'New')],
    ['app-launcher', '/drive', (page) => label(page, 'Apps')],
    ['app-drawer', '/drive', (page) => label(page, 'Main menu')],
    ['account-menu', '/drive', async (page) => {
        await label(page, 'Account');
    }],
    ['notifications', '/drive', async (page) => {
        await page.locator('button[aria-label^="Notifications"]').click();
        await pause(800);
    }],
    ['search', '/search?q=harbor'],
    ['docs-home', '/docs'],
    ['docs-editor', '/docs', (page) => firstLink(page, 'a[href*="/docs/"]')],
    ['sheets-home', '/sheets'],
    ['sheets-editor', '/sheets', (page) => firstLink(page, 'a[href*="/sheets/"]')],
    ['slides-home', '/slides'],
    ['slides-editor', '/slides', (page) => firstLink(page, 'a[href*="/slides/"]')],
    ['mail-inbox', '/mail'],
    ['mail-thread', '/mail', (page) => click(page, 'Harbor Café: first concepts').then(() => pause(1500))],
    ['mail-compose', '/mail', (page) => click(page, 'Compose')],
    ['mail-settings-general', '/mail', (page) => click(page, 'Settings')],
    ['mail-settings-writing', '/mail', async (page) => {
        await click(page, 'Settings');
        await label(page, 'Writing');
    }],
    ['mail-settings-filters', '/mail', async (page) => {
        await click(page, 'Settings');
        await label(page, 'Filters');
    }],
    ['mail-settings-labels', '/mail', async (page) => {
        await click(page, 'Settings');
        await label(page, 'Labels');
    }],
    ['mail-settings-forwarding', '/mail', async (page) => {
        await click(page, 'Settings');
        await label(page, 'Forwarding');
    }],
    ['mail-filter-editor', '/mail', async (page) => {
        await click(page, 'Settings');
        await label(page, 'Filters');
        await click(page, 'Create a new filter');
    }],
    ['mail-vacation', '/mail', async (page) => {
        await click(page, 'Settings');
        await page.evaluate(() => [...document.querySelectorAll('[role=dialog] *')].find((each) => each.textContent?.trim() === 'Vacation responder')?.scrollIntoView({ block: 'start' }));
        await pause(500);
    }],
    ['mail-schedule-send', '/mail', async (page) => {
        await click(page, 'Compose');
        await label(page, 'More send options');
    }],
    ['mail-snooze', '/mail', async (page) => {
        await click(page, 'Printer quote for the spring campaign');
        await pause(1200);
        await label(page, 'Snooze');
    }],
    ['mail-sender-card', '/mail', async (page) => {
        await click(page, 'Harbor Café: first concepts');
        await pause(1500);
        const name = await page.$('::-p-text(Lucas de Vries)');
        await name?.hover();
        await pause(1500);
    }],
    ['calendar-week', '/calendar'],
    ['calendar-event', '/calendar', (page) => keyboardOpen(page, 'Harbor Café concepts')],
    ['calendar-new-event', '/calendar', (page) => click(page, 'Create')],
    ['calendar-find-a-time', '/calendar', async (page) => {
        await click(page, 'Create');
        for (const email of ['lucas@brightwater.example', 'sofia@brightwater.example']) {
            await page.type('input[aria-label="Add guests"]', email);
            await page.keyboard.press('Enter');
            await pause(400);
        }
        await pause(1500);
    }],
    ['calendar-rooms', '/calendar', async (page) => {
        await click(page, 'Create');
        await click(page, 'Add rooms');
        await pause(800);
    }],
    ['calendar-settings', '/calendar', (page) => label(page, 'Calendar settings')],
    ['calendar-booking-page', '/calendar', async (page) => {
        await click(page, 'Booking pages');
        await click(page, 'New booking page');
    }],
    ['meet-attendance', '/meet', (page) => click(page, 'Attendance')],
    ['meet-home', '/meet'],
    ['meet-lobby', '/meet', (page) => firstLink(page, 'a[href*="/meet/"]')],
    ['contacts', '/contacts'],
    ['tasks', '/tasks'],
    ['tasks-details', '/tasks', (page) => label(page, 'Details for “Confirm the printer quote”')],
    ['contacts-card', '/contacts', (page) => click(page, 'Julia Meyer')],

    ['settings-profile', '/settings/profile'],
    ['settings-password', '/settings/password'],
    ['settings-appearance', '/settings/appearance'],
    ['settings-mail-apps', '/settings/mail-apps', async (page) => {
        await page.type('input[placeholder="e.g. iPhone Mail"]', 'Laptop');
        await click(page, 'Create app password');
        await pause(1000);
    }],
    ['settings-2fa-setup', '/settings/password', async (page) => {
        await click(page, 'Set up 2-step verification');
        await pause(800);
    }],
    ['admin-organization', '/admin/organization'],
    ['admin-users', '/admin/users'],
    ['admin-users-menu', '/admin/users', (page) => label(page, 'Options for Sofia Rossi')],
    ['admin-groups', '/admin/groups'],
    ['admin-security', '/admin/security'],
    ['admin-sso', '/admin/sso'],
    ['admin-storage', '/admin/storage'],
    ['admin-web-address', '/admin/web-address'],
    ['admin-mail-domains', '/admin/mail-domains'],
    ['admin-meet', '/admin/meet'],
    ['admin-rooms', '/admin/rooms'],
    ['admin-audit-log', '/admin/audit-log'],
];

const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    // A test pattern for camera and microphone, so meetings have something to show.
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--lang=en-GB'],
    defaultViewport: { width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE },
});

const shoot = async (page, [name, path, then]) => {
    if (only.length && !only.includes(name)) return;
    try {
        await page.goto(BASE + path, { waitUntil: 'networkidle0' });
        await pause(600);
        if (then) await then(page);
        await pause(500);
        await page.screenshot({ path: `${OUT}/${name}.webp`, type: 'webp', quality: 82 });
        console.log(`✓ ${name}`);
    } catch (error) {
        console.log(`✗ ${name}: ${error.message.split('\n')[0]}`);
    }
};

const guest = await browser.newPage();
await guest.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
for (const shot of signedOut) await shoot(guest, shot);
await guest.close();

const context = await browser.createBrowserContext();
await context.overridePermissions(BASE, ['camera', 'microphone']);
const page = await context.newPage();
await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
await page.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
await page.type('input[type=email]', 'emma@brightwater.example');
await page.type('input[type=password]', 'password');
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.keyboard.press('Enter')]);
for (const shot of signedIn) await shoot(page, shot);

// A meeting with people in it: Lucas and Sofia join from their own sessions (cameras and microphones off;
// headless Chrome's fake microphone never opens, which would hold the camera up too), then Emma.
const meetShots = ['meet-call', 'meet-call-people', 'meet-call-chat', 'meet-call-activities', 'meet-call-host', 'meet-call-settings', 'meet-poll-results', 'meet-knock', 'meet-breakouts-open'];
if (!only.length || only.some((name) => meetShots.includes(name))) {
    await page.goto(`${BASE}/meet`, { waitUntil: 'networkidle0' });
    const meeting = new URL(await page.$eval('a[href*="/meet/"]', (element) => element.getAttribute('href')), BASE).href;
    const join = async (target) => {
        await target.goto(meeting, { waitUntil: 'networkidle0' });
        await pause(800);
        await label(target, 'Turn off microphone');
        await label(target, 'Turn off camera');
        await click(target, 'Join now');
        await pause(2500);
    };
    const others = [];
    for (const email of ['lucas@brightwater.example', 'sofia@brightwater.example']) {
        const other = await (await browser.createBrowserContext()).newPage();
        await other.goto(`${BASE}/login`, { waitUntil: 'networkidle0' });
        await other.type('input[type=email]', email);
        await other.type('input[type=password]', 'password');
        await Promise.all([other.waitForNavigation({ waitUntil: 'networkidle0' }), other.keyboard.press('Enter')]);
        await join(other);
        others.push(other);
    }
    // Sofia has her hand up and says hello.
    await label(others[1], 'Raise hand');
    await label(others[1], 'Chat with everyone');
    await others[1].type('input[aria-label="Send a message"]', 'Morning all! I have the printer quote.');
    await others[1].keyboard.press('Enter');
    await join(page);
    const take = async (name, panel) => {
        if (only.length && !only.includes(name)) return;
        try {
            if (panel) await label(page, panel);
            await pause(800);
            await page.screenshot({ path: `${OUT}/${name}.webp`, type: 'webp', quality: 82 });
            console.log(`✓ ${name}`);
            if (panel) await label(page, 'Close panel');
        } catch (error) {
            console.log(`✗ ${name}: ${error.message.split('\n')[0]}`);
        }
    };
    await take('meet-call');
    await take('meet-call-people', 'People');
    await take('meet-call-chat', 'Chat with everyone');
    await take('meet-call-activities', 'Activities');
    await take('meet-call-host', 'Host controls');
    await take('meet-call-settings', 'Settings');

    // A poll with a vote in it.
    if (!only.length || only.includes('meet-poll-results')) {
        await label(page, 'Activities');
        await page.type('input[aria-label="Poll question"]', 'Which concept do we take to the client?');
        await page.type('input[aria-label="Option 1"]', 'Concept A: harbour lines');
        await page.type('input[aria-label="Option 2"]', 'Concept B: coffee rings');
        await click(page, 'Launch');
        await label(others[0], 'Activities');
        await click(others[0], 'Concept B: coffee rings');
        await click(page, 'Concept B: coffee rings');
        await take('meet-poll-results');
        await label(page, 'Close panel');
    }
    // Someone from outside asks to join.
    if (!only.length || only.includes('meet-knock')) {
        const guest = await (await browser.createBrowserContext()).newPage();
        await guest.goto(meeting, { waitUntil: 'networkidle0' });
        await pause(800);
        await label(guest, 'Turn off microphone');
        await label(guest, 'Turn off camera');
        await guest.type('input[aria-label="Your name"]', 'Julia Meyer');
        await click(guest, 'Ask to join');
        await pause(4000);
        await take('meet-knock');
        await click(page, 'Deny entry');
    }
    // Breakout rooms, open.
    if (!only.length || only.includes('meet-breakouts-open')) {
        await label(page, 'Host controls');
        await click(page, 'Assign everyone');
        await click(page, 'Open the rooms');
        await pause(1500);
        await take('meet-breakouts-open');
        await click(page, 'Close the rooms');
    }
}

await browser.close();
