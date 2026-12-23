<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Tasks: lists of to-dos with subtasks and due dates, shown in Calendar too. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('task_lists', function (Blueprint $table) {
            $table->ulid('id')->primary();
            $table->foreignId('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name');
            $table->unsignedInteger('position')->default(0);
            $table->timestamps();

            $table->index(['organization_id', 'user_id']);
        });

        Schema::create('tasks', function (Blueprint $table) {
            // The key comes first: PostgreSQL only accepts the self-reference below once id is unique.
            $table->ulid('id');
            $table->primary('id');
            $table->foreignUlid('task_list_id')->constrained()->cascadeOnDelete();
            // A subtask's task (one level).
            $table->foreignUlid('parent_id')->nullable()->constrained('tasks')->cascadeOnDelete();
            $table->string('title', 1024)->default('');
            $table->text('notes')->nullable();
            $table->date('due_date')->nullable();
            // A time of day on the due date, in the person's time zone (shown at that time in Calendar).
            $table->string('due_time', 5)->nullable();
            $table->boolean('starred')->default(false);
            $table->timestamp('completed_at')->nullable();
            $table->double('position')->default(0);
            $table->timestamps();

            $table->index(['task_list_id', 'parent_id', 'position']);
            $table->index(['task_list_id', 'due_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tasks');
        Schema::dropIfExists('task_lists');
    }
};
