'use strict';
// The copy on the public pages. Edit here; the pages pick it up.
// The games live in src/games/data (names and descriptions can be edited in the admin).
module.exports = {
  event: 'Career Utsav',
  hero: {
    title: 'Your Secret Santa left you six games to play.',
    lead: 'Fill in your gift tag and Santa brings your player code. Play on your phone, against a friend, or at the SSEI stall.'
  },
  form: {
    title: 'Your gift tag',
    button: 'Get my player code',
    consent: 'By continuing, you agree that SSEI may contact you by phone, WhatsApp or email about your score and our courses.'
  },
  steps: [
    { title: 'Get your player code', text: 'Santa brings it as soon as you fill in your gift tag.' },
    { title: 'Play the games', text: 'Six quick games, two minutes each: on your phone, against a friend, or at our table. Each game counts once.' },
    { title: 'Climb the leaderboard', text: 'Your score is the average of the games you play, out of 100. Watch it live on the big screen.' }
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
