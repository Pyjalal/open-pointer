const { execFile } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const run = promisify(execFile);

async function transcribeWhisper(settings, bytes, signal) {
  const wav = Buffer.from(bytes);
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('The recording could not be decoded for Whisper.');
  }
  const temp = await mkdtemp(path.join(tmpdir(), 'pipdesk-speech-'));
  const input = path.join(temp, 'question.wav');
  const output = path.join(temp, 'transcript');
  try {
    await writeFile(input, wav);
    const deadline = AbortSignal.timeout(90000);
    try {
      await run(settings.whisperExecutable, ['-m', settings.whisperWeights, '-f', input, '-of', output,
        '-otxt', '-nt', '-np', '-ng'], {
        cwd: path.dirname(settings.whisperExecutable), windowsHide: true, maxBuffer: 1024 * 1024,
        signal: AbortSignal.any([signal, deadline]),
      });
    } catch (error) {
      if (signal.aborted) throw new Error('Cancelled.');
      if (deadline.aborted) throw new Error('Local Whisper took too long. Try a shorter recording.');
      if (error.code === 'ENOENT') throw new Error('The Whisper executable could not be opened. Check Voice settings.');
      throw new Error('Local Whisper could not transcribe the recording. Check its executable and model file in Voice settings.');
    }
    if (signal.aborted) throw new Error('Cancelled.');
    return (await readFile(output + '.txt', 'utf8')).trim().slice(0, 6000);
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }).catch(() => {});
  }
}

module.exports = { transcribeWhisper };
