// @vitest-environment jsdom
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Select } from './Input';

describe('Select forwards its ref like Input does', () => {
  it('gives the parent the underlying select element', () => {
    const ref = createRef<HTMLSelectElement>();
    render(
      <Select ref={ref} value="a" onChange={() => {}}>
        <option value="a">A</option>
      </Select>,
    );
    expect(ref.current).toBeInstanceOf(HTMLSelectElement);
    cleanup();
  });
});
