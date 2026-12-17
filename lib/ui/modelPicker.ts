/** Native model chooser shared by both settings screens. The input remains the
 * canonical value so custom IDs and an unavailable saved model are never lost. */
export function bindModelPicker(input: HTMLInputElement, select: HTMLSelectElement) {
  let models: string[] = [];
  let fetched = false;

  function sync(): void {
    const current = input.value.trim();
    const options = models.map((model) => {
      const option = document.createElement('option');
      option.value = model;
      option.textContent = model;
      option.dataset.availableModel = 'true';
      return option;
    });
    if (current && !models.includes(current)) {
      const selected = document.createElement('option');
      selected.value = current;
      selected.textContent = `${current} (${fetched ? 'not listed by this server' : 'current setting'})`;
      options.unshift(selected);
    } else if (!current) {
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = models.length ? 'Choose a model' : 'Fetch models to see available choices';
      placeholder.disabled = true;
      options.unshift(placeholder);
    }
    select.replaceChildren(...options);
    select.value = current;
  }

  select.addEventListener('change', () => { input.value = select.value; });
  input.addEventListener('input', sync);
  sync();

  return {
    sync,
    reset() { models = []; fetched = false; sync(); },
    showModels(available: string[]) {
      models = [...new Set(available.filter((model) => model.trim()))];
      fetched = true;
      sync();
    },
  };
}
