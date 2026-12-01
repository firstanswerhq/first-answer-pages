// report-tools.js: two small, optional helpers (final read items 21 and 27). The pages work the same without it.
//  - On a phone, the report's health list starts collapsed, with a "Show all {n} checks" button that opens it.
//  - On the review card page, the "Print this card" button opens the browser's own print window.

const PHONE = '(max-width: 40rem)';

function healthList() {
  const button = document.querySelector('[data-health-show-all]');
  const list = document.querySelector('.health-list');
  if (!button || !list) return;
  if (!window.matchMedia || !window.matchMedia(PHONE).matches) return;
  list.classList.add('health-collapsed');
  button.hidden = false;
  button.addEventListener('click', () => {
    list.classList.remove('health-collapsed');
    // Polish 2 fix G: after "Show all", no group stays dimmed, whichever circle is open.
    list.classList.add('health-all-shown');
    button.hidden = true;
  });
}

function printButtons() {
  for (const link of document.querySelectorAll('[data-print]')) {
    link.hidden = false;
    link.addEventListener('click', event => {
      event.preventDefault();
      window.print();
    });
  }
}

healthList();
printButtons();
