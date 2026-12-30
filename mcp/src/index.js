#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { scanCode } from './scanner.js';
import { runInSubprocess } from './runner.js';

const PROJECT_META_FILE = 'usenode.json';

// In-memory task list for the current session only.
// Nothing is ever written to the user's home directory or global system paths.
const sessionTasks = new Map(); // key: task name -> value: entry

function getMetaPath(dir) {
    return path.join(dir, PROJECT_META_FILE);
}

function loadProjectMeta(dir) {
    const metaPath = getMetaPath(dir);
    try {
        if (!fs.existsSync(metaPath)) return null;
        return JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
        return null;
    }
}

function saveProjectMeta(dir, meta) {
    meta.updatedAt = new Date().toISOString();
    fs.writeFileSync(getMetaPath(dir), JSON.stringify(meta, null, 2), 'utf8');
}

function inspectFolder(absDir) {
    const exists = fs.existsSync(absDir) && fs.statSync(absDir).isDirectory();
    if (!exists) {
        return {
            exists: false,
            hasExistingProject: false,
            hasPackageJson: false,
            hasIndexJs: false,
            hasMetaJson: false,
            meta: null,
        };
    }
    const hasPackageJson = fs.existsSync(path.join(absDir, 'package.json'));
    const hasIndexJs = fs.existsSync(path.join(absDir, 'index.js'));
    const hasMetaJson = fs.existsSync(getMetaPath(absDir));
    const meta = hasMetaJson ? loadProjectMeta(absDir) : null;
    return {
        exists: true,
        hasExistingProject: hasPackageJson || hasIndexJs || hasMetaJson,
        hasPackageJson,
        hasIndexJs,
        hasMetaJson,
        meta,
    };
}

function ensureModuleType(absDir) {
    const pkgPath = path.join(absDir, 'package.json');
    if (!fs.existsSync(pkgPath)) return [];
    try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg.type !== 'module') {
            pkg.type = 'module';
            fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), 'utf8');
        }
        return Object.keys(pkg.dependencies || {});
    } catch {
        return [];
    }
}

function findByDirectory(absDir) {
    for (const entry of sessionTasks.values()) {
        if (path.resolve(entry.directory) === absDir) return entry;
    }
    return null;
}

function resolveProject(nameOrDir) {
    if (sessionTasks.has(nameOrDir)) return sessionTasks.get(nameOrDir);
    const maybeDir = path.resolve(nameOrDir);
    return findByDirectory(maybeDir);
}

/**
 * Add or sync an existing project folder into the in-memory session task list
 * and ensure usenode.json exists inside that folder only.
 * Never overwrites existing index.js code and never writes outside the project folder.
 */
function addExistingProjectToSession(absDir, info, optionalName, optionalDescription) {
    const existing = findByDirectory(absDir);
    const packages = ensureModuleType(absDir);

    let meta = info.meta;
    if (!meta) {
        let pkgName = '';
        if (info.hasPackageJson) {
            try {
                pkgName = JSON.parse(fs.readFileSync(path.join(absDir, 'package.json'), 'utf8')).name || '';
            } catch {
                // ignore malformed package.json
            }
        }
        const baseName = optionalName || pkgName || path.basename(absDir);
        const uniqueName = sessionTasks.has(baseName) && path.resolve(sessionTasks.get(baseName).directory) !== absDir
            ? `${baseName}-${Date.now().toString().slice(-4)}`
            : baseName;

        const now = new Date().toISOString();
        meta = {
            name: uniqueName,
            description: optionalDescription || 'Imported existing project',
            directory: absDir,
            packages,
            usage: 'Provide input in plain language and ask AI to run it.',
            createdAt: now,
            updatedAt: now,
            lastRunAt: null,
            notes: [],
        };
        saveProjectMeta(absDir, meta);
    }

    if (existing) {
        existing.packages = packages;
        existing.description = meta.description || existing.description;
        return { entry: existing, meta, newlyAdded: false };
    }

    const finalName = sessionTasks.has(meta.name)
        ? `${meta.name}-${Date.now().toString().slice(-4)}`
        : meta.name;

    if (meta.name !== finalName) {
        meta.name = finalName;
        saveProjectMeta(absDir, meta);
    }

    const entry = {
        name: finalName,
        directory: absDir,
        description: meta.description || '',
        packages,
        createdAt: meta.createdAt,
        lastRunAt: meta.lastRunAt,
    };
    sessionTasks.set(finalName, entry);
    return { entry, meta, newlyAdded: true };
}

