<?php

namespace App\Support\Help;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use League\CommonMark\GithubFlavoredMarkdownConverter;

/**
 * The help pages (/help): Markdown files in resources/help with a few lines of front matter (title, description,
 * section, order). Screenshots are named by file and served from public/images/help.
 */
class HelpPages
{
    public const SECTIONS = ['Getting started', 'Apps', 'Your settings', 'Admin console'];

    /** @return Collection<int, array{slug: string, title: string, description: string, section: string, order: int, headings: list<array{id: string, text: string, level: int}>, html: string}> */
    public static function all(): Collection
    {
        $directory = resource_path('help');
        $files = glob("{$directory}/*.md") ?: [];
        $version = md5(implode('|', array_map(fn ($file) => $file.filemtime($file), $files)).config('megawerk.source_url'));

        // Plain arrays in the cache (the cache won't hand back objects).
        return collect(Cache::rememberForever("help.pages.{$version}", fn () => collect($files)
            ->map(fn (string $file) => self::read($file))
            ->sortBy(fn (array $page) => [array_search($page['section'], self::SECTIONS, true), $page['order']])
            ->values()->all()));
    }

    public static function find(string $slug): ?array
    {
        return self::all()->firstWhere('slug', $slug);
    }

    private static function read(string $file): array
    {
        $text = (string) file_get_contents($file);
        $meta = [];
        if (preg_match('/^---\R(.*?)\R---\R/s', $text, $front)) {
            foreach (preg_split('/\R/', $front[1]) as $line) {
                if (str_contains($line, ':')) {
                    $meta[trim(Str::before($line, ':'))] = trim(Str::after($line, ':'));
                }
            }
            $text = substr($text, strlen($front[0]));
        }
        $text = self::source($text);
        $html = (new GithubFlavoredMarkdownConverter(['html_input' => 'strip', 'allow_unsafe_links' => false]))->convert($text)->getContent();

        // Headings get ids (for "On this page" and links); screenshots point at public/images/help and load lazily.
        $headings = [];
        $html = preg_replace_callback('/<h([23])>(.*?)<\/h\1>/s', function ($match) use (&$headings) {
            $plain = trim(html_entity_decode(strip_tags($match[2])));
            // The same heading twice gets "-2", so every anchor leads somewhere.
            $base = Str::slug($plain);
            $id = $base;
            for ($n = 2; in_array($id, array_column($headings, 'id'), true); $n++) {
                $id = "{$base}-{$n}";
            }
            $headings[] = ['id' => $id, 'text' => $plain, 'level' => (int) $match[1]];

            return "<h{$match[1]} id=\"{$id}\">{$match[2]}</h{$match[1]}>";
        }, $html);
        $html = preg_replace('/<img src="(?!https?:|\/)([^"]+)"/', '<img loading="lazy" src="/images/help/$1"', $html);

        return [
            'slug' => basename($file, '.md'),
            'title' => $meta['title'] ?? Str::headline(basename($file, '.md')),
            'description' => $meta['description'] ?? '',
            'section' => $meta['section'] ?? 'Apps',
            'order' => (int) ($meta['order'] ?? 99),
            'headings' => $headings,
            'html' => $html,
        ];
    }

    /**
     * Links to the source code (MEGAWERK_SOURCE_URL): {source}, and {install} for the installer in it. What's between
     * "if source" and "else" shows when it's set; what's between "else" and "end" when it isn't.
     */
    private static function source(string $text): string
    {
        $source = rtrim((string) config('megawerk.source_url'), '/');
        $text = preg_replace('/<!-- if source -->\R(.*?)<!-- else -->\R(.*?)<!-- end -->/s', $source !== '' ? '$1' : '$2', $text);

        return str_replace(['{source}', '{install}'], [$source, str_replace('https://github.com/', 'https://raw.githubusercontent.com/', $source).'/main/install/install.sh'], $text);
    }
}
