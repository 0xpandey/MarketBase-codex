import { describe, expect, it, vi } from 'vitest';
import { AdminAlreadyExistsError } from '../domain/errors.js';
import { EmailAlreadyInUseError } from '../domain/errors.js';
import { readHiddenPassword, runBootstrapCommand } from './bootstrapAdmin.js';
import { EventEmitter } from 'node:events';

function outputBuffer() {
  return {
    value: '',
    write(value) {
      this.value += value;
    },
  };
}

describe('Admin bootstrap command', () => {
  it('reads password input without echoing it', async () => {
    const input = new EventEmitter();
    input.isTTY = true;
    input.setRawMode = vi.fn();
    input.resume = vi.fn();
    input.pause = vi.fn();
    const output = outputBuffer();
    const reading = readHiddenPassword(input, output);
    input.emit('data', Buffer.from('secret phrase\r'));
    await expect(reading).resolves.toBe('secret phrase');
    expect(output.value).not.toContain('secret phrase');
    expect(input.setRawMode).toHaveBeenNthCalledWith(1, true);
    expect(input.setRawMode).toHaveBeenNthCalledWith(2, false);
  });

  it('creates the first Admin, keeps credential input out of output, and disconnects', async () => {
    const output = outputBuffer();
    const disconnect = vi.fn();
    const exitCode = await runBootstrapCommand({
      prompt: vi
        .fn()
        .mockResolvedValue({ email: 'admin@example.com', password: 'A secure passphrase 2026' }),
      connect: vi.fn(),
      disconnect,
      createAdmin: vi.fn().mockResolvedValue({ email: 'admin@example.com' }),
      output,
    });
    expect(exitCode).toBe(0);
    expect(output.value).toContain('MFA enrollment is required');
    expect(output.value).not.toContain('A secure passphrase 2026');
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('refuses an existing Admin and returns a failure status', async () => {
    const output = outputBuffer();
    const exitCode = await runBootstrapCommand({
      prompt: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      createAdmin: vi.fn().mockRejectedValue(new AdminAlreadyExistsError()),
      output,
    });
    expect(exitCode).toBe(1);
    expect(output.value).toContain('an Admin account already exists');
  });

  it('reports duplicate email without database details', async () => {
    const output = outputBuffer();
    const exitCode = await runBootstrapCommand({
      prompt: vi.fn(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      createAdmin: vi.fn().mockRejectedValue(new EmailAlreadyInUseError()),
      output,
    });
    expect(exitCode).toBe(1);
    expect(output.value).toContain('email address is already in use');
  });

  it('reports database failures safely and attempts disconnect after connection failure', async () => {
    const output = outputBuffer();
    const disconnect = vi.fn();
    const exitCode = await runBootstrapCommand({
      connect: vi.fn().mockRejectedValue(new Error('mongodb://private-host')),
      disconnect,
      output,
    });
    expect(exitCode).toBe(1);
    expect(output.value).toContain('Check the local database connection');
    expect(output.value).not.toContain('private-host');
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('reports invalid input without echoing submitted credentials', async () => {
    const output = outputBuffer();
    const exitCode = await runBootstrapCommand({
      prompt: vi.fn().mockResolvedValue({ email: 'bad', password: 'never print this' }),
      connect: vi.fn(),
      disconnect: vi.fn(),
      createAdmin: vi.fn().mockRejectedValue(new TypeError('Enter a valid email address.')),
      output,
    });
    expect(exitCode).toBe(1);
    expect(output.value).toContain('Enter a valid email address');
    expect(output.value).not.toContain('never print this');
  });
});
