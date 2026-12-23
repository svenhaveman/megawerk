#!/bin/sh
# The demo instance the help pages' screenshots are taken from: its own SQLite database and storage folder,
# filled by DocsDemoSeeder with a made-up organization. It never touches your own database or files.
#
#   sh scripts/help-demo.sh          build it again from scratch
#   sh scripts/help-demo.sh serve    then serve it on http://127.0.0.1:8002 (sign in: emma@brightwater.example / password)
set -e
cd "$(dirname "$0")/.."
ROOT="$(pwd)"
export DB_CONNECTION=sqlite DB_DATABASE="$ROOT/database/docs-demo.sqlite" LARAVEL_STORAGE_PATH="$ROOT/storage/docs-demo"
# No collaboration server: documents save over plain HTTP, so they open without one.
export MAIL_DOMAIN=brightwater.example APP_URL=http://127.0.0.1:8002 MAIL_MAILER=array COLLAB_URL= MAIL_CLOUD_DOMAIN=example.com
# Several organizations, with mail apps switched on.
export MEGAWERK_EDITION=cloud MAIL_IMAP_HOST=mail.brightwater.example MAIL_MX_HOST=mail.brightwater.example

if [ "$1" = "serve" ]; then
    cd public && exec php -S 127.0.0.1:8002 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php
fi

# Belt and braces: only ever rebuild the demo database.
[ "$(php artisan tinker --execute 'echo config("database.connections.sqlite.database");')" = "$DB_DATABASE" ] || { echo "Not the demo database; stopping."; exit 1; }
rm -rf "$LARAVEL_STORAGE_PATH" && mkdir -p "$LARAVEL_STORAGE_PATH"/app/private "$LARAVEL_STORAGE_PATH"/app/public "$LARAVEL_STORAGE_PATH"/framework/cache/data "$LARAVEL_STORAGE_PATH"/framework/sessions "$LARAVEL_STORAGE_PATH"/framework/views "$LARAVEL_STORAGE_PATH"/logs
rm -f "$DB_DATABASE" && touch "$DB_DATABASE"
php artisan migrate:fresh --force --seed --seeder='Database\Seeders\DocsDemoSeeder'
