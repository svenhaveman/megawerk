<?php

namespace App\Support\Imap;

use App\Models\Mailbox;
use App\Models\MailMessage;
use App\Support\Mail\AppPasswords;
use App\Support\Mail\Postman;
use App\Support\Mail\RawMessages;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * One IMAP4rev1 connection (RFC 3501, with LITERAL+, IDLE, UIDPLUS, MOVE,
 * SPECIAL-USE, NAMESPACE, ID and UNSELECT), as a state machine that never
 * touches a socket: the server hands it whole commands (literals included)
 * and writes back what it returns. Mail apps sign in with an app password.
 */
class Session
{
    public const CAPABILITIES = 'IMAP4rev1 LITERAL+ IDLE UIDPLUS MOVE SPECIAL-USE NAMESPACE ID UNSELECT CHILDREN AUTH=PLAIN';

    private const FLAGS = '(\\Answered \\Flagged \\Deleted \\Seen \\Draft)';

    public ?Mailbox $mailbox = null;

    public bool $closed = false;

    /** The tag of an IDLE in progress, or of an AUTHENTICATE waiting for its credentials. */
    private ?string $idling = null;

    private ?string $authenticating = null;

    private ?Folders $folders = null;

    private ?string $selected = null;

    private ?array $folder = null;

    private bool $readOnly = false;

    /** @var array<int, int> UIDs in sequence order (sequence number = index + 1) */
    private array $uids = [];

    /** @var array<int, string> message ids, as */
    private array $ids = [];

    /** @var array<int, string> the flags last reported per UID, to tell mail apps what changed */
    private array $flagsSeen = [];

    /** @var array<string, Mime> */
    private array $mime = [];

    private string $out = '';

    public function __construct(private string $client = 'unknown') {}

    public function greeting(): string
    {
        return '* OK [CAPABILITY '.self::CAPABILITIES."] MegaWerk IMAP ready\r\n";
    }

    public function signedIn(): bool
    {
        return $this->mailbox !== null;
    }

    public function idling(): bool
    {
        return $this->idling !== null;
    }

    /** One command line, with any literals read in after their {n}. */
    public function handle(string $line): string
    {
        $this->out = '';
        $line = rtrim($line, "\r\n");

        if ($this->authenticating !== null) {
            $tag = $this->authenticating;
            $this->authenticating = null;

            return $this->finish($tag, fn () => $this->plain($line));
        }
        if ($this->idling !== null) {
            if (strtoupper(trim($line)) !== 'DONE') {
                return '';
            }
            $tag = $this->idling;
            $this->idling = null;

            return $this->finish($tag, fn () => 'IDLE terminated');
        }

        if (! preg_match('/^(\S+) (\S+)(?: (.*))?$/s', $line, $match)) {
            return "* BAD Command line not understood\r\n";
        }
        [, $tag, $name] = $match;

        return $this->finish($tag, fn () => $this->dispatch($tag, strtoupper($name), $match[3] ?? ''));
    }

    /** While idling: what changed in the folder since the last look. */
    public function poll(): string
    {
        $this->out = '';
        if ($this->idling !== null && $this->selected !== null) {
            $this->refresh(true);
        }

        return $this->out;
    }

    private function finish(string $tag, callable $run): string
    {
        try {
            $result = $run();
            if ($result === null) {
                // Waiting for more from the client (IDLE, AUTHENTICATE).
                return $this->out;
            }

            return $this->out."{$tag} OK {$result}\r\n";
        } catch (ImapError $error) {
            return $this->out."{$tag} {$error->status} ".($error->responseCode ? "[{$error->responseCode}] " : '').$error->getMessage()."\r\n";
        } catch (Throwable $error) {
            report($error);

            return $this->out."{$tag} NO [SERVERBUG] Something went wrong\r\n";
        }
    }

