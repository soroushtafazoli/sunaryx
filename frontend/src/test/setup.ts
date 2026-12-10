import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom does not implement scrolling; pages call it when drilling down
window.scrollTo = () => {};
Element.prototype.scrollIntoView = () => {};
