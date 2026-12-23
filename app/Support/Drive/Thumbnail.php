<?php

namespace App\Support\Drive;

use App\Models\DriveItem;
use GdImage;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\Process\ExecutableFinder;
use Throwable;

/**
 * A small WebP picture of an uploaded image, or of a PDF's first page, for Drive's grid. Made the first
 * time someone looks, stored next to the file (in Object Storage in production), and made again when the
 * file's bytes change (see DriveItem). Served only through drive.items.thumbnail, which checks access.
 */
class Thumbnail
{
    /** Width and height it fits in: sharp on a high-density screen at the size of a grid card. */
    private const SIZE = 640;

    private const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

    /** Larger images would need more memory than a request has; they keep their icon. */
    private const MAX_PIXELS = 50_000_000;

    private const MAX_PDF_BYTES = 100 * 1024 * 1024;

    public static function supports(DriveItem $item): bool
    {
        return $item->path && (in_array($item->mime_type, self::IMAGE_TYPES, true) || $item->mime_type === 'application/pdf');
    }

    /** Where the thumbnail is on the item's disk, made now if there's none yet; null when there can't be one. */
    public static function for(DriveItem $item): ?string
    {
        if ($item->thumbnail !== null) {
            return $item->thumbnail ?: null;
        }
        if (! self::supports($item) || ($item->mime_type === 'application/pdf' && ! self::canRenderPdf())) {
            return null;
        }

        $source = tempnam(sys_get_temp_dir(), 'thumb');
        try {
            $image = self::render($item, $source);
            if (! $image) {
                $item->forceFill(['thumbnail' => ''])->saveQuietly();

                return null;
            }
            ob_start();
            imagewebp($image, null, 80);
            $path = 'thumbnails/'.$item->id.'/'.Str::random(20).'.webp';
            Storage::disk($item->disk)->put($path, ob_get_clean());
            $item->forceFill(['thumbnail' => $path])->saveQuietly();

            return $path;
        } catch (Throwable $exception) {
            Log::warning("No thumbnail for drive item {$item->id}: {$exception->getMessage()}");
            $item->forceFill(['thumbnail' => ''])->saveQuietly();

            return null;
        } finally {
            @unlink($source);
            @unlink($source.'.png');
        }
    }

    /** Remove the thumbnail, for when the file changes or goes. */
    public static function forget(DriveItem $item): void
    {
        $path = $item->getOriginal('thumbnail');
        if ($path) {
            Storage::disk($item->getOriginal('disk') ?? $item->disk)->delete($path);
        }
    }

    private static function render(DriveItem $item, string $source): ?GdImage
    {
        $disk = Storage::disk($item->disk);
        if ($item->mime_type === 'application/pdf' && $disk->size($item->path) > self::MAX_PDF_BYTES) {
            return null;
        }
        $read = $disk->readStream($item->path);
        $write = fopen($source, 'wb');
        stream_copy_to_stream($read, $write);
        fclose($write);
        is_resource($read) && fclose($read);

        if ($item->mime_type === 'application/pdf') {
            // The first page only, at thumbnail size; a PDF that takes too long keeps its icon.
            $result = Process::timeout(20)->run(['pdftoppm', '-f', '1', '-l', '1', '-singlefile', '-png', '-scale-to', (string) self::SIZE, $source, $source]);
            if (! $result->successful() || ! is_file($source.'.png')) {
                return null;
            }
            $source .= '.png';
        }

        $size = @getimagesize($source);
        if (! $size || $size[0] * $size[1] > self::MAX_PIXELS) {
            return null;
        }
        $limit = ini_get('memory_limit');
        ini_set('memory_limit', '1024M');
        try {
            $image = @imagecreatefromstring(file_get_contents($source));
            if (! $image) {
                return null;
            }
            $image = self::upright($image, $item->mime_type === 'image/jpeg' ? $source : null);

            return self::shrink($image);
        } finally {
            ini_set('memory_limit', $limit);
        }
    }

    /** Photos are often stored sideways, with a note in their EXIF data on how to turn them. */
    private static function upright(GdImage $image, ?string $jpeg): GdImage
    {
        $orientation = $jpeg && function_exists('exif_read_data') ? (@exif_read_data($jpeg)['Orientation'] ?? 1) : 1;
        $turned = match ((int) $orientation) {
            3 => imagerotate($image, 180, 0),
            6 => imagerotate($image, -90, 0),
            8 => imagerotate($image, 90, 0),
            default => $image,
        };

        return $turned ?: $image;
    }

    private static function shrink(GdImage $image): GdImage
    {
        [$width, $height] = [imagesx($image), imagesy($image)];
        $scale = min(1, self::SIZE / max($width, $height));
        $small = imagecreatetruecolor(max(1, (int) round($width * $scale)), max(1, (int) round($height * $scale)));
        imagealphablending($small, false);
        imagesavealpha($small, true);
        imagefill($small, 0, 0, imagecolorallocatealpha($small, 0, 0, 0, 127));
        imagecopyresampled($small, $image, 0, 0, 0, 0, imagesx($small), imagesy($small), $width, $height);

        return $small;
    }

    private static function canRenderPdf(): bool
    {
        static $available;

        return $available ??= (new ExecutableFinder)->find('pdftoppm') !== null;
    }
}