    private function dispatch(string $tag, string $name, string $rest): ?string
    {
        $args = $rest === '' ? [] : Parser::parse($rest);

        $any = match ($name) {
            'CAPABILITY' => fn () => $this->say('CAPABILITY '.self::CAPABILITIES) ?? 'CAPABILITY completed',
            'NOOP' => fn () => ($this->selected ? $this->refresh(true) : null) ?? 'NOOP completed',
            'LOGOUT' => function () {
                $this->closed = true;
                $this->say('BYE MegaWerk IMAP signing off');

                return 'LOGOUT completed';
            },
            'ID' => fn () => $this->say('ID ("name" "MegaWerk")') ?? 'ID completed',
            default => null,
        };
        if ($any) {
            return $any();
        }

        if (! $this->mailbox) {
            return match ($name) {
                'LOGIN' => $this->login((string) ($args[0] ?? ''), (string) ($args[1] ?? '')),
                'AUTHENTICATE' => $this->authenticate($tag, $args),
                default => throw new ImapError('BAD', 'Sign in first'),
            };
        }

        if ($name === 'UID') {
            $sub = strtoupper((string) array_shift($args));
            if (! in_array($sub, ['FETCH', 'SEARCH', 'STORE', 'COPY', 'MOVE', 'EXPUNGE'], true)) {
                throw new ImapError('BAD', 'Unknown UID command');
            }

            return $this->selectedCommand($sub, $args, true);
        }

        return match ($name) {
            'LOGIN', 'AUTHENTICATE' => throw new ImapError('BAD', 'Already signed in'),
            'SELECT', 'EXAMINE' => $this->select((string) ($args[0] ?? ''), $name === 'EXAMINE'),
            'LIST', 'LSUB' => $this->list($name, $args),
            'STATUS' => $this->status((string) ($args[0] ?? ''), (array) ($args[1] ?? [])),
            'CREATE' => $this->create((string) ($args[0] ?? '')),
            'DELETE' => $this->delete((string) ($args[0] ?? '')),
            'RENAME' => $this->rename((string) ($args[0] ?? ''), (string) ($args[1] ?? '')),
            'SUBSCRIBE', 'UNSUBSCRIBE' => "{$name} completed",
            'NAMESPACE' => $this->say('NAMESPACE (("" "/")) NIL NIL') ?? 'NAMESPACE completed',
            'ENABLE' => $this->say('ENABLED') ?? 'ENABLE completed',
            'APPEND' => $this->append($args),
            'IDLE' => $this->idle($tag),
            default => $this->selectedCommand($name, $args, false),
        };
    }

    private function selectedCommand(string $name, array $args, bool $byUid): string
    {
        if ($this->selected === null) {
            throw new ImapError('BAD', 'Select a folder first');
        }

        return match ($name) {
            'CHECK' => 'CHECK completed',
            'CLOSE' => $this->close(),
            'UNSELECT' => $this->unselect(),
            'EXPUNGE' => $this->expunge($byUid ? (string) ($args[0] ?? '') : null),
            'SEARCH' => $this->search($args, $byUid),
            'FETCH' => $this->fetch((string) ($args[0] ?? ''), $args[1] ?? '', $byUid),
            'STORE' => $this->store((string) ($args[0] ?? ''), (string) ($args[1] ?? ''), array_slice($args, 2), $byUid),
            'COPY', 'MOVE' => $this->copy((string) ($args[0] ?? ''), (string) ($args[1] ?? ''), $byUid, $name === 'MOVE'),
            default => throw new ImapError('BAD', 'Unknown command'),
        };
    }

    // --- Signing in -------------------------------------------------------

    private function login(string $user, string $password): string
    {
        $this->mailbox = AppPasswords::authenticate($user, $password, $this->client);
        if (! $this->mailbox) {
            throw new ImapError('NO', 'Wrong address or app password. Make an app password in Settings > Mail apps.', 'AUTHENTICATIONFAILED');
        }
        $this->folders = new Folders($this->mailbox);
        $this->say('CAPABILITY '.self::CAPABILITIES);

        return 'LOGIN completed';
    }

    private function authenticate(string $tag, array $args): ?string
    {
        if (strtoupper((string) ($args[0] ?? '')) !== 'PLAIN') {
            throw new ImapError('NO', 'Only PLAIN is supported');
        }
        if (isset($args[1])) {
            return $this->plain((string) $args[1]);
        }
        $this->authenticating = $tag;
        $this->out .= "+ \r\n";

        return null;
    }

    private function plain(string $response): string
    {
        if (trim($response) === '*') {
            throw new ImapError('BAD', 'Authentication cancelled');
        }
        $parts = explode("\0", (string) base64_decode(trim($response), true));
        if (count($parts) !== 3) {
            throw new ImapError('NO', 'Malformed credentials', 'AUTHENTICATIONFAILED');
        }

        return str_replace('LOGIN', 'AUTHENTICATE', $this->login($parts[1], $parts[2]));
    }

    // --- Folders ----------------------------------------------------------

