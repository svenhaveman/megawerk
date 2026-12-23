<?php

namespace App\Http\Controllers\Settings;

use App\Http\Controllers\Controller;
use App\Support\Audit;
use App\Support\Export\DataExport;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Settings → Profile → Download your data: everything you have in your current organization, as a zip. */
class ExportController extends Controller
{
    public function mine(Request $request): BinaryFileResponse
    {
        $user = $request->user();
        $organization = $user->currentOrganization;
        abort_unless($organization, 409, 'Join or create an organization first.');
        Audit::record($organization, 'security.data_exported');

        return response()->download((new DataExport)->build($user, $organization), 'megawerk-'.Str::slug($organization->name).'-'.now()->format('Ymd').'.zip')->deleteFileAfterSend();
    }
}
