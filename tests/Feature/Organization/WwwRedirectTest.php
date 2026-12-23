<?php

namespace Tests\Feature\Organization;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** www. in front of MegaWerk's own address goes on to the address itself, keeping the path. */
class WwwRedirectTest extends TestCase
{
    use RefreshDatabase;

    public function test_www_goes_on_to_the_app_address(): void
    {
        config(['app.url' => 'https://megawerk.example']);

        $this->get('https://www.megawerk.example/help/drive?section=share')
            ->assertStatus(301)
            ->assertRedirect('https://megawerk.example/help/drive?section=share');
        $this->get('https://megawerk.example/help')->assertOk();
    }
}