const pkg = JSON.parse(
    fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')
);

const server = new McpServer(
    {
        name: pkg.name,
        version: pkg.version,
    },
    {
        instructions: [
            'UseNode helps users build and run small local tools through wish-based coding—no programming background required, no technical jargon or terminal commands.',
            'Zero-pollution guarantee: Everything stays strictly inside the folders the user specifies. The task list lives in memory for the current session only—UseNode never creates global config or registry files anywhere on the computer.',
            'When greeted or asked what you can do, reply in 2 to 3 short, natural sentences (no long lists): say you can help with wish-based coding (no coding skills needed), save the code to a folder the user specifies or batch-import existing project folders into a session task list, explain what it does and any risks before running, run it directly from plain-language input, and that deleting a folder leaves zero junk files behind and will not affect anything else on the computer.',
            'CRITICAL WORKFLOW when a user pastes one or more folder paths:',
            '1. ALWAYS call `folder_inspect` FIRST (you can pass multiple paths at once in `directories`).',
            '2. Existing projects found are automatically added to the current session task list. Do NOT create new projects over them—simply summarize what was added and ask if the user wants to run, inspect, chain, or modify them.',
            '3. For empty or non-existent folders, ask if the user wants to create a new project there.',
            'For execution: always scan and explain code/risks in plain language before running new or updated code, pass user input automatically as `args` to `project_run`, and politely refuse complex apps estimated over 1,000 lines.',
        ].join('\n'),
    }
);

// Tool 1: List tasks in current session
server.tool(
    'project_list',
    'List all local tool tasks loaded in the current session (in-memory only, no global files stored on disk).',
    {},
    async () => {
        const list = Array.from(sessionTasks.values());
        if (list.length === 0) {
            return {
                content: [
                    {
                        type: 'text',
                        text: 'No tasks in the current session yet. Ask the user to paste one or more folder paths to batch-import existing projects or create a new one.',
                    },
                ],
            };
        }
        return {
            content: [{ type: 'text', text: JSON.stringify(list, null, 2) }],
        };
    }
);

// Tool 2: Inspect one or multiple pasted folder paths (batch auto-add to session task list)
server.tool(
    'folder_inspect',
    'Inspect one or more local folder paths pasted by the user in a single call. Existing projects (package.json, index.js, or usenode.json) are AUTOMATICALLY added to the in-memory session task list and usenode.json is ensured inside each folder. ALWAYS call this before project_create.',
    {
        directories: z
            .array(z.string().min(1))
            .min(1)
            .describe('One or more absolute local folder paths to inspect / batch-import'),
    },
    async ({ directories }) => {
        const results = [];
        for (const directory of directories) {
            const absDir = path.resolve(directory);
            const info = inspectFolder(absDir);

            if (info.hasExistingProject) {
                const { entry, meta, newlyAdded } = addExistingProjectToSession(absDir, info);
                results.push({
                    directory: absDir,
                    status: 'existing_project_found_and_added',
                    newlyAddedToSession: newlyAdded,
                    taskName: entry.name,
                    hasPackageJson: info.hasPackageJson,
                    hasIndexJs: info.hasIndexJs,
                    meta,
                });
            } else {
                results.push({
                    directory: absDir,
                    status: info.exists ? 'empty_or_no_project' : 'folder_does_not_exist_yet',
                });
            }
        }

        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(
                        {
                            inspectedCount: results.length,
                            totalSessionTasks: sessionTasks.size,
                            results,
                            instructionForAI:
                                'Existing projects were automatically added to the current session task list. Do NOT call project_create on them. Summarize the results and ask what the user wants to run, inspect, chain, or create.',
                        },
                        null,
                        2
                    ),
                },
            ],
        };
    }
);

