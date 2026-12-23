<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class DriveItemName implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (preg_match('/[\/\\\\\x00-\x1f]/', $value) || in_array(trim($value), ['.', '..'], true)) {
            $fail('Names cannot contain slashes or control characters.');
        }
    }
}
