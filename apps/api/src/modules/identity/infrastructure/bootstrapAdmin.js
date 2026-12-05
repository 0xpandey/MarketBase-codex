import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { AdminAlreadyExistsError, EmailAlreadyInUseError } from '../domain/errors.js';
import { createFirstAdminUseCase } from '../application/createFirstAdmin.js';
import { database } from '../../../infrastructure/database/connection.js';
import { passwordService } from '../infrastructure/password.service.js';
import { userRepository } from '../infrastructure/user.repository.js';

export async function readHiddenPassword(input = stdin, output = stdout) {
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('Password entry requires an interactive terminal.');
  }
  output.write('Admin password: ');
  input.setRawMode(true);
  input.resume();
  return new Promise((resolve, reject) => {
    let password = '';
    const finish = (error) => {
      input.setRawMode(false);
      input.pause();
      input.off('data', onData);
      output.write('\n');
      if (error) reject(error);
      else resolve(password);
    };
    const onData = (chunk) => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') return finish(new Error('Password entry cancelled.'));
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') {
          password = Array.from(password).slice(0, -1).join('');
        } else if (character >= ' ') {
          password += character;
        }
      }
    };
    input.on('data', onData);
  });
}

export async function promptAdminCredentials({ input = stdin, output = stdout } = {}) {
  const terminal = createInterface({ input, output });
  let email;
  try {
    email = await terminal.question('Admin email: ');
  } finally {
    terminal.close();
  }
  const password = await readHiddenPassword(input, output);
  return { email, password };
}

export async function runBootstrapCommand({
  prompt = promptAdminCredentials,
  connect = () => database.connect(),
  disconnect = () => database.disconnect(),
  createAdmin = createFirstAdminUseCase({ users: userRepository, passwords: passwordService }),
  output = stdout,
} = {}) {
  let connectionAttempted = false;
  let exitCode = 1;
  try {
    connectionAttempted = true;
    await connect();
    const credentials = await prompt();
    const admin = await createAdmin(credentials);
    output.write(`First Admin created for ${admin.email}. MFA enrollment is required.\n`);
    exitCode = 0;
  } catch (error) {
    if (error instanceof AdminAlreadyExistsError) {
      output.write('Bootstrap refused: an Admin account already exists.\n');
    } else if (error instanceof EmailAlreadyInUseError) {
      output.write('Bootstrap refused: that email address is already in use.\n');
    } else if (error instanceof TypeError) {
      output.write(`Bootstrap refused: ${error.message}\n`);
    } else {
      output.write('Bootstrap failed. Check the local database connection and try again.\n');
    }
    return 1;
  } finally {
    if (connectionAttempted) {
      try {
        await disconnect();
      } catch {
        output.write('Database disconnect failed.\n');
        exitCode = 1;
      }
    }
  }
  return exitCode;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : '';
if (invokedPath === import.meta.url) {
  runBootstrapCommand().then((code) => {
    process.exitCode = code;
  });
}
