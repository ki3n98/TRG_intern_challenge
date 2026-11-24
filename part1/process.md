# Process Part 1

1. First, since I am working in WSL, I hosted the webpage locally with `python3 -m http.server 8000`.
2. I identified the FAQ and its elements using F12 (DevTools).
3. I found the relevant elements in the FAQ HTML section: the `.faq-a.open` CSS class and the `toggleFaq(btn)` JavaScript function.
4. I added the closing logic to `toggleFaq(btn)`:
```
  if (isOpen) {
    answer.classList.remove('open');
    btn.classList.remove('open');
  }
  else {
    answer.classList.add('open');
    btn.classList.add('open');
  }

```
5. I added logic to close all open FAQ sections when a new one is clicked, and removed the `isOpen` condition since no FAQ section will keep the `.open` class:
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

I did not use AI for this part.
