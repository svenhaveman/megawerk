<?php

namespace App\Enums;

/** What someone may do with a Drive item, from least to most. */
enum DriveRole: string
{
    case Viewer = 'viewer';
    case Commenter = 'commenter';
    case Editor = 'editor';
    case Owner = 'owner';

    /** Roles that can be given to other people. */
    public const SHAREABLE = ['viewer', 'commenter', 'editor'];

    public function rank(): int
    {
        return match ($this) {
            self::Viewer => 1,
            self::Commenter => 2,
            self::Editor => 3,
            self::Owner => 4,
        };
    }

    public function atLeast(self $role): bool
    {
        return $this->rank() >= $role->rank();
    }

    public static function highest(?self ...$roles): ?self
    {
        return collect($roles)->filter()->sortByDesc(fn (self $role) => $role->rank())->first();
    }
}
