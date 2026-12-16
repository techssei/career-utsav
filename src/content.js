'use strict';
// The copy on the public pages. Edit here; the pages pick it up.
// Games are not here: they are added and edited in the admin.
module.exports = {
  event: 'Career Utsav',
  hero: {
    title: 'Your Secret Santa left you a game to play.',
    lead: 'Fill in your gift tag, then pick a present. Your play code is inside. Show it at the SSEI stall and play.'
  },
  form: {
    title: 'Your gift tag',
    button: 'Show me the presents',
    consent: 'By continuing, you agree that SSEI may contact you by phone, WhatsApp or email about your score and our courses.'
  },
  steps: [
    { title: 'Open a present', text: 'Each one is a different game. Pick yours and your play code is inside.' },
    { title: 'Play at the stall', text: 'Show the code to our team and give your game a go.' },
    { title: 'See your score', text: 'It shows up on your phone as soon as we enter it, with your place on the leaderboard.' }
  ],
  about: 'SSEI (Sanjay Saraf Educational Institute) teaches finance and accounting: CA, CFA, FRM, ACCA and practical finance.',
  phone: { label: '+91 92309 72087', href: 'tel:+919230972087' },
  // Sent to the phone only after the player has at least one score.
  courses: {
    title: 'Where this could take you',
    lead: 'Enjoyed that? These are some of the careers behind our games. Ask anyone at the stall, or read more here.',
    items: [
      { name: 'CA', text: 'Chartered Accountancy: accounts, audit and tax.', url: 'https://ca.ssei.co.in' },
      { name: 'CFA', text: 'Investing, research and portfolio management.', url: 'https://ssei.co.in/cfa' },
      { name: 'FRM', text: 'Measuring and managing financial risk.', url: 'https://ssei.co.in/frm' },
      { name: 'ACCA', text: 'A global accounting qualification.', url: 'https://acca.ssei.co.in' },
      { name: 'Practical finance', text: 'Financial modelling and valuation, hands on.', url: 'https://fm.ssei.co.in' }
    ]
  }
};
