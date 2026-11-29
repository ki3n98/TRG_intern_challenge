# Process Part 1

I worked in WSL, so I served the page locally with `python3 -m http.server 8000` and inspected it with DevTools (F12). That identified the FAQ markup and the two things driving it: the `.faq-a.open` CSS class and the `toggleFaq(btn)` JavaScript function.

Reading `toggleFaq(btn)` showed it only ever adds `.open` and has no closing logic at all, so that is where the bug is. My first change added the missing logic: when the clicked question is already open, it removes the `.open` class from both the answer and the button.

I then added logic to close the FAQ sections that were still open before opening the clicked one. `toggleFaq` now strips `.open` from every `.faq-q.open` and `.faq-a.open` element first, then re-adds it to the clicked pair only when it wasn't already open. With the other sections cleared, the if/else collapses to a single `if (!isOpen)` block, and at most one FAQ is open at a time.

I did not use AI to solve this problem; I used it to write this process.md. The unedited transcript of that session is `pi-session-2026-11-24T22-38-22-190Z_01a20fb5-cbed-7717-834d-54d962358abd.html` in this folder, or online: <https://ki3n98.github.io/TRG_intern_challenge/llm-logs/>.
```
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
```
