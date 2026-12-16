import { $, send } from './common.js';

$('#login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  const r = await send('POST', '/admin/api/login', Object.fromEntries(new FormData(e.target)));
  if (r.ok) { location.href = '/admin'; return; }
  button.disabled = false;
  $('#login-error').textContent = r.data.error || 'Sign-in did not go through. Try again.';
});
