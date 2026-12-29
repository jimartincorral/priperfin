import { describe, expect, it } from 'vitest';
import { bankText, titleOf } from './titles';

describe('titles', () => {
  const named = { title: 'Super Sol', description: 'COMPRA TARJ 4821 SUPER SOL 0231' };

  it('shows the name, and the bank’s text where there is none', () => {
    expect(titleOf(named)).toBe('Super Sol');
    expect(titleOf({ description: 'Bread' })).toBe('Bread');
    expect(titleOf({ title: '', description: null })).toBeNull();
  });

  it('gives the bank’s text only when it is not what is shown already', () => {
    expect(bankText(named)).toBe('COMPRA TARJ 4821 SUPER SOL 0231');
    expect(bankText({ title: 'Bread', description: 'Bread' })).toBeNull();
    expect(bankText({ description: 'Bread' })).toBeNull();
  });
});