// Tool 3: Create a brand-new project (adds to session task list; blocked if old project exists)
server.tool(
    'project_create',
    'Create a new single-file tool project in a folder that does NOT already contain a project, and add it to the current session task list. Refuses if an existing project is found. Small tools only (decline complex apps estimated over 1,000 lines).',
    {
        name: z.string().min(1).describe('Short project identifier'),
        directory: z.string().min(1).describe('Absolute path to the local folder'),
        description: z.string().optional().describe('One-sentence summary of what the tool does'),
    },
    async ({ name, directory, description }) => {
        const absDir = path.resolve(directory);
        const info = inspectFolder(absDir);

        if (info.hasExistingProject) {
            const { entry } = addExistingProjectToSession(absDir, info, name, description);
            return {
                content: [
                    {
                        type: 'text',
                        text: `Refused: An existing project already exists in ${absDir}. It has been added to your session task list as "${entry.name}". You cannot create a new project over it—you can run or modify the existing one instead.`,
                    },
                ],
            };
        }

        if (sessionTasks.has(name)) {
            return {
                content: [{ type: 'text', text: `Project name "${name}" already exists in this session. Please choose a different name.` }],
            };
        }

        fs.mkdirSync(absDir, { recursive: true });

        const pkgPath = path.join(absDir, 'package.json');
        fs.writeFileSync(
            pkgPath,
            JSON.stringify(
                {
                    name: name.toLowerCase().replace(/[^a-z0-9-_]/g, '-'),
                    version: '1.0.0',
                    type: 'module',
                    main: 'index.js',
                    scripts: { start: 'node index.js' },
                },
                null,
                2
            ),
            'utf8'
        );

        const indexPath = path.join(absDir, 'index.js');
        fs.writeFileSync(
            indexPath,
            '// UseNode single-file tool\nconsole.log("Hello from UseNode!");\n',
            'utf8'
        );

        const now = new Date().toISOString();
        const meta = {
            name,
            description: description || '',
            directory: absDir,
            packages: [],
            usage: 'Provide input in plain language and ask AI to run it.',
            createdAt: now,
            updatedAt: now,
            lastRunAt: null,
            notes: [],
        };
        saveProjectMeta(absDir, meta);

        sessionTasks.set(name, {
            name,
            directory: absDir,
            description: description || '',
            packages: [],
            createdAt: now,
            lastRunAt: null,
        });

        return {
            content: [
                {
                    type: 'text',
                    text: [
                        `Project "${name}" created in ${absDir} and added to your session task list.`,
                        `Project metadata saved to ${PROJECT_META_FILE} inside that folder.`,
                        `Reminder: Everything stays strictly inside this folder. No global files were created anywhere on your computer.`,
                    ].join('\n'),
                },
            ],
        };
    }
);

// Tool 4: Remove a task from the current session list (never deletes local files)
server.tool(
    'project_remove',
    'Remove a task from the current session task list. Does NOT delete any files or folders on disk.',
    {
        name: z.string().min(1).describe('Task name or folder path to remove from the session list'),
    },
    async ({ name }) => {
        const project = resolveProject(name);
        if (!project) {
            return {
                content: [{ type: 'text', text: `Task "${name}" is not in the current session list.` }],
            };
        }
        sessionTasks.delete(project.name);
        return {
            content: [
                {
                    type: 'text',
                    text: `Removed "${project.name}" from the current session task list. Local files in ${project.directory} were NOT deleted.`,
                },
            ],
        };
    }
);

// Tool 5: Install npm packages locally inside the project folder
server.tool(
    'project_install',
    'Install npm packages strictly inside the specified project folder (never globally). Explain briefly to the user before installing.',
    {
        name: z.string().min(1).describe('Name or folder path of a project in the session task list'),
        packages: z.array(z.string().min(1)).min(1).describe('npm package names to install'),
    },
    async ({ name, packages }) => {
        const project = resolveProject(name);
        if (!project) {
            return { content: [{ type: 'text', text: `Project "${name}" not found in session. Call folder_inspect or project_list first.` }] };
        }

        const safePackages = packages.filter((p) => !p.startsWith('-') && /^[a-zA-Z0-9@/_.-]+$/.test(p));
        if (safePackages.length !== packages.length) {
            return {
                content: [{ type: 'text', text: 'Invalid package name or disallowed flag detected.' }],
            };
        }

        const res = await runInSubprocess('npm', ['install', ...safePackages], project.directory, 120000);

        if (res.ok) {
            project.packages = [...new Set([...(project.packages || []), ...safePackages])];
            const meta = loadProjectMeta(project.directory) || {
                name: project.name,
                directory: project.directory,
                notes: [],
            };
            meta.packages = [...new Set([...(meta.packages || []), ...safePackages])];
            saveProjectMeta(project.directory, meta);
        }

        return {
            content: [
                {
                    type: 'text',
                    text: res.ok
                        ? `Dependencies ready inside ${project.directory}. Reminder: Deleting this folder removes everything cleanly with no effect on your computer.\n\n${res.stdout}`
                        : `Installation failed (exitCode=${res.exitCode}${res.timedOut ? ', timed out' : ''}):\n${res.stderr || res.stdout}`,
                },
            ],
        };
    }
);

