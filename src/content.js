'use strict';
// The copy on the public pages. Edit here; the pages pick it up.
module.exports = {
  event: 'SSEI at Umang 2026',
  hero: {
    title: ['The last night belongs to', 'Darshan Raval.'],
    lead: {
      waitlist: 'Umang 2026 closes with his concert on 29 December. Join the SSEI waitlist now, and your band code will be waiting for you that day.',
      open: 'Umang 2026 closes with his concert on 29 December. Sign up, get your code, and show it at the SSEI stall for your band.'
    }
  },
  ribbon: ['Umang 2026', 'Darshan Raval live', '29 December', 'Get your SSEI band'],
  form: {
    title: { waitlist: 'Join the waitlist', open: 'Get your band code' },
    button: 'Next',
    plan: 'What are you planning to do next?',
    consent: 'By continuing, you agree that SSEI may contact you by phone, WhatsApp or email about Umang and our courses.'
  },
  // Names for the saved answers to the future plans question, for the admin and the download. The form's own
  // wording and choices are in views/umang-home.njk. Don't change or remove an `id`: people have signed up with them.
  plans: [
    { id: 'certification', label: 'Professional certification' },
    { id: 'job', label: 'Get a job' },
    { id: 'mba', label: 'MBA' },
    { id: 'masters', label: 'Another master\'s degree' },
    { id: 'business', label: 'Start a business' },
    { id: 'unsure', label: 'Not sure yet' },
    { id: 'other', label: 'Something else' }
  ],
  // Both have to be ticked before the waitlist or the code. `id` is what gets saved.
  follow: [
    { id: 'financelab', handle: '@financelab.ssei', name: 'Finance Lab by SSEI', url: 'https://www.instagram.com/financelab.ssei/' },
    { id: 'ssei', handle: '@sseieducation', name: 'SSEI', url: 'https://www.instagram.com/sseieducation/' }
  ],
  // The end card, shown once staff have confirmed the code. Can be turned off in the admin.
  contest: {
    title: 'Win a ₹500 Amazon voucher',
    lead: 'Three lucky winners get one each. To enter:',
    before: 'Get your band on 29 December.',
    steps: ['Put your band on.', 'Post an Instagram story with the band in it.', 'Tag @sseieducation or @financelab.ssei. You can tag both.'],
    tip: 'Keep your account public, or we can\'t see your story.',
    fine: 'This contest is run by SSEI. Instagram and Amazon don\'t sponsor or run it.'
  },
  steps: {
    waitlist: [
      { title: 'Join the waitlist', text: 'Your name, phone number and email.' },
      { title: 'Follow us on Instagram', text: 'Finance Lab and SSEI, one tap each.' },
      { title: 'Come back on 29 December', text: 'Open this page again and your code is here.' },
      { title: 'Get your band', text: 'Show the code at the SSEI stall. Our team enters it and hands you your band.' }
    ],
    open: [
      { title: 'Sign up', text: 'Your name, phone number and email.' },
      { title: 'Follow us on Instagram', text: 'Finance Lab and SSEI, one tap each.' },
      { title: 'Show your code', text: 'Our team at the SSEI stall enters it.' },
      { title: 'Get your band', text: 'Put it on, and you\'re ready for the last night.' }
    ]
  },
  about: 'SSEI (Sanjay Saraf Educational Institute) teaches finance and accounting: CA, CFA, FRM, ACCA and practical finance.',
  phone: { label: '75950 53300', href: 'tel:+917595053300' }
};