    private function list(string $command, array $args): string
    {
        // LIST (SPECIAL-USE) "" "*" RETURN (…): selection options first, return options last.
        $specialOnly = is_array($args[0] ?? null) && in_array('SPECIAL-USE', array_map('strtoupper', array_filter($args[0], 'is_string')), true);
        if (is_array($args[0] ?? null)) {
            array_shift($args);
        }
        [$reference, $pattern] = [(string) ($args[0] ?? ''), (string) ($args[1] ?? '')];
        if ($pattern === '') {
            $this->say("{$command} (\\Noselect) \"/\" \"\"");

            return "{$command} completed";
        }
        $regex = '#^'.str_replace(['\*', '%'], ['.*', '[^/]*'], preg_quote($reference.self::decodeName($pattern), '#')).'$#i';
        $all = $this->folders->all();
        foreach ($all as $name => $folder) {
            if (! preg_match($regex, $name) || ($specialOnly && ! $folder['flag'])) {
                continue;
            }
            $children = collect(array_keys($all))->contains(fn ($other) => str_starts_with($other, $name.'/'));
            $attributes = array_filter([$children ? '\\HasChildren' : '\\HasNoChildren', $folder['flag']]);
            $this->say("{$command} (".implode(' ', $attributes).') "/" '.Imap::string(self::encodeName($name)));
        }

        return "{$command} completed";
    }

    private function status(string $encoded, array $items): string
    {
        $name = Folders::canonical(self::decodeName($encoded));
        $folder = $this->folders->find($name) ?? throw new ImapError('NO', 'No such folder', 'NONEXISTENT');
        $state = $this->folders->sync($name, $folder);
        $values = [];
        foreach ($items as $item) {
            $item = strtoupper((string) $item);
            $values[] = $item.' '.match ($item) {
                'MESSAGES' => count($state['uids']),
                'UIDNEXT' => $state['uidnext'],
                'UIDVALIDITY' => $state['uidvalidity'],
                'UNSEEN' => MailMessage::whereIn('id', $state['messages'])->where('read', false)->count(),
                'RECENT' => 0,
                default => throw new ImapError('BAD', 'Unknown status item'),
            };
        }
        $this->say('STATUS '.Imap::string(self::encodeName($name)).' ('.implode(' ', $values).')');

        return 'STATUS completed';
    }

    private function select(string $encoded, bool $readOnly): string
    {
        $this->unselect();
        $name = Folders::canonical(self::decodeName($encoded));
        $folder = $this->folders->find($name) ?? throw new ImapError('NO', 'No such folder', 'NONEXISTENT');
        $state = $this->folders->sync($name, $folder);
        [$this->selected, $this->folder, $this->readOnly] = [$name, $folder, $readOnly];
        [$this->uids, $this->ids] = [$state['uids'], $state['messages']];
        $this->flagsSeen = $this->flags($this->uids);

        $this->say('FLAGS '.self::FLAGS);
        $this->say('OK [PERMANENTFLAGS '.($readOnly ? '()' : self::FLAGS).'] Flags you can change');
        $this->say(count($this->uids).' EXISTS');
        $this->say('0 RECENT');
        $this->say("OK [UIDVALIDITY {$state['uidvalidity']}] UIDs valid");
        $this->say("OK [UIDNEXT {$state['uidnext']}] Predicted next UID");

        return ($readOnly ? '[READ-ONLY] EXAMINE' : '[READ-WRITE] SELECT').' completed';
    }

    private function unselect(): string
    {
        [$this->selected, $this->folder, $this->uids, $this->ids, $this->flagsSeen, $this->mime] = [null, null, [], [], [], []];

        return 'UNSELECT completed';
    }

    private function close(): string
    {
        if (! $this->readOnly) {
            $this->removeDeleted(null);
        }

        return str_replace('UNSELECT', 'CLOSE', $this->unselect());
    }

    private function create(string $encoded): string
    {
        $name = rtrim(self::decodeName($encoded), '/');
        if ($name === '' || $this->folders->find(Folders::canonical($name))) {
            throw new ImapError('NO', 'That folder exists already', 'ALREADYEXISTS');
        }
        $this->folders->createLabel($name);

        return 'CREATE completed';
    }

