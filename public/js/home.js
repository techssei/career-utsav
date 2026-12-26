import { $, send } from './common.js';
import { countdown } from './countdown.js';

countdown($('main').dataset.opens);

const form = $('#signup');
const button = form.querySelector('button[type=submit]');
const FIELDS = ['name', 'phone', 'email', 'plan'];

function showError(field, message) {
  const slot = document.getElementById(`${field}-error`) || $('#form-error');
  slot.textContent = message || '';
  const input = form.elements[field];
  if (input && input.setAttribute) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}
form.addEventListener('input', (e) => { if (e.target.name) showError(e.target.name, ''); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  for (const f of [...FIELDS, 'form']) showError(f, '');
  button.disabled = true;
  const body = Object.fromEntries(new FormData(form));
  if ($('#plans')) body.plan ??= ''; // shown but not answered: the server asks for it
  const r = await send('POST', '/api/register', body);
  if (r.ok) { location.href = r.data.url; return; }
  button.disabled = false;
  const errors = r.data.errors || { form: r.data.error || 'That did not go through. Try again.' };
  for (const [field, message] of Object.entries(errors)) showError(field, message);
  const first = FIELDS.find((f) => errors[f]);
  const input = first && form.elements[first];
  if (input) (input.focus ? input : input[0]).focus();
});

// Coming back with the browser's Back button restores the page as it was left.
window.addEventListener('pageshow', () => { button.disabled = false; });
