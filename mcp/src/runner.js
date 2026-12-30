import { spawn } from 'node:child_process';

const MAX_OUTPUT_CHARS = 5000;

function truncate(text) {
    if (text.length <= MAX_OUTPUT_CHARS) return text;
    return `...(truncated earlier output)...\n` + text.slice(-MAX_OUTPUT_CHARS);
}

/**
 * Run a command inside the target project directory using an isolated subprocess.
 * No local network ports are opened, and MCP stdio communication is kept clean.
 */
export function runInSubprocess(command, args, cwd, timeoutMs = 60000) {
    return new Promise((resolve) => {
        const isWindows = process.platform === 'win32';
        // On Windows, invoking npm requires shell resolution
        const useShell = isWindows && command === 'npm';

        const child = spawn(command, args, {
            cwd,
            shell: useShell,
            // stdin is ignored so interactive prompts (e.g. readline) will never hang the process
            stdio: ['ignore', 'pipe', 'pipe'],
            env: {
                ...process.env,
                NODE_NO_WARNINGS: '1',
            },
        });

        let stdout = '';
        let stderr = '';
        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
            setTimeout(() => child.kill('SIGKILL'), 2000).unref();
        }, timeoutMs);

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString('utf8');
        });

        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString('utf8');
        });

        child.on('error', (err) => {
            clearTimeout(timer);
            resolve({
                ok: false,
                exitCode: -1,
                timedOut: false,
                stdout: truncate(stdout),
                stderr: truncate(stderr + `\nFailed to start process: ${err.message}`),
            });
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            resolve({
                ok: !timedOut && code === 0,
                exitCode: code ?? -1,
                timedOut,
                stdout: truncate(stdout),
                stderr: truncate(stderr),
            });
        });
    });
}