    private function delete(string $encoded): string
    {
        $folder = $this->folders->find(self::decodeName($encoded));
        if (! $folder || $folder['kind'] !== 'label') {
            throw new ImapError('NO', $folder ? 'System folders stay' : 'No such folder', $folder ? 'CANNOT' : 'NONEXISTENT');
        }
        // The messages stay; they lose the label.
        $this->mailbox->messages()->whereJsonContains('labels', $folder['label'])->get()->each(
            fn (MailMessage $message) => $message->update(['labels' => array_values(array_diff($message->labels, [$folder['label']]))])
        );
        $this->mailbox->labels()->whereKey($folder['label'])->delete();

        return 'DELETE completed';
    }

    private function rename(string $from, string $to): string
    {
        $folder = $this->folders->find(self::decodeName($from));
        if (! $folder || $folder['kind'] !== 'label') {
            throw new ImapError('NO', $folder ? 'System folders keep their names' : 'No such folder', $folder ? 'CANNOT' : 'NONEXISTENT');
        }
        $name = self::decodeName($to);
        if ($this->folders->find(Folders::canonical($name))) {
            throw new ImapError('NO', 'That folder exists already', 'ALREADYEXISTS');
        }
        $this->mailbox->labels()->whereKey($folder['label'])->update(['name' => mb_substr($name, 0, 100)]);

        return 'RENAME completed';
    }

    // --- Adding mail --------------------------------------------------------

    private function append(array $args): string
    {
        $encoded = (string) array_shift($args);
        $raw = (string) array_pop($args);
        $flags = is_array($args[0] ?? null) ? array_map('strtoupper', array_shift($args)) : [];
        $date = isset($args[0]) ? rescue(fn () => Carbon::createFromFormat('d-M-Y H:i:s O', trim((string) $args[0])), null, false) : null;
        $name = Folders::canonical(self::decodeName($encoded));
        $folder = $this->folders->find($name) ?? throw new ImapError('NO', 'No such folder', 'TRYCREATE');
        $raw = (string) preg_replace("/\r?\n/", "\r\n", $raw);
        $postman = app(Postman::class);

        if ($folder['kind'] === 'sent' && preg_match('/^Message-ID:\s*(<[^>]+>)/mi', $raw, $match)
            && ($existing = $this->mailbox->messages()->where('message_id', $match[1])->first())) {
            // Sent through our SMTP already: the copy the app saves is the same message.
            $message = $existing;
            $this->folders->add($folder, [$message]);
        } else {
            $labels = match ($folder['kind']) {
                'drafts' => [MailMessage::DRAFT],
                'sent' => [MailMessage::SENT],
                'inbox' => [MailMessage::INBOX],
                'important' => [MailMessage::IMPORTANT],
                'spam' => [MailMessage::SPAM],
                'trash' => [MailMessage::TRASH],
                'label' => [$folder['label']],
                default => [],
            };
            $message = $postman->import($this->mailbox, $raw, $labels, in_array('\\SEEN', $flags, true) || in_array($folder['kind'], ['drafts', 'sent'], true), $date);
            if ($folder['kind'] === 'starred' || in_array('\\FLAGGED', $flags, true)) {
                $message->update(['starred' => true]);
            }
        }
        $state = $this->folders->sync($name, $folder);
        $uid = $state['uids'][array_search($message->id, $state['messages'], true)] ?? null;

        return ($uid ? "[APPENDUID {$state['uidvalidity']} {$uid}] " : '').'APPEND completed';
    }

    // --- The selected folder ----------------------------------------------

    /** Catch up with changes made elsewhere: gone messages (EXPUNGE), new ones (EXISTS), changed flags (FETCH). */
    private function refresh(bool $report): ?string
    {
        $state = $this->folders->sync($this->selected, $this->folder);
        $now = array_flip($state['uids']);
        $uids = $this->uids;
        for ($i = count($uids) - 1; $i >= 0; $i--) {
            if (! isset($now[$uids[$i]])) {
                if ($report) {
                    $this->say(($i + 1).' EXPUNGE');
                }
                unset($this->flagsSeen[$uids[$i]]);
            }
        }
        $arrived = array_diff($state['uids'], $uids);
        [$this->uids, $this->ids] = [$state['uids'], $state['messages']];
        if ($report && $arrived) {
            $this->say(count($this->uids).' EXISTS');
        }
        foreach ($this->flags($this->uids) as $uid => $flags) {
            if (isset($this->flagsSeen[$uid]) && $this->flagsSeen[$uid] !== $flags && $report) {
                $this->say(($this->sequenceOf($uid)).' FETCH (UID '.$uid.' FLAGS ('.$flags.'))');
            }
            $this->flagsSeen[$uid] = $flags;
        }

        return null;
    }

