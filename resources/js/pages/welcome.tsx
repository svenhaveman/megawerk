import { AppIcon } from '@/components/app-icon';
import AppLogo from '@/components/app-logo';
import { Button } from '@/components/ui/button';
import { appByKey, type AppKey } from '@/lib/apps';
import { formatBytes } from '@/lib/drive';
import { cn } from '@/lib/utils';
import { type Demo, type SharedData } from '@/types';
import { Head, Link, usePage } from '@inertiajs/react';
import { ArrowRight, Check, Code2, EyeOff, HeartHandshake, MapPin, Server } from 'lucide-react';
import { useState } from 'react';

/** Screenshots of each app (public/images/home, taken from the demo instance with scripts/help-screenshots.mjs). */
/** focus and zoom: the part a card zooms in on (a CSS transform-origin), and how far. */
const shots: Record<AppKey, { file: string; alt: string; focus: string; zoom: number }> = {
    mail: { file: 'mail-inbox', alt: 'The Mail inbox, with conversations, labels and the search box', focus: '25% 20%', zoom: 1.5 },
    drive: { file: 'drive', alt: 'Drive, with folders and recent files', focus: '0% 0%', zoom: 1.35 },
    docs: { file: 'docs-editor', alt: 'A campaign brief open in Docs, with its outline and a timeline table', focus: '45% 35%', zoom: 1.5 },
    sheets: { file: 'sheets-editor', alt: 'A budget spreadsheet open in Sheets', focus: '10% 15%', zoom: 1.5 },
    calendar: { file: 'calendar-week', alt: 'A week in Calendar with meetings and events', focus: '45% 30%', zoom: 1.4 },
    meet: { file: 'meet-call', alt: 'A meeting in Meet with three people, one with a raised hand', focus: '50% 50%', zoom: 1 },
    slides: { file: 'slides-editor', alt: 'A presentation open in Slides, with its slides and speaker notes', focus: '45% 35%', zoom: 1.4 },
    contacts: { file: 'contacts', alt: 'Contacts, with the people you work with', focus: '25% 20%', zoom: 1.5 },
    tasks: { file: 'tasks', alt: 'Tasks, with lists, due dates and stars', focus: '30% 20%', zoom: 1.5 },
};
const shot = (app: AppKey) => `/images/home/${shots[app].file}.webp`;

const showcase: { app: AppKey; title: string; body: string; features: string[] }[] = [
    {
        app: 'mail',
        title: 'Mail on your own domain',
        body: 'Conversations, labels and search as you know them, with privacy built in.',
        features: [
            'you@yourcompany: connect your domain with a guided DNS check',
            'Undo send, schedule send, snooze, filters and importance markers',
            'A spam filter that learns from you, plus SPF, DKIM and DMARC checks',
            'Images load through MegaWerk, so senders can’t see when you read',
        ],
    },
    {
        app: 'drive',
        title: 'Drive for every file',
        body: 'One place for your team’s files, on your own server or in your own object storage.',
        features: [
            'Folders, previews, stars, search, recent and trash',
            'Share with viewer, commenter or editor access',
            'Folder access flows down to everything inside',
            'Docs and Sheets live right next to your files',
        ],
    },
    {
        app: 'docs',
        title: 'Docs, written together',
        body: 'A full word processor where your whole team can write at once.',
        features: [
            'Real-time co-editing with live cursors',
            'Comments with @mentions, and suggesting mode',
            'Version history: see who changed what, and restore',
            'Tables, images, templates, find and replace, PDF export',
        ],
    },
    {
        app: 'sheets',
        title: 'Sheets with real depth',
        body: 'Spreadsheets that open your Excel files and keep up with your analysis.',
        features: [
            '400+ functions, with suggestions as you type',
            'Charts, sparklines, pivot tables and conditional formatting',
            'Open and save .xlsx, .ods and .csv, print to PDF',
            'Filters, protected ranges and co-editing',
        ],
    },
    {
        app: 'calendar',
        title: 'Calendar for your days',
        body: 'Day, week, month and schedule views, with events you can drag where they belong.',
        features: [
            'Repeating events, from daily stand-ups to yearly birthdays',
            'Change one occurrence, the following ones, or all of them',
            'Time zones that keep 9:00 at 9:00, all year round',
            'Several calendars, each in its own colour',
        ],
    },
    {
        app: 'meet',
        title: 'Meet, face to face',
        body: 'Video meetings in the browser, through your own media server. Nothing to install.',
        features: [
            'Start one now or plan it in Calendar, with the link in every invitation',
            'Guests knock and a host lets them in; lock a meeting when everyone’s there',
            'Screen sharing, raised hands, reactions, chat and breakout rooms',
            'Blur or replace your background, and hold polls',
        ],
    },
    {
        app: 'slides',
        title: 'Slides',
        body: 'Presentations made together, from first draft to the big screen.',
        features: [
            'Co-editing with comments and version history',
            'Text, shapes, images, layouts and themes',
            'Presenter view with speaker notes and a timer',
            'Open and download PowerPoint files, or save as PDF',
        ],
    },
    {
        app: 'contacts',
        title: 'Contacts',
        body: 'Everyone you work with in one address book, on every device.',
        features: [
            'Labels, merging duplicates, and your company directory',
            'Import and export Google CSV and vCard',
            'Syncs with your phone over CardDAV',
        ],
    },
    {
        app: 'tasks',
        title: 'Tasks',
        body: 'Your to-dos in lists, with due dates that show up in your calendar.',
        features: ['Lists, subtasks and stars', 'Due dates and times, right in Calendar', 'Drag to reorder, sort by date or title'],
    },
];