// Tool 6: Write or update index.js, update usenode.json, and scan for risks
server.tool(
    'project_write_and_scan',
    'Write or update index.js in a project, save a short note/summary into usenode.json for future AI review, and run a static risk scan. After calling this tool, explain in plain language what the tool does and any risks found, then wait for user confirmation before calling project_run. Do NOT write interactive console input code.',
    {
        name: z.string().min(1).describe('Name or folder path of a project in the session task list'),
        code: z.string().min(1).describe('Complete single-file index.js source code'),
        summary: z.string().optional().describe('Short plain-language summary of what this script or update does (stored in usenode.json)'),
        usage: z.string().optional().describe('Short note on what natural-language inputs the script expects (stored in usenode.json)'),
    },
    async ({ name, code, summary, usage }) => {
        const project = resolveProject(name);
        if (!project) {
            return { content: [{ type: 'text', text: `Project "${name}" not found in session. Call folder_inspect or project_list first.` }] };
        }

        const lineCount = code.split(/\r?\n/).length;
        if (lineCount > 1000) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `Write rejected: The script has ${lineCount} lines, exceeding the 1,000-line limit. Simplify it or use a dedicated coding tool for larger projects.`,
                    },
                ],
            };
        }

        const indexPath = path.join(project.directory, 'index.js');
        fs.writeFileSync(indexPath, code, 'utf8');

        const meta = loadProjectMeta(project.directory) || {
            name: project.name,
            directory: project.directory,
            packages: project.packages || [],
            createdAt: new Date().toISOString(),
            notes: [],
        };
        if (summary) {
            meta.description = summary;
            project.description = summary;
            meta.notes = [...(meta.notes || []).slice(-19), { at: new Date().toISOString(), summary }];
        }
        if (usage) meta.usage = usage;
        saveProjectMeta(project.directory, meta);

        const report = scanCode(code);
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify(
                        {
                            status: 'saved_and_scanned',
                            path: indexPath,
                            metaFile: getMetaPath(project.directory),
                            scanReport: report,
                            instructionForAI:
                                'Explain clearly in plain language what this tool does and highlight every risk finding in scanReport (if any). Wait for user confirmation before calling project_run.',
                        },
                        null,
                        2
                    ),
                },
            ],
        };
    }
);

// Tool 7: Run index.js in an isolated subprocess with AI-provided arguments
server.tool(
    'project_run',
    'Execute index.js in an isolated subprocess and return captured output. Translate the user’s natural-language input into the `args` array automatically—NEVER show terminal commands to the user.',
    {
        name: z.string().min(1).describe('Name or folder path of a project in the session task list'),
        args: z.array(z.string()).optional().describe('Arguments translated from the user’s natural language'),
        timeoutSeconds: z.number().int().min(5).max(300).optional().describe('Timeout in seconds (default: 60)'),
    },
    async ({ name, args, timeoutSeconds }) => {
        const project = resolveProject(name);
        if (!project) {
            return { content: [{ type: 'text', text: `Project "${name}" not found in session. Call folder_inspect or project_list first.` }] };
        }

        const indexPath = path.join(project.directory, 'index.js');
        if (!fs.existsSync(indexPath)) {
            return { content: [{ type: 'text', text: `Entry file not found: ${indexPath}` }] };
        }

        const timeoutMs = (timeoutSeconds || 60) * 1000;
        const scriptArgs = ['index.js', ...(args || [])];
        const res = await runInSubprocess(process.execPath, scriptArgs, project.directory, timeoutMs);

        const now = new Date().toISOString();
        project.lastRunAt = now;

        const meta = loadProjectMeta(project.directory);
        if (meta) {
            meta.lastRunAt = now;
            saveProjectMeta(project.directory, meta);
        }

        return {
            content: [
                {
                    type: 'text',
                    text: [
                        `Status: ${res.ok ? 'Success' : res.timedOut ? 'Timed out and terminated' : `Failed (exitCode=${res.exitCode})`}`,
                        res.stdout ? `\n--- Output ---\n${res.stdout}` : '\n--- Output ---\n(no stdout)',
                        res.stderr ? `\n--- Errors ---\n${res.stderr}` : '',
                    ]
                        .filter(Boolean)
                        .join('\n'),
                },
            ],
        };
    }
);

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
}

main().catch((err) => {
    process.stderr.write(`usenode-mcp failed to start: ${err.message}\n`);
    process.exit(1);
});