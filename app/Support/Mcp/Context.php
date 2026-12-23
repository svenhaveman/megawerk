<?php

namespace App\Support\Mcp;

use App\Models\McpConnection;
use App\Models\Organization;
use App\Models\User;

/** Who an MCP request is for: the person, the organization their connection is for, and the connection itself. */
final readonly class Context
{
    public function __construct(
        public User $user,
        public Organization $organization,
        public McpConnection $connection,
    ) {}

    /** The app's name, for the audit log. */
    public function app(): string
    {
        return (string) $this->connection->client?->name;
    }
}
