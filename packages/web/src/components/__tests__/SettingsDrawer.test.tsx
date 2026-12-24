import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DEFAULT_READER_SETTINGS } from '@localpaper/shared';
import { SettingsDrawer } from '../SettingsDrawer.js';

describe('SettingsDrawer', () => {
  it('allows changing paper color, light preset, age, wear, and weight', () => {
    const onChange = vi.fn();
    render(
      <SettingsDrawer
        open={true}
        settings={DEFAULT_READER_SETTINGS}
        onChange={onChange}
        onClose={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('Parchment'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ paperColor: 'parchment' })
    );

    fireEvent.click(screen.getByText('Candlelight'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ lightPreset: 'candlelight' })
    );

    fireEvent.change(screen.getByLabelText('Age'), { target: { value: '75' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ paperAge: 75 }));

    fireEvent.change(screen.getByLabelText('Wear'), { target: { value: '60' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ paperWear: 60 }));

    fireEvent.change(screen.getByLabelText('Paper Weight'), { target: { value: '160' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ paperWeight: 160 }));
  });
});