    private function idle(string $tag): ?string
    {
        $this->idling = $tag;
        $this->out .= "+ idling\r\n";

        return null;
    }

    /** @return array<int, int> the UIDs a set names, as UIDs or as sequence numbers */
    private function pick(string $set, bool $byUid): array
    {
        if ($byUid) {
            // "*" in a UID set means the largest UID there is, even when the range starts above it.
            $existing = $this->uids;
            $picked = Imap::set($set, $existing);
            if ($picked === [] && $existing !== [] && str_contains($set, '*')) {
                $picked = [max($existing)];
            }

            return $picked;
        }
        $sequences = Imap::set($set, range(1, max(1, count($this->uids))));

        return array_values(array_filter(array_map(fn ($sequence) => $this->uids[$sequence - 1] ?? null, $sequences)));
    }

    private function sequenceOf(int $uid): int
    {
        return (int) array_search($uid, $this->uids, true) + 1;
    }

    private function messageIdOf(int $uid): ?string
    {
        $index = array_search($uid, $this->uids, true);

        return $index === false ? null : $this->ids[$index];
    }

    /** @param array<int, int> $uids @return Collection<int, MailMessage> by UID */
    private function messages(array $uids): Collection
    {
        $ids = array_filter(array_map(fn ($uid) => $this->messageIdOf($uid), $uids));
        $models = MailMessage::where('mailbox_id', $this->mailbox->id)->whereIn('id', $ids)->get()->keyBy('id');

        return collect($uids)->mapWithKeys(fn ($uid) => [$uid => $models[$this->messageIdOf($uid)] ?? null])->filter();
    }

    /** @return array<int, object> the folder's UID rows (deleted, answered) */
    private function rows(array $uids): array
    {
        return DB::table('mail_imap_uids')->where('mailbox_id', $this->mailbox->id)->where('folder', $this->selected)
            ->whereIn('uid', $uids)->get()->keyBy('uid')->all();
    }

    /** @return array<int, string> UID => "\Seen \Flagged" */
    private function flags(array $uids): array
    {
        $rows = $this->rows($uids);
        $flags = [];
        foreach ($this->messages($uids) as $uid => $message) {
            $flags[$uid] = self::flagsOf($message, $rows[$uid] ?? null);
        }

        return $flags;
    }

    private static function flagsOf(MailMessage $message, ?object $row): string
    {
        return implode(' ', array_filter([
            $row?->answered ? '\\Answered' : null,
            $message->starred ? '\\Flagged' : null,
            $row?->deleted ? '\\Deleted' : null,
            $message->read ? '\\Seen' : null,
            $message->hasLabel(MailMessage::DRAFT) ? '\\Draft' : null,
        ]));
    }

    // --- FETCH --------------------------------------------------------------

