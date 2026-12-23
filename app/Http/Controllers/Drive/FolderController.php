<?php

namespace App\Http\Controllers\Drive;

use App\Enums\DriveItemType;
use App\Http\Controllers\Controller;
use App\Rules\DriveFolder;
use App\Rules\DriveItemName;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\ValidationException;

class FolderController extends Controller
{
    public function store(Request $request): RedirectResponse|JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255', new DriveItemName],
            'parent_id' => ['nullable', 'string', new DriveFolder($request->user())],
        ]);

        $folder = $request->user()->driveItems()->create([...$data, 'type' => DriveItemType::Folder]);

        return $request->wantsJson() ? response()->json(['id' => $folder->id], 201) : back();
    }

    /**
     * Folder upload: makes the folders a dropped or chosen folder holds (by their paths, parents first)
     * and says which id each path got, so its files can be uploaded into them.
     */
    public function tree(Request $request): JsonResponse
    {
        $data = $request->validate([
            'parent_id' => ['nullable', 'string', new DriveFolder($request->user())],
            'paths' => ['required', 'array', 'max:2000'],
            'paths.*' => ['required', 'string', 'max:1000'],
        ]);

        $ids = [];
        $paths = collect($data['paths'])->map(fn (string $path) => trim($path, '/'))->filter()->unique()->sortBy(fn (string $path) => substr_count($path, '/'));
        foreach ($paths as $path) {
            $segments = explode('/', $path);
            $name = array_pop($segments);
            $parent = $segments ? ($ids[implode('/', $segments)] ?? null) : ($data['parent_id'] ?? null);
            Validator::make(['name' => $name], ['name' => ['required', 'max:255', new DriveItemName]])->validate();
            if ($segments && ! $parent) {
                throw ValidationException::withMessages(['paths' => "The folder “{$path}” is missing its parent."]);
            }
            $ids[$path] = $request->user()->driveItems()->create(['name' => $name, 'parent_id' => $parent, 'type' => DriveItemType::Folder])->id;
        }

        return response()->json(['folders' => $ids], 201);
    }
}
