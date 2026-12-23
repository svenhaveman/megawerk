<?php

namespace App\Support\Imap;

use RuntimeException;

/** A command that ends in NO or BAD, with an optional response code ("TRYCREATE"). */
class ImapError extends RuntimeException
{
    public function __construct(public string $status, string $message, public ?string $responseCode = null)
    {
        parent::__construct($message);
    }
}