    private function fetch(string $set, string|array $items, bool $byUid): string
    {
        $items = is_array($items) ? $items : match (strtoupper($items)) {
            'ALL' => ['FLAGS', 'INTERNALDATE', 'RFC822.SIZE', 'ENVELOPE'],
            'FAST' => ['FLAGS', 'INTERNALDATE', 'RFC822.SIZE'],
            'FULL' => ['FLAGS', 'INTERNALDATE', 'RFC822.SIZE', 'ENVELOPE', 'BODY'],
            default => [$items],
        };
        $items = array_map('strval', $items);
        if ($byUid && ! in_array('UID', array_map('strtoupper', $items), true)) {
            array_unshift($items, 'UID');
        }
        $uids = $this->pick($set, $byUid);
        $rows = $this->rows($uids);
        foreach ($this->messages($uids) as $uid => $message) {
            $parts = [];
            $markSeen = false;
            foreach ($items as $item) {
                $upper = strtoupper($item);
                if (preg_match('/^(BODY(?:\.PEEK)?|BINARY(?:\.PEEK)?)\[([^\]]*)\](?:<(\d+)(?:\.(\d+))?>)?$/i', $item, $match)) {
                    $peek = str_contains(strtoupper($match[1]), 'PEEK');
                    $data = $this->mime($message)->section($match[2]);
                    if ($data !== null && isset($match[3]) && $match[3] !== '') {
                        $data = substr($data, (int) $match[3], isset($match[4]) && $match[4] !== '' ? (int) $match[4] : null);
                    }
                    $parts[] = 'BODY['.$match[2].']'.(isset($match[3]) && $match[3] !== '' ? '<'.$match[3].'>' : '').' '.($data === null ? 'NIL' : Imap::literal($data));
                    $markSeen = $markSeen || ! $peek;

                    continue;
                }
                $parts[] = match ($upper) {
                    'UID' => "UID {$uid}",
                    'FLAGS' => 'FLAGS (#FLAGS#)',
                    'INTERNALDATE' => 'INTERNALDATE "'.Imap::date($message->sent_at ?? $message->created_at).'"',
                    'RFC822.SIZE' => 'RFC822.SIZE '.$this->mime($message)->size(),
                    'ENVELOPE' => 'ENVELOPE '.$this->mime($message)->envelope(),
                    'BODYSTRUCTURE' => 'BODYSTRUCTURE '.$this->mime($message)->bodyStructure(),
                    'BODY' => 'BODY '.$this->mime($message)->bodyStructure(false),
                    'RFC822' => 'RFC822 '.Imap::literal($this->mime($message)->section('')),
                    'RFC822.HEADER' => 'RFC822.HEADER '.Imap::literal($this->mime($message)->section('HEADER')),
                    'RFC822.TEXT' => 'RFC822.TEXT '.Imap::literal($this->mime($message)->section('TEXT')),
                    'X-GM-MSGID', 'X-GM-THRID', 'MODSEQ' => throw new ImapError('BAD', "Unsupported item {$item}"),
                    default => throw new ImapError('BAD', "Unknown item {$item}"),
                };
                $markSeen = $markSeen || in_array($upper, ['RFC822', 'RFC822.TEXT'], true);
            }
            $wasRead = $message->read;
            if ($markSeen && ! $message->read && ! $this->readOnly) {
                $message->update(['read' => true]);
            }
            $flags = self::flagsOf($message, $rows[$uid] ?? null);
            if (! $wasRead && $message->read && ! in_array('FLAGS', array_map('strtoupper', $items), true)) {
                // A fetch that marks a message read says so.
                $parts[] = 'FLAGS (#FLAGS#)';
            }
            $this->flagsSeen[$uid] = $flags;
            $this->out .= '* '.$this->sequenceOf($uid).' FETCH ('.str_replace('#FLAGS#', $flags, implode(' ', $parts)).")\r\n";
        }

        return ($byUid ? 'UID ' : '').'FETCH completed';
    }

    private function mime(MailMessage $message): Mime
    {
        return $this->mime[$message->id] ??= new Mime(RawMessages::get($message));
    }

    // --- STORE, COPY, MOVE, EXPUNGE ------------------------------------------

    private function store(string $set, string $operation, array $values, bool $byUid): string
    {
        if ($this->readOnly) {
            throw new ImapError('NO', 'The folder is open read-only');
        }
        $operation = strtoupper($operation);
        if (! preg_match('/^([+-]?)FLAGS(\.SILENT)?$/', $operation, $match)) {
            throw new ImapError('BAD', 'Unknown STORE operation');
        }
        $flags = array_map('strtoupper', is_array($values[0] ?? null) ? $values[0] : $values);
        $mode = $match[1];
        $uids = $this->pick($set, $byUid);
        $want = fn (string $flag, bool $current) => match ($mode) {
            '+' => $current || in_array($flag, $flags, true),
            '-' => $current && ! in_array($flag, $flags, true),
            default => in_array($flag, $flags, true),
        };
        $rows = $this->rows($uids);
        foreach ($this->messages($uids) as $uid => $message) {
            $row = $rows[$uid] ?? null;
            $message->update(['read' => $want('\\SEEN', $message->read), 'starred' => $want('\\FLAGGED', $message->starred)]);
            DB::table('mail_imap_uids')->where('mailbox_id', $this->mailbox->id)->where('folder', $this->selected)->where('uid', $uid)
                ->update(['deleted' => $want('\\DELETED', (bool) $row?->deleted), 'answered' => $want('\\ANSWERED', (bool) $row?->answered)]);
        }
        foreach ($this->flags($uids) as $uid => $flags) {
            $this->flagsSeen[$uid] = $flags;
            if (empty($match[2])) {
                $this->say($this->sequenceOf($uid).' FETCH ('.($byUid ? "UID {$uid} " : '')."FLAGS ({$flags}))");
            }
        }

        return ($byUid ? 'UID ' : '').'STORE completed';
    }

