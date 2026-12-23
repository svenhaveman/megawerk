<?php

namespace App\Http\Controllers\Drive;

use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DriveItem;
use App\Support\Docs\HtmlExport;
use App\Support\Sheets\SpreadsheetFile;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use ZipArchive;

/**
 * Download several items, or a folder, as one .zip: files as they are, documents as web pages,
 * spreadsheets as Excel files, everything inside folders included (as far as the person may see it).
 */
class ZipController extends Controller
{
    private const MAX_FILES = 5000;

    /** @var list<string> */
    private array $temporary = [];

    /** @var list<string> */
    private array $left = [];

    private int $files = 0;

    private int $bytes = 0;

    public function __invoke(Request $request): BinaryFileResponse
    {
        $data = $request->validate(['ids' => ['required', 'array', 'min:1', 'max:500'], 'ids.*' => ['required', 'string']]);
        $items = DriveItem::visible()->whereIn('id', $data['ids'])->get();
        abort_if($items->isEmpty(), 404);
        $items->each(fn (DriveItem $item) => Gate::authorize('view', $item));

        $path = tempnam(sys_get_temp_dir(), 'zip');
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::OVERWRITE);
        try {
            $this->add($request, $zip, $items->all(), '');
            if ($this->left) {
                $zip->addFromString('Not included.txt', "These couldn't be put in the zip:\n\n".implode("\n", $this->left)."\n");
            }
            if ($zip->numFiles === 0) {
                $zip->addEmptyDir('empty');
            }
            $zip->close();
        } finally {
            array_map('unlink', array_filter($this->temporary, 'is_file'));
        }

        $name = $items->count() === 1 && $items->first()->isFolder() ? $items->first()->name : 'drive-download-'.now()->format('Ymd\THis');

        return response()->download($path, $name.'.zip', ['Content-Type' => 'application/zip'])->deleteFileAfterSend();
    }

    /** @param list<DriveItem> $items */
    private function add(Request $request, ZipArchive $zip, array $items, string $folder): void
    {
        $taken = [];
        $unique = function (string $name) use (&$taken): string {
            $base = pathinfo($name, PATHINFO_FILENAME);
            $extension = pathinfo($name, PATHINFO_EXTENSION);
            $candidate = $name;
            for ($n = 2; isset($taken[mb_strtolower($candidate)]); $n++) {
                $candidate = $base." ({$n})".($extension !== '' ? ".{$extension}" : '');
            }
            $taken[mb_strtolower($candidate)] = true;

            return $candidate;
        };

        foreach ($items as $item) {
            if (++$this->files > self::MAX_FILES || $this->bytes > config('drive.max_zip_size')) {
                $this->left[] = $folder.$item->name.' (the download is too large)';

                continue;
            }
            $safe = str_replace(['/', '\\'], '-', $item->name);
            match ($item->type) {
                DriveItemType::Folder => $this->folder($request, $zip, $item, $folder.$unique($safe).'/'),
                DriveItemType::File => $this->file($zip, $item, $folder.$unique($safe)),
                DriveItemType::Document => $zip->addFromString($folder.$unique($safe.'.html'), HtmlExport::page($item->name, $item->document?->content ?? [])),
                DriveItemType::Spreadsheet => $this->spreadsheet($zip, $item, $folder.$unique($safe.'.xlsx')),
                default => $this->left[] = $folder.$item->name.' (open it in Slides and use File → Download)',
            };
        }
    }

    private function folder(Request $request, ZipArchive $zip, DriveItem $folder, string $path): void
    {
        $zip->addEmptyDir(rtrim($path, '/'));
        $children = DriveItem::visible()->where('parent_id', $folder->id)->orderBy('name')->get()
            ->filter(fn (DriveItem $child) => $request->user()->can('view', $child))->values()->all();
        $this->add($request, $zip, $children, $path);
    }

    private function file(ZipArchive $zip, DriveItem $item, string $name): void
    {
        $local = tempnam(sys_get_temp_dir(), 'zipfile');
        $this->temporary[] = $local;
        $stream = Storage::disk($item->disk)->readStream($item->path);
        if (! $stream) {
            $this->left[] = $name.' (missing from storage)';

            return;
        }
        file_put_contents($local, $stream);
        $this->bytes += filesize($local);
        $zip->addFile($local, $name);
    }

    private function spreadsheet(ZipArchive $zip, DriveItem $item, string $name): void
    {
        $local = tempnam(sys_get_temp_dir(), 'zipsheet');
        $this->temporary[] = $local;
        SpreadsheetFile::export($item->document?->content ?? ['sheets' => []], $local);
        $zip->addFile($local, $name);
    }
}
