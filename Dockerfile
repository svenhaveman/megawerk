# syntax=docker/dockerfile:1

FROM node:24-alpine AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM serversideup/php:8.4-fpm-nginx AS app
ENV PHP_OPCACHE_ENABLE=1 \
    AUTORUN_ENABLED=true \
    AUTORUN_LARAVEL_MIGRATION_ISOLATION=true \
    AUTORUN_LARAVEL_STORAGE_LINK=false \
    LOG_CHANNEL=stderr \
    TRUSTED_PROXY=off \
    NGINX_FASTCGI_BUFFERS="16 32k" \
    NGINX_FASTCGI_BUFFER_SIZE=32k
# TRUSTED_PROXY: the image would otherwise take a visitor's address from a CF-Connecting-IP header, which anyone can
# send. MegaWerk looks at the proxies in TRUSTED_PROXIES itself (config/trustedproxy.php).
# The FastCGI buffers: a page's Link header, naming its scripts to preload, doesn't fit in the default 8 KB.
# PhpSpreadsheet (Excel import and export) and Drive's thumbnails need GD on top of the image's defaults;
# thumbnails also read photos' EXIF orientation, and draw a PDF's first page with Poppler's pdftoppm.
USER root
RUN install-php-extensions gd exif \
    && apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils \
    && rm -rf /var/lib/apt/lists/*
# The app sends its own security headers (SecurityHeaders); twice would confuse, and the image's version of
# Strict-Transport-Security would also bind every other site on the domain's subdomains.
RUN sed -i '/^add_header /d' /etc/nginx/server-opts.d/security.conf
USER www-data
WORKDIR /var/www/html
COPY --chown=www-data:www-data composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction
COPY --chown=www-data:www-data . .
COPY --chown=www-data:www-data --from=assets /app/public/build ./public/build
RUN composer dump-autoload --optimize --no-dev \
    && php artisan package:discover --ansi
EXPOSE 8080
