/* exported toggleFaq */
function toggleFaq(btn) {
  const answer = btn.nextElementSibling;
  const isOpen = btn.classList.contains('open');

  //close all opened faq
  document.querySelectorAll('.faq-q.open, .faq-a.open').forEach(el => el.classList.remove('open'));

  if (!isOpen) {
    answer.classList.add('open');
    btn.classList.add('open');
  }
}
