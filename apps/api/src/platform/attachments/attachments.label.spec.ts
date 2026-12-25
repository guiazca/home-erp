import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AttachmentsController } from './attachments.controller';
import type { AttachmentsService } from './attachments.service';

const HOUSEHOLD = 'household-1';
const CONTRACT = '00000000-0000-4000-8000-0000000000c1';
const AUTH = { userId: 'user-1' } as never;

/** A query that repeats `label` reaches the handler as an array; it must be refused, not crash (senior review, 02 L1-09). */
describe('attachment label from the query', () => {
  it('refuses a repeated label with 400 and a message code, instead of failing with a 500', () => {
    const attach = vi.fn();
    const controller = new AttachmentsController({ attach } as unknown as AttachmentsService);
    const repeated = ['a', 'b'] as unknown as string;
    const call = () =>
      controller.uploadToContract(HOUSEHOLD, AUTH, CONTRACT, 'application/pdf', 'fatura.pdf', repeated, Buffer.from('%PDF-1.4'));
    const error = (() => {
      try {
        void call();
      } catch (e) {
        return e as BadRequestException;
      }
      return null;
    })();
    expect(error?.getResponse()).toEqual({ messageCode: 'ATTACHMENT_LABEL_INVALID' });
    expect(attach).not.toHaveBeenCalled();
  });
});
