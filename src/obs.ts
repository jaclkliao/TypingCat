import { applyPrivacy, applySettings, handleInput } from './render';
const stream = new EventSource('/events');
stream.addEventListener('settings', event => { void applySettings(JSON.parse(event.data)); });
stream.addEventListener('privacy', event => applyPrivacy(JSON.parse(event.data).on));
stream.addEventListener('input', event => handleInput(JSON.parse(event.data)));
