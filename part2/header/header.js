/* exported toggleMore, toggleMobileMenu, closeMobile */

// MORE dropdown
function toggleMore() {
  const btn = document.querySelector('.more-btn');
  const dd = document.getElementById('moreDropdown');
  btn.classList.toggle('open');
  dd.classList.toggle('open');
}

// Close MORE on outside click
document.addEventListener('click', (e) => {
  if (!e.target.closest('.more-wrap')) {
    document.querySelector('.more-btn')?.classList.remove('open');
    document.getElementById('moreDropdown')?.classList.remove('open');
  }
});

// Mobile menu
function toggleMobileMenu() {
  const btn = document.getElementById('hamburgerBtn');
  const menu = document.getElementById('mobileMenu');
  btn.classList.toggle('open');
  menu.classList.toggle('open');
  document.body.style.overflow = menu.classList.contains('open') ? 'hidden' : '';
}

function closeMobile() {
  document.getElementById('hamburgerBtn').classList.remove('open');
  document.getElementById('mobileMenu').classList.remove('open');
  document.body.style.overflow = '';
}