const reasons = [
    {
        icon: MapPin,
        title: 'Your data stays with you',
        body: 'Mail, files, documents and meetings live on a server you choose, in the country you choose. Nobody else holds a copy.',
    },
    {
        icon: EyeOff,
        title: 'Private by design',
        body: 'No ads and no tracking. Even remote images in your mail load through MegaWerk, so senders can’t follow you.',
    },
    {
        icon: Code2,
        title: 'Open source, all of it',
        body: 'Every feature is under the AGPL-3.0, single sign-on and the audit log included. There’s no paid edition and no license key.',
    },
    {
        icon: Server,
        title: 'No lock-in',
        body: 'One server is enough to start. Your files leave in open formats whenever you like: Word, Excel, PDF, plain mail.',
    },
];

const faq = (demo: Demo | null) => [
    {
        q: 'What does it cost?',
        a: 'Nothing. You pay for the server you run it on, and nobody else. There are no plans, no seats and no paid extras.',
    },
    {
        q: 'What do I need to run it?',
        a: 'A server with Ubuntu or Debian and 4 GB of memory, a domain name, and about fifteen minutes. The installer sets up the app, the database, live co-editing, video meetings and certificates. To send mail to the outside world you also need an SMTP service.',
    },
    ...(demo
        ? [
              {
                  q: 'What can I do in the demo?',
                  a: `Almost everything. A demo team has up to ${demo.members} people with ${formatBytes(demo.storage)} each, and meetings of up to ${demo.meeting_minutes} minutes with ${demo.meeting_people} people. Mail stays among people on the demo. After ${demo.days} days your team and everything in it is deleted, so don’t put anything real in it.`,
              },
          ]
        : []),
    {
        q: 'Can I move my demo team to my own server?',
        a: 'No, the demo is only for looking around. You can download your files from it before it’s deleted.',
    },
    {
        q: 'Who makes MegaWerk?',
        a: 'It started as one person’s project and is now for the community to take further. Bug reports, ideas, translations and code are all welcome, and so are maintainers.',
    },
];

const steps = [
    {
        title: 'Get a server and a name',
        body: 'Any Ubuntu or Debian server with 4 GB of memory. Point a name like workspace.example.com at it.',
    },
    {
        title: 'Run the installer',
        body: 'It asks for that name, then sets up everything with Docker Compose, certificates included.',
    },
    {
        title: 'Create your account',
        body: 'The first person to sign up becomes the owner and invites the others. After that, sign-up is closed.',
    },
];

