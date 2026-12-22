const dialog = document.getElementById('dialog');

// Shows a modal form. Resolves with the form values (plus `submit`, the value of
// the button used) or null when cancelled.
export function ask(title, body, ok = 'OK', setup) {
  dialog.innerHTML = `<form method="dialog"><h3></h3>${body}
    <div class="actions">
      <button value="cancel" formnovalidate>${ok ? 'Cancel' : 'Close'}</button>
      ${ok ? `<button class="primary" value="ok">${ok}</button>` : ''}
    </div></form>`;
  dialog.querySelector('h3').textContent = title;
  const form = dialog.querySelector('form');
  // Enter must submit the primary button, not the first one in the form.
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      e.preventDefault();
      form.querySelector('.primary')?.click();
    }
  });
  return new Promise((resolve) => {
    let result = null;
    form.addEventListener('submit', (e) => {
      const submit = e.submitter?.value ?? 'ok';
      if (submit !== 'cancel') result = { ...Object.fromEntries(new FormData(form)), submit };
    });
    dialog.addEventListener('close', () => resolve(result), { once: true });
    dialog.returnValue = '';
    dialog.showModal();
    setup?.(form);
  });
}

export const isOpen = () => dialog.open;

let timer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('show'), 3000);
}
