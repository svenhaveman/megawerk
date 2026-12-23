<?php

namespace App\Http\Controllers\Sheets;

use App\Actions\CreateDocument;
use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DocumentVersion;
use App\Models\DriveItem;
use App\Models\DriveItemShare;
use App\Rules\DriveFolder;
use App\Rules\DriveItemName;
use App\Support\Drive\Preview;
use App\Support\DriveAccess;
use App\Support\Sheets\SpreadsheetFile;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Throwable;

class SpreadsheetController extends Controller
{
    private const MAX_CONTENT_BYTES = 20 * 1024 * 1024;

    private const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

    public static function blank(): array
    {
        return ['type' => 'spreadsheet', 'sheets' => [['id' => 's1', 'name' => 'Sheet1', 'cells' => (object) [], 'cols' => (object) []]]];
    }

    public function index(Request $request): Response
    {
        $user = $request->user();
        $query = trim((string) $request->query('q'));

        $spreadsheets = DriveItem::visible()
            ->where('type', DriveItemType::Spreadsheet)
            ->where(fn ($mine) => $mine
                ->where('user_id', $user->id)
                ->orWhereIn('id', DriveItemShare::where('user_id', $user->id)->select('drive_item_id')))
            ->when($query !== '', fn ($items) => $items->whereRaw(
                "lower(name) like lower(?) escape '!'",
                ['%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $query).'%'],
            ))
            ->with('owner:id,name')
            ->withStarFor($user)
            ->latest('updated_at')
            ->limit(100)
            ->get()
            ->map(fn (DriveItem $sheet) => [
                ...$sheet->only('id', 'name', 'starred', 'updated_at'),
                'owner_name' => $sheet->user_id === $user->id ? null : $sheet->owner->name,
            ]);

        return Inertia::render('sheets/index', ['spreadsheets' => $spreadsheets, 'query' => $query]);
    }

    public function store(Request $request, CreateDocument $create): RedirectResponse
    {
        $data = $request->validate([
            'name' => ['nullable', 'string', 'max:255', new DriveItemName],
            'parent_id' => ['nullable', 'string', new DriveFolder($request->user())],
        ]);

        $item = $create($request->user(), $data['name'] ?? 'Untitled spreadsheet', $data['parent_id'] ?? null, self::blank(), DriveItemType::Spreadsheet);

        return to_route('sheets.show', $item);
    }

    public function show(Request $request, DriveItem $item, DriveAccess $access): Response|RedirectResponse
    {
        $this->authorizeSpreadsheet('view', $item);

        if ($item->isTrashed()) {
            return to_route($item->user_id === $request->user()->id ? 'drive.trash' : 'sheets.index');
        }

        return Inertia::render('sheets/show', [
            'spreadsheet' => [
                'id' => $item->id,
                'name' => $item->name,
                'starred' => $item->isStarredBy($request->user()),
                'content' => $item->document->content ?? self::blank(),
                'version' => $item->document->version,
                'role' => $access->roleFor($request->user(), $item),
                'owner_name' => $item->owner->name,
            ],
            'collabUrl' => config('collab.url'),
        ]);
    }

    /** Saves over plain HTTP when no collaboration server is configured. */
    public function update(Request $request, DriveItem $item): JsonResponse
    {
        $this->authorizeSpreadsheet('update', $item);
        abort_if($item->isTrashed(), 409, 'Restore the spreadsheet from the trash first.');
        abort_if(strlen($request->getContent()) > self::MAX_CONTENT_BYTES, 413, 'This spreadsheet is too large to save.');

        $request->validate([...DriveItemType::Spreadsheet->contentRules(), 'version' => ['required', 'integer']]);
        // validated() would drop the cell data, so read the whole tree.
        $content = $request->input('content');

        return DB::transaction(function () use ($request, $item, $content) {
            $document = $item->document()->lockForUpdate()->first();

            if ($document->version !== $request->integer('version')) {
                return response()->json(['message' => 'This spreadsheet changed somewhere else.', 'version' => $document->version], 409);
            }

            // The editor sends the thumbnail with the formulas worked out; without it, one is cut from the content.
            $preview = Preview::fromSpreadsheetEditor($request->input('preview')) ?? Preview::of($content);
            $document->update(['content' => $content, 'ydoc' => null, 'version' => $document->version + 1, 'preview' => $preview]);
            $item->update(['size' => strlen(json_encode($content))]);
            DocumentVersion::record($item, $content, $request->user()->id);

            return response()->json(['version' => $document->version]);
        });
    }

    /**
     * Opens an uploaded Excel, OpenDocument or CSV file in Sheets: the first
     * time it is converted into a spreadsheet next to it (the file itself is
     * left as it was), after that the same spreadsheet opens again.
     */
    public function import(Request $request, DriveItem $item, CreateDocument $create): RedirectResponse
    {
        Gate::authorize('view', $item);
        abort_unless($item->type === DriveItemType::File && ! $item->pending && ! $item->isTrashed(), 404);
        abort_unless(SpreadsheetFile::canImport($item->name), 404);

        $user = $request->user();
        $converted = DriveItem::visible()
            ->where('source_id', $item->id)
            ->where('type', DriveItemType::Spreadsheet)
            ->latest('id')
            ->get()
            ->first(fn (DriveItem $spreadsheet) => $user->can('view', $spreadsheet));

        if ($converted) {
            return to_route('sheets.show', $converted);
        }

        if ($item->size > self::MAX_IMPORT_BYTES) {
            return back()->with('notice', "“{$item->name}” is too large to open in Sheets. Download it instead.");
        }

        $base = tempnam(sys_get_temp_dir(), 'import');
        // The reader is picked by extension, so keep it.
        $local = $base.'.'.strtolower(pathinfo($item->name, PATHINFO_EXTENSION));

        try {
            file_put_contents($local, Storage::disk($item->disk)->readStream($item->path));
            $result = SpreadsheetFile::import($local);
        } catch (Throwable $exception) {
            report($exception);

            return back()->with('notice', "“{$item->name}” could not be read as a spreadsheet.");
        } finally {
            @unlink($base);
            @unlink($local);
        }

        // Next to the original when this person may add to that folder, otherwise in their own Drive.
        $parentId = $item->parent_id && $user->can('update', $item->parent) ? $item->parent_id : null;
        $spreadsheet = $create($user, pathinfo($item->name, PATHINFO_FILENAME) ?: 'Imported spreadsheet', $parentId, $result['content'], DriveItemType::Spreadsheet);
        $spreadsheet->update(['source_id' => $item->id, 'size' => strlen(json_encode($result['content']))]);

        $redirect = to_route('sheets.show', $spreadsheet);

        return $result['truncated']
            ? $redirect->with('notice', 'Only the first '.SpreadsheetFile::ROWS.' rows and '.SpreadsheetFile::COLS.' columns of each sheet were imported.')
            : $redirect;
    }

    /** Download as .xlsx, or as .ods with ?format=ods. */
    public function export(Request $request, DriveItem $item): BinaryFileResponse
    {
        $this->authorizeSpreadsheet('view', $item);
        $format = $request->query('format') === 'ods' ? 'ods' : 'xlsx';

        $path = tempnam(sys_get_temp_dir(), 'export');
        SpreadsheetFile::export($item->document->content ?? self::blank(), $path, $format);

        return response()
            ->download($path, "{$item->name}.{$format}", ['Content-Type' => $format === 'ods'
                ? 'application/vnd.oasis.opendocument.spreadsheet'
                : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
            ->deleteFileAfterSend();
    }

    private function authorizeSpreadsheet(string $ability, DriveItem $item): void
    {
        Gate::authorize($ability, $item);
        abort_unless($item->type === DriveItemType::Spreadsheet, 404);
    }
}
