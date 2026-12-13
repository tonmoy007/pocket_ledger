import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ActionGate, announcementFor, hapticFor, type ActionStatus } from '@/components/action/action-state';
import { ACTION } from '@/theme/motion';

function gate() {
  const views: ActionStatus[] = [];
  const g = new ActionGate((view) => views.push(view));
  return { g, views };
}

describe('ActionGate (docs/ui-rules.md §8, D-185)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows nothing for work that ends inside 300 ms', () => {
    const { g, views } = gate();
    g.set('busy');
    jest.advanceTimersByTime(ACTION.busyAfter - 1);
    g.set('idle');
    jest.advanceTimersByTime(2000);
    expect(views).toEqual([]);
  });

  it('goes straight to a result that comes inside 300 ms', () => {
    const { g, views } = gate();
    g.set('busy');
    jest.advanceTimersByTime(120);
    g.set('failed');
    expect(views).toEqual(['failed']);
    jest.advanceTimersByTime(2000);
    expect(views).toEqual(['failed']);
  });

  it('shows busy after 300 ms and keeps it at least 500 ms', () => {
    const { g, views } = gate();
    g.set('busy');
    jest.advanceTimersByTime(ACTION.busyAfter);
    expect(views).toEqual(['busy']);
    jest.advanceTimersByTime(100);
    g.set('done');
    expect(views).toEqual(['busy']);
    jest.advanceTimersByTime(ACTION.busyMin - 100 - 1);
    expect(views).toEqual(['busy']);
    jest.advanceTimersByTime(1);
    expect(views).toEqual(['busy', 'done']);
  });

  it('shows the result at once when busy has been up long enough', () => {
    const { g, views } = gate();
    g.set('busy');
    jest.advanceTimersByTime(ACTION.busyAfter + ACTION.busyMin + 50);
    g.set('failed');
    expect(views).toEqual(['busy', 'failed']);
  });

  it('a retry from failed starts the gate again', () => {
    const { g, views } = gate();
    g.set('failed');
    g.set('busy');
    jest.advanceTimersByTime(ACTION.busyAfter - 1);
    expect(views).toEqual(['failed']);
    jest.advanceTimersByTime(1);
    expect(views).toEqual(['failed', 'busy']);
  });

  it('stops its timers when disposed', () => {
    const { g, views } = gate();
    g.set('busy');
    g.dispose();
    jest.advanceTimersByTime(5000);
    expect(views).toEqual([]);
  });
});

describe('one haptic per action (D-188)', () => {
  it('maps each pattern and result', () => {
    expect(hapticFor('leave', 'done')).toBe('success');
    expect(hapticFor('job', 'done')).toBe('success');
    expect(hapticFor('confirm', 'done')).toBe('success');
    expect(hapticFor('stay', 'done')).toBe('selection');
    expect(hapticFor('remove', 'done')).toBe('light');
    for (const kind of ['leave', 'stay', 'remove', 'confirm', 'job'] as const) {
      expect(hapticFor(kind, 'failed')).toBe('error');
      expect(hapticFor(kind, 'busy')).toBeNull();
      expect(hapticFor(kind, 'idle')).toBeNull();
    }
  });
});

describe('screen reader announcements (D-189)', () => {
  const text = { busy: 'Encrypting…', done: 'Backup ready', failed: 'Try again', reason: 'Not enough space.' };

  it('speaks busy only for slow actions', () => {
    expect(announcementFor('job', 'busy', text)).toBe('Encrypting…');
    expect(announcementFor('confirm', 'busy', text)).toBe('Encrypting…');
    expect(announcementFor('leave', 'busy', text)).toBeNull();
    expect(announcementFor('stay', 'busy', text)).toBeNull();
  });

  it('leaves the result to the toast when there is one', () => {
    expect(announcementFor('leave', 'done', text)).toBeNull();
    expect(announcementFor('remove', 'done', text)).toBeNull();
    expect(announcementFor('stay', 'done', text)).toBe('Backup ready');
  });

  it('always speaks a failure with its reason', () => {
    expect(announcementFor('leave', 'failed', text)).toBe('Not enough space. Try again');
    expect(announcementFor('stay', 'failed', { busy: 'x', failed: 'Try again' })).toBe('Try again');
  });
});

describe('ActionButton motion rules', () => {
  const source = readFileSync(join(__dirname, '../../src/components/action-button.tsx'), 'utf8');

  it('animates only transform and opacity', () => {
    const animated = [...source.matchAll(/useAnimatedStyle\(\(\) => \(\{([^]*?)\}\)\)/g)].map((m) => m[1] ?? '');
    expect(animated.length).toBeGreaterThan(0);
    for (const body of animated) {
      const keys = [...body.matchAll(/(\w+):/g)].map((m) => m[1]).filter((key) => !['translateY', 'translateX', 'scale', 'rotate'].includes(key ?? ''));
      expect(keys.every((key) => key === 'opacity' || key === 'transform')).toBe(true);
    }
  });

  it('respects reduced motion', () => {
    expect(source).toMatch(/useReducedMotion\(\)/);
  });
});
