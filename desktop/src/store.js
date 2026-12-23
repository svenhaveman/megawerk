import { app } from 'electron';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = () => join(app.getPath('userData'), 'settings.json');
let values = null;

/** What the app remembers itself: the server, the last app and the window's place. Signing in lives in cookies. */
export function settings() {
    if (!values) {
        try {
            values = JSON.parse(readFileSync(file(), 'utf8'));
        } catch {
            values = {};
        }
    }
    return values;
}

export function remember(changes) {
    values = { ...settings(), ...changes };
    // By way of a new file, so a crash halfway doesn't leave half a file.
    writeFileSync(`${file()}.new`, JSON.stringify(values, null, 4));
    renameSync(`${file()}.new`, file());
}
