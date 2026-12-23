<?php

namespace App\Http\Controllers\Help;

use App\Http\Controllers\Controller;
use App\Support\Help\HelpPages;
use Inertia\Inertia;
use Inertia\Response;

/** The public help pages: how MegaWerk's apps and settings work. */
class HelpController extends Controller
{
    public function index(): Response
    {
        return Inertia::render('help/index', ['pages' => $this->contents()]);
    }

    public function show(string $page): Response
    {
        $found = HelpPages::find($page);
        abort_unless($found, 404);

        return Inertia::render('help/show', ['page' => $found, 'pages' => $this->contents()]);
    }

    /** Every page without its body: for the sidebar and the search. */
    private function contents(): array
    {
        return HelpPages::all()->map(fn (array $page) => collect($page)->except('html')->all())->values()->all();
    }
}