    private function copy(string $set, string $encoded, bool $byUid, bool $move): string
    {
        if ($move && $this->readOnly) {
            throw new ImapError('NO', 'The folder is open read-only');
        }
        $name = Folders::canonical(self::decodeName($encoded));
        $target = $this->folders->find($name) ?? throw new ImapError('NO', 'No such folder', 'TRYCREATE');
        if (in_array($target['kind'], ['sent', 'drafts'], true) && $name !== $this->selected) {
            throw new ImapError('NO', 'Only mail you send goes in Sent, and drafts are made by writing them', 'CANNOT');
        }
        $uids = $this->pick($set, $byUid);
        $messages = $this->messages($uids);
        if ($messages->isEmpty()) {
            return ($byUid ? 'UID ' : '').($move ? 'MOVE' : 'COPY').' completed';
        }
        $this->folders->add($target, $messages->values());
        $state = $this->folders->sync($name, $target);
        $destination = array_map(fn (MailMessage $message) => $state['uids'][array_search($message->id, $state['messages'], true)] ?? null, $messages->values()->all());
        $code = "COPYUID {$state['uidvalidity']} ".Imap::compact($messages->keys()->all()).' '.Imap::compact(array_filter($destination));

        if (! $move) {
            return "[{$code}] ".($byUid ? 'UID ' : '').'COPY completed';
        }
        $this->say("OK [{$code}] Moved");
        // Still in this folder after landing in the other (moving out of All Mail, say)? Then take it out.
        $still = $this->folders->messages($this->folder)->whereIn('id', $messages->pluck('id'))->get();
        if ($this->folder['kind'] !== 'all') {
            $this->folders->remove($this->folder, $still);
        }
        $this->refresh(true);

        return ($byUid ? 'UID ' : '').'MOVE completed';
    }

    private function expunge(?string $uidSet): string
    {
        if ($this->readOnly) {
            throw new ImapError('NO', 'The folder is open read-only');
        }
        $this->removeDeleted($uidSet);
        $this->refresh(true);

        return ($uidSet !== null ? 'UID ' : '').'EXPUNGE completed';
    }

    /** Take the messages marked \Deleted out of the folder (only those in the UID set, for UID EXPUNGE). */
    private function removeDeleted(?string $uidSet): void
    {
        $query = DB::table('mail_imap_uids')->where('mailbox_id', $this->mailbox->id)->where('folder', $this->selected)->where('deleted', true);
        $uids = $query->pluck('uid')->map(fn ($uid) => (int) $uid)->all();
        if ($uidSet !== null) {
            $uids = array_values(array_intersect($uids, Imap::set($uidSet, $this->uids)));
        }
        $messages = $this->messages($uids);
        if ($messages->isNotEmpty()) {
            $still = $this->folders->messages($this->folder)->whereIn('id', $messages->pluck('id'))->get();
            $this->folders->remove($this->folder, $still);
        }
    }

    // --- SEARCH ----------------------------------------------------------------

    private function search(array $args, bool $byUid): string
    {
        $first = fn () => is_string($args[0] ?? null) ? strtoupper($args[0]) : null;
        if ($first() === 'CHARSET') {
            $args = array_slice($args, 2);
        }
        if ($first() === 'RETURN') {
            $args = array_slice($args, 2);
        }
        $messages = $this->messages($this->uids);
        $rows = $this->rows($this->uids);
        $found = [];
        foreach ($messages as $uid => $message) {
            $criteria = $args;
            if ($this->matches($criteria, $message, $rows[$uid] ?? null, $uid, true)) {
                $found[] = $byUid ? $uid : $this->sequenceOf($uid);
            }
        }
        $this->say('SEARCH'.($found ? ' '.implode(' ', $found) : ''));

        return ($byUid ? 'UID ' : '').'SEARCH completed';
    }

    /** Whether a message meets the criteria; consumes them one key at a time (all of them, when $all). */
    private function matches(array &$criteria, MailMessage $message, ?object $row, int $uid, bool $all = false): bool
    {
        $result = true;
        do {
            $key = array_shift($criteria);
            if ($key === null) {
                break;
            }
            $result = $this->criterion($key, $criteria, $message, $row, $uid) && $result;
        } while ($all && $criteria !== []);

        return $result;
    }

