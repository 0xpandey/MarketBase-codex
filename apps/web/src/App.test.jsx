import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from './App.jsx';

describe('foundation status view', () => {
  it('renders the minimal workspace status', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: /workspace is taking shape/i })).toBeTruthy();
    expect(screen.getByText(/frontend is running/i)).toBeTruthy();
  });
});
