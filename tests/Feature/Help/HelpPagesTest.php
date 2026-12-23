<?php

namespace Tests\Feature\Help;

use App\Support\Help\HelpPages;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/** The public help pages: every page listed and shown, with working screenshots and links. */
class HelpPagesTest extends TestCase
{
    use RefreshDatabase;

    public function test_anyone_can_read_the_help_pages(): void
    {
        $pages = HelpPages::all();
        $this->assertNotEmpty($pages);
        $this->get('/help')->assertOk()->assertInertia(fn (Assert $page) => $page->component('help/index')->has('pages', $pages->count())->missing('pages.0.html'));
        $first = $pages->first();
        $this->get("/help/{$first['slug']}")->assertOk()->assertInertia(fn (Assert $page) => $page->component('help/show')->where('page.title', $first['title']));
        $this->get('/help/no-such-page')->assertNotFound();
    }

    public function test_every_page_is_complete_and_its_screenshots_and_links_exist(): void
    {
        $slugs = HelpPages::all()->pluck('slug')->all();
        foreach (HelpPages::all() as $page) {
            $this->assertNotSame('', $page['description'], "{$page['slug']} needs a description");
            $this->assertContains($page['section'], HelpPages::SECTIONS, "{$page['slug']} has an unknown section");
            preg_match_all('/<img loading="lazy" src="\/images\/help\/([^"]+)"/', $page['html'], $images);
            foreach ($images[1] as $image) {
                $this->assertFileExists(public_path("images/help/{$image}"), "{$page['slug']} shows a missing screenshot");
            }
            // Links to other help pages (relative, like "mail#settings") must go somewhere, down to the heading.
            preg_match_all('/<a href="([a-z0-9-]+)(?:#([a-z0-9-]+))?"/', $page['html'], $links, PREG_SET_ORDER);
            foreach ($links as $link) {
                $this->assertContains($link[1], $slugs, "{$page['slug']} links to a missing page: {$link[1]}");
                if (isset($link[2])) {
                    $this->assertContains($link[2], array_column(HelpPages::find($link[1])['headings'], 'id'), "{$page['slug']} links to a missing heading: {$link[1]}#{$link[2]}");
                }
            }
        }
    }
}
