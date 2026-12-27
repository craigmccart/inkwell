// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { bindModelPicker } from '../lib/ui/modelPicker';

function picker(value = 'alpha') {
  const input = document.createElement('input');
  const select = document.createElement('select');
  input.value = value;
  return { input, select, picker: bindModelPicker(input, select) };
}

it('keeps every available choice visible regardless of the current model prefix', () => {
  const { input, select, picker: ui } = picker();
  ui.showModels(['alpha', 'beta', 'gamma', 'delta', 'epsilon']);
  expect(Array.from(select.options).map(o => o.textContent)).toEqual(['alpha', 'beta', 'gamma', 'delta', 'epsilon']);
  select.value = 'gamma'; select.dispatchEvent(new Event('change'));
  expect(input.value).toBe('gamma');
});

it('preserves an unavailable current ID and supports a manually entered ID', () => {
  const { input, select, picker: ui } = picker('custom-id');
  ui.showModels(['alpha']);
  expect(select.value).toBe('custom-id');
  expect(select.selectedOptions[0]!.textContent).toContain('not listed');
  input.value = 'another-id'; input.dispatchEvent(new Event('input'));
  expect(select.value).toBe('another-id');
  expect(input.value).toBe('another-id');
  ui.reset();
  expect(select.querySelectorAll('[data-available-model]')).toHaveLength(0);
  expect(select.value).toBe('another-id');
});

it('does not silently select a model when the previous value is empty', () => {
  const { input, select, picker: ui } = picker('');
  ui.showModels(['alpha']);
  expect(input.value).toBe('');
  expect(select.value).toBe('');
  expect(select.selectedOptions[0]!.disabled).toBe(true);
});

it('renders hostile model names literally and removes duplicate choices', () => {
  const { select, picker: ui } = picker('');
  ui.showModels(['<img src=x onerror=alert(1)>', 'alpha', 'alpha']);
  expect(select.querySelector('img')).toBeNull();
  expect(select.querySelectorAll('[data-available-model]')).toHaveLength(2);
  expect(select.textContent).toContain('<img src=x onerror=alert(1)>');
});
