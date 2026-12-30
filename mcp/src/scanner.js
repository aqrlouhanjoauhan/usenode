/**
 * Lightweight static risk scanner.
 * Role: Reminder-only radar (does NOT block execution). Returns matched hits
 * so the AI can translate them into plain language for the user before running.
 */
const RISK_RULES = [
    {
        category: 'File System Operations',
        level: 'high',
        desc: 'May read, modify, create, or delete files/folders on your computer.',
        pattern: /\b(node:)?fs(\/promises)?\b|\.(readFile|writeFile|appendFile|unlink|rm|rmdir|rename|mkdir|copyFile)(Sync)?\b/g,
    },
    {
        category: 'System Commands & Registry',
        level: 'critical',
        desc: 'May execute terminal commands, launch external programs, or modify system/registry settings.',
        pattern: /\b(node:)?child_process\b|\b(exec|execSync|execFile|spawn|spawnSync|fork)\s*\(|\b(powershell|cmd\.exe|reg\s+(add|delete|query))\b/gi,
    },
    {
        category: 'Network Requests',
        level: 'medium',
        desc: 'May send requests to external servers, download files, or upload local data.',
        pattern: /\b(fetch|axios|http|https|net|dgram|ws|WebSocket|got|undici)\b/g,
    },
    {
        category: 'Dynamic Execution & Obfuscation',
        level: 'critical',
        desc: 'Contains dynamic code execution or Base64 decoding, which may hide real intent.',
        pattern: /\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(|Buffer\.from\([^)]*['"]base64['"]/g,
    },
    {
        category: 'External Paths or Environment Variables',
        level: 'high',
        desc: 'May access directories outside the project folder or read system environment variables/secrets.',
        pattern: /\.\.[\/\\]|process\.env\b|os\.homedir\s*\(|[A-Za-z]:\\\\|\/etc\/|\/root\//g,
    },
];

export function scanCode(code) {
    const lines = code.split(/\r?\n/);
    const findings = [];

    for (const rule of RISK_RULES) {
        const hits = [];
        lines.forEach((line, idx) => {
            const matches = line.match(rule.pattern);
            if (matches) {
                hits.push({
                    line: idx + 1,
                    snippet: line.trim().slice(0, 100),
                    keywords: [...new Set(matches)],
                });
            }
        });

        if (hits.length > 0) {
            findings.push({
                category: rule.category,
                level: rule.level,
                desc: rule.desc,
                hitCount: hits.length,
                samples: hits.slice(0, 5), // Keep up to 5 samples per category to avoid flooding context
            });
        }
    }

    return {
        totalLines: lines.length,
        riskCount: findings.length,
        findings,
    };
}