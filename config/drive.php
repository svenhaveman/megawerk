<?php

return [

    /*
    | The disk that holds file contents. Locally this is the private local disk;
    | in production it points at the Scaleway Object Storage bucket (s3 driver).
    */
    'disk' => env('DRIVE_DISK', 'local'),

    'default_quota' => (int) env('DRIVE_DEFAULT_QUOTA', 15 * 1024 ** 3),

    'max_upload_size' => (int) env('DRIVE_MAX_UPLOAD_SIZE', 5 * 1024 ** 3),

    // Downloading several items or a folder as one .zip: stop adding files past this many bytes.
    'max_zip_size' => (int) env('DRIVE_MAX_ZIP_SIZE', 2 * 1024 ** 3),

    'upload_url_ttl' => 30, // minutes

];