export default function Welcome({ demo }: { demo: Demo | null }) {
    const { name, sourceUrl, registrationOpen, auth } = usePage<SharedData>().props;
    // The app shown in the hero's screenshot.
    const [active, setActive] = useState<AppKey>('mail');
    const button = 'h-12 rounded-full px-7 text-base';
    const install = (
        <Button size="lg" asChild className={button}>
            <Link href={route('help.show', 'self-hosting')}>
                <Server /> Install it yourself
            </Link>
        </Button>
    );
    const source = sourceUrl && (
        <Button size="lg" variant="outline" asChild className={button}>
            <a href={sourceUrl}>
                <Code2 /> View on GitHub
            </a>
        </Button>
    );
    // The demo's sign-up; while it's paused or full, the button says so.
    const tryDemo =
        demo &&
        (registrationOpen ? (
            <Button size="lg" variant="ghost" asChild className={button}>
                <Link href={route('register')}>
                    Try the demo <ArrowRight />
                </Link>
            </Button>
        ) : (
            <Button size="lg" variant="ghost" disabled className={button}>
                The demo is full right now
            </Button>
        ));

    return (
        <>
            <Head title="The open workspace you run yourself" />
            <div className="bg-shell text-foreground min-h-svh scroll-smooth">
                <header className="bg-shell/90 sticky top-0 z-20 backdrop-blur">
                    <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
                        <AppLogo />
                        <nav className="text-muted-foreground hidden items-center gap-6 text-sm md:flex" aria-label="Sections">
                            <a href="#apps" className="hover:text-foreground">
                                Apps
                            </a>
                            <a href="#why" className="hover:text-foreground">
                                Why {name}
                            </a>
                            <a href="#install" className="hover:text-foreground">
                                Install
                            </a>
                            <a href="#community" className="hover:text-foreground">
                                Community
                            </a>
                            <Link href={route('help.index')} className="hover:text-foreground">
                                Help
                            </Link>
                        </nav>
                        <div className="flex items-center gap-2">
                            <Button variant="ghost" asChild>
                                <Link href={auth.user ? route('dashboard') : route('login')}>{auth.user ? 'Open MegaWerk' : 'Log in'}</Link>
                            </Button>
                            <Button asChild className="rounded-full px-5">
                                <Link href={route('help.show', 'self-hosting')}>Install</Link>
                            </Button>
                        </div>
                    </div>
                </header>

                <main>
                    {/* Hero */}
                    <section className="mx-auto max-w-6xl px-6 py-20 text-center md:py-28">
                        <p className="text-primary mb-4 text-sm font-medium tracking-wide uppercase">Free and open source · AGPL-3.0</p>
                        <h1 className="mx-auto max-w-4xl text-4xl font-semibold tracking-tight text-balance md:text-6xl">
                            The open workspace you run yourself
                        </h1>
                        <p className="text-muted-foreground mx-auto mt-6 max-w-2xl text-lg text-pretty">
                            Mail, Drive, Docs, Sheets, Slides, Calendar and Meet for your team, on your own server. Free, with every feature, and
                            developed in the open.
                        </p>
                        <div className="mt-10 flex flex-wrap justify-center gap-3">
                            {install}
                            {source}
                            {tryDemo}
                        </div>
                        <ul className="mt-16 flex flex-wrap justify-center gap-4 md:gap-6" aria-label="Apps">
                            {showcase.map(({ app }) => (
                                <li key={app}>
                                    <button
                                        type="button"
                                        aria-pressed={active === app}
                                        onClick={() => setActive(app)}
                                        className={cn(
                                            'flex flex-col items-center gap-2 rounded-2xl px-2 py-2 text-sm transition',
                                            active === app ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground',
                                        )}
                                    >
                                        <AppIcon
                                            app={appByKey(app)}
                                            className={cn('size-14 rounded-2xl shadow-sm transition', active === app && 'ring-primary/40 ring-4')}
                                        />
                                        {appByKey(app).name}
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <figure className="mx-auto mt-10 max-w-5xl overflow-hidden rounded-2xl border bg-white text-left shadow-2xl shadow-black/10 dark:bg-neutral-900">
                            <div className="flex items-center gap-2 border-b bg-neutral-100 px-4 py-2.5 dark:bg-neutral-800">
                                <span className="size-3 rounded-full bg-red-400" />
                                <span className="size-3 rounded-full bg-amber-400" />
                                <span className="size-3 rounded-full bg-green-400" />
                                <span className="text-muted-foreground mx-auto rounded-md bg-white px-3 py-0.5 text-xs dark:bg-neutral-900">
                                    workspace.example.com/{active}
                                </span>
                            </div>
                            <img key={active} src={shot(active)} alt={shots[active].alt} width={2560} height={1600} className="block h-auto w-full" />
                        </figure>
                    </section>

                    {/* Apps */}
                    <section id="apps" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-24">
                        <div className="mx-auto mb-12 max-w-2xl text-center">
                            <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">Everything your team works with</h2>
                            <p className="text-muted-foreground mt-4 text-lg">
                                Familiar apps that work together: open a spreadsheet from your mail, share a document from Drive, write it together.
                            </p>
                        </div>
                        <div className="grid gap-4 md:grid-cols-2">
                            {showcase.map((item) => (
                                <article key={item.app} className="bg-background rounded-2xl p-8 shadow-sm">
                                    <div className="flex items-center gap-3">
                                        <AppIcon app={appByKey(item.app)} className="size-10 rounded-xl" />
                                        <h3 className="text-xl font-semibold">{item.title}</h3>
                                    </div>
                                    <p className="text-muted-foreground mt-3">{item.body}</p>
                                    <ul className="mt-5 space-y-2 text-sm">
                                        {item.features.map((feature) => (
                                            <li key={feature} className="flex gap-2">
                                                <Check className="text-primary mt-0.5 size-4 shrink-0" />
                                                {feature}
                                            </li>
                                        ))}
                                    </ul>
                                    <div className="bg-muted mt-6 aspect-[16/9] overflow-hidden rounded-xl border">
                                        <img
                                            src={shot(item.app)}
                                            alt={shots[item.app].alt}
                                            loading="lazy"
                                            width={2560}
                                            height={1600}
                                            className="h-full w-full object-cover"
                                            style={{ transformOrigin: shots[item.app].focus, transform: `scale(${shots[item.app].zoom})` }}
                                        />
                                    </div>
                                </article>
                            ))}
                        </div>
                    </section>

                    {/* Why */}
                    <section id="why" className="bg-background scroll-mt-20 py-24">
                        <div className="mx-auto max-w-6xl px-6">
                            <div className="mx-auto max-w-3xl text-center">
                                <h2 className="text-3xl font-semibold tracking-tight md:text-4xl">Why we’re building {name}</h2>
                                <p className="text-muted-foreground mt-6 text-lg text-pretty">
                                    Most teams run their mail, files and documents on a handful of clouds. That works, until you ask where your data
                                    is, who can access it, and what it would take to leave. We think the tools at the heart of your work should be
                                    open and yours, without giving up what you’re used to.
                                </p>
                            </div>
                            <div className="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
                                {reasons.map((reason) => (
                                    <div key={reason.title} className="bg-shell rounded-2xl p-6">
                                        <reason.icon className="text-primary size-6" />
                                        <h3 className="mt-4 font-semibold">{reason.title}</h3>
                                        <p className="text-muted-foreground mt-2 text-sm">{reason.body}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </section>

                    {/* Install */}
                    <section id="install" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-24">
                        <h2 className="text-center text-3xl font-semibold tracking-tight md:text-4xl">Up and running in three steps</h2>
                        <ol className="mt-12 grid gap-6 md:grid-cols-3">
                            {steps.map((step, index) => (
                                <li key={step.title} className="bg-background rounded-2xl p-6 shadow-sm">
                                    <span className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-full text-sm font-semibold">
                                        {index + 1}
                                    </span>
                                    <h3 className="mt-4 font-semibold">{step.title}</h3>
                                    <p className="text-muted-foreground mt-2 text-sm">{step.body}</p>
                                </li>
                            ))}
                        </ol>
                        <p className="text-muted-foreground mx-auto mt-8 max-w-2xl text-center text-pretty">
                            On Scaleway, one more script creates the server for you too. The{' '}
                            <Link href={route('help.show', 'self-hosting')} className="text-foreground underline underline-offset-4">
                                installation guide
                            </Link>{' '}
                            has every step, and what to do about mail, backups and updates.
                        </p>
                    </section>

                    {/* Community */}
                    <section id="community" className="mx-auto max-w-6xl scroll-mt-20 px-6 pb-24">
                        <div className="bg-background grid items-center gap-8 rounded-3xl p-10 shadow-sm md:grid-cols-[1fr_auto]">
                            <div>
                                <HeartHandshake className="text-primary size-8" />
                                <h2 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">Take it further, together</h2>
                                <p className="text-muted-foreground mt-3 max-w-2xl">
                                    {name} isn’t a company and nobody is selling it. It gets better because people who use it report what’s wrong,
                                    build what’s missing and review each other’s work. Maintainers are welcome.
                                </p>
                            </div>
                            {source}
                        </div>
                    </section>

                    {/* FAQ */}
                    <section className="mx-auto max-w-3xl px-6 pb-24">
                        <h2 className="text-center text-3xl font-semibold tracking-tight">Questions</h2>
                        <div className="mt-10 divide-y rounded-2xl border bg-white/40 dark:bg-white/5">
                            {faq(demo).map((item) => (
                                <details key={item.q} className="group px-6 py-4">
                                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                                        {item.q}
                                        <span className="text-muted-foreground transition-transform group-open:rotate-45">+</span>
                                    </summary>
                                    <p className="text-muted-foreground mt-3 text-sm">{item.a}</p>
                                </details>
                            ))}
                        </div>
                    </section>
                </main>

                <footer className="text-muted-foreground border-t py-8 text-center text-sm">
                    {name} is free software under the{' '}
                    <a className="underline underline-offset-4" href="https://www.gnu.org/licenses/agpl-3.0.html">
                        AGPL-3.0
                    </a>
                    .
                    {sourceUrl && (
                        <>
                            {' '}
                            <a className="underline underline-offset-4" href={sourceUrl}>
                                Source code
                            </a>
                        </>
                    )}
                    {' · '}
                    <Link className="underline underline-offset-4" href={route('help.index')}>
                        Help
                    </Link>
                    <p className="mt-2 text-xs">{name} is an independent project, not affiliated with Google. Google is a trademark of Google LLC.</p>
                </footer>
            </div>
        </>
    );
}
