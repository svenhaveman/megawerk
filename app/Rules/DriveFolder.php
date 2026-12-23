<?php

namespace App\Rules;

use App\Enums\DriveItemType;
use App\Models\DriveItem;
use App\Models\User;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Support\Facades\Gate;

/** The value must be a folder, not in the trash, that the user may add items to. */
class DriveFolder implements ValidationRule
{
    public function __construct(private User $user) {}

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $folder = DriveItem::visible()->where('type', DriveItemType::Folder)->find($value);

        if (! $folder || Gate::forUser($this->user)->denies('update', $folder)) {
            $fail('The selected folder does not exist.');
        }
    }
}
