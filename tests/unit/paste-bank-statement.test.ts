import { readPastedMessage, readPastedMessages } from '@/domain/habit/paste-message';

// Made-up numbers in the shape of a bank's own messages: the amount comes before the word.
const DEPOSIT = '07-Mar-2026\nTk. 300 Deposit\nTk. 1,850 Balance\nA/C: 1111***2222';
const SALARY = '08-Mar-2026\nTk. 1,20,500.50 Deposit\nTk. 1,22,350.50 Balance\nA/C: 1111***2222';
const WITHDRAWAL = 'CITYTOUCH TXN\n09-Mar-2026\nTk. 2,000 Withdrawal\nTk. 1,20,350.50 Balance\nA/C: 1111***2222\nNPSB Fee: Tk 10';

describe('bank messages with the amount before the word', () => {
  it('reads a deposit and never takes the balance for the amount', () => {
    expect(readPastedMessage(DEPOSIT)).toMatchObject({
      status: 'read',
      message: { provider: 'bank', kind: 'bank_credit', amountMinor: 30000, date: '2026-03-07', feeMinor: null },
    });
    expect(readPastedMessage(SALARY)).toMatchObject({ message: { amountMinor: 12050050 } });
  });

  it('reads a withdrawal with its fee', () => {
    expect(readPastedMessage(WITHDRAWAL)).toMatchObject({ message: { kind: 'bank_debit', amountMinor: 200000, feeMinor: 1000, date: '2026-03-09' } });
  });

  it('gives the same message the same reference, and others a different one', () => {
    const reference = (text: string) => {
      const result = readPastedMessage(text);
      return result.status === 'read' ? result.message.reference : null;
    };
    expect(reference(DEPOSIT)).toBe(reference(`  ${DEPOSIT}\n`));
    expect(reference(DEPOSIT)).not.toBe(reference(DEPOSIT.replace('1,850', '2,150')));
  });

  it('does not read a balance alone as money in', () => {
    expect(readPastedMessage('07-Mar-2026\nTk. 1,850 Balance\nA/C: 1111***2222').status).toBe('unknown');
  });

  it('separates several messages pasted together', () => {
    for (const gap of ['\n', '\n\n']) {
      const result = readPastedMessages([DEPOSIT, SALARY, WITHDRAWAL].join(gap));
      expect(result).toMatchObject({ status: 'read', unread: 0 });
      if (result.status !== 'read') continue;
      expect(result.messages.map((message) => [message.kind, message.amountMinor, message.feeMinor, message.date])).toEqual([
        ['bank_credit', 30000, null, '2026-03-07'],
        ['bank_credit', 12050050, null, '2026-03-08'],
        ['bank_debit', 200000, 1000, '2026-03-09'],
      ]);
    }
  });
});