    private function criterion(string|array $key, array &$criteria, MailMessage $message, ?object $row, int $uid): bool
    {
        if (is_array($key)) {
            return $this->matches($key, $message, $row, $uid, true);
        }
        $contains = fn (?string $haystack, string $needle) => str_contains(mb_strtolower((string) $haystack), mb_strtolower($needle));
        $people = fn (array $list) => collect($list)->map(fn ($person) => ($person['name'] ?? '').' <'.$person['email'].'>')->implode(', ');
        $date = function () use (&$criteria) {
            return Carbon::createFromFormat('!j-M-Y', (string) array_shift($criteria));
        };
        $day = ($message->sent_at ?? $message->created_at)->copy()->startOfDay();
        $upper = strtoupper($key);

        return match ($upper) {
            'ALL', 'OLD' => true,
            'RECENT' => false,
            // No keywords here: no message has one, every message lacks one.
            'KEYWORD', 'UNKEYWORD' => array_shift($criteria) !== null && $upper === 'UNKEYWORD',
            'ANSWERED' => (bool) $row?->answered,
            'UNANSWERED' => ! $row?->answered,
            'DELETED' => (bool) $row?->deleted,
            'UNDELETED' => ! $row?->deleted,
            'DRAFT' => $message->hasLabel(MailMessage::DRAFT),
            'UNDRAFT' => ! $message->hasLabel(MailMessage::DRAFT),
            'FLAGGED' => $message->starred,
            'UNFLAGGED' => ! $message->starred,
            'SEEN' => $message->read,
            'UNSEEN', 'NEW' => ! $message->read,
            'FROM' => $contains($message->from_name.' <'.$message->from_email.'>', (string) array_shift($criteria)),
            'TO' => $contains($people($message->to ?? []), (string) array_shift($criteria)),
            'CC' => $contains($people($message->cc ?? []), (string) array_shift($criteria)),
            'BCC' => $contains($people($message->bcc ?? []), (string) array_shift($criteria)),
            'SUBJECT' => $contains($message->subject, (string) array_shift($criteria)),
            'BODY' => $contains($message->text, (string) array_shift($criteria)),
            'TEXT' => (fn ($needle) => $contains($message->subject.' '.$message->text.' '.$message->from_email.' '.$people($message->to ?? []), $needle))((string) array_shift($criteria)),
            'HEADER' => (function () use (&$criteria, $message, $contains) {
                $name = strtolower((string) array_shift($criteria));
                $value = (string) array_shift($criteria);
                if ($name === 'message-id') {
                    return $contains($message->message_id, $value);
                }
                $fields = (string) $this->mime($message)->section('HEADER.FIELDS ('.$name.')');

                return trim($fields) !== '' && ($value === '' || $contains($fields, $value));
            })(),
            'BEFORE', 'SENTBEFORE' => $day->lt($date()),
            'ON', 'SENTON' => $day->equalTo($date()),
            'SINCE', 'SENTSINCE' => $day->gte($date()),
            'LARGER' => $this->mime($message)->size() > (int) array_shift($criteria),
            'SMALLER' => $this->mime($message)->size() < (int) array_shift($criteria),
            'UID' => in_array($uid, $this->pick((string) array_shift($criteria), true), true),
            'NOT' => ! $this->matches($criteria, $message, $row, $uid),
            'OR' => (function () use (&$criteria, $message, $row, $uid) {
                $left = $this->matches($criteria, $message, $row, $uid);
                $right = $this->matches($criteria, $message, $row, $uid);

                return $left || $right;
            })(),
            default => preg_match('/^[\d*:,]+$/', $key)
                ? in_array($uid, $this->pick($key, false), true)
                : throw new ImapError('BAD', "Unknown search key {$key}"),
        };
    }

    // --- Helpers -------------------------------------------------------------

    /** An untagged response line; returns null so it can stand in a ?? chain. */
    private function say(string $line): null
    {
        $this->out .= "* {$line}\r\n";

        return null;
    }

    /** Folder names travel in modified UTF-7 (RFC 3501 §5.1.3). */
    public static function encodeName(string $name): string
    {
        return preg_match('/[^\x20-\x7e]|&/', $name) ? mb_convert_encoding($name, 'UTF7-IMAP', 'UTF-8') : $name;
    }

    public static function decodeName(string $name): string
    {
        return str_contains($name, '&') ? mb_convert_encoding($name, 'UTF-8', 'UTF7-IMAP') : $name;
    }
}
