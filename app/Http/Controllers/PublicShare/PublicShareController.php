<?php

namespace App\Http\Controllers\PublicShare;

use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Models\DriveItem;
use App\Support\Docs\HtmlExport;
use App\Support\Sheets\SpreadsheetFile;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Inertia\Inertia;
use PhpOffice\PhpSpreadsheet\IOFactory;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\Response as HttpResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * "Anyone with the link": a shared item opens read-only without signing in. Folders show what's in
 * them, documents and spreadsheets as pages, presentations as slides, files to preview and download.
 * Nothing else of the owner's is reachable: only the item, what's inside a shared folder, and the
 * images placed in a shared document or presentation.
 */
class PublicShareController extends Controller
{
    private const INLINE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/ogg', 'audio/wav'];

    public function show(Request $request, string $token, ?string $item = null): HttpResponse
    {
        $root = $this->root($token);
        $current = $item ? $this->within($root, $item) : $root;

        return Inertia::render('public/show', [
            'token' => $token,
            'root' => $root->only('id', 'name'),
            'item' => [...$current->only('id', 'name', 'type', 'mime_type', 'size', 'updated_at'), 'owner' => $current->owner->name],
            // The folders between the shared one and this item, for the path at the top.
            'path' => $current->is($root) ? [] : $current->ancestors()->skipUntil(fn (DriveItem $folder) => $folder->is($root))->skip(1)->map->only('id', 'name')->values(),
            ...$this->extra($current, $token),
        ])->toResponse($request)->header('X-Robots-Tag', 'noindex, nofollow');
    }

    private function extra(DriveItem $current, string $token): array
    {
        return match ($current->type) {
            DriveItemType::Folder => ['children' => DriveItem::visible()->where('parent_id', $current->id)->foldersFirst()->get()->map->only('id', 'name', 'type', 'mime_type', 'size', 'updated_at')],
            DriveItemType::Document => ['html' => $this->images(HtmlExport::page($current->name, $current->document?->content ?? []), $token)],
            DriveItemType::Spreadsheet => ['html' => $this->sheets($current)],
            DriveItemType::Presentation => ['presentation' => json_decode($this->images(json_encode($current->document?->content ?? []), $token), true)],
            default => [],
        };
    }

    /** A file's bytes: to download, or to show in the page for types a browser can show safely. */
    public function raw(Request $request, string $token, string $item): StreamedResponse|HttpResponse
    {
        $root = $this->root($token);
        $file = $this->within($root, $item, attachments: true);
        abort_unless($file->type === DriveItemType::File && ! $file->pending && $file->path, 404);
        $inline = $request->boolean('inline') && in_array($file->mime_type, self::INLINE_TYPES, true);
        $fallback = str_replace(['%', '/', '\\', '"'], '', Str::ascii($file->name)) ?: 'download';
        $disk = Storage::disk($file->disk);

        if (config("filesystems.disks.{$file->disk}.driver") === 's3') {
            return redirect($disk->temporaryUrl($file->path, now()->addMinutes(5), [
                'ResponseContentType' => $inline ? $file->mime_type : 'application/octet-stream',
                'ResponseContentDisposition' => HeaderUtils::makeDisposition($inline ? 'inline' : 'attachment', $file->name, $fallback),
            ]));
        }

        return $disk->response($file->path, $file->name, [
            'Content-Type' => $inline ? $file->mime_type : 'application/octet-stream',
            'Content-Security-Policy' => 'sandbox',
            'X-Content-Type-Options' => 'nosniff',
            'X-Robots-Tag' => 'noindex, nofollow',
        ], $inline ? 'inline' : 'attachment');
    }

    /** Download a shared spreadsheet as Excel, or a document as a web page. */
    public function export(string $token, ?string $item = null): BinaryFileResponse|HttpResponse
    {
        $root = $this->root($token);
        $current = $item ? $this->within($root, $item) : $root;
        if ($current->type === DriveItemType::Spreadsheet) {
            $path = tempnam(sys_get_temp_dir(), 'public');
            SpreadsheetFile::export($current->document?->content ?? ['sheets' => []], $path);

            return response()->download($path, $current->name.'.xlsx')->deleteFileAfterSend();
        }
        abort_unless($current->type === DriveItemType::Document, 404);

        return response(HtmlExport::page($current->name, $current->document?->content ?? []), 200, [
            'Content-Type' => 'text/html; charset=utf-8',
            'Content-Disposition' => HeaderUtils::makeDisposition('attachment', $current->name.'.html', Str::ascii($current->name).'.html'),
        ]);
    }

    private function root(string $token): DriveItem
    {
        $root = DriveItem::where('public_token', $token)->with('owner', 'organization')->first();
        // Trashed, switched off by an admin, or on the demo, which shares nothing with the whole internet: the link doesn't work.
        abort_unless($root && ! $root->isTrashed() && ! $root->pending && $root->allowsPublicLink(), 404);

        return $root;
    }

    /** The shared item itself, something inside a shared folder, or (for files) an image in a shared document or presentation. */
    private function within(DriveItem $root, string $id, bool $attachments = false): DriveItem
    {
        if ($id === $root->id) {
            return $root;
        }
        $item = DriveItem::with('owner')->findOrFail($id);
        $inside = $root->isFolder() && ! $item->isTrashed() && ! $item->pending && ! $item->attachment && $root->isAncestorOf($item);
        $image = $attachments && $item->attachment && in_array($root->type, [DriveItemType::Document, DriveItemType::Presentation], true) && $item->parent_id === $root->id;
        abort_unless($inside || $image, 404);

        return $item;
    }

    /** Images in a document or presentation point at Drive, which needs signing in; point them at the public link. */
    private function images(string $content, string $token): string
    {
        return preg_replace_callback('#(?:https?://[^"\'\s]+)?/drive/items/([0-9a-z]{26})/download(?:\?inline=1)?#i', fn ($match) => route('public.raw', ['token' => $token, 'item' => strtolower($match[1]), 'inline' => 1], false), $content);
    }

    /** A spreadsheet as HTML tables with its formulas worked out (PhpSpreadsheet), one per sheet. */
    private function sheets(DriveItem $item): string
    {
        $path = tempnam(sys_get_temp_dir(), 'sheet').'.xlsx';
        try {
            SpreadsheetFile::export($item->document?->content ?? ['sheets' => []], $path);
            $writer = IOFactory::createWriter(IOFactory::load($path), 'Html');
            $writer->writeAllSheets();
            ob_start();
            $writer->save('php://output');

            return (string) ob_get_clean();
        } finally {
            @unlink($path);
        }
    }
}
