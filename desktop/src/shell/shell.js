import { APPS } from '../routes.js';
import { icons } from './icons.js';

const $ = (id) => document.getElementById(id);
const svg = (name, size) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;

for (const button of document.querySelectorAll('[data-icon]')) button.innerHTML = svg(button.dataset.icon, 16);

const rail = $('rail');
const command = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+';
for (const [index, { key, name }] of APPS.entries()) {
    const button = document.createElement('button');
    button.dataset.app = key;
    button.title = `${name} (${command}${key === 'settings' ? ',' : index + 1})`;
    button.innerHTML = `<span class="tile">${svg(key, 18)}</span><span>${name}</span>`;
    button.addEventListener('click', () => shell.act('app', key));
    rail.append(button);
}

document.addEventListener('click', (event) => {
    const action = event.target.closest('[data-act]')?.dataset.act;
    if (action) shell.act(action);
});

/** A dot or a number on an app, with words for who can't see it. */
function badge(key, text, label, call = false) {
    const button = rail.querySelector(`[data-app="${key}"]`);
    button.querySelector('.badge')?.remove();
    if (label) button.setAttribute('aria-label', label);
    else button.removeAttribute('aria-label');
    if (!label) return;
    const mark = document.createElement('span');
    mark.className = call ? 'badge call' : 'badge';
    mark.textContent = text;
    button.append(mark);
}

let downloading = null; // the timer that puts the host back
let host = '';

shell.onState((state) => {
    document.documentElement.classList.toggle('dark', state.dark);
    document.documentElement.classList.toggle('mac', state.mac);
    $('connect').hidden = state.screen !== 'connect';
    $('error').hidden = state.screen !== 'error';
    rail.hidden = !['apps', 'error'].includes(state.screen) || !state.active || state.active === 'signin';
    $('controls').hidden = state.screen === 'connect';
    $('change').hidden = state.screen !== 'signin';
    $('error').style.left = rail.hidden ? '0' : '76px';
    $('error-host').textContent = state.host;
    $('error-code').textContent = state.error ?? '';
    $('progress').hidden = !state.loading;
    document.querySelector('[data-act="back"]').disabled = !state.back;
    document.querySelector('[data-act="forward"]').disabled = !state.forward;
    host = state.host;
    if (!downloading) $('host').textContent = host;
    for (const button of rail.children) {
        if (button.dataset.app === state.active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    }
    badge('mail', state.unread > 99 ? '99+' : String(state.unread), state.unread ? `Mail, ${state.unread} unread` : '');
    badge('meet', '', state.inCall ? 'Meet, you’re in a meeting' : '', true);
});

// Downloads show for a while in the middle of the bar; a click shows the file in its folder.
shell.onDownload(({ id, name, state, received, total }) => {
    clearTimeout(downloading);
    downloading = setTimeout(
        () => {
            downloading = null;
            $('host').textContent = host;
        },
        state === 'busy' ? 60_000 : 8_000,
    );
    if (state === 'busy') {
        $('host').textContent = `Downloading ${name}${total ? ` (${Math.round((100 * received) / total)}%)` : ''}`;
        return;
    }
    if (state === 'failed') {
        $('host').textContent = `${name} didn’t download. Try again.`;
        return;
    }
    const button = document.createElement('button');
    button.className = 'link';
    button.textContent = `${name} is in your Downloads`;
    button.addEventListener('click', () => shell.act('reveal', id));
    $('host').replaceChildren(button);
});

async function connect(address) {
    const buttons = document.querySelectorAll('#connect button');
    buttons.forEach((button) => (button.disabled = true));
    $('connect-error').textContent = '';
    $('progress').hidden = false;
    const error = await shell.connect(address);
    $('progress').hidden = true;
    buttons.forEach((button) => (button.disabled = false));
    if (!error) return;
    $('connect-error').textContent = error;
    $('address').focus();
}

$('connect-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void connect($('address').value || ' ');
});
$('demo').addEventListener('click', () => void connect(''));

shell.ready();
