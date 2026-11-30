import '@testing-library/jest-dom';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  if (typeof cleanup === 'function') {
    cleanup();
  }

  if (typeof document !== 'undefined') {
    document.body.innerHTML = '';
  }

  vi.clearAllMocks();
  vi.restoreAllMocks();
});
