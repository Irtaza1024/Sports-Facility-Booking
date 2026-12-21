import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AsyncRegion from './AsyncRegion.jsx';

describe('AsyncRegion shows each state', () => {
  it('loading', () => {
    render(<AsyncRegion loading>content</AsyncRegion>);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByText('content')).toBeNull();
  });
  it('error with a working Retry button', () => {
    const retry = vi.fn();
    render(<AsyncRegion error={new Error('Cannot reach the server.')} onRetry={retry}>content</AsyncRegion>);
    expect(screen.getByRole('alert')).toHaveTextContent('Cannot reach the server.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('empty', () => {
    render(<AsyncRegion isEmpty emptyText="You have no bookings yet.">content</AsyncRegion>);
    expect(screen.getByText('You have no bookings yet.')).toBeInTheDocument();
  });
  it('success', () => {
    render(<AsyncRegion>content</AsyncRegion>);
    expect(screen.getByText('content')).toBeInTheDocument();
  });
});
