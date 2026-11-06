import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GroupBadges, imageProblem, UrgencyPicker } from '@/components/people-bits';

describe('UrgencyPicker', () => {
  it('offers levels 1 to 5 with their meaning and reports the choice', () => {
    const onChange = vi.fn<(urgency: number) => void>();
    render(<UrgencyPicker value={3} onChange={onChange} />);
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(5);
    expect(screen.getByRole('radio', { name: /3\s*Normal/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /5\s*Very urgent/ }));
    expect(onChange).toHaveBeenCalledWith(5);
  });
});

describe('imageProblem', () => {
  it('accepts JPEG, PNG and WebP up to 2 MB', () => {
    expect(imageProblem(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull();
    expect(imageProblem(new File(['x'], 'a.gif', { type: 'image/gif' }))).toMatch(/JPEG, PNG/);
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' });
    expect(imageProblem(big)).toMatch(/2 MB/);
  });
});

describe('GroupBadges', () => {
  it('shows the group logo on verified badges only', () => {
    const { container } = render(
      <GroupBadges
        badges={[
          {
            groupId: 'g1',
            groupName: 'BNI',
            logoUrl: '/v1/files/logo',
            cityName: 'Vadodara',
            chapterName: 'Titans',
            verified: true,
          },
          {
            groupId: 'g2',
            groupName: 'Rotary International',
            logoUrl: '/v1/files/other',
            cityName: null,
            chapterName: null,
            verified: false,
          },
        ]}
      />,
    );
    const logos = container.querySelectorAll('img');
    expect(logos).toHaveLength(1);
    expect(logos[0]).toHaveAttribute('src', '/v1/files/logo');
    expect(screen.getByText('(not verified yet)')).toBeInTheDocument();
  });
});
