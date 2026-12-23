<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class ScheduleTest extends TestCase
{
    public function test_the_scheduler_runs_with_the_cron_token(): void
    {
        config(['services.cron.token' => 'secret']);
        Artisan::shouldReceive('call')->once()->with('schedule:run');

        $this->withToken('secret')->post('/internal/schedule')->assertNoContent();
    }

    public function test_the_scheduler_refuses_a_wrong_or_missing_token(): void
    {
        config(['services.cron.token' => 'secret']);

        $this->withToken('nope')->post('/internal/schedule')->assertForbidden();
        $this->post('/internal/schedule')->assertForbidden();

        config(['services.cron.token' => null]);
        $this->post('/internal/schedule')->assertForbidden();
    }
}
