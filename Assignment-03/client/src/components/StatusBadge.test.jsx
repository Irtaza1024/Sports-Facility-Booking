import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import StatusBadge from './StatusBadge.jsx';

describe('StatusBadge', () => {
  it('shows the status as text and uses only whitelisted class names', () => {
    render(<StatusBadge status="Approved" />);
    expect(screen.getByText('Approved')).toHaveClass('status-approved');
  });
  it('never turns unknown server text into a class name', () => {
    render(<StatusBadge status={'x" onmouseover="alert(1)'} />);
    const el = screen.getByText(/onmouseover/);
    expect(el.className).toBe('status ');
    expect(el.getAttribute('onmouseover')).toBeNull();
  });
});
